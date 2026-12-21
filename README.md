# Magia do Noel

Site em React e TypeScript, API Cloudflare Workers, fila D1 e vídeos em R2 privado. O [gerador local](generator/README.md) roda no Mac, que só inicia conexões de saída. O checkout real está preparado, mas vendas públicas ficam fechadas até homologação e configuração explícita. Use dados fictícios. O vídeo público em `public/exemplo-miguel.mp4` fica na landing page. A entrega consulta o pedido no servidor.

## Rodar tudo localmente

Use Node 24, npm, Python 3.11+ e FFmpeg com libass. O Wrangler e o Miniflare vêm no projeto. Na raiz, para uma instalação nova, crie dois tokens independentes. Os comandos preservam arquivos de configuração existentes.

```sh
npm ci
umask 077
if [ ! -e .dev.vars ]; then
  printf 'ADMIN_TOKEN=%s\nGENERATOR_TOKEN=%s\n' "$(openssl rand -hex 32)" "$(openssl rand -hex 32)" > .dev.vars
fi
if [ ! -e generator/.env ]; then
  grep -v '^GENERATOR_TOKEN=' generator/.env.example > generator/.env
  grep '^GENERATOR_TOKEN=' .dev.vars >> generator/.env
fi
npm run cloud:db
npm run cloud
```

No Mac, em outro terminal, execute os comandos abaixo. Se o Wrangler mudar de porta, ajuste `CLOUDFLARE_API_URL` no arquivo privado `generator/.env`. O token do gerador deve ser igual nos dois arquivos. Guarde o token administrativo em um gerenciador de senhas.

```sh
cd generator
make setup PYTHON="$(brew --prefix python@3.12)/bin/python3.12"
make doctor
make worker
```

Abra [o painel local](http://127.0.0.1:8787/admin), entre com o valor de `ADMIN_TOKEN` de `.dev.vars`, escolha **Criar pedido de teste** e autorize o exemplo do Miguel. Ative a atualização automática. Quando aparecer **Disponível**, assista ou baixe. Esse caminho funciona sem chaves de pagamento ou IA. A página pública contém apenas o formulário de entrada do painel até a autenticação. O token fica na memória da aba.

- `npm run check` executa os testes de checkout, TypeScript e o build. Em seguida `npm run test:cloud` gera um bundle local com Wrangler em dry run, usa Miniflare com D1/R2 efêmeros e bloqueia requisições externas do Worker. `make -C generator test` também renderiza o filme completo.
- `npm run cloud:db` aplica apenas migrations locais. O Wrangler mantém estado privado em `.wrangler/`. Após mudanças no React reinicie `npm run cloud` para atualizar o build.
- `npm run dev`, `preview` e `api` mantêm a alternativa Node/SQLite para desenvolver o checkout isolado. Usam `.env.local`, `APP_ORIGIN=http://127.0.0.1:5173` e `ORDERS_DB` fora da árvore servida. A fila, o painel completo e a entrega dependem do Worker. Use o Wrangler para o teste integrado. Proteja os servidores locais e o disco.

## Processamento e entrega

A API valida o formulário, fixa o valor no servidor e reserva um UUID. Somente a confirmação do gateway verificada no backend ou um teste administrativo gera um job via trigger. A fila fornece apenas os dados da personalização. O Mac consulta `/api/internal/jobs/claim` com Bearer, renova a concessão de 120 s a cada 25 s e registra etapas e custos. Uma única atualização SQL reserva um pedido por vez. O upload envia SHA-256, usa uma chave por tentativa e o servidor confere o objeto antes de concluir. Falhas transitórias entram em espera exponencial e a terceira falha registrada pede intervenção. Um processo que perdeu a concessão não pode concluir outro job.

O cliente acompanha a produção com as credenciais da sessão em `POST /api/delivery`. Ao concluir, o servidor emite um link temporário com token aleatório e guarda seu hash. O player suporta HTTP Range. O link também dá acesso ao download e pode ser compartilhado pelo WhatsApp. **Quem receber o link poderá assistir.** A retomada em Meu pedido requer a mesma aba com sessionStorage. A entrega por e-mail usa uma fila independente do navegador. A tabela do painel traz os últimos 200 pedidos e até 600 tentativas recentes.

Por padrão `LINK_HOURS=48` e `RETENTION_DAYS=7` em `wrangler.jsonc`. O acesso expira no máximo junto com o pedido. O cron horário remove links, pedidos (inclusive dados financeiros e histórico), limites vencidos e até 500 objetos expirados por rodada. O prazo dos arquivos conta a partir do upload. Configure também uma regra de ciclo de vida no R2 para objetos órfãos. Mantenha o bucket privado, sem domínio público. Desative ou filtre logs que possam gravar URLs de reprodução, cabeçalhos, corpos ou dados de menores. O histórico de receita do painel é limitado à retenção.

## Entrega por e-mail

Antes de publicar, aplique as migrações de D1 (incluindo 0002_video_email.sql) com `npx wrangler d1 migrations apply DB --remote`. Para um banco novo local, rode `npm run cloud:db`.

Configure os secrets do Worker via painel ou com `npx wrangler secret put NOME` por variável. Mantenha os valores fora do Git e das builds de preview.

- RESEND_API_KEY é uma chave de envio do Resend.
- EMAIL_FROM é um endereço de um domínio verificado, sem nome de exibição.
- PUBLIC_ORIGIN é a origem HTTPS do site sem barra final, como https://magiadonoel.ramalhojoao2003.workers.dev.
- EMAIL_TEST_TO é uma caixa de teste sob seu controle. Use dados fictícios. Os pedidos do painel vão para esse endereço e o checkout simulado só envia quando o e-mail informado coincide com ele. Remova esse secret para desativar envios de teste.

A tela acompanha a produção a cada cinco segundos. Quando o MP4 está no R2, a transição para ready inclui uma tarefa de e-mail na mesma transação. O Worker despacha o link em segundo plano. Um cron a cada cinco minutos recupera tentativas interrompidas ou falhas transitórias, com até seis tentativas e a mesma chave de idempotência. O link por e-mail expira com o pedido (por padrão sete dias desde a criação). Desative rastreamento de cliques no Resend para preservar os links privados. Aceito pelo Resend não confirma chegada à caixa de entrada. Em /admin, reenviar emite um novo link sem gerar o filme novamente. Links anteriores seguem válidos até a expiração.

O checkout separa os pedidos de sandbox e live antes de chamar os gateways. O servidor define live_payment=1 na mesma atualização que confirma paid, somente após verificar pagamento de produção. A migração não envia mensagens retroativas.

## Configurar pagamentos e notificações de teste

- Cartão — defina `STRIPE_SECRET_KEY` com prefixo `sk_test_`. Use o Stripe Checkout com o cartão de teste 4242 4242 4242 4242, validade futura e CVC fictício. Volte na mesma aba. Registre `POST /api/webhooks/stripe` para `checkout.session.completed` e `checkout.session.expired`. Salve o segredo de assinatura desse endpoint em `STRIPE_WEBHOOK_SECRET`.
- Pix — defina `ABACATEPAY_DEV_KEY` exclusivamente com chave de desenvolvimento da API v2. O servidor solicita o QR Code antes de conferir o campo devMode, portanto nunca use uma chave real. O checkout exibe o código por 15 minutos e consulta o status. Simule a liquidação com as ferramentas de desenvolvimento do provedor, sem pagar pelo banco. Registre `POST /api/webhooks/abacatepay` para `transparent.completed` no formato **Standard Webhooks** com o segredo de assinatura em `ABACATEPAY_WEBHOOK_SECRET` (segredo bruto ou chave whsec_). O formato legado com segredo na URL não é aceito.
- Use endpoints HTTPS acessíveis aos provedores e preserve corpo bruto e cabeçalhos de assinatura. Os callbacks podem confirmar o pagamento com o navegador fechado. A consulta no checkout também reconcilia pagamentos pendentes. Confira a situação no painel após reenviar a mesma notificação. Um pedido é contabilizado apenas uma vez. Estornos e disputas ainda não são conciliados.
- `POST /api/checkout` e `POST /api/pix` recebem o formulário validado e um UUID em `X-Order-Id`. O servidor usa o preço de product.ts. `POST /api/checkout/status` exige também `X-Session-Id`. Os identificadores e o Pix ficam no sessionStorage da aba. O progresso local não dá acesso aos dados do pedido.

## Meta Pixel

Opcional. Configure `VITE_META_PIXEL_ID` com um pixel de teste separado e refaça o build. O site pede autorização antes de carregar o script. A preferência pode ser alterada no rodapé. Desative correspondência avançada automática e eventos automáticos na Meta. Não envie dados reais de crianças. Os eventos incluem PageView, ViewContent, InitiateCheckout, etapas e Purchase após a API confirmar o pagamento na aba. A compra é deduplicada no armazenamento local por pedido. Compras de sandbox não emitem Purchase. Opcionalmente, configure o secret de runtime META_CAPI_ACCESS_TOKEN no Worker (nunca VITE_). O ID META_PIXEL_ID deve corresponder ao VITE_META_PIXEL_ID de build. Aplique a migration 0005_meta_purchases.sql. O cron de cinco minutos envia Purchase confirmado via CAPI para compradores que autorizaram marketing no checkout, com o mesmo event ID do navegador. Atribuição usa somente dados técnicos e cookies de publicidade, sem e-mail, nome ou detalhes da criança. Sem secret, a CAPI permanece desativada; o Pixel continua operando.

## Antes de produção

1. Revise permissões, base legal, retenção dos fornecedores, autorização dos responsáveis e licenças de voz, música e cenas. Confira as [pendências do gerador](generator/README.md).
2. Em ambiente de homologação autorizado, confira os recursos já configurados no Wrangler com GET /api/health e confirme que o bucket é privado. Mantenha os bindings DB e VIDEOS. Configure secrets do Worker para ADMIN_TOKEN, GENERATOR_TOKEN e gateways de teste. Nunca use prefixo VITE_ em segredos. Configure o endereço HTTPS no Mac e aplique as migrations remotas apenas com autorização.
3. Confira limites de CPU, requisições, operações R2 e gravações D1 no plano disponível. Teste a fila, expiração, custos e reprodução em aparelhos reais. Proteja o painel também com Cloudflare Access se disponível.
4. Valide o checkout real conforme a seção abaixo: homologação com dados fictícios, pagamentos e entrega confirmados, estornos e disputas monitorados e abertura explícita.

### Cartinha de entrega

A capa pública `/cartinha-noel.jpg` usa a arte da página inicial. Apenas o primeiro nome entra no corpo do e-mail, inclusive na versão em texto. O assunto, a imagem e as URLs não incluem o nome. O link para dúvidas aparece sempre. Para mostrar também o contato direto, configure `SUPPORT_EMAIL` com uma caixa que receba mensagens. O remetente continua definido por `EMAIL_FROM`.


## Vitrine e painel antes da abertura de vendas

- O Worker mantém a criação pública de sessões bloqueada por padrão e separa o sandbox. O painel permite homologar uma compra real com dados fictícios, sem abertura pública. O backend valida eventos, valor e modo de produção antes de registrar `live_payment=1` atomicamente.
- O painel separa pagamentos de teste de receita real e exibe a fila, estado do gerador, e-mails, custos estimados e cache. A receita é bruta, restrita aos registros ainda retidos, não uma conciliação contábil nem um cálculo de lucro. Métricas de mídia refletem o último relatório por pedido, não a fatura dos provedores.
- As páginas /termos, /privacidade e /reembolso são versionadas em legal.ts. Antes de liberar compras, confirme a atividade empresarial e licenças, consentimento específico dos responsáveis, garantias dos operadores de dados, atendimento e registro de solicitações, prazo real de entrega, confirmação da contratação por e-mail e conciliação/estornos. O canal atendimento@bonses.com.br recebe as solicitações de suporte; confirme o encaminhamento e os procedimentos de resposta. 
- O evento de compra só é enviado ao Meta Pixel após confirmação de pagamento real; nenhum pedido de sandbox deve ser marcado como compra real.

## Homologação dos pagamentos reais (Cloudflare)

Aplique 0003_live_checkout.sql e 0004_infinitepay.sql no D1 de produção antes do deploy desta versão. Configure apenas Secrets do Worker, não no GitHub e nunca no frontend:

| Secret | Uso |
| --- | --- |
| STRIPE_LIVE_KEY | Chave restrita de produção rk_live_, escrita/leitura em Checkout Sessions |
| STRIPE_LIVE_WEBHOOK_SECRET | Signing secret do webhook live (whsec_) |
| INFINITEPAY_HANDLE | InfiniteTag da conta recebedora, sem o símbolo $ |
| INFINITEPAY_API_KEY | Chave inchk_ criada em Configurações do Checkout Integrado da InfinitePay; exige-se para links de pagamento único e com validade |
| PAYMENTS_PUBLIC_OPEN | Mantenha ausente ou false durante homologação; true somente para abrir vendas após validação no preço normal |
| PAYMENTS_TEST_UNTIL | Timestamp em milissegundos até o qual o checkout público de R$ 1,00 fica liberado; expira automaticamente. Ignorado no preço normal. |

Stripe: endpoint HTTPS /api/webhooks/stripe-live; eventos checkout.session.completed, checkout.session.expired, checkout.session.async_payment_succeeded, checkout.session.async_payment_failed, charge.refunded, charge.dispute.created.

InfinitePay: [documentação oficial](https://www.infinitepay.io/checkout-documentacao). Habilite Checkout Integrado no app, crie uma chave e configure a handle. A API cria um link com pagamento único, validade de 30 minutos, Pix e cartão; não envia dados da criança ao gateway. A URL de retorno é /pagamento/retorno e o webhook /api/webhooks/infinitepay é enviado em cada criação de link, sem cadastro manual. O callback não tem assinatura: o servidor confirma cada transação diretamente em payment_check usando a referência aleatória do pedido, slug e NSU, e valida valor e método. O retorno é apenas uma segunda chance de consultar a transação, nunca uma prova de pagamento. A sessão de entrega fica separada da referência pública do gateway. Não há sandbox da InfinitePay. A integração AbacatePay live foi desativada; o antigo fluxo de teste isolado continua disponível no código histórico.


No /admin, **Homologar pagamento** gera cobrança real no preço atual do produto (R$ 24,90) com nome fictício, sem fazer pagamento automático. Use endereço de e-mail próprio, confirme o pagamento manualmente no gateway, verifique status pago, fila, entrega e e-mail mesmo com a aba fechada. Reenvie o evento para validar a idempotência. A homologação a R$ 1,00 foi concluída e o preço normal de R$ 24,90 foi restaurado. Para futuras homologações públicas de R$ 1,00, configure PAYMENTS_TEST_UNTIL para uma data futura curta. Após testar, restaure o preço normal e só então habilite PAYMENTS_PUBLIC_OPEN. Se preciso, retire esse secret ou use false para bloquear novas cobranças sem interromper confirmações existentes. As chamadas live são limitadas ao PUBLIC_ORIGIN de produção; os métodos são expostos ao público apenas se as credenciais e a configuração de envio estiverem presentes.

Reembolsos/disputas Stripe detectados sinalizam revisão e bloqueiam produção e entrega subsequentes. O webhook simples da InfinitePay informa apenas pagamento aprovado; estornos devem ser confirmados no app InfinitePay e registrados manualmente no detalhe do pedido administrativo, bloqueando o acesso. Nenhum estorno é emitido automaticamente: a conciliação de valores, restituição parcial e encerramento de disputa requerem revisão no gateway. Uma cobrança Pix cuja criação falha de forma ambígua não é reenviada automaticamente. Os testes locais usam provedores simulados; credenciais e webhooks de produção devem ser homologados ao vivo.
