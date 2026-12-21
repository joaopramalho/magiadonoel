import { Miniflare, convertV4MiniflareOptions } from 'miniflare'
import { readFileSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import Stripe from 'stripe'
import test from 'node:test'
import assert from 'node:assert/strict'

test('Worker local com D1, R2 e fila autenticada', async (t) => {
  const tmp = mkdtempSync(tmpdir() + '/noel-test-')
  execFileSync(
    'node_modules/.bin/wrangler',
    ['deploy', '--dry-run', '--outdir', tmp],
    { env: { ...process.env, HOME: tmp, WRANGLER_SEND_METRICS: 'false' } },
  )
  const admin = crypto.randomUUID(),
    mac = crypto.randomUUID(),
    secret = crypto.randomUUID()
  let emails = 0, cardCreates = 0, pixCreates = 0
  const liveSecret='whsec_fixture_live'
  const pixOrders=new Map()
  const mf = new Miniflare(
    convertV4MiniflareOptions({
      workers: [
        {
          name: 'test',
          modules: true,
          script: readFileSync(tmp + '/worker.js', 'utf8'),
          compatibilityDate: '2026-12-19',
          compatibilityFlags: ['nodejs_compat'],
          d1Databases: ['DB'],
          r2Buckets: ['VIDEOS'],
          bindings: {
            RESEND_API_KEY: 'fixture',
            EMAIL_FROM: 'noel@example.org',
            SUPPORT_EMAIL: 'support@example.org',
            EMAIL_TEST_TO: 'test@example.org',
            PUBLIC_ORIGIN: 'https://example.org',
            ADMIN_TOKEN: admin,
            GENERATOR_TOKEN: mac,
            STRIPE_WEBHOOK_SECRET: secret,
            STRIPE_SECRET_KEY: 'sk_test_fixture',
            STRIPE_LIVE_KEY:'rk_live_fixture', STRIPE_LIVE_WEBHOOK_SECRET:liveSecret,
            INFINITEPAY_API_KEY:'inchk_fixture', INFINITEPAY_HANDLE:'fixture',
          },
          outboundService: async (req) => {
            if(req.url==='https://api.stripe.com/v1/checkout/sessions'){
              cardCreates++
              const fields=new URLSearchParams(await req.text())
              assert.equal(fields.get('line_items[0][price_data][unit_amount]'),'2490')
              assert.equal(req.headers.get('authorization'),'Bearer rk_live_fixture')
              const id=fields.get('client_reference_id')
              assert.equal(req.headers.get('idempotency-key'),'magia-do-noel-live-'+id)
              return Response.json({id:'cs_live_fixture',url:'https://checkout.stripe.com/c/pay/cs_live_fixture',livemode:true,mode:'payment',currency:'brl',amount_total:2490,client_reference_id:id,metadata:{product:'magia-do-noel'}})
            }
            if(req.url==='https://api.checkout.infinitepay.io/links'){
              pixCreates++
              const data=await req.json()
              assert.equal(req.headers.get('x-api-key'),'inchk_fixture')
              assert.equal(data.handle,'fixture')
              assert.equal(data.items[0].price,2490)
              assert.equal(data.options.single_payment,true)
              assert.equal(data.options.require_delivery_address,false)
              assert.ok(Date.parse(data.options.valid_until)>Date.now())
              assert.equal(data.webhook_url,'https://example.org/api/webhooks/infinitepay')
              assert.equal(data.redirect_url,'https://example.org/pagamento/retorno')
              assert.ok(!data.customer&&!data.address)
              pixOrders.set(data.order_nsu,{paid:false,amount:2490,paid_amount:2490,slug:'invoice-'+pixCreates,transaction:'tx-'+pixCreates,capture_method:'pix'})
              return Response.json({url:'https://checkout.infinitepay.com.br/pay/'+pixCreates})
            }
            if(req.url==='https://api.checkout.infinitepay.io/payment_check'){
              assert.equal(req.headers.get('x-api-key'),'inchk_fixture')
              const data=await req.json()
              const p=pixOrders.get(data.order_nsu)
              if(data.handle!=='fixture'||!p||data.slug!==p.slug||data.transaction_nsu!==p.transaction)
                return Response.json({success:false,paid:false})
              return Response.json({success:true,paid:p.paid,amount:p.amount,paid_amount:p.paid_amount,capture_method:p.capture_method})
            }
            if (req.url !== 'https://api.resend.com/emails') throw Error('offline')
            assert.equal(req.method, 'POST')
            const message = await req.json()
            assert.deepEqual(message.to, ['test@example.org'])
            assert.equal(message.reply_to, 'support@example.org')
            emails++
            return Response.json({id:'test-id'})
          },
        },
      ],
    }),
  )
  t.after(() => mf.dispose())
  const db = await mf.getD1Database('DB')
  const migrations = (readFileSync('migrations/0001_orders.sql', 'utf8') + '\n' + readFileSync('migrations/0002_video_email.sql', 'utf8') + '\n' + readFileSync('migrations/0003_live_checkout.sql', 'utf8') + '\n' + readFileSync('migrations/0004_infinitepay.sql', 'utf8') + '\n' + readFileSync('migrations/0005_meta_purchases.sql', 'utf8')).replace(
    /BEGIN[\s\S]*?END;/g,
    (s) => s.replaceAll(';', '~') + ';',
  )
  for (const q of migrations.split(';').filter((x) => x.trim()))
    await db.prepare(q.replaceAll('~', ';')).run()
  const origin = 'https://example.org'
  const request = (path, token, body = {}, headers = {}, method = 'POST') =>
    mf.dispatchFetch(origin + '/api/' + path, {
      method,
      headers: { origin, Authorization: 'Bearer ' + token, ...headers },
      body: ['GET', 'HEAD'].includes(method)
        ? undefined
        : Buffer.isBuffer(body)
          ? body
          : JSON.stringify(body),
    })
  await t.test('diagnóstico dos bindings D1 e R2', async () => {
    const response = await mf.dispatchFetch(origin + '/api/health')
    assert.equal(response.status, 200)
    assert.deepEqual(await response.json(), { status: 'ok', db: 'ok', videos: 'ok' })
    assert.equal((await request('health', null)).status, 405)
  })
  const claim = async () =>
    (await (await request('internal/jobs/claim', mac)).json()).job
  const id = crypto.randomUUID()
  const fields = {
    name: 'Miguel',
    age: 6,
    adult: 'Teste',
    auth: true,
    terms: true,
    recipient: 'Meu filho',
    say: '',
    email: 'test@example.org',
    achievement: 'Prefiro pular esta etapa',
    wish: '',
  }
  const session = { 'x-order-id': id, 'x-session-id': 'cs_test_1' }
  await db
    .prepare(
      "INSERT INTO orders(id,method,amount,session,details,created,expires) VALUES(?,'stripe',2490,'cs_test_1',?,?,?)",
    )
    .bind(id, JSON.stringify(fields), Date.now(), Date.now() + 3600000)
    .run()
  await t.test(
    'não pago, credenciais trocadas e confirmação forjada',
    async () => {
      assert.equal((await request('admin/orders', mac)).status, 401)
      assert.equal((await request('internal/jobs/claim', admin)).status, 401)
      assert.equal(
        (await request('delivery', null, { paid: true }, session)).status,
        404,
      )
      assert.equal(await claim(), null)
    },
  )
  await t.test('webhook assinado duplicado gera apenas um job', async () => {
    const event = {
      type: 'checkout.session.completed',
      livemode: false,
      data: {
        object: {
          id: 'cs_test_1',
          metadata: { product: 'magia-do-noel' },
          client_reference_id: id,
          mode: 'payment',
          currency: 'brl',
          amount_total: 2490,
          status: 'complete',
          livemode: false,
          payment_status: 'paid',
        },
      },
    }
    const signature = Stripe.webhooks.generateTestHeaderString({
      payload: JSON.stringify(event),
      secret,
    })
    assert.equal((await request('webhooks/stripe', null, event)).status, 400)
    for (let i = 0; i < 2; i++)
      assert.equal(
        (
          await request('webhooks/stripe', null, event, {
            'stripe-signature': signature,
          })
        ).status,
        200,
      )
    assert.equal((await db.prepare('SELECT count(*) n FROM jobs').first()).n, 1)
    assert.equal(
      (await request('checkout/status', null, {}, session)).status,
      200,
    )
  })
  let job
  const act = (a, b = {}, h = {}, method) =>
    request(
      'internal/jobs/' + id + '/' + a,
      mac,
      b,
      { 'x-lease': job.lease, ...h },
      method,
    )
  await t.test('claims simultâneos, lease expirado e retomada', async () => {
    const claims = (await Promise.all([claim(), claim()])).filter(Boolean)
    assert.equal(claims.length, 1)
    job = claims[0]
    assert.equal(job.order.achievement, '')
    assert.ok(!('email' in job.order))
    assert.equal((await act('heartbeat')).status, 200)
    await db.prepare('UPDATE jobs SET until_ms=1').run()
    const next = await claim()
    assert.equal(next.attempt, 2)
    assert.equal((await act('complete')).status, 409)
    job = next
  })
  const buf = Buffer.alloc(16000, 4)
  const sha = createHash('sha256').update(buf).digest('hex')
  await t.test('cache, falha de upload e conclusão idempotente', async () => {
    const key = 'cache/intros/' + sha + '.mp4'
    assert.equal((await act(key, buf, { 'x-sha256': sha }, 'PUT')).status, 200)
    assert.equal((await act(key, null, {}, 'HEAD')).status, 200)
    assert.equal((await act(key, null, {}, 'GET')).status, 200)
    await act('progress', { stage: 'uploading' })
    assert.equal((await act('file', buf, {}, 'PUT')).status, 400)
    assert.equal((await act('complete')).status, 409)
    assert.equal(
      (await act('file', buf, { 'x-sha256': sha }, 'PUT')).status,
      200,
    )
    for (let i = 0; i < 2; i++)
      {
        const completed = await act('complete')
        assert.equal(completed.status, 200)
      }
  })
  await t.test('uma entrega por conclusão, mesmo sem cliente consultando', async () => {
    const rows = await db.prepare('SELECT job FROM video_mail').all()
    assert.deepEqual(rows.results, [{job:id}])
    let mail
    for(let i=0;i<60;i++){
      mail = await db.prepare("SELECT state,reason FROM video_mail").first()
      if(mail.state === "accepted" || mail.reason) break
      await new Promise(resolve => setTimeout(resolve,50))
    }
    assert.equal(mail.state, 'accepted', JSON.stringify(mail))
    assert.equal(emails, 1)
    assert.equal((await request('admin/resend', admin, {id})).status,409)
  })
  await t.test('acesso restrito, range e expiração', async () => {
    assert.equal(
      (
        await request(
          'delivery',
          null,
          {},
          { ...session, 'x-session-id': 'fake' },
        )
      ).status,
      404,
    )
    const { url } = await (await request('delivery', null, {}, session)).json()
    const stream = await mf.dispatchFetch(origin + url, {
      headers: { range: 'bytes=0-99' },
    })
    assert.equal(stream.status, 206)
    assert.equal((await stream.arrayBuffer()).byteLength, 100)
    await db.prepare('UPDATE links SET expires=1').run()
    assert.equal((await mf.dispatchFetch(origin + url)).status, 404)
    assert.equal((await request('admin/retry', admin, { id })).status, 200)
    assert.equal((await request('admin/retry', admin, { id })).status, 409)
  })

  await t.test(
    'revisão, teste autorizado e exclusão por retenção',
    async () => {
      job = await claim()
      assert.equal(
        (await act('fail', { manual: true, reason: 'budget' })).status,
        200,
      )
      assert.equal(await claim(), null)
      assert.equal(
        (
          await request('admin/test', admin, {
            child_name: 'Ana Júlia',
            child_age: 5,
          })
        ).status,
        201,
      )
      const demo = await claim()
      assert.equal(demo.order.child_name, 'Ana Júlia')
      const report = await (await request('admin/orders', admin)).json()
      assert.equal(report.totals.total, 1)
      assert.equal(report.totals.paid, 0)
      assert.equal(report.totals.revenue, 0)
      assert.equal(report.totals.sandbox_paid, 1)
      assert.equal(report.rows.find(r=>r.id===id).live_payment,0)
      assert.equal(report.production.attention,1)
      assert.equal(report.production.running,1)
      assert.equal((await request('admin/detail',mac,{id})).status,401)
      const details=await (await request('admin/detail',admin,{id})).json()
      assert.equal(details.child,'Miguel')
      assert.equal(details.email,'test@example.org')
      assert.equal('session' in details,false)
      assert.equal((await request('checkout', null, fields, {'x-order-id':crypto.randomUUID()})).status,503)
      assert.equal((await request('pix', null, fields, {'x-order-id':crypto.randomUUID()})).status,503)
      assert.equal(
        report.rows.find((row) => row.id === id).stage,
        'manual_review',
      )
      await db.prepare('UPDATE orders SET expires=1').run()
      await db.prepare('UPDATE assets SET expires=1').run()
      await (await mf.getWorker()).scheduled()
      assert.equal(
        (await db.prepare('SELECT COUNT(*) n FROM jobs').first()).n,
        0,
      )
      assert.equal(
        (await (await mf.getR2Bucket('VIDEOS')).list()).objects.length,
        0,
      )
    },
  )

  await t.test('checkout live fechado ao público, sessão Stripe real somente via admin',async()=>{
    const cfg=await (await request('checkout/config',null,{}, {},'GET')).json()
    assert.deepEqual(cfg,{card:false,pix:false})
    const order=crypto.randomUUID(), h={'x-order-id':order}
    assert.equal((await request('checkout',null,fields,h)).status,503)
    assert.equal((await request('admin/live-card',null,fields,h)).status,401)
    const previous=crypto.randomUUID()
    await db.prepare("INSERT INTO orders(id,method,amount,details,created,expires,checkout_mode) VALUES(?,'stripe',100,?,?,?,'live')").bind(previous,JSON.stringify(fields),Date.now(),Date.now()+600000).run()
    assert.equal((await request('admin/live-card',admin,fields,{'x-order-id':previous})).status,409)
    const first=await request('admin/live-card',admin,fields,h)
    assert.equal(first.status,200,await first.clone().text())
    const {id:provider}=await first.json()
    assert.equal(provider,'cs_live_fixture')
    assert.equal((await request('admin/live-card',admin,fields,h)).status,200)
    assert.equal(cardCreates,1)
    const row=await db.prepare('SELECT checkout_mode,live_payment,paid,amount FROM orders WHERE id=?').bind(order).first()
    assert.deepEqual(row,{checkout_mode:'live',live_payment:0,paid:null,amount:2490})
    const obj={id:provider,metadata:{product:'magia-do-noel'},client_reference_id:order,livemode:true,mode:'payment',currency:'brl',amount_total:2490,status:'complete',payment_status:'paid',payment_intent:'pi_live_fixture'}
    const notify=async(object,livemode=true,type='checkout.session.completed',secret=liveSecret)=>{
      const ev={livemode,type,data:{object}}
      return request('webhooks/stripe-live',null,ev,{'stripe-signature':Stripe.webhooks.generateTestHeaderString({payload:JSON.stringify(ev),secret})})
    }
    assert.equal((await notify(obj,true,'checkout.session.completed','whsec_wrong')).status,400)
    assert.equal((await notify({...obj,amount_total:1})).status,400)
    assert.equal((await notify({...obj,livemode:false},false)).status,200)
    assert.equal((await notify({...obj,payment_status:'unpaid'})).status,200)
    assert.equal((await db.prepare('SELECT count(*) n FROM jobs').first()).n,0)
    for(let i=0;i<2;i++)assert.equal((await notify(obj)).status,200)
    assert.equal((await db.prepare('SELECT count(*) n FROM jobs').first()).n,1)
    const session={'x-order-id':order,'x-session-id':provider}
    assert.deepEqual(await (await request('checkout/status',null,{},session)).json(),{paid:true,status:'paid',live:true,amount:2490})
    assert.equal((await request('checkout/status',null,{}, {...session,'x-session-id':'wrong'})).status,404)
    assert.equal((await notify({payment_intent:'pi_live_fixture'},true,'charge.refunded')).status,200)
    assert.equal((await db.prepare('SELECT status FROM orders WHERE id=?').bind(order).first()).status,'refunded')
    assert.equal(await claim(),null)
  })
  await t.test('InfinitePay: link único, comprovação independente, retorno, idempotência e estorno manual',async()=>{
    const order=crypto.randomUUID(), h={'x-order-id':order}
    assert.equal((await request('pix',null,fields,h)).status,503)
    const first=await request('admin/live-pix',admin,fields,h)
    assert.equal(first.status,200,await first.clone().text())
    const link=await first.json()
    assert.equal(link.gateway,'infinitepay')
    assert.equal(link.url,'https://checkout.infinitepay.com.br/pay/1')
    assert.equal((await request('admin/live-pix',admin,fields,h)).status,200)
    assert.equal(pixCreates,1)
    const row=await db.prepare('SELECT * FROM orders WHERE id=?').bind(order).first()
    assert.notEqual(row.provider_order,order)
    assert.notEqual(row.provider_order,link.id)
    const p=pixOrders.get(row.provider_order)
    const event={order_nsu:row.provider_order,invoice_slug:p.slug,transaction_nsu:p.transaction,amount:2490}
    const hook=ev=>request('webhooks/infinitepay',null,ev)
    const session={...h,'x-session-id':link.id}
    assert.equal((await request('webhooks/abacatepay-live',null,{})).status,410)
    assert.equal((await hook({})).status,400)
    assert.equal((await hook(event)).status,400) // untrusted payload, unpaid
    assert.equal((await request('checkout/status',null,{},session)).status,200)
    assert.equal((await db.prepare('SELECT live_payment FROM orders WHERE id=?').bind(order).first()).live_payment,0)
    p.paid=true
    p.amount=1
    assert.equal((await hook(event)).status,400) // incorrect amount from provider
    p.amount=2490
    p.paid_amount=1
    assert.equal((await hook(event)).status,400)
    p.paid_amount=2490
    assert.equal((await hook({...event,transaction_nsu:'wrong'})).status,400)
    assert.equal((await request('checkout/status',null,{order_nsu:row.provider_order,slug:p.slug,transaction_nsu:p.transaction},{...session,'x-session-id':row.provider_order})).status,404)
    for(let i=0;i<2;i++)assert.equal((await hook(event)).status,200)
    assert.equal((await db.prepare('SELECT live_payment FROM orders WHERE id=?').bind(order).first()).live_payment,1)
    assert.equal((await db.prepare('SELECT count(*) n FROM jobs WHERE id=?').bind(order).first()).n,1)
    assert.equal((await claim()).order.order_id,order)
    const other=crypto.randomUUID(), h2={'x-order-id':other}
    const second=await (await request('admin/live-pix',admin,fields,h2)).json()
    const row2=await db.prepare('SELECT * FROM orders WHERE id=?').bind(other).first()
    const p2=pixOrders.get(row2.provider_order)
    p2.paid=true
    p2.capture_method='credit_card'
    p2.paid_amount=2700 // installments can increase customer total
    const proof={order_nsu:row2.provider_order,slug:p2.slug,transaction_nsu:p2.transaction}
    const session2={...h2,'x-session-id':second.id}
    assert.equal((await request('checkout/status',null,proof,session)).status,200) // paid old order only
    assert.equal((await request('checkout/status',null,{...proof,transaction_nsu:p.transaction},session2)).status,400)
    assert.deepEqual(await (await request('checkout/status',null,proof,session2)).json(),{paid:true,status:'paid',live:true,amount:2490})
    assert.equal((await db.prepare('SELECT provider_capture FROM orders WHERE id=?').bind(other).first()).provider_capture,'credit_card')
    assert.equal((await request('admin/infinitepay-refund',null,{id:other})).status,401)
    assert.equal((await request('admin/infinitepay-refund',admin,{id:other})).status,200)
    assert.equal((await db.prepare('SELECT status FROM orders WHERE id=?').bind(other).first()).status,'refunded')
    assert.equal((await claim()),null)
  })
})
