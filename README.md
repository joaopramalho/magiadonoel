# Magia do Noel

Frontend em React, TypeScript e Vite para criar uma carta de Natal, revisar o pedido e testar a entrega de um vídeo. A versão é demonstrativa. Pix e cartão são simulados e a entrega usa uma amostra fixa. Não há envio de e-mail, cobrança, geração de vídeo individual ou rastreamento externo.

## Desenvolvimento

Use Node.js 24 e npm. Na pasta do projeto, execute `npm ci` e depois `npm run dev`. Abra o endereço indicado pelo Vite. Use dados fictícios.

## Verificação

`npm run check` valida os tipos e gera o site estático em `dist/`. Para conferir o resultado, execute `npm run preview`. O GitHub Actions repete a verificação a cada push e pull request. O fluxo não publica o site.

## Organização

- `product.ts` reúne preço, textos e configuração da marca.
- `Home.tsx` contém a página de vendas e a prévia.
- `main.tsx` controla a personalização, o pagamento simulado e a entrega.
- `services.ts` contém validações, composição da carta, progresso local e simulações.
- `public/` reúne o MP4, as fotos e as ilustrações.

O navegador guarda somente a etapa e o método de pagamento. Recarregar a página apaga os dados digitados. Configure integrações reais em um servidor antes de aceitar pedidos. Não inclua chaves privadas no frontend.


## Repositório

Clone com `git clone https://github.com/joaopramalho/magiadonoel.git` e entre em `magiadonoel`.
