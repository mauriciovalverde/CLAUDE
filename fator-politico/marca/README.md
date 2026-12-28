# Marca Fator Político

![A fórmula: fundo, espaço e respiro](formula.png)

Exemplos de cada caso em [guia-de-aplicacoes.pdf](guia-de-aplicacoes.pdf), 12 páginas em formato de celular.

## A fórmula

1. **O fundo decide a cor.** Fundo claro leva letras azuis. Fundo escuro leva letras brancas. Fundo colorido leva a logo de uma cor só: branca no verde e no vermelho, preta no amarelo. Foto clara ou cheia de detalhe pede a faixa preta atrás.
2. **O espaço decide o formato.** Largo, `horizontal`. Quadrado, `empilhada`. Faixa fina, `linha`. Muito pequeno, `simbolo`.
3. **Deixe respirar.** Em volta, um espaço livre da largura da perna do F.

A logo azul nunca vai sobre preto: o contraste cai de 18,4 para 1,1, e as letras somem.

## Arquivos

| Pasta | O que tem |
| --- | --- |
| `1-fundo-claro` | Letras azuis, nos quatro formatos |
| `2-fundo-escuro` | Letras brancas, nos quatro formatos |
| `3-uma-cor` | Toda preta e toda branca, para carimbo, bordado e fundo colorido |
| `4-prontas` | Foto de perfil, molduras de post e story, barra e selo de vídeo, imagem de link |

Mande o PDF de cada pasta para a gráfica, o SVG para quem mexe no site e o PNG (fundo transparente) para Word, Canva e vídeo.

## Tamanho mínimo, em largura

| Formato | Na tela | Impresso |
| --- | --- | --- |
| Horizontal | 100 px | 3 cm |
| Uma linha | 150 px | 6 cm |
| Empilhada | 60 px | 2 cm |
| Símbolo | 16 px | 1 cm; bordado, 4 cm |

## Cores

| Cor | Código | Uso |
| --- | --- | --- |
| Azul | `#04132f` | Letras em fundo claro |
| Verde | `#07532b` | O P em fundo claro; botões e destaques do site |
| Verde claro | `#1c9c55` | O P em fundo escuro, e só nele |
| Amarelo | `#f3bf08` | A dobra da folha; botões do site sobre preto |
| Preto | `#0b0b0c` | Fundo do topo do site, dos vídeos e das redes |
| Branco | `#ffffff` | Letras em fundo escuro |

São cores de tela (RGB). Para impressão, peça à gráfica a conversão e uma prova.

## No portal

`src/componentes/logo.tsx` desenha a logo e pede só o fundo: `<Logo fundo="escuro" />` ou `<Logo fundo="claro" />`. Os ícones, a imagem de link e o topo do e-mail ficam em `public/`. O vermelho continua no site apenas para urgência, erro e parada de emergência.

## Direitos

O desenho segue a logo enviada pelo dono do projeto, refeita em vetor: topo do F reto, curva do P regular, Í na altura das outras letras, mais espaço entre as linhas e sem a ponta verde que subia entre o F e a folha. As letras foram desenhadas uma a uma, sem arquivo de fonte.

Falta confirmar os direitos sobre a logo original, se outra pessoa ou um aplicativo a criou, e pesquisar a marca no INPI antes de registrar ou imprimir.
