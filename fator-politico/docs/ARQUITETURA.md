# Arquitetura

## 1. Visão geral

```mermaid
flowchart LR
  F[Fontes públicas<br>RSS, sitemaps, APIs] --> W[Worker<br>coleta, IA, agenda]
  W <--> P[(PostgreSQL<br>dados, busca e fila)]
  P <--> S[Site e painel<br>Next.js]
  S --> C[Cloudflare CDN] --> L[Leitores]
  R[Redação] --> S
  W -.-> I[IA, Google, Resend, Telegram, Facebook]
  W & S --> M[Imagens<br>disco ou R2]
```

São dois processos com o mesmo código: o **site** (portal, painel e API) e o **worker** (tudo que roda sozinho). Eles conversam só pelo banco. Se o worker cair, o portal segue no ar e o painel avisa; ao voltar, ele retoma as tarefas interrompidas.

Decisões principais:

- **Fila no próprio PostgreSQL**, sem Redis: um serviço a menos para manter, e a tarefa é gravada junto com o dado. Dá conta do volume previsto (centenas de fontes e matérias por dia).
- **A IA não decide sozinha o que é verdade.** Ela aponta o trecho da fonte; o código confere se o trecho existe, se os números batem e se as aspas são literais. O que não confere é descartado ou vai para revisão humana.
- **Texto externo é dado, nunca ordem.** Vai marcado como fonte, sem acesso a ferramentas, credenciais ou ações. Tentativa de dar ordem à IA obriga revisão humana.
- **Provedor de IA trocável** por tarefa. O padrão é o modo assistido, sem custo: uma pessoa leva o pedido a qualquer IA e cola a resposta.

## 2. Tecnologias

| Camada | Escolha |
| --- | --- |
| Site, painel e API | Next.js 16, React 19, TypeScript |
| Banco, busca e fila | PostgreSQL 16 (`pg_trgm`, `unaccent`, busca em português) |
| Automação | Processo Node.js 22 próprio |
| Imagens | `sharp`: AVIF, WebP e JPEG em 16:9, 4:3 e 1:1 |
| IA | Adaptadores para Claude, OpenAI, Gemini, serviço compatível e modo assistido |
| Operação | Docker Compose, Caddy (HTTPS), Cloudflare (CDN e proteção) |

## 3. Banco de dados

O esquema completo está em `db/migracoes/001_inicial.sql`.

| Grupo | Tabelas |
| --- | --- |
| Acesso e segurança | `usuarios`, `sessoes`, `auditoria`, `limites`, `segredos`, `erros_sistema`, `alertas` |
| Radar | `fontes`, `fonte_verificacoes`, `itens`, `pautas` |
| Produção | `execucoes`, `etapas`, `ia_chamadas`, `ia_cache`, `ia_pedidos`, `fila` |
| Conteúdo | `materias`, `materia_versoes`, `materia_fontes`, `afirmacoes`, `correcoes`, `manchetes`, `categorias`, `tags`, `autores`, `entidades`, `materia_tags`, `materia_entidades`, `redirecionamentos`, `capa`, `imagens`, `videos` |
| Público | `visitas`, `vitais`, `metricas_externas`, `relatorios`, `assinantes`, `newsletters`, `mensagens` |
| Comercial, SEO e ajustes | `anuncios`, `anuncio_metricas`, `verificacoes_seo`, `distribuicoes`, `configuracoes` |

`afirmacoes` liga cada fato da matéria ao trecho e ao link de origem. Um gatilho no banco cria o redirecionamento 301 quando o endereço de uma matéria muda.

## 4. Fluxo das automações

```mermaid
flowchart TD
  A[Coletar fonte] --> B[Agrupar mesmo acontecimento] --> C[Pontuar 0 a 100 com motivos]
  C -->|pessoa clica ou produção automática ligada| D[1 Fontes e documentos]
  D --> E[2 Apuração] --> G[3 Conferência por código] --> H[4 Redação] --> J[5 Revisão] --> K[6 Originalidade]
  K --> N[7 SEO] --> O[8 Manchetes] --> Q[9 Imagem] --> T[10 Validação] --> U{11 Decisão}
  U -->|modo automático e nenhum motivo| V[Publica]
  U -->|qualquer outro caso| X[Revisão humana] --> V
  V --> Y[Limpa CDN, textos por canal, distribuição, medição]
```

Cada etapa grava situação, horários, custo e erro, e pode ser refeita. Uma falha retoma do ponto em que parou.

**Vai sempre para uma pessoa:** acusação criminal, corrupção, tema eleitoral controverso, alegação contra pessoa identificável, morte não confirmada, informações conflitantes, risco jurídico, fato sem prova, texto externo com ordens suspeitas, menos de 2 órgãos independentes, menos de 4 fatos comprovados, semelhança acima de 8% com uma fonte, matéria parecida já publicada ou SEO abaixo do mínimo.

O modo (manual, semiautomático ou automático) pode ser definido no geral, por fonte, categoria e assunto. Entre os específicos vale o mais cauteloso.

Rotinas: fontes conforme o intervalo de cada uma; agendamentos a cada 10 segundos; pontuação a cada 10 minutos; relatório diário às 6h; limpeza e auditoria de SEO às 3h; Google a cada 6 horas, se configurado.

## 5. Custos mensais

**Estimativa de ordem de grandeza, não cotação.** Confirme os preços antes de contratar; em dólar, câmbio e impostos são à parte.

| Item | Início | Crescimento |
| --- | --- | --- |
| Servidor | US$ 15 a 30 (2 a 4 vCPU, 4 a 8 GB) | US$ 60 a 150 (dois servidores e banco gerenciado) |
| Cloudflare | gratuito | cerca de US$ 25 |
| Imagens (R2) e cópia do backup | US$ 0 a 5 | US$ 5 a 20 |
| Newsletter (Resend) | faixa gratuita | a partir de US$ 20 |
| Domínio | cerca de R$ 40 por ano | igual |
| **Sem a IA** | **cerca de US$ 15 a 40** | **cerca de US$ 110 a 220** |

IA por matéria, supondo 32 mil tokens de entrada e 20 mil de saída nas seis chamadas do processo:

| Modelo | Por matéria | 10 por dia | 40 por dia |
| --- | --- | --- | --- |
| Modo assistido | US$ 0 | US$ 0 | US$ 0 |
| `claude-haiku-5-5` | US$ 0,01 | US$ 4 | US$ 16 |
| `claude-sonnet-5-6` | US$ 0,26 | US$ 79 | US$ 317 |
| `claude-opus-5-6` | US$ 0,53 | US$ 158 | US$ 634 |

O número real aparece em Painel > Inteligência artificial depois das primeiras matérias. Dá para misturar modelos por tarefa. Sem limite diário e mensal definidos, nenhuma chamada paga é feita; ao atingir o limite, a IA para.

## 6. Pastas

```
db/migracoes/        esquema do banco, em ordem
scripts/             migrar, semear, criar proprietário, backup, restauração, conferência
src/app/(site)/      portal público
src/app/(painel)/    painel e ações do servidor
src/app/api/         medição, formulários, anúncios, saúde e API pública (v1)
src/app/*.xml        sitemaps e RSS
src/lib/             regras do sistema
src/lib/ia/          provedores, instruções, orçamento
src/worker/          automações
testes/              testes automáticos
```

## 7. Integrações

| Integração | Uso | Situação |
| --- | --- | --- |
| RSS, sitemaps, dados abertos da Câmara | Radar | Testada com dados reais |
| Wikimedia Commons | Importar foto com licença | Leitura da licença testada; download recusado neste ambiente por limite da Wikimedia |
| Claude, OpenAI, Gemini, compatível | Produção | Pronta, falta chave e orçamento para testar |
| Search Console e GA4 | Audiência e indexação | Pronta, falta conta de serviço |
| Resend | Newsletter | Pronta, falta chave e domínio verificado |
| Telegram, Facebook, webhook | Distribuição | Pronta, faltam credenciais |
| Cloudflare | CDN e limpeza de cache | Pronta, falta token |
| Cloudflare R2 | Imagens | Pronta, falta credencial |
| AdSense | Anúncios | Pronta, falta conta aprovada |
| Rede Comunica Brasil e perfis Mauricio Valverde | Distribuição futura | Webhook assinado disponível |

Nenhuma integração usa API de indexação do Google para notícias, porque ela só aceita vagas e transmissões ao vivo. A descoberta é por sitemap.

## 8. Etapas

1. **Fluxo completo com uma fonte real** (concluída): coleta, pauta, produção, revisão, publicação e SEO.
2. **Demais módulos** (concluída nesta entrega; detalhes em `PROGRESS.md`).
3. **Implantação**: servidor, domínio, dados da empresa, equipe, credenciais.
4. **Operação assistida**: 2 a 4 semanas em modo semiautomático, medindo custo e qualidade.
5. **Automação gradual**: ligar o modo automático só em categorias de baixo risco, como indicadores econômicos.
6. **Expansão**: notificações no navegador, X, Instagram e WhatsApp por API, Google Ad Manager, assinaturas.
