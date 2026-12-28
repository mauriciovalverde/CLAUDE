# Testar pelo navegador, sem servidor

O GitHub Codespaces cria um computador temporário na nuvem com o sistema completo. Serve para experimentar, não para publicar: só quem entra com a sua conta do GitHub abre os endereços.

## Abrir

1. Entre no GitHub e abra o [ambiente de teste](https://codespaces.new/mauriciovalverde/CLAUDE/tree/claude/focused-dijkstra-umd1nn?devcontainer_path=.devcontainer%2Ffator-politico%2Fdevcontainer.json).
2. Toque em **Create codespace** e espere a preparação terminar.
3. O terminal mostra o endereço do portal, o do painel, o e-mail e a senha provisória. Para ver de novo: `bash scripts/teste-online.sh acesso`.
4. Entre no painel, digite a senha provisória em **Segundo fator**, toque em **Gerar código** e cadastre a chave em um aplicativo autenticador, como o Google Authenticator. Sem isso o painel não abre.

Se o endereço não abrir, vá à aba **Portas** (Ports) e abra a 3000.

## O que experimentar

1. **Radar** e **Pautas**: notícias reais chegam poucos minutos depois de ligar.
2. **Pautas**: abra uma e toque em **Produzir com IA**. No modo assistido, copie o pedido, cole em uma IA e traga a resposta. Não há cobrança.
3. **Matérias**: revise, aprove e publique. O portal começa vazio e mostra o que você publicar.
4. **Visão geral**: teste a parada de emergência.

## Custo e limpeza

Contas pessoais do GitHub têm uma franquia mensal gratuita de Codespaces. O ambiente pausa sozinho quando fica parado e pode ser apagado em [github.com/codespaces](https://github.com/codespaces). Apagar o ambiente apaga tudo que foi feito nele.
