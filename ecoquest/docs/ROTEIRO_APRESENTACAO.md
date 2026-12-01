# Roteiro da apresentação — EcoQuest

## Antes da aula (5 minutos)

1. **MySQL ligado:** no Windows, aperte `Win + R`, digite `services.msc` e confira se **MySQL80** está *Em execução*. Se não estiver, clique com o botão direito e escolha *Iniciar*.
2. **Atualizar as datas** (terminal do WSL). Isso faz os gráficos e desafios parecerem atuais:
   ```bash
   cd ~/Proj/ecoquest/api && npm run demo
   ```
3. **Ligar o site** (deixe este terminal aberto durante toda a apresentação):
   ```bash
   cd ~/Proj/ecoquest/api && npm start
   ```
   Tem que aparecer `Conectado ao MySQL em ...`.
4. **Conferir que tudo funciona** (em outro terminal):
   ```bash
   cd ~/Proj/ecoquest/api && npm test
   ```
   Tem que terminar com `20 passaram, 0 falharam`.
5. Abrir no navegador: **http://localhost:3000**
6. Abrir o **MySQL Workbench**, conectar na *Local instance MySQL80* (como root) e abrir o arquivo
   `banco/consultas_apresentacao.sql` (*File → Open SQL Script*). O caminho no Windows é
   `\\wsl.localhost\Ubuntu\home\eduardo\Proj\ecoquest\banco\consultas_apresentacao.sql`.

## Ordem sugerida (10–15 minutos)

| # | O que mostrar | Onde |
|---|---|---|
| 1 | O problema e a ideia (capa do PDF) | `docs/EcoQuest_Documentacao.pdf` |
| 2 | O DER: entidades, N:N, tabelas associativas | `der/DER_ecoquest.svg` |
| 3 | O site: Painel → Registrar hábito → Desafios → Conquistas → Ranking | navegador |
| 4 | **Registrar uma refeição vegetariana ao vivo** (fecha o desafio “Prato Verde” e libera uma conquista, com confete) | navegador |
| 5 | Mostrar no banco que o registro chegou e que o trigger calculou o CO₂ | Workbench: consulta 2.1 |
| 6 | Estrutura: tabelas, FKs, CHECKs, triggers | Workbench: parte 1 |
| 7 | Restrições recusando dados inválidos | Workbench: parte 5 (um por vez) |
| 8 | Triggers ao vivo com ROLLBACK | Workbench: parte 6 (um por vez) |
| 9 | Consultas do professor | Workbench ou `npm run sql` |

> **Dica para o passo 4:** o desafio “Prato Verde” está em 4/5. Uma refeição vegetariana registrada **hoje** conclui o desafio (+100 XP) e libera a conquista “Prato Verde” (+60 XP), com animação. **Não registre essa refeição antes da aula**, ou o momento “uau” já terá acontecido. Se registrar no ensaio, use “Recomeçar do zero” abaixo.

## Se o professor quiser fazer consultas

- **No Workbench (recomendado):** ele pode digitar qualquer SQL. Como root, `INSERT/UPDATE/DELETE` funcionam e os triggers disparam de verdade.
  Para ele testar sem estragar os dados, sugira começar com `START TRANSACTION;` e terminar com `ROLLBACK;`.
- **No terminal:** `npm run sql` abre um prompt somente leitura (não deixa alterar nada). Digite `\ajuda` para ver os atalhos (`\t` tabelas, `\d tabela` colunas).
- **Atalho no Workbench:** `Ctrl + Enter` roda só a consulta onde está o cursor; `Ctrl + Shift + Enter` roda tudo.

### Tabelas para ele consultar

`usuario`, `nivel`, `categoria`, `habito`, `registro_habito`, `desafio`, `usuario_desafio`, `conquista`, `usuario_conquista`, `conteudo_educativo`, `usuario_conteudo`
Views: `vw_ranking`, `vw_pegada_mensal`, `vw_pegada_categoria`

## Plano B — se algo der errado

| Problema | Solução |
|---|---|
| `EADDRINUSE ... :3000` ao rodar `npm start` | Outro programa está usando a porta (ex.: outro projeto com `npm run dev`). Feche-o, ou rode `PORT=3001 npm start` e abra http://localhost:3001 |
| `NÃO foi possível conectar ao MySQL` | O serviço MySQL80 está parado: inicie em `services.msc` |
| Site abre “Sem conexão com o banco” | A API não está rodando, ou você abriu o `index.html` direto. Rode `npm start` e use http://localhost:3000 |
| Gráfico de 7 dias vazio / desafios encerrados | Rode `npm run demo` |
| Quero os dados originais de volta | Veja abaixo |

### Recomeçar do zero (dados originais)

No **PowerShell** (pede a senha do root):
```powershell
cd \\wsl.localhost\Ubuntu\home\eduardo\Proj\ecoquest\banco; & "C:\Program Files\MySQL\MySQL Server 8.0\bin\mysql.exe" -u root -p -e "source ecoquest_mysql.sql"
```
Depois, no WSL: `cd ~/Proj/ecoquest/api && npm run demo`.
O usuário `ecoquest_app` continua funcionando (as permissões dele sobrevivem à recriação do banco).
