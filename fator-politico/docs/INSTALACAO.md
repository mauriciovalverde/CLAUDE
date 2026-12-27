# Instalação para desenvolver

Precisa de Node.js 22 ou mais novo e PostgreSQL 16.

```bash
cd fator-politico
npm ci
createdb fator
cp .env.example .env          # preencha DATABASE_URL, APP_CHAVE e SITE_URL=http://localhost:3000
npm run migrar                # cria as tabelas
npm run semear                # categorias, autor da redação e fontes
npm run criar-proprietario -- voce@dominio.com.br "Seu Nome"
npm run dev                   # site em http://localhost:3000
npm run worker                # em outro terminal: automações
```

O último comando de acesso mostra uma senha provisória. Entre em `/entrar/`, troque a senha e ligue a verificação em duas etapas: proprietário e administrador só usam o painel com ela.

`APP_CHAVE` cifra credenciais, segredos do 2FA e mensagens de leitores. Gere com `openssl rand -base64 32` e guarde uma cópia fora do servidor.

## Testes

```bash
createdb fator_teste
TESTE_DATABASE_URL=postgres://usuario:senha@localhost:5432/fator_teste npm test
npm run typecheck
npm run build && npm start    # outra janela: npm run conferir
```

Os testes **apagam** o banco indicado e só rodam se o endereço tiver “teste”.

## Acesso perdido

Celular perdido ou senha esquecida: `npm run criar-proprietario -- voce@dominio.com.br --redefinir`. O comando gera nova senha, desliga o 2FA e encerra as sessões.
