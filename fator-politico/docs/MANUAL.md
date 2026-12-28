# Manual do painel

Entre em `/entrar/`. O painel funciona igual no celular: o menu fica no botão do topo.

## Rotina do dia

1. **Visão geral**: o que está no ar, o que espera por você, alertas e custo.
2. **Radar** e **Pautas**: o que apareceu nas fontes. Cada pauta traz nota de 0 a 100 e os motivos. A nota é interna, não mede audiência.
3. Na pauta, clique em **Produzir com IA** ou **Escrever eu mesmo**.
4. **Redação** mostra as etapas. No modo assistido, copie o pedido, cole em uma IA de sua escolha, traga a resposta e confirme. O processo segue sozinho.
5. **Matérias > Aguardando aprovação**: leia os avisos no topo, confira a aba **Fatos e fontes** e publique, agende ou rejeite com motivo.

## Botão de emergência

**Visão geral > Parada de emergência** interrompe na hora publicações automáticas e agendadas. Quem tem permissão ainda publica à mão. As agendadas que venceram saem assim que a parada for desligada: cancele antes as que não quiser.

## Modos de publicação

Em Configurações: *manual*, *semiautomático* (a IA produz, uma pessoa aprova) e *automático* (publica só o que cumpre todos os critérios). Dá para definir por fonte, categoria e assunto; entre eles vale o mais cauteloso. Temas sensíveis vão sempre para uma pessoa. O padrão é semiautomático.

## Editar e corrigir

- Toda gravação guarda a versão anterior na aba **Histórico**.
- Em matéria no ar, diga o que mudou. *Ajuste* não mexe na data; *Informação nova* atualiza a data; *Correção* atualiza a data e registra a explicação no pé.
- Mudar o endereço cria redirecionamento 301.
- Se uma fonte mudar ou se retratar, a matéria recebe um alerta vermelho.

## Imagens

Envie um arquivo próprio ou licenciado, ou importe do Wikimedia Commons pelo link da página da foto. Informe crédito e licença e marque **Autorizada**: sem isso a matéria não vai ao ar com a imagem. Ilustração feita por IA leva aviso ao leitor. Não use foto de concorrente sem contrato.

## Capa

Arraste os cartões ou use os botões e clique em **Publicar capa**. *Híbrido* usa o que você fixou e completa o resto; *Automático* ignora o que foi fixado; *Manual* mostra só o que você escolheu. Para testar manchetes, ligue o teste em Capa e marque duas ou mais na aba **Manchetes** da matéria.

## Fontes

**Fontes > Nova fonte**: endereço, tipo e intervalo. Use **Testar** antes de ligar. O sistema obedece ao robots.txt e recua quando o site pede. Veículos de imprensa começam desligados: leia os termos de uso de cada um antes de ligar, e deles só título e link são usados.

## Inteligência artificial

1. Salve a chave em Configurações > Credenciais.
2. Em Inteligência artificial, defina os limites diário e mensal, em dólar. Sem eles, nada é cobrado nem chamado.
3. Escolha provedor e modelo por tarefa.

Há aviso em 80% do limite e parada em 100%. Confira os preços dos modelos nessa mesma tela quando o provedor mudar a tabela.

## Audiência

Os números próprios são quase em tempo real, sem cookie e sem robôs conhecidos. Os do Google chegam com atraso e só aparecem se a conta estiver conectada. Nada é estimado no lugar deles. O relatório do dia anterior sai às 6h.

## Publicidade

Cadastre campanha, período, posição e imagem. O leitor vê sempre “Publicidade”. Conteúdo patrocinado é um tipo de matéria e exige o nome do patrocinador. AdSense só carrega depois do aceite de cookies.

## Mensagens de leitores

Contato, erros, direito de resposta e denúncias. O texto fica cifrado. Denúncia guarda nome e e-mail só dentro do texto cifrado.

## Perfis

| Perfil | Pode |
| --- | --- |
| Proprietário e Administrador | Tudo, com 2FA obrigatório |
| Editor-chefe | Todo o conteúdo, publicar, capa, audiência e distribuição |
| Jornalista | Radar, escrever, imagens e audiência; não publica |
| Colunista | Só os próprios textos de opinião e análise |
| Revisor | Texto, SEO e acervo |
| Comercial | Publicidade, audiência e imagens |
| Analista | Audiência, SEO e radar |

## Quando algo falha

- **“O processo de automação não está respondendo”**: reinicie com `docker compose restart worker`.
- **Fonte com falha**: abra a fonte e veja o histórico. Depois de 5 falhas seguidas chega um alerta.
- **Etapa com erro**: em Redação, leia o erro e use **Refazer daqui**.
- **Erros do sistema**: Registros > Erros.
