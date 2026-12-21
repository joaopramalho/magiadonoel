import Stripe from 'stripe'
import { Webhook } from 'standardwebhooks'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { checkoutApi } from './api.mjs'
import { paymentConfig, livePayment } from './live-payments.mjs'

const order = crypto.randomUUID()
const origin = 'http://127.0.0.1:5173'
const form = {
  recipient: 'Meu filho',
  name: 'Miguel',
  age: 6,
  adult: 'Ana',
  email: 'adult@example.org',
  auth: true,
  terms: true,
}
const token = crypto.randomUUID()
const secret = crypto.randomUUID()
const sessionId = 'cs_test_fixture'
const paid = {
  id: sessionId,
  client_reference_id: order,
  metadata: { product: 'magia-do-noel' },
  mode: 'payment',
  payment_status: 'paid',
  status: 'complete',
  livemode: false,
  currency: 'brl',
  amount_total: 2490,
}

async function setup(
  t,
  sessions = {},
  key = 'sk_test_fixture',
  path = ':memory:',
  pix,
) {
  const handler = checkoutApi(
    {
      ORDERS_DB: path,
      STRIPE_SECRET_KEY: key,
      ADMIN_TOKEN: token,
      STRIPE_WEBHOOK_SECRET: secret,
      ABACATEPAY_DEV_KEY: 'fixture',
      ABACATEPAY_WEBHOOK_SECRET: secret,
    },
    {
      checkout: {
        sessions: {
          create: () => ({
            id: sessionId,
            url: 'https://checkout.stripe.com/test',
          }),
          ...sessions,
        },
      },
    },
    pix,
  )
  const server = createServer(handler)
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => {
    server.close()
    handler.close()
  })
  return (path = '', headers = {}, body = form) =>
    fetch(
      'http://127.0.0.1:' +
        server.address().port +
        '/api/' +
        (path.startsWith('/') || !path ? 'checkout' : '') +
        path,
      {
        method: 'POST',
        headers: {
          origin,
          'x-order-id': order,
          'x-session-id': sessionId,
          ...headers,
        },
        body: JSON.stringify(body),
      },
    )
}

test('o servidor define preço, método, retorno e idempotência', async (t) => {
  let args
  const post = await setup(t, {
    create(...params) {
      args = params
      return { id: 'cs_test_fixture', url: 'https://checkout.stripe.com/test' }
    },
  })
  assert.equal((await post('', {}, { ...form, amount: 1 })).status, 200)
  const [data, options] = args
  assert.equal(data.line_items[0].price_data.unit_amount, 2490)
  assert.equal(data.line_items[0].price_data.currency, 'brl')
  assert.equal(data.success_url, origin + '/#stripe-success')
  assert.deepEqual(data.payment_method_types, ['card'])
  assert.equal(data.customer_email, undefined)
  assert.equal(options.idempotencyKey, 'magia-do-noel-' + order)
})

test('confirma somente sessões pagas do pedido e valor esperados', async (t) => {
  let session = paid
  const post = await setup(t, { retrieve: () => session })
  await post()
  for (const change of [
    { payment_status: 'unpaid' },
    { amount_total: 1 },
    { currency: 'usd' },
    { status: 'open' },
    { livemode: true },
  ]) {
    session = { ...paid, ...change }
    assert.equal((await (await post('/status')).json()).paid === true, false)
  }
  session = { ...paid, client_reference_id: crypto.randomUUID() }
  assert.equal((await post('/status')).status, 502)
  session = paid
  assert.deepEqual(await (await post('/status')).json(), {
    paid: true,
    status: 'paid',
    live: false,
  })
})

test('rejeita origem externa, identificadores inválidos e oculta erros', async (t) => {
  const post = await setup(t, {
    create() {
      throw Error('private')
    },
  })
  assert.equal((await post('', { origin: 'https://example.org' })).status, 403)
  assert.equal((await post('', { 'x-order-id': '' })).status, 400)
  assert.equal((await post('/status', { 'x-session-id': 'bad' })).status, 404)
  const response = await post()
  assert.equal(response.status, 502)
  assert.deepEqual(await response.json(), { error: 'provider' })
})

test('bloqueia chaves ausentes e de produção', async (t) => {
  for (const key of ['', 'sk_live_fixture']) {
    const post = await setup(t, {}, key)
    assert.equal((await post()).status, 503)
  }
})

const admin = { authorization: 'Bearer ' + token }
test('Stripe assinado, persistência, acesso restrito e duplicatas', async (t) => {
  const file = mkdtempSync(tmpdir() + '/noel-') + '/orders.db'
  const post = await setup(t, {}, undefined, file)
  assert.equal((await post('', {}, { ...form, auth: false })).status, 400)
  assert.equal((await post()).status, 200)
  assert.equal((await post('admin/orders')).status, 401)
  const event = {
    type: 'checkout.session.completed',
    livemode: false,
    data: { object: paid },
  }
  const signature = Stripe.webhooks.generateTestHeaderString({
    payload: JSON.stringify(event),
    secret,
  })
  assert.equal((await post('webhooks/stripe', {}, event)).status, 400)
  for (let i = 0; i < 2; i++)
    assert.equal(
      (await post('webhooks/stripe', { 'stripe-signature': signature }, event))
        .status,
      200,
    )
  const other = await setup(t, {}, undefined, file)
  const report = await (await other('admin/orders', admin)).json()
  assert.deepEqual(report.totals, { total: 1, paid: 1, revenue: 2490 })
  assert.ok(!JSON.stringify(report).includes(form.email))
  assert.equal(
    (await other('/status', { 'x-session-id': 'another' })).status,
    404,
  )
})

test('Pix de teste, reaproveitamento, assinatura e conferência de valor', async (t) => {
  let calls = 0
  const charge = {
    id: 'pix_char_fixture',
    externalId: order,
    devMode: true,
    amount: 2490,
    status: 'PENDING',
    brCode: 'test',
    brCodeBase64: 'fixture',
  }
  const post = await setup(t, {}, undefined, ':memory:', {
    pix: {
      create: () => {
        calls++
        return { data: charge }
      },
    },
    transparents: { get: () => ({ data: charge }) },
  })
  for (let i = 0; i < 2; i++)
    assert.equal((await (await post('pix')).json()).code, 'test')
  assert.equal(calls, 1)
  const headers = { 'x-session-id': charge.id }
  assert.equal((await (await post('/status', headers)).json()).paid, false)
  const signer = new Webhook(secret, { format: 'raw' })
  const now = new Date()
  const notify = (amount, valid = true) => {
    const event = {
      type: 'transparent.completed',
      devMode: true,
      data: { transparent: { ...charge, status: 'PAID', amount } },
    }
    return post(
      'webhooks/abacatepay',
      {
        'webhook-id': 'msg_fixture',
        'webhook-timestamp': String(Math.floor(+now / 1000)),
        'webhook-signature': valid
          ? signer.sign('msg_fixture', now, JSON.stringify(event))
          : 'invalid',
      },
      event,
    )
  }
  assert.equal((await notify(2490, false)).status, 400)
  assert.equal((await notify(1)).status, 400)
  assert.equal((await notify(2490)).status, 200)
  assert.equal((await notify(2490)).status, 200)
  assert.equal((await (await post('/status', headers)).json()).paid, true)
  assert.equal(
    (await (await post('admin/orders', admin)).json()).totals.revenue,
    2490,
  )
})

test('Pix rejeita retorno de produção e detecta expiração', async (t) => {
  const charge = {
    id: 'pix_char_test',
    devMode: false,
    amount: 2490,
    status: 'PENDING',
    brCode: 'test',
    brCodeBase64: 'test',
  }
  const post = await setup(t, {}, undefined, ':memory:', {
    pix: { create: () => ({ data: charge }) },
    transparents: { get: () => ({ data: { ...charge, status: 'EXPIRED' } }) },
  })
  assert.equal((await post('pix')).status, 502)
  charge.devMode = true
  assert.equal((await post('pix')).status, 200)
  assert.equal(
    (await (await post('/status', { 'x-session-id': charge.id })).json())
      .status,
    'expired',
  )
})


test('preço normal exige abertura pública; R$ 1 exige uma janela de teste válida',()=>{
  const origin='https://example.org'
  const env={PUBLIC_ORIGIN:origin,STRIPE_LIVE_KEY:'rk_live_fixture',STRIPE_LIVE_WEBHOOK_SECRET:'whsec_fixture',INFINITEPAY_API_KEY:'inchk_fixture',INFINITEPAY_HANDLE:'fixture',RESEND_API_KEY:'fixture',EMAIL_FROM:'noel@example.org',PAYMENTS_PUBLIC_OPEN:'true'}
  const ready={cardReady:true,pixReady:true,card:true,pix:true}, closed={cardReady:true,pixReady:true,card:false,pix:false}
  assert.deepEqual(paymentConfig(env,origin),ready)
  assert.deepEqual(paymentConfig({...env,PAYMENTS_PUBLIC_OPEN:'false',PAYMENTS_TEST_UNTIL:String(Date.now()+1800000)},origin),closed)
  assert.deepEqual(paymentConfig(env,origin,100),closed)
  assert.deepEqual(paymentConfig({...env,PAYMENTS_TEST_UNTIL:String(Date.now()-1000)},origin,100),closed)
  assert.deepEqual(paymentConfig({...env,PAYMENTS_TEST_UNTIL:String(Date.now()+1800000)},origin,100),ready)
  assert.equal(paymentConfig(env,'https://preview.example.org').card,false)
})
test('checkout público rejeita página com preço antigo antes de criar cobrança', async()=>{
  const origin='https://example.org'
  const env={PUBLIC_ORIGIN:origin,STRIPE_LIVE_KEY:'rk_live_fixture',STRIPE_LIVE_WEBHOOK_SECRET:'whsec_fixture',INFINITEPAY_API_KEY:'inchk_fixture',INFINITEPAY_HANDLE:'fixture',RESEND_API_KEY:'fixture',EMAIL_FROM:'noel@example.org',PAYMENTS_PUBLIC_OPEN:'true'}
  for(const path of ['/api/checkout','/api/pix']){
    const response=await livePayment(new Request(origin+path,{method:'POST',headers:{origin,'x-checkout-amount':'100'}}),env,path)
    assert.equal(response.status,409)
    assert.deepEqual(await response.json(),{error:'price_changed'})
  }
})
