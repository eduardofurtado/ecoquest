-- =====================================================================
--  EcoQuest — Educação Ambiental Gamificada
--  Script do banco de dados  (MySQL 8.0.16 ou superior)
--
--  Conteúdo:
--    1. Criação do banco e das tabelas (modelo físico)
--    2. Procedures e triggers (regras de gamificação)
--    3. Views (relatórios)
--    4. Carga de dados de exemplo
--    5. Consultas de exemplo
-- =====================================================================

DROP DATABASE IF EXISTS ecoquest;
CREATE DATABASE ecoquest CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE ecoquest;

-- =====================================================================
-- 1. TABELAS
-- =====================================================================

-- Níveis do jogo: o usuário sobe de nível ao acumular XP
CREATE TABLE nivel (
    id          INT          AUTO_INCREMENT PRIMARY KEY,
    nome        VARCHAR(50)  NOT NULL,
    xp_minimo   INT          NOT NULL UNIQUE,
    icone       VARCHAR(10)
) ENGINE = InnoDB;

-- Usuários (jogadores)
CREATE TABLE usuario (
    id              INT           AUTO_INCREMENT PRIMARY KEY,
    nome            VARCHAR(100)  NOT NULL,
    email           VARCHAR(120)  NOT NULL UNIQUE,
    senha_hash      VARCHAR(255)  NOT NULL,
    cidade          VARCHAR(80),
    data_cadastro   DATE          NOT NULL DEFAULT (CURRENT_DATE),
    xp_total        INT           NOT NULL DEFAULT 0,
    nivel_id        INT,
    CONSTRAINT fk_usuario_nivel FOREIGN KEY (nivel_id) REFERENCES nivel (id),
    CONSTRAINT ck_usuario_xp    CHECK (xp_total >= 0)
) ENGINE = InnoDB;

-- Categorias de hábitos e de conteúdos (Transporte, Energia, ...)
CREATE TABLE categoria (
    id      INT          AUTO_INCREMENT PRIMARY KEY,
    nome    VARCHAR(50)  NOT NULL UNIQUE,
    icone   VARCHAR(10)
) ENGINE = InnoDB;

-- Hábitos que podem ser registrados.
-- fator_emissao: kg de CO2 por unidade
--   valor positivo = hábito que EMITE CO2
--   valor negativo = hábito que EVITA CO2 (comparado à alternativa comum)
CREATE TABLE habito (
    id                INT            AUTO_INCREMENT PRIMARY KEY,
    categoria_id      INT            NOT NULL,
    descricao         VARCHAR(150)   NOT NULL,
    unidade           VARCHAR(20)    NOT NULL,
    fator_emissao     DECIMAL(8,4)   NOT NULL,
    xp_por_registro   INT            NOT NULL DEFAULT 5,
    CONSTRAINT fk_habito_categoria FOREIGN KEY (categoria_id) REFERENCES categoria (id),
    CONSTRAINT ck_habito_xp        CHECK (xp_por_registro >= 0)
) ENGINE = InnoDB;

-- Cada vez que o usuário registra um hábito.
-- co2_kg é calculado automaticamente pelo trigger (quantidade * fator_emissao)
CREATE TABLE registro_habito (
    id              INT             AUTO_INCREMENT PRIMARY KEY,
    usuario_id      INT             NOT NULL,
    habito_id       INT             NOT NULL,
    data_registro   DATE            NOT NULL DEFAULT (CURRENT_DATE),
    quantidade      DECIMAL(10,2)   NOT NULL,
    co2_kg          DECIMAL(10,3),
    CONSTRAINT fk_registro_usuario FOREIGN KEY (usuario_id) REFERENCES usuario (id) ON DELETE CASCADE,
    CONSTRAINT fk_registro_habito  FOREIGN KEY (habito_id)  REFERENCES habito (id),
    CONSTRAINT ck_registro_qtd     CHECK (quantidade > 0),
    INDEX idx_registro_usuario_data (usuario_id, data_registro)
) ENGINE = InnoDB;

-- Desafios com prazo (ex.: "pedalar 30 km em 2 semanas")
CREATE TABLE desafio (
    id              INT            AUTO_INCREMENT PRIMARY KEY,
    habito_id       INT            NOT NULL,
    titulo          VARCHAR(100)   NOT NULL,
    descricao       TEXT,
    meta            DECIMAL(10,2)  NOT NULL,
    data_inicio     DATE           NOT NULL,
    data_fim        DATE           NOT NULL,
    xp_recompensa   INT            NOT NULL,
    CONSTRAINT fk_desafio_habito FOREIGN KEY (habito_id) REFERENCES habito (id),
    CONSTRAINT ck_desafio_datas  CHECK (data_fim >= data_inicio),
    CONSTRAINT ck_desafio_meta   CHECK (meta > 0)
) ENGINE = InnoDB;

-- Participação do usuário em desafios (N:N)
CREATE TABLE usuario_desafio (
    usuario_id       INT            NOT NULL,
    desafio_id       INT            NOT NULL,
    progresso        DECIMAL(10,2)  NOT NULL DEFAULT 0,
    status           ENUM('em_andamento', 'concluido', 'falhou') NOT NULL DEFAULT 'em_andamento',
    data_conclusao   DATE,
    PRIMARY KEY (usuario_id, desafio_id),
    CONSTRAINT fk_ud_usuario FOREIGN KEY (usuario_id) REFERENCES usuario (id) ON DELETE CASCADE,
    CONSTRAINT fk_ud_desafio FOREIGN KEY (desafio_id) REFERENCES desafio (id)
) ENGINE = InnoDB;

-- Conquistas (medalhas)
CREATE TABLE conquista (
    id          INT            AUTO_INCREMENT PRIMARY KEY,
    nome        VARCHAR(80)    NOT NULL UNIQUE,
    descricao   VARCHAR(255),
    icone       VARCHAR(10),
    xp_bonus    INT            NOT NULL DEFAULT 0
) ENGINE = InnoDB;

-- Conquistas obtidas pelo usuário (N:N)
CREATE TABLE usuario_conquista (
    usuario_id     INT   NOT NULL,
    conquista_id   INT   NOT NULL,
    data_obtida    DATE  NOT NULL DEFAULT (CURRENT_DATE),
    PRIMARY KEY (usuario_id, conquista_id),
    CONSTRAINT fk_uc_usuario   FOREIGN KEY (usuario_id)   REFERENCES usuario (id) ON DELETE CASCADE,
    CONSTRAINT fk_uc_conquista FOREIGN KEY (conquista_id) REFERENCES conquista (id)
) ENGINE = InnoDB;

-- Conteúdos educativos (artigos, vídeos e quizzes)
CREATE TABLE conteudo_educativo (
    id             INT            AUTO_INCREMENT PRIMARY KEY,
    categoria_id   INT            NOT NULL,
    titulo         VARCHAR(150)   NOT NULL,
    tipo           ENUM('artigo', 'video', 'quiz') NOT NULL,
    resumo         VARCHAR(255),
    xp             INT            NOT NULL DEFAULT 10,
    CONSTRAINT fk_conteudo_categoria FOREIGN KEY (categoria_id) REFERENCES categoria (id)
) ENGINE = InnoDB;

-- Conteúdos concluídos pelo usuário (N:N)
CREATE TABLE usuario_conteudo (
    usuario_id       INT           NOT NULL,
    conteudo_id      INT           NOT NULL,
    data_conclusao   DATE          NOT NULL DEFAULT (CURRENT_DATE),
    nota_quiz        DECIMAL(4,2),
    PRIMARY KEY (usuario_id, conteudo_id),
    CONSTRAINT fk_uco_usuario  FOREIGN KEY (usuario_id)  REFERENCES usuario (id) ON DELETE CASCADE,
    CONSTRAINT fk_uco_conteudo FOREIGN KEY (conteudo_id) REFERENCES conteudo_educativo (id),
    CONSTRAINT ck_uco_nota     CHECK (nota_quiz IS NULL OR nota_quiz BETWEEN 0 AND 10)
) ENGINE = InnoDB;


-- =====================================================================
-- 2. PROCEDURES E TRIGGERS (regras da gamificação)
-- =====================================================================
DELIMITER $$

-- Soma XP ao usuário e recalcula o nível
CREATE PROCEDURE sp_adicionar_xp(IN p_usuario INT, IN p_xp INT)
BEGIN
    DECLARE v_novo_xp INT;

    SELECT xp_total + p_xp INTO v_novo_xp
      FROM usuario WHERE id = p_usuario;

    UPDATE usuario
       SET xp_total = v_novo_xp,
           nivel_id = (SELECT n.id FROM nivel n
                        WHERE n.xp_minimo <= v_novo_xp
                        ORDER BY n.xp_minimo DESC LIMIT 1)
     WHERE id = p_usuario;
END$$

-- Concede uma conquista (se ainda não tiver) e soma o bônus de XP
CREATE PROCEDURE sp_conceder_conquista(IN p_usuario INT, IN p_conquista INT, IN p_data DATE)
BEGIN
    DECLARE v_bonus INT DEFAULT 0;

    IF NOT EXISTS (SELECT 1 FROM usuario_conquista
                    WHERE usuario_id = p_usuario AND conquista_id = p_conquista) THEN
        INSERT INTO usuario_conquista (usuario_id, conquista_id, data_obtida)
        VALUES (p_usuario, p_conquista, p_data);

        SELECT xp_bonus INTO v_bonus FROM conquista WHERE id = p_conquista;
        CALL sp_adicionar_xp(p_usuario, v_bonus);
    END IF;
END$$

-- Verifica todas as regras de conquista para um usuário
CREATE PROCEDURE sp_verificar_conquistas(IN p_usuario INT, IN p_data DATE)
BEGIN
    -- 1. Primeiro Passo: registrou o primeiro hábito
    IF (SELECT COUNT(*) FROM registro_habito WHERE usuario_id = p_usuario) >= 1 THEN
        CALL sp_conceder_conquista(p_usuario, 1, p_data);
    END IF;

    -- 2. Pedalador: 50 km de bicicleta/caminhada (hábito 3)
    IF (SELECT COALESCE(SUM(quantidade), 0) FROM registro_habito
         WHERE usuario_id = p_usuario AND habito_id = 3) >= 50 THEN
        CALL sp_conceder_conquista(p_usuario, 2, p_data);
    END IF;

    -- 3. Constância Verde: registrou hábitos nos 7 dias anteriores a p_data (inclusive)
    IF (SELECT COUNT(DISTINCT data_registro) FROM registro_habito
         WHERE usuario_id = p_usuario
           AND data_registro BETWEEN DATE_SUB(p_data, INTERVAL 6 DAY) AND p_data) = 7 THEN
        CALL sp_conceder_conquista(p_usuario, 3, p_data);
    END IF;

    -- 4. Prato Verde: 5 refeições vegetarianas (hábito 7)
    IF (SELECT COALESCE(SUM(quantidade), 0) FROM registro_habito
         WHERE usuario_id = p_usuario AND habito_id = 7) >= 5 THEN
        CALL sp_conceder_conquista(p_usuario, 4, p_data);
    END IF;

    -- 5. Reciclador: 10 kg reciclados (hábito 8)
    IF (SELECT COALESCE(SUM(quantidade), 0) FROM registro_habito
         WHERE usuario_id = p_usuario AND habito_id = 8) >= 10 THEN
        CALL sp_conceder_conquista(p_usuario, 5, p_data);
    END IF;

    -- 6. Estudioso: 3 conteúdos concluídos
    IF (SELECT COUNT(*) FROM usuario_conteudo WHERE usuario_id = p_usuario) >= 3 THEN
        CALL sp_conceder_conquista(p_usuario, 6, p_data);
    END IF;

    -- 7. Mestre do Quiz: nota 10 em algum quiz
    IF EXISTS (SELECT 1 FROM usuario_conteudo
                WHERE usuario_id = p_usuario AND nota_quiz = 10) THEN
        CALL sp_conceder_conquista(p_usuario, 7, p_data);
    END IF;

    -- 8. Carbono Negativo: algum dia com saldo de CO2 negativo
    IF EXISTS (SELECT data_registro FROM registro_habito
                WHERE usuario_id = p_usuario
                GROUP BY data_registro
               HAVING SUM(co2_kg) < 0) THEN
        CALL sp_conceder_conquista(p_usuario, 8, p_data);
    END IF;
END$$

-- Antes de inserir um registro: calcula a pegada de carbono
CREATE TRIGGER trg_registro_calcula_co2
BEFORE INSERT ON registro_habito
FOR EACH ROW
BEGIN
    DECLARE v_fator DECIMAL(8,4);

    SELECT fator_emissao INTO v_fator FROM habito WHERE id = NEW.habito_id;
    SET NEW.co2_kg = NEW.quantidade * v_fator;
END$$

-- Depois de inserir um registro: XP, progresso dos desafios e conquistas
CREATE TRIGGER trg_registro_gamificacao
AFTER INSERT ON registro_habito
FOR EACH ROW
BEGIN
    DECLARE v_xp INT;

    SELECT xp_por_registro INTO v_xp FROM habito WHERE id = NEW.habito_id;
    CALL sp_adicionar_xp(NEW.usuario_id, v_xp);

    -- avança os desafios ativos do mesmo hábito
    UPDATE usuario_desafio ud
      JOIN desafio d ON d.id = ud.desafio_id
       SET ud.progresso = ud.progresso + NEW.quantidade
     WHERE ud.usuario_id = NEW.usuario_id
       AND ud.status = 'em_andamento'
       AND d.habito_id = NEW.habito_id
       AND NEW.data_registro BETWEEN d.data_inicio AND d.data_fim;

    CALL sp_verificar_conquistas(NEW.usuario_id, NEW.data_registro);
END$$

-- Quando o progresso de um desafio atinge a meta: conclui e dá a recompensa
CREATE TRIGGER trg_desafio_conclusao
BEFORE UPDATE ON usuario_desafio
FOR EACH ROW
BEGIN
    DECLARE v_meta DECIMAL(10,2);
    DECLARE v_xp   INT;

    IF OLD.status = 'em_andamento' THEN
        SELECT meta, xp_recompensa INTO v_meta, v_xp
          FROM desafio WHERE id = NEW.desafio_id;

        IF NEW.progresso >= v_meta THEN
            SET NEW.status = 'concluido';
            SET NEW.data_conclusao = CURRENT_DATE;
            CALL sp_adicionar_xp(NEW.usuario_id, v_xp);
        END IF;
    END IF;
END$$

-- Ao concluir um conteúdo educativo: XP e conquistas
CREATE TRIGGER trg_conteudo_concluido
AFTER INSERT ON usuario_conteudo
FOR EACH ROW
BEGIN
    DECLARE v_xp INT;

    SELECT xp INTO v_xp FROM conteudo_educativo WHERE id = NEW.conteudo_id;
    CALL sp_adicionar_xp(NEW.usuario_id, v_xp);
    CALL sp_verificar_conquistas(NEW.usuario_id, NEW.data_conclusao);
END$$

DELIMITER ;


-- =====================================================================
-- 3. VIEWS
-- =====================================================================

-- Ranking geral por XP
CREATE VIEW vw_ranking AS
SELECT RANK() OVER (ORDER BY u.xp_total DESC) AS posicao,
       u.id,
       u.nome,
       u.cidade,
       n.nome   AS nivel,
       u.xp_total,
       (SELECT COUNT(*) FROM usuario_conquista uc WHERE uc.usuario_id = u.id) AS conquistas
  FROM usuario u
  LEFT JOIN nivel n ON n.id = u.nivel_id;

-- Pegada de carbono mensal por usuário
CREATE VIEW vw_pegada_mensal AS
SELECT u.id                                              AS usuario_id,
       u.nome,
       DATE_FORMAT(r.data_registro, '%Y-%m')             AS mes,
       SUM(CASE WHEN r.co2_kg > 0 THEN r.co2_kg ELSE 0 END)  AS co2_emitido_kg,
       SUM(CASE WHEN r.co2_kg < 0 THEN -r.co2_kg ELSE 0 END) AS co2_evitado_kg,
       SUM(r.co2_kg)                                     AS saldo_kg
  FROM registro_habito r
  JOIN usuario u ON u.id = r.usuario_id
 GROUP BY u.id, u.nome, DATE_FORMAT(r.data_registro, '%Y-%m');

-- Pegada de carbono por categoria
CREATE VIEW vw_pegada_categoria AS
SELECT r.usuario_id,
       c.nome          AS categoria,
       COUNT(*)        AS registros,
       SUM(r.co2_kg)   AS saldo_kg
  FROM registro_habito r
  JOIN habito h    ON h.id = r.habito_id
  JOIN categoria c ON c.id = h.categoria_id
 GROUP BY r.usuario_id, c.nome;


-- =====================================================================
-- 4. DADOS DE EXEMPLO
-- =====================================================================

INSERT INTO nivel (id, nome, xp_minimo, icone) VALUES
 (1, 'Semente',            0,    '🌰'),
 (2, 'Broto',              100,  '🌱'),
 (3, 'Muda',               300,  '🌿'),
 (4, 'Árvore',             600,  '🌳'),
 (5, 'Floresta',           1000, '🌲'),
 (6, 'Guardião da Terra',  1600, '🌎');

INSERT INTO categoria (id, nome, icone) VALUES
 (1, 'Transporte',  '🚲'),
 (2, 'Energia',     '⚡'),
 (3, 'Alimentação', '🥗'),
 (4, 'Resíduos',    '♻️'),
 (5, 'Água',        '💧');

INSERT INTO habito (id, categoria_id, descricao, unidade, fator_emissao, xp_por_registro) VALUES
 (1,  1, 'Viagem de carro (gasolina)',                 'km',       0.1920,  1),
 (2,  1, 'Viagem de ônibus ou metrô',                  'km',       0.0890,  4),
 (3,  1, 'Bicicleta ou caminhada no lugar do carro',   'km',      -0.1920,  8),
 (4,  2, 'Consumo de energia elétrica',                'kWh',      0.0617,  1),
 (5,  5, 'Banho de até 5 minutos',                     'banho',   -0.2500,  6),
 (6,  3, 'Refeição com carne vermelha',                'refeição', 3.3000,  1),
 (7,  3, 'Refeição vegetariana',                       'refeição',-2.4000,  8),
 (8,  4, 'Reciclagem de resíduos',                     'kg',      -0.5000, 10),
 (9,  4, 'Compostagem de resíduos orgânicos',          'kg',      -0.3000, 10),
 (10, 4, 'Uso de garrafa ou copo reutilizável',        'uso',     -0.0800,  3),
 (11, 2, 'Desligar aparelhos em stand-by',             'dia',     -0.0500,  3);

INSERT INTO conquista (id, nome, descricao, icone, xp_bonus) VALUES
 (1, 'Primeiro Passo',    'Registrou o primeiro hábito',              '🌱', 20),
 (2, 'Pedalador',         'Percorreu 50 km de bicicleta ou a pé',     '🚴', 80),
 (3, 'Constância Verde',  'Registrou hábitos 7 dias seguidos',        '🔥', 100),
 (4, 'Prato Verde',       'Fez 5 refeições vegetarianas',             '🥦', 60),
 (5, 'Reciclador',        'Reciclou 10 kg de resíduos',               '♻️', 70),
 (6, 'Estudioso',         'Concluiu 3 conteúdos educativos',          '📚', 50),
 (7, 'Mestre do Quiz',    'Tirou nota 10 em um quiz',                 '🧠', 60),
 (8, 'Carbono Negativo',  'Teve um dia com saldo de CO₂ negativo',    '🌍', 90);

INSERT INTO desafio (id, habito_id, titulo, descricao, meta, data_inicio, data_fim, xp_recompensa) VALUES
 (1, 3,  'Semana sem Carro',     'Percorra 30 km de bicicleta ou a pé.',            30, '2026-11-23', '2026-12-06', 150),
 (2, 7,  'Prato Verde',          'Faça 5 refeições vegetarianas na semana.',          5, '2026-11-23', '2026-11-30', 100),
 (3, 8,  'Recicla Tudo',         'Separe e recicle 10 kg de resíduos.',              10, '2026-11-01', '2026-12-31', 120),
 (4, 5,  'Banho de 5 Minutos',   'Tome 10 banhos de até 5 minutos.',                 10, '2026-11-20', '2026-12-10',  80),
 (5, 10, 'Garrafa Companheira',  'Use sua garrafa reutilizável 15 vezes.',           15, '2026-12-01', '2026-12-15',  60);

INSERT INTO conteudo_educativo (id, categoria_id, titulo, tipo, resumo, xp) VALUES
 (1, 1, 'Quanto CO₂ o seu carro emite?',        'artigo', 'Entenda o fator de emissão por km e como escolher alternativas.', 15),
 (2, 3, 'O impacto da carne no clima',          'video',  'Por que a pecuária é uma das maiores fontes de emissão no Brasil.', 20),
 (3, 4, 'Quiz: Você sabe reciclar?',            'quiz',   'Teste seus conhecimentos sobre coleta seletiva.',                30),
 (4, 2, 'Energia limpa na matriz brasileira',   'artigo', 'Hidrelétrica, eólica e solar: de onde vem a sua energia.',       15),
 (5, 5, 'Quiz: Pegada hídrica',                 'quiz',   'Quanta água existe por trás do que você consome?',              30),
 (6, 4, 'Compostagem doméstica em 5 passos',    'artigo', 'Transforme restos de comida em adubo em casa.',                 15);

-- senha_hash: valores fictícios (na aplicação real use bcrypt/argon2)
INSERT INTO usuario (id, nome, email, senha_hash, cidade, data_cadastro, xp_total) VALUES
 (1, 'Lucas Almeida',       'lucas@email.com',    '$2b$10$hashFicticio000000000000000000000000000000000001', 'São Paulo',      '2026-10-02', 150),
 (2, 'Mariana Costa',       'mariana@email.com',  '$2b$10$hashFicticio000000000000000000000000000000000002', 'Recife',         '2026-08-15', 820),
 (3, 'Pedro Henrique Lima', 'pedro@email.com',    '$2b$10$hashFicticio000000000000000000000000000000000003', 'Curitiba',       '2026-09-10', 560),
 (4, 'Juliana Rocha',       'juliana@email.com',  '$2b$10$hashFicticio000000000000000000000000000000000004', 'Belo Horizonte', '2026-07-01', 1250),
 (5, 'Rafael Souza',        'rafael@email.com',   '$2b$10$hashFicticio000000000000000000000000000000000005', 'Porto Alegre',   '2026-11-18', 90),
 (6, 'Beatriz Nunes',       'beatriz@email.com',  '$2b$10$hashFicticio000000000000000000000000000000000006', 'Salvador',       '2026-09-28', 330);

-- define o nível inicial de acordo com o XP
UPDATE usuario u
   SET nivel_id = (SELECT n.id FROM nivel n
                    WHERE n.xp_minimo <= u.xp_total
                    ORDER BY n.xp_minimo DESC LIMIT 1);

-- participação em desafios (antes dos registros, para o trigger contar o progresso)
INSERT INTO usuario_desafio (usuario_id, desafio_id) VALUES
 (1, 1), (1, 2), (1, 3), (1, 4),
 (2, 1), (2, 3),
 (3, 2), (3, 4),
 (4, 1), (4, 2), (4, 3),
 (6, 3);

-- registros de hábitos (os triggers calculam CO2, XP, desafios e conquistas)
INSERT INTO registro_habito (usuario_id, habito_id, data_registro, quantidade) VALUES
 -- Lucas: uma semana inteira de registros
 (1, 1,  '2026-11-20', 12),
 (1, 6,  '2026-11-21', 1),
 (1, 3,  '2026-11-23', 6),
 (1, 7,  '2026-11-23', 1),
 (1, 4,  '2026-11-23', 8),
 (1, 5,  '2026-11-24', 1),
 (1, 2,  '2026-11-24', 14),
 (1, 8,  '2026-11-24', 2.5),
 (1, 3,  '2026-11-25', 5),
 (1, 7,  '2026-11-25', 2),
 (1, 1,  '2026-11-26', 18),
 (1, 6,  '2026-11-26', 1),
 (1, 5,  '2026-11-26', 1),
 (1, 3,  '2026-11-27', 7.5),
 (1, 10, '2026-11-27', 3),
 (1, 8,  '2026-11-28', 3),
 (1, 7,  '2026-11-28', 1),
 (1, 5,  '2026-11-28', 1),
 (1, 3,  '2026-11-29', 4),
 (1, 4,  '2026-11-29', 7),
 -- outros usuários
 (2, 3,  '2026-11-24', 10),
 (2, 3,  '2026-11-26', 12),
 (2, 8,  '2026-11-27', 4),
 (2, 3,  '2026-11-28', 9),
 (3, 7,  '2026-11-25', 2),
 (3, 6,  '2026-11-26', 1),
 (3, 5,  '2026-11-27', 1),
 (4, 3,  '2026-11-23', 15),
 (4, 7,  '2026-11-24', 3),
 (4, 8,  '2026-11-25', 6),
 (4, 3,  '2026-11-27', 16),
 (4, 7,  '2026-11-28', 2),
 (5, 1,  '2026-11-27', 25),
 (5, 2,  '2026-11-28', 10),
 (6, 9,  '2026-11-26', 3),
 (6, 8,  '2026-11-28', 2);

-- conteúdos concluídos (trigger soma XP e verifica conquistas)
INSERT INTO usuario_conteudo (usuario_id, conteudo_id, data_conclusao, nota_quiz) VALUES
 (1, 1, '2026-11-22', NULL),
 (1, 3, '2026-11-25', 8.00),
 (2, 2, '2026-11-20', NULL),
 (2, 3, '2026-11-21', 10.00),
 (4, 1, '2026-11-10', NULL),
 (4, 4, '2026-11-12', NULL),
 (4, 5, '2026-11-15', 10.00);


-- =====================================================================
-- 5. CONSULTAS DE EXEMPLO
-- =====================================================================

-- 5.1 Ranking geral
SELECT * FROM vw_ranking;

-- 5.2 Pegada de carbono mensal de cada usuário
SELECT * FROM vw_pegada_mensal ORDER BY mes, saldo_kg;

-- 5.3 Categoria que mais emite CO2 (considerando todos os usuários)
SELECT c.nome AS categoria, ROUND(SUM(r.co2_kg), 2) AS total_kg
  FROM registro_habito r
  JOIN habito h    ON h.id = r.habito_id
  JOIN categoria c ON c.id = h.categoria_id
 GROUP BY c.nome
 ORDER BY total_kg DESC;

-- 5.4 Progresso do usuário 1 nos desafios (em %)
SELECT d.titulo, ud.progresso, d.meta,
       ROUND(LEAST(ud.progresso / d.meta, 1) * 100) AS percentual,
       ud.status
  FROM usuario_desafio ud
  JOIN desafio d ON d.id = ud.desafio_id
 WHERE ud.usuario_id = 1;

-- 5.5 Conquistas do usuário 1
SELECT c.icone, c.nome, uc.data_obtida
  FROM usuario_conquista uc
  JOIN conquista c ON c.id = uc.conquista_id
 WHERE uc.usuario_id = 1
 ORDER BY uc.data_obtida;

-- 5.6 Usuários que ainda não têm nenhuma conquista
SELECT u.nome
  FROM usuario u
 WHERE NOT EXISTS (SELECT 1 FROM usuario_conquista uc WHERE uc.usuario_id = u.id);

-- 5.7 Hábito sustentável mais praticado (fator negativo)
SELECT h.descricao, COUNT(*) AS vezes, SUM(r.quantidade) AS total, h.unidade
  FROM registro_habito r
  JOIN habito h ON h.id = r.habito_id
 WHERE h.fator_emissao < 0
 GROUP BY h.id, h.descricao, h.unidade
 ORDER BY vezes DESC
 LIMIT 1;

-- 5.8 Quantos XP faltam para o próximo nível (usuário 1)
SELECT u.nome, u.xp_total, n.nome AS nivel_atual,
       (SELECT MIN(n2.xp_minimo) FROM nivel n2 WHERE n2.xp_minimo > u.xp_total) - u.xp_total AS xp_para_proximo
  FROM usuario u
  JOIN nivel n ON n.id = u.nivel_id
 WHERE u.id = 1;
