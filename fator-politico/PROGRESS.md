# Andamento

Situação em 28/12/2026. “Testado” quer dizer que foi executado e conferido, não só escrito.

## Pronto e testado

| Módulo | Como foi testado |
| --- | --- |
| Fluxo completo com fonte real | Notícia da Agência Senado coletada, produzida em 11 etapas no modo assistido, aprovada no painel e publicada em ambiente local, com SEO, sitemaps e dados estruturados conferidos |
| Coleta | Agência Senado, Agência Brasil, Banco Central, IBGE e Câmara com dados reais |
| Agrupamento e nota das pautas | Testes automáticos e dados reais |
| Conferência dos fatos | Recusa trecho, número, aspas e fonte inventados |
| Revisão humana obrigatória | Tema sensível, número inventado e ordem escondida na fonte não publicam no modo automático |
| Publicação automática | Publica só o que cumpre tudo; respeita limites mesmo com publicações simultâneas |
| Parada de emergência, agendamento | No navegador, com o worker rodando |
| Editor, versões, correções, lixeira, 301 | No navegador e em testes automáticos |
| Manchetes e teste na capa | Exibição e clique medidos no navegador |
| Imagens | Envio, 9 recortes por formato, matéria, compartilhamento e sitemap |
| Capa, publicidade, mensagens cifradas, busca | No navegador |
| Acesso | Senha, 2FA, bloqueio sem 2FA, perfil de colunista sem acesso ao que não é seu |
| Painel no celular | 46 telas em 1280 e 390 px, sem erro nem rolagem lateral |
| Orçamento de IA | Sem limite definido não chama; para ao atingir o limite |
| Backup e restauração | Conteúdo restaurado idêntico, com imagens |
| Docker | Banco, migração, dois sites, worker, HTTPS local, backup e restauração |
| Teste pelo navegador (Codespaces) | Ensaiado em contêiner com a imagem oficial e um proxy que imita o do GitHub; ainda não aberto no próprio Codespaces |
| Testes automáticos | 74, todos passando |
| Logo (`marca/`) e aplicação no portal | Versões para fundo claro, escuro e colorido conferidas em quatro formatos, em tamanho mínimo e em recorte redondo. No portal: topo, erro 404, entrada, painel, ícones, imagem de link e e-mail (com e sem imagens), em computador e celular |

## Desempenho medido

Lighthouse 13 no servidor local, sem CDN, com uma matéria publicada e celular simulado (4G lento, processador 4 vezes mais lento):

| Página | Desempenho | LCP | CLS | Acessibilidade, práticas e SEO |
| --- | --- | --- | --- | --- |
| Capa, celular | 90 a 97 em 3 medições | 2,1 s | 0,005 | 100 |
| Matéria, celular | 90 a 93 em 3 medições | 0,8 s | 0,023 | 100 |
| Matéria, computador | 100 | 0,3 s | 0,001 | 100 |

**A meta de 95 no celular ainda não é atingida sempre.** O que falta é o tempo de inicialização do React no processador lento. LCP e CLS cumprem a meta em laboratório; INP e o percentil 75 só podem ser medidos com leitores reais, e o painel já os registra. Capacidade: veja `docs/IMPLANTACAO.md`.

## Pronto, mas não testado por falta de credencial

- Claude, OpenAI, Gemini e serviço compatível
- Search Console e GA4
- Resend (newsletter)
- Telegram, Facebook e webhook
- Limpeza de cache do Cloudflare, armazenamento R2
- AdSense
- Download de foto do Wikimedia Commons: autor e licença são lidos, mas a Wikimedia limitou o endereço deste ambiente

## O que depende de vocês

1. Servidor, domínio apontado e conta no Cloudflare.
2. Razão social, CNPJ, endereço, responsável editorial e encarregado de dados. Sem isso as páginas institucionais ficam incompletas.
3. Equipe e autores reais.
4. Chave e orçamento de IA, se não quiser ficar no modo assistido.
5. Leitura dos termos de uso dos veículos de imprensa antes de ligar cada um.
6. Fotos próprias ou licenciadas.
7. Revisão jurídica das páginas institucionais, da política de privacidade e do uso das fontes.
8. Confirmar os direitos sobre a logo e consultar a marca no INPI.

## Limitações conhecidas

- STF e TSE recusam o robô (erro 403). MPF, Polícia Federal, Diário Oficial e Portal da Transparência ficam como consulta manual.
- A biblioteca `domutils`, usada para ler páginas externas, tem falha conhecida de travamento sem correção para a versão em uso. O sistema recusa antes páginas com aninhamento abusivo. Atualize quando o `cheerio` lançar versão nova.
- Reconhecimento de temas sensíveis usa palavras-chave e a avaliação da IA. Pode exigir revisão sem necessidade e, mais raro, deixar passar. Por isso o padrão é semiautomático.

## Não feito nesta entrega

Notificações no navegador, publicação por API no X, Instagram e WhatsApp, Google Ad Manager, assinaturas e clube, e a integração direta com Rede Comunica Brasil e perfis Mauricio Valverde (há webhook assinado para isso).
