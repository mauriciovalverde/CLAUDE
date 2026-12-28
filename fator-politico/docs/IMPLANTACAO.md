# Implantação

## 1. Servidor

Linux com Docker, 2 vCPU e 4 GB de memória para começar. Libere só as portas 22, 80 e 443.

```bash
git clone <repositório> && cd <repositório>/fator-politico
cp .env.example .env
```

No `.env`:

```
SITE_URL=https://fatorpolitico.com.br
APP_CHAVE=<openssl rand -base64 32>
POSTGRES_PASSWORD=<openssl rand -hex 24>
DOMINIO=fatorpolitico.com.br
```

`DATABASE_URL` e `DIR_MIDIA` são definidos pelo Docker. Com `R2_*` preenchido, as imagens vão para o R2.

```bash
docker compose build
docker compose up -d
docker compose run --rm --no-deps migrar node dist/semear.js
docker compose run --rm --no-deps migrar node dist/criar-proprietario.js voce@dominio.com.br "Seu Nome"
node scripts/fumaca.mjs https://fatorpolitico.com.br --worker
```

O Caddy emite o certificado HTTPS sozinho, desde que o domínio já aponte para o servidor.

## 2. Cloudflare

1. Aponte `fatorpolitico.com.br` e `www` para o servidor, com proxy ligado e SSL em **Full (strict)**.
2. Em Caching > Cache Rules, crie a regra **HTML público**. O Cloudflare não guarda HTML sem ela.
   - Condição: método GET e caminho que não comece com `/admin`, `/entrar`, `/api`, `/busca` nem `/newsletter`.
   - Ação: *Eligible for cache*, com *Edge TTL* em “usar o cabeçalho do servidor”.
3. Para a página mudar na hora após publicar, crie um token com permissão **Cache Purge** e salve em Painel > Configurações > Credenciais, com o ID da zona.
4. Aceite no firewall do servidor só os endereços do Cloudflare nas portas 80 e 443. Sem isso, um visitante que ache o IP pode falsificar o próprio endereço e escapar dos limites.

## 3. Depois de no ar

- Painel > Configurações: dados da empresa, encarregado de dados e contatos. Eles aparecem nas páginas institucionais.
- Search Console: verifique o domínio e envie `/sitemap-index.xml`.
- Google News: cadastre a publicação no Publisher Center. A inclusão depende do Google.
- Monitor externo em `/api/saude/`: responde 503 se o banco ou o worker parar.

## 4. Atualizar

```bash
docker compose exec backup bash /projeto/scripts/backup.sh /projeto/backups
git pull && docker compose build && docker compose up -d
node scripts/fumaca.mjs https://fatorpolitico.com.br --worker
```

As migrações rodam antes de o site subir. Para voltar atrás: `git checkout <versão anterior>`, reconstrua e, se a migração mudou o banco, restaure o backup feito antes.

## 5. Backup

O serviço `backup` grava banco e imagens em `backups/` uma vez por dia e guarda 14 dias (`DIAS_BACKUP`).

**Backup no mesmo servidor não protege contra a perda dele.** Copie a pasta para outro lugar todos os dias, por exemplo com `rclone copy backups r2:fator-backups` no cron, e guarde a `APP_CHAVE` separada: sem ela, credenciais e mensagens de leitores não abrem.

Sem Docker: `scripts/backup.sh` (lê o `.env`).

## 6. Restaurar

```bash
docker compose stop site worker
docker compose run --rm restaurar /projeto/backups/fator-AAAAMMDD-HHMMSS.dump --substituir
docker compose up -d
```

O script confere a integridade do arquivo, troca tudo em uma transação só (se falhar, nada muda) e recusa banco com dados quando falta `--substituir`. Teste a restauração em um banco separado uma vez por mês.

## 7. Capacidade medida

Medição local, sem CDN, com gerador de carga e servidor na mesma máquina de 4 núcleos, um processo do site, mistura de capa, categoria, matéria, RSS e sitemap:

| Conexões simultâneas | Páginas por segundo | Mediana | p95 | Erros |
| --- | --- | --- | --- | --- |
| 1 | 82 | 13 ms | 22 ms | 0 |
| 10 | 107 | 114 ms | 161 ms | 0 |
| 50 | 139 | 438 ms | 609 ms | 0 |
| 200 | 158 | 1,5 s | 2,6 s | 0 |

Com a regra de cache, cada página vai ao servidor cerca de uma vez por minuto por região e o resto sai da CDN. Para mais folga na origem, suba outros processos: `docker compose up -d --scale site=3`.
