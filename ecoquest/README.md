# EcoQuest — Educação Ambiental Gamificada

Projeto de Banco de Dados: site gamificado que incentiva hábitos sustentáveis
e calcula a pegada de carbono do usuário.

```
ecoquest/
├── banco/
│   ├── ecoquest_mysql.sql       # tabelas, triggers, procedures, views e dados de exemplo
│   ├── testes.sql               # 10 testes automáticos do banco
│   └── criar_usuario_app.sql    # cria o usuário do MySQL usado pela API (não versionar)
├── der/DER_ecoquest.svg         # diagrama entidade-relacionamento
├── api/                         # Node.js + Express: liga o site ao MySQL
│   ├── server.js
│   ├── package.json
│   └── .env                     # senha do banco (não versionar)
└── site/                        # front-end (HTML, CSS, JS)
```

## Arquitetura

```
Navegador (site/)  --HTTP/JSON-->  API (api/server.js)  --SQL-->  MySQL (ecoquest)
                                                                   └─ triggers e procedures
                                                                      calculam CO2, XP, nível,
                                                                      desafios e conquistas
```

A API só faz `SELECT` e `INSERT`. Todas as regras da gamificação ficam no banco.

## Como rodar

1. **Criar o banco** (PowerShell, na pasta `banco`):
   ```powershell
   & "C:\Program Files\MySQL\MySQL Server 8.0\bin\mysql.exe" -u root -p -e "source ecoquest_mysql.sql"
   ```
2. **Criar o usuário da API** (uma vez só):
   ```powershell
   & "C:\Program Files\MySQL\MySQL Server 8.0\bin\mysql.exe" -u root -p -e "source criar_usuario_app.sql"
   ```
3. **Instalar e iniciar a API** (terminal do WSL/Ubuntu):
   ```bash
   cd ~/Proj/ecoquest/api
   npm install
   npm start
   ```
4. Abrir **http://localhost:3000** no navegador.

## Comandos úteis (pasta `api`)

| Comando | O que faz |
|---|---|
| `npm start` | Inicia a API e o site em http://localhost:3000 |
| `npm run sql` | Terminal SQL somente leitura para consultar o banco (`\ajuda` mostra os atalhos) |
| `npm test` | Teste automático da API com o banco real (20 verificações). A API precisa estar rodando; no final o banco volta ao estado original |

## Rotas da API

| Método | Rota | O que faz |
|---|---|---|
| GET | `/api/saude` | Testa a conexão com o banco |
| GET | `/api/estado` | Devolve as tabelas usadas pelo site |
| POST | `/api/registros` | Registra um hábito (`usuario_id`, `habito_id`, `quantidade`, `data_registro`) |
| POST | `/api/desafios/:id/participantes` | Entra em um desafio (`usuario_id`) |
| POST | `/api/conteudos/:id/conclusoes` | Conclui um conteúdo ou quiz (`usuario_id`, `nota_quiz`) |
