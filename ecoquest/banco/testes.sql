-- =====================================================================
-- Testes do banco EcoQuest
-- Roda o script principal e depois confere triggers, procedures e views.
-- Os testes que alteram dados ficam dentro de transações com ROLLBACK,
-- então o banco termina igual aos dados de exemplo.
-- =====================================================================

SOURCE ecoquest_mysql.sql

USE ecoquest;
SELECT '=================== INICIO DOS TESTES ===================' AS secao;

-- T1: quantidade de linhas carregadas
SELECT 'T1 contagem' AS teste,
  (SELECT COUNT(*) FROM nivel) AS niveis, (SELECT COUNT(*) FROM habito) AS habitos,
  (SELECT COUNT(*) FROM usuario) AS usuarios, (SELECT COUNT(*) FROM registro_habito) AS registros,
  (SELECT COUNT(*) FROM usuario_conquista) AS conquistas_obtidas,
  IF((SELECT COUNT(*) FROM registro_habito) = 36, 'OK', 'FALHOU') AS resultado;

-- T2: trigger calculou o CO2 de todos os registros corretamente
SELECT 'T2 co2 calculado' AS teste,
  IF(COUNT(*) = 0, 'OK', 'FALHOU') AS resultado
FROM registro_habito r JOIN habito h ON h.id = r.habito_id
WHERE r.co2_kg IS NULL OR ABS(r.co2_kg - r.quantidade * h.fator_emissao) > 0.001;

-- T3: progresso dos desafios do usuário 1 (esperado: 22.5 / 4 / 5.5 / 3)
SELECT 'T3 progresso desafios' AS teste,
  (SELECT progresso FROM usuario_desafio WHERE usuario_id = 1 AND desafio_id = 1) AS d1,
  (SELECT progresso FROM usuario_desafio WHERE usuario_id = 1 AND desafio_id = 2) AS d2,
  (SELECT progresso FROM usuario_desafio WHERE usuario_id = 1 AND desafio_id = 3) AS d3,
  (SELECT progresso FROM usuario_desafio WHERE usuario_id = 1 AND desafio_id = 4) AS d4,
  IF((SELECT progresso FROM usuario_desafio WHERE usuario_id = 1 AND desafio_id = 1) = 22.5
     AND (SELECT progresso FROM usuario_desafio WHERE usuario_id = 1 AND desafio_id = 2) = 4
     AND (SELECT progresso FROM usuario_desafio WHERE usuario_id = 1 AND desafio_id = 3) = 5.5
     AND (SELECT progresso FROM usuario_desafio WHERE usuario_id = 1 AND desafio_id = 4) = 3, 'OK', 'FALHOU') AS resultado;

-- T4: usuária 4 bateu as metas dos desafios 1 (31 km) e 2 (5 refeições) -> concluidos
SELECT 'T4 desafio concluido' AS teste,
  IF((SELECT COUNT(*) FROM usuario_desafio
       WHERE usuario_id = 4 AND desafio_id IN (1, 2) AND status = 'concluido' AND data_conclusao IS NOT NULL) = 2,
     'OK', 'FALHOU') AS resultado;

-- T5: conquistas do usuário 1 (esperado: 1 Primeiro Passo, 3 Constância Verde, 8 Carbono Negativo)
SELECT 'T5 conquistas usuario 1' AS teste,
  (SELECT GROUP_CONCAT(conquista_id ORDER BY conquista_id) FROM usuario_conquista WHERE usuario_id = 1) AS ids,
  IF((SELECT GROUP_CONCAT(conquista_id ORDER BY conquista_id) FROM usuario_conquista WHERE usuario_id = 1) = '1,3,8',
     'OK', 'FALHOU') AS resultado;

-- T6: nível sempre coerente com o XP
SELECT 'T6 nivel x xp' AS teste,
  IF(COUNT(*) = 0, 'OK', 'FALHOU') AS resultado
FROM usuario u
WHERE u.nivel_id <> (SELECT n.id FROM nivel n WHERE n.xp_minimo <= u.xp_total ORDER BY n.xp_minimo DESC LIMIT 1);

-- T7: novo registro conclui desafio + conquista
--     refeição vegetariana: +8 XP, conclui "Prato Verde" (+100), conquista Prato Verde (+60) = +168
START TRANSACTION;
SET @xp_antes = (SELECT xp_total FROM usuario WHERE id = 1);
INSERT INTO registro_habito (usuario_id, habito_id, data_registro, quantidade) VALUES (1, 7, '2026-11-29', 1);
SELECT 'T7 registro dispara regras' AS teste,
  (SELECT xp_total FROM usuario WHERE id = 1) - @xp_antes AS xp_ganho,
  (SELECT status FROM usuario_desafio WHERE usuario_id = 1 AND desafio_id = 2) AS status_desafio,
  IF((SELECT xp_total FROM usuario WHERE id = 1) - @xp_antes = 168
     AND (SELECT status FROM usuario_desafio WHERE usuario_id = 1 AND desafio_id = 2) = 'concluido'
     AND EXISTS (SELECT 1 FROM usuario_conquista WHERE usuario_id = 1 AND conquista_id = 4), 'OK', 'FALHOU') AS resultado;
ROLLBACK;

-- T8: quiz nota 10 -> +30 XP, Mestre do Quiz (+60) e Estudioso, 3º conteúdo (+50) = +140
START TRANSACTION;
SET @xp_antes = (SELECT xp_total FROM usuario WHERE id = 1);
INSERT INTO usuario_conteudo (usuario_id, conteudo_id, data_conclusao, nota_quiz) VALUES (1, 5, '2026-11-29', 10);
SELECT 'T8 quiz dispara conquistas' AS teste,
  (SELECT xp_total FROM usuario WHERE id = 1) - @xp_antes AS xp_ganho,
  IF((SELECT xp_total FROM usuario WHERE id = 1) - @xp_antes = 140, 'OK', 'FALHOU') AS resultado;
ROLLBACK;

-- T9: restrições CHECK/UNIQUE/FK recusam dados inválidos
DROP PROCEDURE IF EXISTS sp_teste_erro;
DELIMITER $$
CREATE PROCEDURE sp_teste_erro(IN p_sql TEXT, OUT p_ok VARCHAR(10))
BEGIN
    DECLARE CONTINUE HANDLER FOR SQLEXCEPTION SET p_ok = 'OK';
    SET p_ok = 'FALHOU';
    SET @s = p_sql;
    PREPARE st FROM @s;
    EXECUTE st;
    DEALLOCATE PREPARE st;
END$$
DELIMITER ;
START TRANSACTION;
CALL sp_teste_erro('INSERT INTO registro_habito (usuario_id, habito_id, quantidade) VALUES (1, 1, 0)', @a);
CALL sp_teste_erro('INSERT INTO usuario (nome, email, senha_hash) VALUES (''X'', ''lucas@email.com'', ''h'')', @b);
CALL sp_teste_erro('INSERT INTO registro_habito (usuario_id, habito_id, quantidade) VALUES (1, 999, 1)', @c);
CALL sp_teste_erro('INSERT INTO desafio (habito_id, titulo, meta, data_inicio, data_fim, xp_recompensa) VALUES (1, ''X'', 1, ''2026-12-10'', ''2026-12-01'', 1)', @d);
CALL sp_teste_erro('INSERT INTO usuario_conteudo (usuario_id, conteudo_id, nota_quiz) VALUES (1, 6, 11)', @e);
SELECT 'T9 restricoes' AS teste, @a AS qtd_zero, @b AS email_repetido, @c AS fk_invalida, @d AS datas_invertidas, @e AS nota_11,
  IF(@a = 'OK' AND @b = 'OK' AND @c = 'OK' AND @d = 'OK' AND @e = 'OK', 'OK', 'FALHOU') AS resultado;
ROLLBACK;
DROP PROCEDURE sp_teste_erro;

-- T10: views funcionando
SELECT 'T10 views' AS teste,
  (SELECT COUNT(*) FROM vw_ranking) AS ranking,
  (SELECT COUNT(*) FROM vw_pegada_mensal) AS pegada_mensal,
  (SELECT COUNT(*) FROM vw_pegada_categoria) AS pegada_categoria,
  IF((SELECT COUNT(*) FROM vw_ranking) = 6, 'OK', 'FALHOU') AS resultado;

SELECT '=================== DADOS PARA CONFERIR ===================' AS secao;
SELECT * FROM vw_ranking;
SELECT * FROM vw_pegada_mensal ORDER BY usuario_id;
SELECT usuario_id, desafio_id, progresso, status, data_conclusao FROM usuario_desafio ORDER BY usuario_id, desafio_id;
SELECT '=================== FIM DOS TESTES ===================' AS secao;
