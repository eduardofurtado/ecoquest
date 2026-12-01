// =====================================================================
// Conteúdo estático do site (textos, perguntas dos quizzes e dicas).
// Os DADOS (usuários, hábitos, registros, desafios...) vêm do MySQL
// através da API — veja api/server.js.
// =====================================================================

const CONTEUDO = (() => {
  // Perguntas dos quizzes (no banco poderiam virar as tabelas pergunta/alternativa)
  const quizzes = {
    3: [
      { p: "Em qual lixeira da coleta seletiva vai o papel?", ops: ["Vermelha", "Azul", "Verde", "Amarela"], c: 1 },
      { p: "Qual destes itens NÃO é reciclável na coleta comum?", ops: ["Garrafa PET", "Lata de alumínio", "Papel higiênico usado", "Caixa de papelão"], c: 2 },
      { p: "A lixeira amarela é usada para:", ops: ["Metal", "Vidro", "Orgânico", "Plástico"], c: 0 },
      { p: "Antes de descartar uma embalagem reciclável, o ideal é:", ops: ["Amassar e molhar", "Lavar ou enxaguar rapidamente", "Queimar", "Misturar com orgânico"], c: 1 },
      { p: "Pilhas e baterias devem ser descartadas:", ops: ["No lixo comum", "Na lixeira de metal", "Em pontos de coleta específicos", "No vaso sanitário"], c: 2 },
    ],
    5: [
      { p: "O que é pegada hídrica?", ops: ["A água que bebemos por dia", "O volume total de água usado para produzir o que consumimos", "A chuva de uma região", "A água de um rio"], c: 1 },
      { p: "Qual alimento tem a MAIOR pegada hídrica por kg?", ops: ["Tomate", "Arroz", "Carne bovina", "Batata"], c: 2 },
      { p: "Um banho de 15 minutos gasta, em média:", ops: ["10 litros", "45 litros", "135 litros", "500 litros"], c: 2 },
      { p: "Qual atitude mais reduz o desperdício de água em casa?", ops: ["Lavar calçada com mangueira", "Consertar vazamentos", "Deixar a torneira aberta ao escovar", "Banhos longos"], c: 1 },
    ],
  };

  const textos = {
    1: ["Um carro a gasolina emite cerca de 0,19 kg de CO₂ por km rodado.", "Trocar 5 km de carro por bicicleta evita quase 1 kg de CO₂.", "Carona solidária divide as emissões entre os passageiros."],
    2: ["A produção de 1 kg de carne bovina pode emitir mais de 60 kg de CO₂ equivalente.", "O desmatamento para pasto é a maior fonte de emissões do Brasil.", "Uma refeição vegetariana emite, em média, 2 a 3 kg de CO₂ a menos."],
    4: ["Mais de 80% da eletricidade brasileira vem de fontes renováveis.", "Mesmo assim, em períodos de seca, usinas térmicas são acionadas e as emissões sobem.", "Aparelhos em stand-by podem representar até 12% da conta de luz."],
    6: ["Separe restos de frutas, verduras, borra de café e cascas de ovo.", "Alterne camadas de resíduo úmido com material seco (folhas, serragem).", "Revire a cada semana; em 2 a 3 meses o adubo está pronto."],
  };

  const dicas = [
    "Desligar o carregador da tomada quando não estiver usando economiza energia e evita aquecimento.",
    "Leve uma sacola retornável na mochila: são cerca de 700 sacolas plásticas a menos por ano.",
    "Uma torneira pingando desperdiça até 46 litros de água por dia.",
    "Comprar alimentos da estação e de produtores locais reduz as emissões do transporte.",
    "Trocar lâmpadas incandescentes por LED reduz o consumo de iluminação em até 80%.",
    "Óleo de cozinha usado não vai na pia: guarde em uma garrafa PET e leve a um ponto de coleta.",
  ];

  return { quizzes, textos, dicas };
})();
