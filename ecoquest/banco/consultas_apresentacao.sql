-- =====================================================================
--  EcoQuest — Consultas para a apresentação
--
--  Como usar no MySQL Workbench:
--    File > Open SQL Script... > escolha este arquivo.
--    Coloque o cursor em UMA consulta e aperte Ctrl+Enter para rodar só ela.
--    (Ctrl+Shift+Enter roda o arquivo inteiro; NÃO faça isso na parte 5,
--     porque os erros de propósito interrompem a execução.)
-- =====================================================================
USE ecoquest;


-- =====================================================================
-- PARTE 1 — ESTRUTURA DO BANCO
-- =====================================================================

-- 1.1 Tabelas e views
SHOW FULL TABLES;

-- 1.2 Colunas, tipos e chaves de uma tabela
DESCRIBE registro_habito;

-- 1.3 Código completo de criação de uma tabela (constraints, FKs, índices)
SHOW CREATE TABLE registro_habito;

-- 1.4 Todas as chaves estrangeiras (os relacionamentos do DER)
SELECT TABLE_NAME AS tabela, COLUMN_NAME AS coluna,
       REFERENCED_TABLE_NAME AS referencia, REFERENCED_COLUMN_NAME AS coluna_ref
  FROM information_schema.KEY_COLUMN_USAGE
 WHERE TABLE_SCHEMA = 'ecoquest' AND REFERENCED_TABLE_NAME IS NOT NULL
 ORDER BY tabela;

-- 1.5 Restrições CHECK
SELECT tc.TABLE_NAME AS tabela, cc.CONSTRAINT_NAME AS restricao, cc.CHECK_CLAUSE AS regra
  FROM information_schema.CHECK_CONSTRAINTS cc
  JOIN information_schema.TABLE_CONSTRAINTS tc
    ON tc.CONSTRAINT_NAME = cc.CONSTRAINT_NAME AND tc.CONSTRAINT_SCHEMA = cc.CONSTRAINT_SCHEMA
 WHERE cc.CONSTRAINT_SCHEMA = 'ecoquest';

-- 1.6 Triggers
SHOW TRIGGERS FROM ecoquest;

-- 1.7 Código de um trigger
SHOW CREATE TRIGGER trg_registro_gamificacao;

-- 1.8 Procedures e o código de uma delas
SHOW PROCEDURE STATUS WHERE Db = 'ecoquest';
SHOW CREATE PROCEDURE sp_verificar_conquistas;

-- 1.9 Quantidade de linhas em cada tabela
SELECT 'usuario' AS tabela, COUNT(*) AS linhas FROM usuario
UNION ALL SELECT 'habito', COUNT(*) FROM habito
UNION ALL SELECT 'registro_habito', COUNT(*) FROM registro_habito
UNION ALL SELECT 'desafio', COUNT(*) FROM desafio
UNION ALL SELECT 'usuario_desafio', COUNT(*) FROM usuario_desafio
UNION ALL SELECT 'conquista', COUNT(*) FROM conquista
UNION ALL SELECT 'usuario_conquista', COUNT(*) FROM usuario_conquista
UNION ALL SELECT 'conteudo_educativo', COUNT(*) FROM conteudo_educativo
UNION ALL SELECT 'usuario_conteudo', COUNT(*) FROM usuario_conteudo;


-- =====================================================================
-- PARTE 2 — CONSULTAS COM JOIN
-- =====================================================================

-- 2.1 Registros do usuário 1 com hábito e categoria (JOIN de 3 tabelas)
SELECT r.data_registro, c.nome AS categoria, h.descricao AS habito,
       r.quantidade, h.unidade, r.co2_kg
  FROM registro_habito r
  JOIN habito h    ON h.id = r.habito_id
  JOIN categoria c ON c.id = h.categoria_id
 WHERE r.usuario_id = 1
 ORDER BY r.data_registro DESC;

-- 2.2 Quem participa de qual desafio, com % de progresso (N:N)
SELECT u.nome, d.titulo, ud.progresso, d.meta,
       ROUND(LEAST(ud.progresso / d.meta, 1) * 100) AS percentual,
       ud.status
  FROM usuario_desafio ud
  JOIN usuario u ON u.id = ud.usuario_id
  JOIN desafio d ON d.id = ud.desafio_id
 ORDER BY u.nome, d.titulo;

-- 2.3 Conquistas de cada usuário (N:N)
SELECT u.nome, c.icone, c.nome AS conquista, uc.data_obtida
  FROM usuario_conquista uc
  JOIN usuario u   ON u.id = uc.usuario_id
  JOIN conquista c ON c.id = uc.conquista_id
 ORDER BY u.nome, uc.data_obtida;

-- 2.4 Todos os usuários e quantos desafios cada um concluiu (LEFT JOIN: inclui quem tem 0)
SELECT u.nome, COUNT(ud.desafio_id) AS desafios_concluidos
  FROM usuario u
  LEFT JOIN usuario_desafio ud ON ud.usuario_id = u.id AND ud.status = 'concluido'
 GROUP BY u.id, u.nome
 ORDER BY desafios_concluidos DESC;


-- =====================================================================
-- PARTE 3 — AGREGAÇÃO, SUBCONSULTAS E FUNÇÕES DE JANELA
-- =====================================================================

-- 3.1 Pegada de carbono: emitido, evitado e saldo por usuário
SELECT u.nome,
       ROUND(SUM(CASE WHEN r.co2_kg > 0 THEN r.co2_kg ELSE 0 END), 2)  AS emitido_kg,
       ROUND(SUM(CASE WHEN r.co2_kg < 0 THEN -r.co2_kg ELSE 0 END), 2) AS evitado_kg,
       ROUND(SUM(r.co2_kg), 2)                                         AS saldo_kg
  FROM registro_habito r
  JOIN usuario u ON u.id = r.usuario_id
 GROUP BY u.id, u.nome
 ORDER BY saldo_kg;

-- 3.2 Categoria que mais emite / mais evita CO2
SELECT c.nome AS categoria, COUNT(*) AS registros, ROUND(SUM(r.co2_kg), 2) AS saldo_kg
  FROM registro_habito r
  JOIN habito h    ON h.id = r.habito_id
  JOIN categoria c ON c.id = h.categoria_id
 GROUP BY c.nome
 ORDER BY saldo_kg DESC;

-- 3.3 Hábitos mais registrados (HAVING filtra depois do agrupamento)
SELECT h.descricao, COUNT(*) AS vezes, SUM(r.quantidade) AS total, h.unidade
  FROM registro_habito r
  JOIN habito h ON h.id = r.habito_id
 GROUP BY h.id, h.descricao, h.unidade
HAVING COUNT(*) >= 2
 ORDER BY vezes DESC;

-- 3.4 Usuários sem nenhuma conquista (NOT EXISTS)
SELECT u.nome
  FROM usuario u
 WHERE NOT EXISTS (SELECT 1 FROM usuario_conquista uc WHERE uc.usuario_id = u.id);

-- 3.5 Usuários com XP acima da média (subconsulta)
SELECT nome, xp_total
  FROM usuario
 WHERE xp_total > (SELECT AVG(xp_total) FROM usuario)
 ORDER BY xp_total DESC;

-- 3.6 Quanto falta para o próximo nível (subconsulta correlacionada)
SELECT u.nome, u.xp_total, n.nome AS nivel_atual,
       (SELECT MIN(n2.xp_minimo) FROM nivel n2 WHERE n2.xp_minimo > u.xp_total) - u.xp_total AS xp_para_proximo
  FROM usuario u
  JOIN nivel n ON n.id = u.nivel_id
 ORDER BY u.xp_total DESC;

-- 3.7 Ranking com função de janela (RANK dá a mesma posição em caso de empate)
SELECT RANK() OVER (ORDER BY xp_total DESC) AS posicao_geral,
       nome, cidade, xp_total
  FROM usuario;

-- 3.8 Saldo de CO2 acumulado dia a dia do usuário 1 (SUM OVER = soma acumulada)
SELECT data_registro,
       ROUND(SUM(co2_kg), 2) AS saldo_do_dia,
       ROUND(SUM(SUM(co2_kg)) OVER (ORDER BY data_registro), 2) AS saldo_acumulado
  FROM registro_habito
 WHERE usuario_id = 1
 GROUP BY data_registro
 ORDER BY data_registro;


-- =====================================================================
-- PARTE 4 — VIEWS
-- =====================================================================
SELECT * FROM vw_ranking;
SELECT * FROM vw_pegada_mensal ORDER BY usuario_id, mes;
SELECT * FROM vw_pegada_categoria WHERE usuario_id = 1;


-- =====================================================================
-- PARTE 5 — RESTRIÇÕES EM AÇÃO (cada comando abaixo DEVE dar erro)
-- Rode um por vez com Ctrl+Enter e mostre a mensagem de erro.
-- =====================================================================

-- 5.1 CHECK: quantidade precisa ser > 0          -> Error 3819
INSERT INTO registro_habito (usuario_id, habito_id, quantidade) VALUES (1, 1, 0);

-- 5.2 FOREIGN KEY: hábito 999 não existe          -> Error 1452 (1216 sem acesso de root)
INSERT INTO registro_habito (usuario_id, habito_id, quantidade) VALUES (1, 999, 5);

-- 5.3 UNIQUE: e-mail repetido                      -> Error 1062
INSERT INTO usuario (nome, email, senha_hash) VALUES ('Teste', 'lucas@email.com', 'x');

-- 5.4 PRIMARY KEY composta: mesma conquista 2x     -> Error 1062
INSERT INTO usuario_conquista (usuario_id, conquista_id) VALUES (1, 1);

-- 5.5 CHECK: data final antes da inicial           -> Error 3819
INSERT INTO desafio (habito_id, titulo, meta, data_inicio, data_fim, xp_recompensa)
VALUES (1, 'Errado', 10, '2026-12-10', '2026-12-01', 50);

-- 5.6 ENUM: status que não existe                  -> Error 1265
UPDATE usuario_desafio SET status = 'pausado' WHERE usuario_id = 1 AND desafio_id = 1;

-- 5.7 RESTRICT: não dá para apagar hábito que já tem registros -> Error 1451 (1217 sem acesso de root)
DELETE FROM habito WHERE id = 3;


-- =====================================================================
-- PARTE 6 — TRIGGERS AO VIVO
-- Tudo roda dentro de uma transação e no final é desfeito (ROLLBACK),
-- então dá para repetir a demonstração quantas vezes quiser.
-- Rode um comando por vez com Ctrl+Enter, na ordem.
-- =====================================================================

START TRANSACTION;

-- 6.1 Antes: Rafael (id 5)
SELECT u.nome, u.xp_total, n.nome AS nivel FROM usuario u JOIN nivel n ON n.id = u.nivel_id WHERE u.id = 5;
SELECT c.nome FROM usuario_conquista uc JOIN conquista c ON c.id = uc.conquista_id WHERE uc.usuario_id = 5;

-- 6.2 Rafael registra 10 km de bicicleta HOJE (o INSERT não informa o CO2 nem mexe no XP)
INSERT INTO registro_habito (usuario_id, habito_id, quantidade) VALUES (5, 3, 10);

-- 6.3 O trigger BEFORE INSERT calculou o CO2: 10 x (-0,192) = -1,92 kg
SELECT * FROM registro_habito ORDER BY id DESC LIMIT 1;

-- 6.4 O trigger AFTER INSERT deu XP (+8) e a conquista "Carbono Negativo" (+90)
SELECT u.nome, u.xp_total, n.nome AS nivel FROM usuario u JOIN nivel n ON n.id = u.nivel_id WHERE u.id = 5;
SELECT c.nome, uc.data_obtida FROM usuario_conquista uc JOIN conquista c ON c.id = uc.conquista_id WHERE uc.usuario_id = 5;

-- 6.5 Desfaz tudo (registro, XP e conquista voltam ao que eram)
ROLLBACK;

-- 6.6 Conferir que voltou
SELECT u.nome, u.xp_total FROM usuario u WHERE u.id = 5;


-- =====================================================================
-- PARTE 7 — DESEMPENHO: o índice idx_registro_usuario_data
-- =====================================================================

-- 7.1 Plano normal: o índice aparece em "possible_keys", mas "key" fica NULL
--     e "type" = ALL (leitura da tabela inteira). Isso é CORRETO: a tabela tem
--     poucas dezenas de linhas e mais da metade é do usuário 1, então ler tudo
--     é mais barato do que passar pelo índice. O otimizador decide pelo custo.
EXPLAIN SELECT * FROM registro_habito
 WHERE usuario_id = 1 AND data_registro >= CURRENT_DATE - INTERVAL 7 DAY;

-- 7.2 Forçando o índice: "key" = idx_registro_usuario_data e "type" = range.
--     Com milhares de registros (sistema real), o otimizador escolheria este
--     plano sozinho.
EXPLAIN SELECT * FROM registro_habito FORCE INDEX (idx_registro_usuario_data)
 WHERE usuario_id = 1 AND data_registro >= CURRENT_DATE - INTERVAL 7 DAY;

-- 7.3 Por que o otimizador preferiu ler tudo: proporção de linhas do usuário 1
SELECT COUNT(*) AS linhas_na_tabela, SUM(usuario_id = 1) AS linhas_do_usuario_1
  FROM registro_habito;
