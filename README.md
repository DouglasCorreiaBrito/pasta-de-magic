# Pasta de Magic

Uma pasta virtual para folhear uma coleção de cartas de Magic. O site é só HTML, CSS e JS, hospedado no GitHub Pages. Dados e imagens vêm da [Scryfall](https://scryfall.com) e ficam gravados no repositório, então o site não faz nenhuma chamada à Scryfall.

## Atualizar a coleção

1. Edite `data/collection.csv`, com uma linha por impressão:

   ```csv
   link da carta,adicional,unidades
   https://scryfall.com/card/fra/317/tam-the-possibility,foil,1
   https://scryfall.com/card/fra/317/tam-the-possibility,,3
   https://scryfall.com/card/fra/310/de/marwyn-die-kahlschlägerin,foil,2
   https://scryfall.com/card/dom/200/oath-of-teferi,pt-br,1
   ```

   - **link da carta:** o endereço da impressão certa na Scryfall. Se o link trouxer o idioma, como `/de/`, ele é usado. Sem idioma, a carta é em inglês.
   - **adicional:** `foil`, um idioma (`pt-br`, `de`, `ja`...) ou os dois separados por espaço.
   - **unidades:** a quantidade. Em branco vale 1, com um aviso.

2. Gere os dados e as imagens (precisa de Node 18 ou mais novo):

   ```bash
   node scripts/build-cards.mjs
   ```

   Imagens já baixadas são reaproveitadas, e as que saíram da coleção são apagadas. Se alguma linha der erro, o script lista todas as linhas com problema e não altera `data/cards.json`.

3. Faça commit e push. O GitHub Pages publica sozinho.

## Rodar localmente

O site precisa de um servidor, porque abrir o arquivo direto do disco bloqueia o `fetch` do JSON:

```bash
python3 -m http.server 8123
```

Depois abra http://localhost:8123.

## Cartas em português

A Scryfall tem imagens reais para as edições recentes, mas algumas impressões antigas usam a imagem em inglês com o selo "Localized Image Not Available". Os metadados não distinguem esses casos com segurança, porque os dois aparecem como `lowres`. Vale olhar as cartas em português depois de gerar os dados. Quando a Scryfall marca a imagem em português como `placeholder`, o script usa a imagem em inglês da mesma impressão e avisa no terminal.

## Preço

> **Etiquetas de preço e carrinho estão escondidos por enquanto.** O código e o `data/prices.json` continuam no projeto. Para mostrar de novo, troque `SHOW_SALES` para `true` no começo de `js/binder.js` (e aumente o `?v=` do JS e do CSS em `index.html`). O botão "Ver preço na Liga Magic" continua aparecendo.

O botão "Ver preço" abre a página da carta na Liga Magic. O link usa o nome em inglês e, em cartas de 2 faces, só o nome da frente. A Liga Magic não tem API pública, então o preço de venda fica num arquivo à parte, `data/prices.json`.

Cada bolso mostra uma tag com o preço de venda, que é **10% abaixo do menor preço da Liga** para aquela impressão (mesma edição, número e acabamento, normal ou foil). Ao ampliar a carta aparecem o preço de venda e o menor da Liga, com a data da consulta. Uma carta que não está em `prices.json` aparece sem tag.

O arquivo é indexado por `edição/número` (com `/foil` no fim para as foils):

```json
{ "atualizado": "2026-12-18", "desconto": 0.1,
  "itens": { "cmm/632/foil": { "liga": 22.95, "venda": 20.66 } } }
```

Os preços são uma foto do dia: renovar significa consultar a Liga de novo e regravar o arquivo. Isso só funciona pelo navegador de quem está logado, porque a Liga bloqueia consultas por script.

## Carrinho

Quem visita pode somar o que quer levar. Ao ampliar uma carta (que tenha preço em `data/prices.json`) aparece o botão "Adicionar ao carrinho"; cartas com mais de uma unidade permitem escolher a quantidade, até o que existe na coleção. O ícone de carrinho na barra mostra quantas unidades foram escolhidas e abre a lista com o total. As cartas escolhidas ficam marcadas na pasta com um anel e um ✓.

Não há pagamento nem envio de pedido: o total é só uma conta. "Copiar lista" coloca na área de transferência o texto com as cartas, as quantidades e o total, para combinar a compra com quem vende. A escolha fica guardada no navegador de cada pessoa (`localStorage`, chave `pasta:carrinho`) e nada vai para nenhum servidor.

## Aviso legal

Conteúdo de fã não oficial, permitido pela Política de Conteúdo de Fãs. Não é aprovado nem endossado pela Wizards. Partes dos materiais usados são propriedade da Wizards of the Coast. ©Wizards of the Coast LLC.
