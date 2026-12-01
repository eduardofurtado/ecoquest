// =====================================================================
// EcoQuest — lógica do front-end
// Os dados vêm da API (api/server.js), que lê e grava no MySQL.
// As regras da gamificação (CO2, XP, nível, desafios, conquistas)
// rodam nos TRIGGERS do banco: o site só envia o registro e depois
// recarrega o estado para descobrir o que mudou.
// =====================================================================

const USUARIO_LOGADO = 1;
let db;
let paginaAtual = "painel";
let filtroCategoria = 0;
let habitoSelecionado = null;
let ocupado = false;

// ---------------------------------------------------------------------
// Utilitários
// ---------------------------------------------------------------------
const $ = (sel) => document.querySelector(sel);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const porId = (tabela, id) => db[tabela].find((x) => x.id === id);
function fmt(n, casas = 1) {
  let v = Math.round(Number(n) * 10 ** casas) / 10 ** casas;
  if (Object.is(v, -0)) v = 0; // evita mostrar "-0,0"
  return v.toLocaleString("pt-BR", { minimumFractionDigits: casas, maximumFractionDigits: casas });
}
const iniciais = (nome) => nome.split(" ").filter(Boolean).slice(0, 2).map((p) => p[0]).join("").toUpperCase();

function dataStr(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
const hoje = () => dataStr(new Date());
function somaDias(str, n) {
  const d = new Date(str + "T12:00:00");
  d.setDate(d.getDate() + n);
  return dataStr(d);
}
const dataBR = (str) => str ? str.split("-").reverse().join("/") : "—";
const diaSemana = (str) => ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"][new Date(str + "T12:00:00").getDay()];

// ---------------------------------------------------------------------
// Comunicação com a API
// ---------------------------------------------------------------------
async function api(metodo, url, corpo) {
  let resp;
  try {
    resp = await fetch(url, {
      method: metodo,
      headers: corpo ? { "Content-Type": "application/json" } : {},
      body: corpo ? JSON.stringify(corpo) : undefined,
    });
  } catch (e) {
    throw new Error("Não foi possível falar com o servidor. A API está rodando?");
  }
  const dados = await resp.json().catch(() => ({}));
  if (!resp.ok) throw new Error(dados.erro || `Erro ${resp.status}`);
  return dados;
}

async function carregar() {
  db = await api("GET", "/api/estado");
}

// Executa uma ação no servidor e descobre o que os triggers mudaram
async function acao(fn) {
  if (ocupado) return null;
  ocupado = true;
  try {
    const antes = fotografia();
    const resultado = await fn();
    await carregar();
    return { resultado, eventos: diferencas(antes) };
  } catch (e) {
    toast("⚠️ " + e.message, "erro");
    return null;
  } finally {
    ocupado = false;
  }
}

function fotografia() {
  const u = porId("usuario", USUARIO_LOGADO);
  return {
    nivel: u.nivel_id,
    conquistas: new Set(db.usuario_conquista.filter((x) => x.usuario_id === USUARIO_LOGADO).map((x) => x.conquista_id)),
    desafios: new Set(db.usuario_desafio.filter((x) => x.usuario_id === USUARIO_LOGADO && x.status === "concluido").map((x) => x.desafio_id)),
  };
}

function diferencas(antes) {
  const depois = fotografia();
  const eventos = [];
  for (const id of depois.desafios) if (!antes.desafios.has(id)) eventos.push({ tipo: "desafio", desafio: porId("desafio", id) });
  for (const id of depois.conquistas) if (!antes.conquistas.has(id)) eventos.push({ tipo: "conquista", conquista: porId("conquista", id) });
  if (depois.nivel !== antes.nivel) eventos.push({ tipo: "nivel", nivel: porId("nivel", depois.nivel) });
  return eventos;
}

// ---------------------------------------------------------------------
// Cálculos para exibição
// ---------------------------------------------------------------------
const proximoNivel = (xp) => db.nivel.filter((n) => n.xp_minimo > xp).sort((a, b) => a.xp_minimo - b.xp_minimo)[0];

// Estatísticas usadas para mostrar o progresso das conquistas
function estatisticas(uid, ref = hoje()) {
  const registros = db.registro_habito.filter((r) => r.usuario_id === uid);
  const somaHabito = (hid) => registros.filter((r) => r.habito_id === hid).reduce((s, r) => s + r.quantidade, 0);
  const saldoPorDia = {};
  for (const r of registros) saldoPorDia[r.data_registro] = (saldoPorDia[r.data_registro] || 0) + r.co2_kg;
  let ult7 = 0;
  const dias = new Set(registros.map((r) => r.data_registro));
  for (let i = 0; i < 7; i++) if (dias.has(somaDias(ref, -i))) ult7++;
  const conteudos = db.usuario_conteudo.filter((c) => c.usuario_id === uid);
  return { registros, somaHabito, saldoPorDia, ult7, conteudos };
}

// Progresso de cada conquista: [valor atual, alvo] (mesmas regras de sp_verificar_conquistas)
const REGRAS = {
  1: (s) => [s.registros.length, 1],
  2: (s) => [s.somaHabito(3), 50],
  3: (s) => [s.ult7, 7],
  4: (s) => [s.somaHabito(7), 5],
  5: (s) => [s.somaHabito(8), 10],
  6: (s) => [s.conteudos.length, 3],
  7: (s) => [s.conteudos.some((c) => c.nota_quiz === 10) ? 1 : 0, 1],
  8: (s) => [Object.values(s.saldoPorDia).some((v) => v < 0) ? 1 : 0, 1],
};

// Sequência de dias seguidos (conta a partir de hoje, ou de ontem se hoje ainda não registrou)
function sequencia(uid) {
  const dias = new Set(db.registro_habito.filter((r) => r.usuario_id === uid).map((r) => r.data_registro));
  let d = dias.has(hoje()) ? hoje() : somaDias(hoje(), -1);
  let n = 0;
  while (dias.has(d)) { n++; d = somaDias(d, -1); }
  return n;
}

// ---------------------------------------------------------------------
// Feedback: toasts, modal, confete
// ---------------------------------------------------------------------
function toast(msg, classe = "") {
  const el = document.createElement("div");
  el.className = "toast " + classe;
  el.textContent = msg;
  $("#toasts").appendChild(el);
  setTimeout(() => { el.classList.add("sai"); setTimeout(() => el.remove(), 300); }, 3200);
}

function abrirModal(html) {
  $("#modal-caixa").innerHTML = html;
  $("#modal").classList.remove("escondido");
}
function fecharModal() { $("#modal").classList.add("escondido"); }

function confete() {
  const cv = $("#confete");
  const ctx = cv.getContext("2d");
  cv.width = innerWidth; cv.height = innerHeight;
  const cores = ["#16a34a", "#facc15", "#22c55e", "#0ea5e9", "#f97316", "#a855f7"];
  const ps = Array.from({ length: 160 }, () => ({
    x: innerWidth / 2, y: innerHeight / 3,
    vx: (Math.random() - 0.5) * 16, vy: Math.random() * -14 - 4,
    r: Math.random() * 6 + 4, c: cores[Math.floor(Math.random() * cores.length)], a: Math.random() * 6,
  }));
  let t = 0;
  (function quadro() {
    ctx.clearRect(0, 0, cv.width, cv.height);
    for (const p of ps) {
      p.vy += 0.45; p.x += p.vx; p.y += p.vy; p.a += 0.15;
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.a);
      ctx.fillStyle = p.c; ctx.fillRect(-p.r / 2, -p.r / 4, p.r, p.r / 2);
      ctx.restore();
    }
    if (++t < 150) requestAnimationFrame(quadro);
    else ctx.clearRect(0, 0, cv.width, cv.height);
  })();
}

// Mostra os eventos gerados por uma ação (subiu de nível, conquista, desafio)
function celebrar(eventos) {
  const fila = [];
  for (const ev of eventos) {
    if (ev.tipo === "desafio") toast(`🎯 Desafio concluído: ${ev.desafio.titulo}! +${ev.desafio.xp_recompensa} XP`, "ouro");
    if (ev.tipo === "conquista") fila.push(`
      <div class="celebra"><div class="grande">${ev.conquista.icone}</div>
      <h2>Nova conquista!</h2><p><b>${esc(ev.conquista.nome)}</b> — ${esc(ev.conquista.descricao)}</p>
      <p><span class="tag xp">+${ev.conquista.xp_bonus} XP de bônus</span></p></div>`);
    if (ev.tipo === "nivel") fila.push(`
      <div class="celebra"><div class="grande">${ev.nivel.icone}</div>
      <h2>Você subiu de nível!</h2><p>Agora você é <b>${esc(ev.nivel.nome)}</b>. Continue assim! 🌎</p></div>`);
  }
  if (!fila.length) return;
  confete();
  const mostrar = (i) => {
    const ultimo = i === fila.length - 1;
    abrirModal(fila[i] + `<div class="modal-acoes" style="justify-content:center"><button class="btn" id="btn-celebra">${ultimo ? "Continuar" : "Próximo"}</button></div>`);
    $("#btn-celebra").onclick = () => ultimo ? fecharModal() : (confete(), mostrar(i + 1));
  };
  mostrar(0);
}

// ---------------------------------------------------------------------
// Cabeçalho
// ---------------------------------------------------------------------
function renderPerfilMini() {
  const u = porId("usuario", USUARIO_LOGADO);
  const n = porId("nivel", u.nivel_id);
  const prox = proximoNivel(u.xp_total);
  const pct = prox ? ((u.xp_total - n.xp_minimo) / (prox.xp_minimo - n.xp_minimo)) * 100 : 100;
  $("#perfil-mini").innerHTML = `
    <div class="avatar">${iniciais(u.nome)}</div>
    <div class="info"><b>${esc(u.nome)}</b><br>${n.icone} ${esc(n.nome)} · ${u.xp_total} XP
      <div class="mini-barra"><div style="width:${pct}%"></div></div></div>
    <div class="chama" title="Dias seguidos">🔥 ${sequencia(USUARIO_LOGADO)}</div>`;
}

// ---------------------------------------------------------------------
// Páginas
// ---------------------------------------------------------------------
const PAGINAS = {
  painel: { titulo: "Painel", sub: () => `Olá, ${porId("usuario", USUARIO_LOGADO).nome.split(" ")[0]}! Veja seu impacto no planeta.`, render: renderPainel },
  registrar: { titulo: "Registrar hábito", sub: () => "Cada registro calcula sua pegada de carbono e vale XP.", render: renderRegistrar },
  desafios: { titulo: "Desafios", sub: () => "Complete metas com prazo e ganhe recompensas.", render: renderDesafios },
  conquistas: { titulo: "Conquistas", sub: () => "Colecione medalhas mudando seus hábitos.", render: renderConquistas },
  ranking: { titulo: "Ranking", sub: () => "Quem mais está ajudando o planeta.", render: renderRanking },
  aprender: { titulo: "Aprender", sub: () => "Conteúdos e quizzes sobre sustentabilidade.", render: renderAprender },
  historico: { titulo: "Histórico", sub: () => "Todos os seus registros e a pegada mensal.", render: renderHistorico },
};

function irPara(pagina) {
  paginaAtual = PAGINAS[pagina] ? pagina : "painel";
  pagina = paginaAtual;
  try { history.replaceState(null, "", "#" + pagina); } catch (e) { /* ignora */ }
  document.querySelectorAll("#menu button").forEach((b) => b.classList.toggle("ativo", b.dataset.pagina === pagina));
  render();
  window.scrollTo({ top: 0 });
}

function render() {
  const p = PAGINAS[paginaAtual];
  $("#titulo-pagina").textContent = p.titulo;
  $("#subtitulo").textContent = p.sub();
  renderPerfilMini();
  $("#conteudo").innerHTML = p.render();
  ligarEventos();
}

// ---------- Painel ----------
function renderPainel() {
  const u = porId("usuario", USUARIO_LOGADO);
  const n = porId("nivel", u.nivel_id);
  const prox = proximoNivel(u.xp_total);
  const pct = prox ? ((u.xp_total - n.xp_minimo) / (prox.xp_minimo - n.xp_minimo)) * 100 : 100;

  const meus = db.registro_habito.filter((r) => r.usuario_id === USUARIO_LOGADO);
  // últimos 30 dias (em vez do mês do calendário, que fica vazio no começo de cada mês)
  const inicio30 = somaDias(hoje(), -29);
  const doMes = meus.filter((r) => r.data_registro >= inicio30 && r.data_registro <= hoje());
  const emitido = doMes.filter((r) => r.co2_kg > 0).reduce((s, r) => s + r.co2_kg, 0);
  const evitado = -doMes.filter((r) => r.co2_kg < 0).reduce((s, r) => s + r.co2_kg, 0);
  const nConq = db.usuario_conquista.filter((x) => x.usuario_id === USUARIO_LOGADO).length;
  const seq = sequencia(USUARIO_LOGADO);

  // gráfico 7 dias
  const dias = Array.from({ length: 7 }, (_, i) => somaDias(hoje(), i - 6));
  const porDia = dias.map((d) => {
    const rs = meus.filter((r) => r.data_registro === d);
    return { d, em: rs.filter((r) => r.co2_kg > 0).reduce((s, r) => s + r.co2_kg, 0), ev: -rs.filter((r) => r.co2_kg < 0).reduce((s, r) => s + r.co2_kg, 0) };
  });
  const max = Math.max(1, ...porDia.map((x) => Math.max(x.em, x.ev)));
  const grafico = porDia.map((x) => `
    <div class="col" title="${dataBR(x.d)}: emitiu ${fmt(x.em, 2)} kg, evitou ${fmt(x.ev, 2)} kg">
      <div class="metade cima"><div class="barra" style="height:${(x.em / max) * 100}%"></div></div>
      <div class="metade baixo"><div class="barra" style="height:${(x.ev / max) * 100}%"></div></div>
      <div class="dia ${x.d === hoje() ? "hoje" : ""}">${x.d === hoje() ? "Hoje" : diaSemana(x.d)}</div>
    </div>`).join("");

  // por categoria
  const porCat = db.categoria.map((c) => {
    const rs = doMes.filter((r) => porId("habito", r.habito_id).categoria_id === c.id);
    return { c, saldo: rs.reduce((s, r) => s + r.co2_kg, 0), n: rs.length };
  }).filter((x) => x.n > 0);
  const maxCat = Math.max(0.1, ...porCat.map((x) => Math.abs(x.saldo)));
  const barrasCat = porCat.length ? porCat.map((x) => `
    <div class="linha-barra"><span>${x.c.icone} ${esc(x.c.nome)}</span>
      <div class="trilho"><div style="width:${(Math.abs(x.saldo) / maxCat) * 100}%;background:${x.saldo > 0 ? "var(--laranja)" : "var(--verde)"}"></div></div>
      <span class="num ${x.saldo > 0 ? "laranja" : "verde"}">${x.saldo > 0 ? "+" : ""}${fmt(x.saldo, 1)} kg</span></div>`).join("")
    : `<p class="vazio">Nenhum registro nos últimos 30 dias.</p>`;

  // desafios ativos
  const ativos = db.usuario_desafio.filter((ud) => ud.usuario_id === USUARIO_LOGADO && ud.status === "em_andamento")
    .map((ud) => ({ ud, d: porId("desafio", ud.desafio_id) })).filter((x) => x.d.data_fim >= hoje());
  const listaDesafios = ativos.length ? ativos.map(({ ud, d }) => `
    <li><div class="ic-cat">🎯</div><div class="txt">${esc(d.titulo)}
      <small>${fmt(ud.progresso, 1)} / ${fmt(d.meta, 0)} ${esc(porId("habito", d.habito_id).unidade)}</small>
      <div class="progresso" style="margin-top:6px"><div style="width:${Math.min(100, (ud.progresso / d.meta) * 100)}%"></div></div></div></li>`).join("")
    : `<p class="vazio">Nenhum desafio ativo. Que tal participar de um?</p>`;

  const recentes = meus.slice().sort((a, b) => b.data_registro.localeCompare(a.data_registro) || b.id - a.id).slice(0, 5);
  const dica = CONTEUDO.dicas[new Date().getDate() % CONTEUDO.dicas.length];

  return `
  <div class="card card-nivel">
    <div class="selo-nivel">${n.icone}</div>
    <div style="flex:1;min-width:0">
      <div class="rot-nivel">Nível ${n.id}</div>
      <h2>${esc(n.nome)}</h2>
      <div class="barra-xp"><div style="width:${pct}%"></div></div>
      <div class="xp-texto"><span>${u.xp_total} XP</span>
        <span>${prox ? `faltam ${prox.xp_minimo - u.xp_total} XP para ${prox.icone} ${esc(prox.nome)}` : "Nível máximo! 🎉"}</span></div>
    </div>
  </div>

  <div class="grade g4 mt">
    <div class="card stat"><span class="ic">🌍</span><span class="valor verde">${fmt(evitado)} kg</span><span class="rot">CO₂ evitado em 30 dias</span><span class="extra">≈ ${fmt(evitado / 0.192, 0)} km de carro a menos</span></div>
    <div class="card stat"><span class="ic">🏭</span><span class="valor laranja">${fmt(emitido)} kg</span><span class="rot">CO₂ emitido em 30 dias</span><span class="extra">Saldo: ${fmt(emitido - evitado)} kg</span></div>
    <div class="card stat"><span class="ic">🔥</span><span class="valor">${seq} ${seq === 1 ? "dia" : "dias"}</span><span class="rot">Sequência atual</span><span class="extra">${seq ? "Registre hoje para manter!" : "Registre um hábito hoje"}</span></div>
    <div class="card stat"><span class="ic">🏆</span><span class="valor">${nConq}/${db.conquista.length}</span><span class="rot">Conquistas</span><span class="extra">${db.conquista.length - nConq} para desbloquear</span></div>
  </div>

  <div class="grade g2 mt">
    <div class="card"><h2>Últimos 7 dias <small>kg de CO₂</small></h2>
      <div class="grafico">${grafico}</div>
      <div class="legenda"><span><i style="background:var(--laranja)"></i>Emitido</span><span><i style="background:var(--verde)"></i>Evitado</span></div>
    </div>
    <div class="card"><h2>Pegada por categoria <small>últimos 30 dias</small></h2>${barrasCat}</div>
  </div>

  <div class="grade g2 mt">
    <div class="card"><h2>Desafios ativos <button class="chip" data-ir="desafios">Ver todos</button></h2><ul class="lista">${listaDesafios}</ul></div>
    <div class="card"><h2>Registros recentes <button class="chip" data-ir="registrar">+ Registrar</button></h2>
      <ul class="lista">${recentes.length ? recentes.map(itemRegistro).join("") : `<p class="vazio">Nenhum registro ainda.</p>`}</ul></div>
  </div>

  <div class="dica mt"><span>💡</span><div>Dica do dia: ${esc(dica)}</div></div>`;
}

function itemRegistro(r) {
  const h = porId("habito", r.habito_id);
  const c = porId("categoria", h.categoria_id);
  return `<li><div class="ic-cat">${c.icone}</div>
    <div class="txt">${esc(h.descricao)}<small>${dataBR(r.data_registro)} · ${fmt(r.quantidade, r.quantidade % 1 ? 1 : 0)} ${esc(h.unidade)}</small></div>
    <span class="co2 ${r.co2_kg > 0 ? "laranja" : "verde"}">${r.co2_kg > 0 ? "+" : ""}${fmt(r.co2_kg, 2)} kg</span></li>`;
}

// ---------- Registrar ----------
function renderRegistrar() {
  const habitos = db.habito.filter((h) => !filtroCategoria || h.categoria_id === filtroCategoria);
  const chips = [`<button class="chip ${!filtroCategoria ? "ativo" : ""}" data-cat="0">Todos</button>`]
    .concat(db.categoria.map((c) => `<button class="chip ${filtroCategoria === c.id ? "ativo" : ""}" data-cat="${c.id}">${c.icone} ${esc(c.nome)}</button>`)).join("");

  const cards = habitos.map((h) => {
    const c = porId("categoria", h.categoria_id);
    const evita = h.fator_emissao < 0;
    return `<button class="habito-card ${habitoSelecionado === h.id ? "sel" : ""}" data-habito="${h.id}">
      <div class="topo-h"><span class="ic">${c.icone}</span><span class="tag xp">+${h.xp_por_registro} XP</span></div>
      <span class="nome">${esc(h.descricao)}</span>
      <span><span class="tag ${evita ? "evita" : "emite"}">${evita ? "evita" : "emite"} ${fmt(Math.abs(h.fator_emissao), 3)} kg/${esc(h.unidade)}</span></span>
    </button>`;
  }).join("");

  const h = habitoSelecionado && porId("habito", habitoSelecionado);
  const form = h ? `
    <h2>${porId("categoria", h.categoria_id).icone} ${esc(h.descricao)}</h2>
    <label class="campo">Quantidade (${esc(h.unidade)})<input type="number" id="qtd" min="0.1" step="0.1" value="1"></label>
    <label class="campo">Data<input type="date" id="data" value="${hoje()}" max="${hoje()}"></label>
    <div class="previa"><div><b id="prev-co2">—</b><small>kg de CO₂</small></div><div><b id="prev-xp" class="verde">+${h.xp_por_registro}</b><small>XP</small></div></div>
    <button class="btn largo" id="btn-registrar">Registrar hábito</button>`
    : `<p class="vazio">👈 Escolha um hábito para registrar.</p>`;

  return `<div class="chips">${chips}</div>
    <div class="layout-registrar">
      <div class="habitos">${cards}</div>
      <div class="card form-registro">${form}</div>
    </div>`;
}

function atualizarPrevia() {
  const h = porId("habito", habitoSelecionado);
  const q = parseFloat($("#qtd").value) || 0;
  const co2 = q * h.fator_emissao;
  const el = $("#prev-co2");
  el.textContent = (co2 > 0 ? "+" : "") + fmt(co2, 2);
  el.className = co2 > 0 ? "laranja" : "verde";
  $("#btn-registrar").disabled = q <= 0;
}

async function enviarRegistro() {
  const q = parseFloat($("#qtd").value);
  const data = $("#data").value || hoje();
  if (!(q > 0)) return;
  if (data > hoje()) return toast("A data não pode ser no futuro.");
  const botao = $("#btn-registrar");
  botao.disabled = true;
  botao.textContent = "Salvando...";

  const r = await acao(() => api("POST", "/api/registros", {
    usuario_id: USUARIO_LOGADO, habito_id: habitoSelecionado, quantidade: q, data_registro: data,
  }));
  if (!r) { render(); return; }

  // co2_kg foi calculado pelo trigger trg_registro_calcula_co2
  const reg = r.resultado;
  const habito = porId("habito", reg.habito_id);
  toast(`+${habito.xp_por_registro} XP · ${reg.co2_kg < 0 ? `${fmt(-reg.co2_kg, 2)} kg de CO₂ evitados 🌱` : `${fmt(reg.co2_kg, 2)} kg de CO₂ emitidos`}`);
  render();
  celebrar(r.eventos);
}

// ---------- Desafios ----------
function renderDesafios() {
  const cards = db.desafio.map((d) => {
    const h = porId("habito", d.habito_id);
    const c = porId("categoria", h.categoria_id);
    const ud = db.usuario_desafio.find((x) => x.usuario_id === USUARIO_LOGADO && x.desafio_id === d.id);
    const encerrado = d.data_fim < hoje();
    const futuro = d.data_inicio > hoje();
    const participantes = db.usuario_desafio.filter((x) => x.desafio_id === d.id).length;

    let status, acao = "";
    if (ud && ud.status === "concluido") status = `<span class="tag xp">✅ Concluído em ${dataBR(ud.data_conclusao)}</span>`;
    else if (encerrado) status = `<span class="tag cinza">Encerrado</span>`;
    else if (ud) status = `<span class="tag evita">Participando</span>`;
    else {
      status = futuro ? `<span class="tag roxo">Começa em ${dataBR(d.data_inicio)}</span>` : `<span class="tag cinza">Disponível</span>`;
      acao = `<button class="btn" data-participar="${d.id}">Participar</button>`;
    }
    const pct = ud ? Math.min(100, (ud.progresso / d.meta) * 100) : 0;

    return `<div class="card desafio ${ud && ud.status === "concluido" ? "concluido" : ""}">
      <div class="cab"><div class="ic-grande">${c.icone}</div>
        <div><h3>${esc(d.titulo)}</h3><p>${esc(d.descricao)}</p></div></div>
      ${ud ? `<div><div class="progresso ${ud.status === "concluido" ? "ouro" : ""}"><div style="width:${pct}%"></div></div>
        <div class="rodape" style="margin-top:6px"><span>${fmt(ud.progresso, 1)} / ${fmt(d.meta, 0)} ${esc(h.unidade)}</span><span>${Math.round(pct)}%</span></div></div>` : ""}
      <div class="rodape"><span>📅 ${dataBR(d.data_inicio)} a ${dataBR(d.data_fim)} · 👥 ${participantes}</span><span class="tag xp">🏅 ${d.xp_recompensa} XP</span></div>
      <div class="rodape">${status}${acao}</div>
    </div>`;
  }).join("");
  return `<div class="grade g2">${cards}</div>`;
}

async function participar(did) {
  const r = await acao(() => api("POST", `/api/desafios/${did}/participantes`, { usuario_id: USUARIO_LOGADO }));
  if (!r) return;
  toast(`🎯 Você entrou no desafio "${porId("desafio", did).titulo}"!`, "roxo");
  render();
}

// Envia a conclusão de um conteúdo; o trigger trg_conteudo_concluido dá o XP
function concluirConteudo(cid, nota) {
  return acao(() => api("POST", `/api/conteudos/${cid}/conclusoes`, { usuario_id: USUARIO_LOGADO, nota_quiz: nota }));
}

// ---------- Conquistas ----------
function renderConquistas() {
  const s = estatisticas(USUARIO_LOGADO);
  return `<div class="card"><div class="medalhas">${db.conquista.map((c) => {
    const obtida = db.usuario_conquista.find((x) => x.usuario_id === USUARIO_LOGADO && x.conquista_id === c.id);
    let [atual, alvo] = REGRAS[c.id](s);
    if (c.id === 3) { atual = sequencia(USUARIO_LOGADO); }
    return `<div class="medalha ${obtida ? "" : "bloq"}">
      <div class="disco">${c.icone}</div>
      <h3>${esc(c.nome)}</h3><p>${esc(c.descricao)}</p>
      ${obtida ? `<span class="tag xp">Obtida em ${dataBR(obtida.data_obtida)}</span>`
        : `<div class="progresso"><div style="width:${Math.min(100, (atual / alvo) * 100)}%"></div></div>
           <p>${alvo > 1 ? `${fmt(Math.min(atual, alvo), atual % 1 ? 1 : 0)} / ${alvo}` : "Bloqueada"} · +${c.xp_bonus} XP</p>`}
    </div>`;
  }).join("")}</div></div>`;
}

// ---------- Ranking ----------
function renderRanking() {
  const lista = db.usuario.slice().sort((a, b) => b.xp_total - a.xp_total);
  const podio = [1, 0, 2].map((i) => lista[i]).filter(Boolean).map((u) => {
    const pos = lista.indexOf(u) + 1;
    return `<div class="lugar p${pos}"><div class="avatar">${iniciais(u.nome)}</div>
      <div class="nm">${esc(u.nome.split(" ")[0])}${u.id === USUARIO_LOGADO ? " (você)" : ""}</div>
      <div class="xp">${u.xp_total} XP</div><div class="bloco">${pos}º</div></div>`;
  }).join("");

  const linhas = lista.map((u, i) => {
    const n = porId("nivel", u.nivel_id);
    const conq = db.usuario_conquista.filter((x) => x.usuario_id === u.id).length;
    const co2 = -db.registro_habito.filter((r) => r.usuario_id === u.id && r.co2_kg < 0).reduce((s, r) => s + r.co2_kg, 0);
    return `<tr class="${u.id === USUARIO_LOGADO ? "eu" : ""}"><td>${i + 1}º</td><td>${esc(u.nome)}${u.id === USUARIO_LOGADO ? " (você)" : ""}</td>
      <td>${esc(u.cidade)}</td><td>${n.icone} ${esc(n.nome)}</td><td class="num">${conq}</td><td class="num verde">${fmt(co2)} kg</td><td class="num"><b>${u.xp_total}</b></td></tr>`;
  }).join("");

  return `<div class="card"><div class="podio">${podio}</div>
    <div class="tabela-rolagem"><table>
      <thead><tr><th>#</th><th>Nome</th><th>Cidade</th><th>Nível</th><th class="num">Conquistas</th><th class="num">CO₂ evitado</th><th class="num">XP</th></tr></thead>
      <tbody>${linhas}</tbody></table></div></div>`;
}

// ---------- Aprender ----------
const ICONE_TIPO = { artigo: "📄", video: "🎬", quiz: "❓" };

function renderAprender() {
  return `<div class="grade g3">${db.conteudo_educativo.map((ct) => {
    const feito = db.usuario_conteudo.find((x) => x.usuario_id === USUARIO_LOGADO && x.conteudo_id === ct.id);
    const c = porId("categoria", ct.categoria_id);
    return `<div class="card conteudo-card">
      <div class="capa ${ct.tipo}">${ICONE_TIPO[ct.tipo]}</div>
      <div class="linha"><span class="tag cinza">${c.icone} ${esc(c.nome)}</span><span class="tag xp">+${ct.xp} XP</span></div>
      <h3>${esc(ct.titulo)}</h3><p>${esc(ct.resumo)}</p>
      <div class="linha">${feito ? `<span class="tag evita">✅ Concluído${feito.nota_quiz != null ? ` · nota ${fmt(feito.nota_quiz, 1)}` : ""}</span>` : `<span></span>`}
        <button class="btn ${feito ? "sec" : ""}" data-conteudo="${ct.id}">${feito ? "Rever" : ct.tipo === "quiz" ? "Fazer quiz" : "Abrir"}</button></div>
    </div>`;
  }).join("")}</div>`;
}

function abrirConteudo(cid) {
  const ct = porId("conteudo_educativo", cid);
  const feito = db.usuario_conteudo.some((x) => x.usuario_id === USUARIO_LOGADO && x.conteudo_id === cid);

  if (ct.tipo === "quiz") {
    const qs = CONTEUDO.quizzes[cid];
    abrirModal(`<h2>${ICONE_TIPO.quiz} ${esc(ct.titulo)}</h2><p class="sub">${esc(ct.resumo)}</p>
      <form id="form-quiz">${qs.map((q, i) => `<div class="pergunta"><p>${i + 1}. ${esc(q.p)}</p>
        ${q.ops.map((o, j) => `<label class="opcao" data-q="${i}" data-o="${j}"><input type="radio" name="q${i}" value="${j}" required> ${esc(o)}</label>`).join("")}</div>`).join("")}
      <div class="modal-acoes"><button type="button" class="btn sec" id="btn-fechar">Fechar</button><button type="submit" class="btn">Enviar respostas</button></div></form>`);
    $("#form-quiz").onsubmit = async (e) => {
      e.preventDefault();
      if (ocupado) return;
      let acertos = 0;
      qs.forEach((q, i) => {
        const marcada = Number(new FormData(e.target).get("q" + i));
        if (marcada === q.c) acertos++;
        document.querySelectorAll(`.opcao[data-q="${i}"]`).forEach((el) => {
          const o = Number(el.dataset.o);
          if (o === q.c) el.classList.add("certa");
          else if (o === marcada) el.classList.add("errada");
        });
      });
      const nota = Math.round((acertos / qs.length) * 100) / 10;
      // só grava no banco a primeira vez (a PK usuario_id + conteudo_id impede repetir)
      const r = feito ? { eventos: [] } : await concluirConteudo(cid, nota);
      if (!r) return;
      const eventos = r.eventos;
      const acoes = e.target.querySelector(".modal-acoes");
      acoes.innerHTML = `<p style="flex:1;font-weight:800;margin:0;align-self:center">Você acertou ${acertos} de ${qs.length} — nota ${fmt(nota, 1)} ${feito ? "(já concluído antes, sem XP)" : `· +${ct.xp} XP`}</p>
        <button type="button" class="btn" id="btn-ok">Continuar</button>`;
      $("#btn-ok").onclick = () => { fecharModal(); render(); celebrar(eventos); };
      $("#btn-fechar")?.remove();
    };
  } else {
    const pontos = CONTEUDO.textos[cid] || [];
    abrirModal(`<h2>${ICONE_TIPO[ct.tipo]} ${esc(ct.titulo)}</h2><p class="sub">${esc(ct.resumo)}</p>
      ${ct.tipo === "video" ? `<div class="capa video" style="height:180px;border-radius:12px;display:grid;place-items:center;font-size:56px;margin:14px 0">▶️</div>` : ""}
      <ul class="pontos">${pontos.map((p) => `<li>${esc(p)}</li>`).join("")}</ul>
      <div class="modal-acoes"><button class="btn sec" id="btn-fechar">Fechar</button>
      ${feito ? "" : `<button class="btn" id="btn-concluir">Marcar como concluído (+${ct.xp} XP)</button>`}</div>`);
    if (!feito) $("#btn-concluir").onclick = async () => {
      const r = await concluirConteudo(cid, null);
      if (!r) return;
      fecharModal();
      toast(`📚 +${ct.xp} XP por concluir "${ct.titulo}"`);
      render();
      celebrar(r.eventos);
    };
  }
  $("#btn-fechar") && ($("#btn-fechar").onclick = fecharModal);
}

// ---------- Histórico ----------
function renderHistorico() {
  const meus = db.registro_habito.filter((r) => r.usuario_id === USUARIO_LOGADO)
    .sort((a, b) => b.data_registro.localeCompare(a.data_registro) || b.id - a.id);

  // equivalente à view vw_pegada_mensal
  const meses = {};
  for (const r of meus) {
    const m = r.data_registro.slice(0, 7);
    meses[m] ??= { em: 0, ev: 0 };
    if (r.co2_kg > 0) meses[m].em += r.co2_kg; else meses[m].ev -= r.co2_kg;
  }
  const linhasMes = Object.entries(meses).sort((a, b) => b[0].localeCompare(a[0])).map(([m, v]) => `
    <tr><td>${m.split("-").reverse().join("/")}</td><td class="num laranja">${fmt(v.em, 2)}</td><td class="num verde">${fmt(v.ev, 2)}</td>
    <td class="num"><b>${fmt(v.em - v.ev, 2)}</b></td></tr>`).join("");

  const linhas = meus.map((r) => {
    const h = porId("habito", r.habito_id);
    return `<tr><td>${dataBR(r.data_registro)}</td><td>${porId("categoria", h.categoria_id).icone} ${esc(h.descricao)}</td>
      <td class="num">${fmt(r.quantidade, r.quantidade % 1 ? 1 : 0)} ${esc(h.unidade)}</td>
      <td class="num ${r.co2_kg > 0 ? "laranja" : "verde"}">${r.co2_kg > 0 ? "+" : ""}${fmt(r.co2_kg, 3)}</td><td class="num">+${h.xp_por_registro}</td></tr>`;
  }).join("");

  return `<div class="card"><h2>Pegada mensal <small>kg de CO₂</small></h2>
      <div class="tabela-rolagem"><table><thead><tr><th>Mês</th><th class="num">Emitido</th><th class="num">Evitado</th><th class="num">Saldo</th></tr></thead>
      <tbody>${linhasMes || `<tr><td colspan="4" class="vazio">Sem registros</td></tr>`}</tbody></table></div></div>
    <div class="card mt"><h2>Registros <small>${meus.length} no total</small></h2>
      <div class="tabela-rolagem"><table><thead><tr><th>Data</th><th>Hábito</th><th class="num">Quantidade</th><th class="num">CO₂ (kg)</th><th class="num">XP</th></tr></thead>
      <tbody>${linhas || `<tr><td colspan="5" class="vazio">Sem registros</td></tr>`}</tbody></table></div></div>`;
}

// ---------------------------------------------------------------------
// Eventos
// ---------------------------------------------------------------------
function ligarEventos() {
  document.querySelectorAll("[data-ir]").forEach((b) => (b.onclick = () => irPara(b.dataset.ir)));
  document.querySelectorAll("[data-cat]").forEach((b) => (b.onclick = () => { filtroCategoria = Number(b.dataset.cat); render(); }));
  document.querySelectorAll("[data-habito]").forEach((b) => (b.onclick = () => { habitoSelecionado = Number(b.dataset.habito); render(); $("#qtd")?.focus(); }));
  document.querySelectorAll("[data-participar]").forEach((b) => (b.onclick = () => participar(Number(b.dataset.participar))));
  document.querySelectorAll("[data-conteudo]").forEach((b) => (b.onclick = () => abrirConteudo(Number(b.dataset.conteudo))));
  if ($("#qtd")) {
    $("#qtd").oninput = atualizarPrevia;
    $("#btn-registrar").onclick = enviarRegistro;
    atualizarPrevia();
  }
}

document.querySelectorAll("#menu button").forEach((b) => (b.onclick = () => irPara(b.dataset.pagina)));
$("#modal").addEventListener("click", (e) => { if (e.target.id === "modal") fecharModal(); });
document.addEventListener("keydown", (e) => { if (e.key === "Escape") fecharModal(); });
$("#btn-atualizar").onclick = async () => {
  try {
    await carregar();
    render();
    toast("Dados atualizados do banco.");
  } catch (e) {
    toast("⚠️ " + e.message, "erro");
  }
};

(async function iniciar() {
  $("#conteudo").innerHTML = `<p class="vazio">Carregando dados do banco...</p>`;
  try {
    await carregar();
    irPara(location.hash.slice(1));
  } catch (e) {
    $("#conteudo").innerHTML = `<div class="card"><h2>⚠️ Sem conexão com o banco</h2>
      <p>${esc(e.message)}</p><p class="sub">Inicie a API com <code>npm start</code> dentro da pasta <code>api</code>
      e abra o site em <b>http://localhost:3000</b> (não abra o index.html direto).</p></div>`;
  }
})();
