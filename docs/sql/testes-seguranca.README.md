# Testes de segurança do agendamento

O teste roda num bloco `do $$ ... $$` que cria usuários fictícios (2 famílias, 2 psicólogos, 1 equipe),
executa as tentativas de acesso indevido trocando o papel (`role`) e o JWT simulado, e termina com
`raise exception 'RESULTADO ...'` — isso **desfaz tudo** e devolve o relatório na mensagem de erro.

Cenários: psicólogo lendo dados de outro psicólogo; psicólogo lendo e-mail/telefone/CPF/endereço pela API;
psicólogo chamando funções de administração; família lendo dados de outra família; equipe e visitante sem login
lendo prontuário; dois pedidos para o mesmo horário.

## Resultado — 17/11/2026 (31 de 31 OK)
Agenda por data; pedido pendente; mesmo horário bloqueado para outra família; psicólogo sem acesso a
familias/perfis/cpfs/pacientes/logs e à tabela de consultas; agenda do psicólogo só com código + primeiro nome;
prontuário só do responsável e sem exclusão; outro psicólogo não lê, não escreve, não se passa pelo colega,
não mexe na agenda nem cancela/reagenda/recusa consulta alheia; família e equipe sem acesso a prontuário;
visitante sem login barrado; tentativas negadas registradas no log; fila WhatsApp/e-mail com lembretes 24 h e 2 h.

## Ouvidoria — 18/11/2026 (24 de 24 OK no banco + teste de tela)
Banco (cidadão A, cidadão B, atendente): protocolo OUV-AAAA-NNNNNN; toque duplo/reenvio devolve o mesmo protocolo;
registro sem GPS; anexo que não chegou ao servidor é recusado; B não lê protocolo, anexos, arquivos nem linha do tempo de A,
não grava na pasta de A, não abre a fila nem altera o protocolo; atendente busca, vê a foto, analisa, encaminha (com nota
interna) e responde; cidadão vê setor e resposta e não vê notas internas; complementação com PDF volta para "em análise";
visitante sem login barrado; ações do atendente no log.
Tela (Playwright, celular): foto pela câmera com Usar/Refazer/Excluir, falha de envio com relato preservado e "Tentar de
novo", PDF anexado, GPS com coordenadas e precisão, GPS negado com envio normal, duplo toque em Enviar = 1 chamada,
protocolo, perfil com selo de novidade, protocolo de outra pessoa = "não encontrado", painel da equipe.

## Classificados Solidários — 20/11/2026 (30 de 30 OK no banco + teste de tela)
Banco (anunciante A, interessada B, terceira C, denunciantes D/E, equipe S): anúncio novo entra sempre "em análise"
(dono não se autoaprova, não se destaca nem se marca verificado); coordenada gravada só com 2 casas (~1 km); ninguém
anuncia em nome de outro; validade máxima 180 dias; B não vê anúncio pendente nem código de cupom; B não modera;
cupom mostra o código e conta 1 uso por pessoa (repetir não gasta), limite atingido bloqueia C; B não edita nem apaga
anúncio de A; C não lê nem escreve na conversa A↔B; A vê só o primeiro nome de B e recebe aviso de mensagem;
editar anúncio publicado volta para análise; 3 denúncias suspendem o anúncio, que some da vitrine e o dono não
consegue tirar da suspensão; visitante sem login barrado; moderação registrada no log e tentativas negadas registradas.
Tela (Playwright, celular e computador): vitrine com busca, categorias, cidade, distância por GPS, preço e filtros;
detalhe com conversa pelo app, WhatsApp e denúncia; cupom revelado; publicação em 4 etapas com fotos, validação,
autorização do WhatsApp e prévia; meus anúncios com motivo da recusa; conversa; painel de moderação.

## Rede de Famílias — 20/11/2026 (36 de 36 OK no banco + teste de tela)
Ninguém cria perfil em nome de outro; coordenada só com ~1 km; quem não participa não busca nem é encontrado; perfis alheios
não podem ser lidos pela tabela; busca por raio devolve só distância arredondada (nunca coordenadas); bairro oculto não vaza;
filtros por idade dos filhos/interesse/apoio; mensagem só entre conectados; terceiro não vê nem aceita conexão alheia;
aviso de pedido de conexão; bloqueio esconde as duas pessoas, impede mensagens e novo pedido; família não cria núcleo;
grupo sugerido fica oculto até a equipe aprovar; equipe cria núcleo e define moderadora; quem não é do grupo não lê nem
publica; tabela de publicações fechada; relato anônimo aparece como "Participante anônimo" até para moderadores
(só a equipe vê o autor); família não oculta publicação alheia; 3 denúncias ocultam; família não vê denúncias nem
denuncia mensagem que não recebeu; equipe restaura; perfil pausado some; família não define moderador; visitante barrado.

## Minhas Solicitações, Ouvidoria oficial, Número Anjo e Impacto — 20/11/2026 (24 de 24 OK)
Solicitação sempre da própria conta; histórico automático (criação, situação, protocolo); lembrete de prazo uma vez;
outra família e a equipe NÃO leem solicitações; categoria da manifestação definida só pelo dono e uma vez; família não
registra encaminhamento oficial; encaminhamento oficial sem protocolo do órgão nem comprovante é recusado; resposta do órgão
na linha do tempo; Número Anjo: não aciona sem contato confirmado, a família não se autoconfirma, confirmação só pelo link
do convite (visitante não lê contatos), recusa apaga o contato, toque duplo não duplica alerta, envio fica "aguardando
integração" e vira "aberto pelo usuário" (nunca "entregue"), outra família não vê nem cancela o alerta; painel de impacto
só para a equipe.

## Assistente de voz (Alexa, Siri, microfone do app) — 21/11/2026 (18 de 18 OK)
Família sem cadastro aprovado não liga assistente; token e código guardados só como hash; frase "Márcio tomou risperidona agora"
vira medicação com o remédio cadastrado; "Ana teve uma crise forte há 20 minutos" vira crise intensidade 4 no horário certo;
sem nome com dois filhos, nada é gravado e a Alexa pergunta de qual criança; token falso e chave de skill errada recusados;
Alexa não pareada não grava; código errado e código reutilizado recusados; visitante não lê o diário; outra família não grava
no diário alheio nem vê os vínculos; assistente desligado para de funcionar. Endpoint público testado de fora (recusa token falso).

## Central de Disparos WhatsApp — 04/12/2026 (92 de 92 OK no banco + teste de tela)
Banco (`docs/sql/testes/disparos-whatsapp.test.sql` sobre `supabase-stub.sql`, Postgres 16): acesso só por convite do dono
(outro administrador sem convite não vê nada nem se dá acesso; só o dono concede/retira, auditado); leitura/editor/disparo e família
barrados conforme o nível; família não lê contatos; ninguém altera status de modelo nem campanha confirmada pela API; contatos sem
consentimento, negados ou descadastrados bloqueados na campanha; telefone repetido entra uma vez; descadastro por palavra e pelo
erro 131050 vai para a lista de supressão; reativação exige evidência; estado incerto não é reenviado; texto livre fora da janela
de 24 h bloqueado; exclusão anonimiza; funções do servidor fechadas para clientes; auditoria registrada.
Tela (Playwright, celular e computador): as 9 seções da Central, assistente de campanha com contagem real e detalhe da campanha.
Guia completo: `docs/DISPAROS-WHATSAPP.md`.
