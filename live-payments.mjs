import Stripe from 'stripe'
import { form } from './form.mjs'
import { theme } from './product.ts'
import { rememberMarketing } from './meta-conversions.mjs'
import { rememberAttribution } from './attribution.mjs'

const product = 'magia-do-noel'
const amount = Math.round(theme.price * 100)
const orderId = /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/
const headers = { 'Cache-Control':'private, no-store', 'X-Content-Type-Options':'nosniff' }
const json = (status, value) => Response.json(value, {status, headers})
const fail = (status, error) => json(status, {error})
const sql = (env, query, ...args) => env.DB.prepare(query).bind(...args)
const rowById = (env,id) => sql(env,"SELECT * FROM orders WHERE id=? AND checkout_mode='live' AND expires>?",id,Date.now()).first()

function productionOrigin(env) {
  try {
    const u = new URL(env.PUBLIC_ORIGIN)
    return u.protocol === 'https:' && u.pathname==='/' && !u.search && !u.hash && !u.username && !u.password ? u.origin : ''
  } catch { return '' }
}
export function paymentConfig(env, origin, saleAmount=amount) {
  const production = !!productionOrigin(env) && productionOrigin(env)===origin
  const cardReady = production && /^(rk|sk)_live_\S+$/.test(env.STRIPE_LIVE_KEY||'') && /^whsec_\S+$/.test(env.STRIPE_LIVE_WEBHOOK_SECRET||'')
  const pixReady = production && infiniteReady(env)
  const emailReady = !!(env.RESEND_API_KEY && env.EMAIL_FROM)
  // A temporary R$ 1 sale must never remain publicly open indefinitely.
  // The normal public launch switch is ignored at the test price.
  const testUntil = Number(env.PAYMENTS_TEST_UNTIL||0)
  const open = emailReady && (saleAmount===100
    ? Number.isSafeInteger(testUntil) && Date.now()<testUntil
    : env.PAYMENTS_PUBLIC_OPEN==='true')
  return { cardReady, pixReady, card:open&&cardReady, pix:open&&pixReady }
}
function stripe(env) {
  if (!/^(rk|sk)_live_\S+$/.test(env.STRIPE_LIVE_KEY||'')) throw Error('configuration')
  return new Stripe(env.STRIPE_LIVE_KEY,{timeout:8000,maxNetworkRetries:1})
}
function infiniteReady(env) {
  return /^inchk_\S+$/.test(env.INFINITEPAY_API_KEY||'') &&
    typeof env.INFINITEPAY_HANDLE==='string' && /^[^$\s]{1,80}$/.test(env.INFINITEPAY_HANDLE)
}
async function infinite(env, endpoint, data) {
  if(!infiniteReady(env))throw Error('configuration')
  const result=await fetch('https://api.checkout.infinitepay.io/'+endpoint,{
    method:'POST',redirect:'manual',signal:AbortSignal.timeout(10000),
    headers:{'X-Api-Key':env.INFINITEPAY_API_KEY,'Content-Type':'application/json'},
    body:JSON.stringify({handle:env.INFINITEPAY_HANDLE,...data})
  })
  if(!result.ok)throw Error('provider')
  return await result.json()
}
function validInfiniteUrl(value) {
  try{
    const u=new URL(value)
    return ['https://checkout.infinitepay.com.br','https://checkout.infinitepay.io'].includes(u.origin)&&!u.username&&!u.password&&u.pathname!=='/'
  }catch{return false}
}
const providerField=value=>typeof value==='string'&&/^[A-Za-z0-9_.:-]{1,200}$/.test(value)
async function readRaw(req, limit) {
  const reader=req.body?.getReader()
  if(!reader) throw Error('body')
  let length=0; const chunks=[]
  while(true) {
    const {done,value}=await reader.read()
    if(done) break
    length+=value.byteLength
    if(length>limit){await reader.cancel();throw Error('size')}
    chunks.push(Buffer.from(value))
  }
  return Buffer.concat(chunks)
}
function stripeMatches(s,row) {
  return s && typeof s.id==='string' && s.id.startsWith('cs_live_') && (!row.session||s.id===row.session) &&
    s.livemode===true && s.mode==='payment' && s.currency==='brl' && s.amount_total===row.amount &&
    s.client_reference_id===row.id && s.metadata?.product===product && row.method==='stripe'
}
// One atomic update sets paid and live_payment, invoking the D1 on_paid
// trigger at most once. Out-of-order pending/expired events cannot undo paid.
async function confirm(env,row,session,providerPayment=null) {
  await sql(env,`UPDATE orders SET status='paid',paid=?,live_payment=1,
    session=coalesce(session,?),provider_payment=coalesce(provider_payment,?),response=NULL
    WHERE id=? AND checkout_mode='live' AND authorized_test=0 AND paid IS NULL
    AND status IN ('pending','expired') AND (session IS NULL OR session=?) AND expires>?`,
    Date.now(),session,providerPayment,row.id,session,Date.now()).run()
}
async function expire(env,row) {
  await sql(env,"UPDATE orders SET status='expired',response=NULL WHERE id=? AND checkout_mode='live' AND paid IS NULL AND status='pending'",row.id).run()
}
async function stripeReconcile(env,row,s,eventType='') {
  if(!stripeMatches(s,row)) return false
  if(s.status==='complete'&&s.payment_status==='paid') {
    await confirm(env,row,s.id,typeof s.payment_intent==='string'?s.payment_intent:s.payment_intent?.id||null)
  } else if(s.status==='expired'||eventType==='checkout.session.async_payment_failed') await expire(env,row)
  return true
}
// The webhook is unsigned. Treat its identifiers only as lookup hints.
async function infiniteReconcile(env,row,hint) {
  if(row.method!=='pix'||!row.provider_order||hint.order_nsu!==row.provider_order||
     !providerField(hint.slug)||!providerField(hint.transaction_nsu)||!row.session)return false
  const transaction='infinitepay:'+hint.transaction_nsu
  if(row.provider_payment)return row.provider_payment===transaction&&row.provider_invoice===hint.slug
  const current=await infinite(env,'payment_check',{
    order_nsu:row.provider_order,transaction_nsu:hint.transaction_nsu,slug:hint.slug
  })
  if(current?.success!==true||current?.paid!==true)return false
  if(current.amount!==row.amount||!Number.isInteger(current.paid_amount)||current.paid_amount<row.amount||
     !['pix','credit_card'].includes(current.capture_method))return false
  // A transaction may settle only one order. The unique partial index also
  // protects concurrent callbacks; a repeated genuine callback is harmless.
  await sql(env,`UPDATE orders SET status='paid',paid=?,live_payment=1,
    provider_payment=?,provider_invoice=?,provider_capture=?,response=NULL
    WHERE id=? AND checkout_mode='live' AND authorized_test=0 AND paid IS NULL
    AND status IN ('pending','expired') AND provider_order=? AND expires>?
    AND NOT EXISTS(SELECT 1 FROM orders WHERE provider_payment=? AND id!=?)`,
    Date.now(),transaction,hint.slug,current.capture_method,row.id,row.provider_order,Date.now(),transaction,row.id).run()
  const final=await rowById(env,row.id)
  return final?.provider_payment===transaction&&final?.provider_invoice===hint.slug
}
// Refund/dispute notification flags a paid order for manual review, never
// initiates a refund. Pending production is prevented by the claim guard.
async function hold(env,row,reason) {
  await env.DB.batch([
    sql(env,"UPDATE orders SET status=? WHERE id=? AND checkout_mode='live' AND status IN ('paid','pending','expired','disputed')",reason,row.id),
    sql(env,"UPDATE jobs SET stage='manual_review',reason=?,lease=NULL,until_ms=NULL,ended=? WHERE id=? AND stage!='ready'",reason,Date.now(),row.id)
  ])
}
async function stripeWebhook(req,env,raw) {
  if(!env.STRIPE_LIVE_WEBHOOK_SECRET) return fail(503,'configuration')
  let evt
  try {evt=await Stripe.webhooks.constructEventAsync(raw,req.headers.get('stripe-signature'),env.STRIPE_LIVE_WEBHOOK_SECRET)} catch {return fail(400,'signature')}
  if(evt.livemode!==true) return json(200,{ignored:true})
  const s=evt.data?.object
  if(['charge.refunded','charge.dispute.created'].includes(evt.type)) {
    const pi=typeof s?.payment_intent==='string'?s.payment_intent:s?.payment_intent?.id
    if(!pi)return json(200,{ignored:true})
    const row=await sql(env,"SELECT * FROM orders WHERE provider_payment=? AND checkout_mode='live' AND method='stripe' AND expires>?",pi,Date.now()).first()
    if(row) await hold(env,row,evt.type==='charge.refunded'?'refunded':'disputed')
    return json(200,{received:true})
  }
  if(!['checkout.session.completed','checkout.session.expired','checkout.session.async_payment_succeeded','checkout.session.async_payment_failed'].includes(evt.type)||
    s?.metadata?.product!==product||!orderId.test(s.client_reference_id||'')) return json(200,{ignored:true})
  const row=await rowById(env,s.client_reference_id)
  if(!row) return json(200,{ignored:true})
  if(!await stripeReconcile(env,row,s,evt.type)) return fail(400,'mismatch')
  return json(200,{received:true})
}
async function infiniteWebhook(req,env,raw) {
  if(!infiniteReady(env))return fail(503,'configuration')
  let event
  try{event=JSON.parse(raw.toString('utf8'))}catch{return fail(400,'payload')}
  if(!orderId.test(event?.order_nsu||'')||!providerField(event?.invoice_slug)||!providerField(event?.transaction_nsu))return fail(400,'payload')
  const row=await sql(env,"SELECT * FROM orders WHERE provider_order=? AND checkout_mode='live' AND method='pix' AND expires>?",event.order_nsu,Date.now()).first()
  if(!row)return json(200,{ignored:true})
  if(!await infiniteReconcile(env,row,{...event,slug:event.invoice_slug}))return fail(400,'unconfirmed')
  return json(200,{success:true})
}
async function create(req,env,method,test=false) {
  const origin=productionOrigin(env)
  const config=paymentConfig(env,new URL(req.url).origin)
  if(!origin||req.headers.get('origin')!==origin)return fail(403,'origin')
  if(!(method==='stripe'?(test?config.cardReady:config.card):(test?config.pixReady:config.pix)))return fail(503,'configuration')
  // Reject stale browser bundles rather than silently charging a new price.
  if(!test&&req.headers.get('x-checkout-amount')!==String(amount))return fail(409,'price_changed')
  const id=req.headers.get('x-order-id')
  if(!orderId.test(id||''))return fail(400,'order')
  let details
  try{details=JSON.stringify(form.parse(JSON.parse((await readRaw(req,8192)).toString('utf8'))))}catch{return fail(400,'form')}
  const now=Date.now(), expires=now+86400000*Math.min(90,Math.max(1,Number(env.RETENTION_DAYS)||7))
  const reserve=await sql(env,`INSERT OR IGNORE INTO orders(id,method,amount,details,created,expires,checkout_mode)
    VALUES(?,?,?,?,?,?,'live')`,id,method,amount,details,now,expires).run()
  const row=await rowById(env,id)
  if(!row||row.method!==method||row.amount!==amount||row.details!==details||row.status!=='pending')return fail(409,'conflict')
  if(!test&&reserve.meta.changes){await rememberMarketing(req,env,id);await rememberAttribution(req,env,id)}
  if(row.response)return json(200,JSON.parse(row.response))
  // Never create a second InfinitePay link for an ambiguous request.
  // Stripe provides durable idempotency.
  if(!reserve.meta.changes&&method==='pix')return fail(409,'creation_pending')
  let response
  if(method==='stripe') {
    const s=await stripe(env).checkout.sessions.create({
      mode:'payment',client_reference_id:id,metadata:{product},
      payment_intent_data:{metadata:{product,order:id}},
      integration_identifier:'magia-noel-viva-qzpwxhsr',
      adaptive_pricing:{enabled:false},
      line_items:[{quantity:1,price_data:{currency:'brl',unit_amount:amount,product_data:{name:theme.product}}}],
      success_url:origin+'/#stripe-success',cancel_url:origin+'/#stripe-cancel'
    },{idempotencyKey:product+'-live-'+id})
    if(!stripeMatches(s,row)||!s.url||new URL(s.url).origin!=='https://checkout.stripe.com')return fail(502,'mismatch')
    response={id:s.id,url:s.url,gateway:'stripe',live:true}
  } else {
    const ref=crypto.randomUUID(), session=crypto.randomUUID()
    const deadline=now+30*60000
    // Reserve private order reference before calling the gateway. The
    // public provider order_nsu is not the browser's delivery credential.
    await sql(env,"UPDATE orders SET provider_order=?,payment_expires=? WHERE id=? AND checkout_mode='live' AND provider_order IS NULL",ref,deadline,id).run()
    const p=await infinite(env,'links',{
      items:[{quantity:1,price:amount,description:theme.product}],
      order_nsu:ref, redirect_url:origin+'/pagamento/retorno',
      webhook_url:origin+'/api/webhooks/infinitepay',
      options:{single_payment:true,valid_until:new Date(deadline).toISOString(),require_delivery_address:false,
        assured_installments:1,payment_methods_enabled:['credit_card','pix']}
    })
    if(!validInfiniteUrl(p?.url))return fail(502,'mismatch')
    response={id:session,url:p.url,gateway:'infinitepay',expiresAt:new Date(deadline).toISOString(),live:true}
  }
  await sql(env,"UPDATE orders SET session=?,response=? WHERE id=? AND checkout_mode='live' AND session IS NULL AND status='pending'",response.id,JSON.stringify(response),id).run()
  const saved=await rowById(env,id)
  return saved?.response?json(200,JSON.parse(saved.response)):fail(409,'conflict')
}
async function status(req,env,row) {
  if(req.headers.get('origin')!==productionOrigin(env))return fail(403,'origin')
  if(!row.session||req.headers.get('x-session-id')!==row.session)return fail(404,'session')
  if(row.status==='pending'||(row.status==='expired'&&row.provider_order)) {
    if(row.method==='stripe'){
      if(!await stripeReconcile(env,row,await stripe(env).checkout.sessions.retrieve(row.session)))return fail(502,'mismatch')
    }else if(row.provider_order){
      let hint={}
      if(req.body)try{hint=JSON.parse((await readRaw(req,8192)).toString('utf8'))}catch{return fail(400,'payload')}
      if(hint?.order_nsu||hint?.transaction_nsu||hint?.slug){
        if(!await infiniteReconcile(env,row,hint))return fail(400,'unconfirmed')
      }else if(row.payment_expires&&Date.now()>row.payment_expires)await expire(env,row)
    }else return fail(409,'legacy_payment')
  }
  const final=await rowById(env,row.id)
  return json(200,{paid:final?.status==='paid'&&final?.live_payment===1,status:final?.status||'expired',live:final?.live_payment===1,amount:final?.amount??null})
}
export async function livePayment(req,env,path,{admin=false}={}) {
  // Never use live credentials on a Workers preview or alternate domain.
  if(new URL(req.url).origin!==productionOrigin(env))return fail(403,'origin')
  try {
    if(path==='/api/checkout/config')return json(200,(({card,pix})=>({card,pix}))(paymentConfig(env,new URL(req.url).origin)))
    if(path==='/api/webhooks/stripe-live')return await stripeWebhook(req,env,await readRaw(req,524288))
    if(path==='/api/webhooks/infinitepay')return await infiniteWebhook(req,env,await readRaw(req,8192))
    if(path==='/api/webhooks/abacatepay-live')return fail(410,'retired')
    if(['/api/checkout','/api/pix','/api/admin/live-card','/api/admin/live-pix'].includes(path))
      return await create(req,env,['/api/pix','/api/admin/live-pix'].includes(path)?'pix':'stripe',admin)
    if(path==='/api/checkout/status') {
      const id=req.headers.get('x-order-id')
      if(!orderId.test(id||''))return fail(400,'order')
      const row=await rowById(env,id)
      return row?await status(req,env,row):null // legacy sandbox handler
    }
    return fail(404,'path')
  } catch {return fail(502,'provider')}
}

// Operator must first verify the refund in the InfinitePay app; payment_check
// does not expose an authenticated refund event.
export async function recordInfiniteRefund(env,id) {
  if(!orderId.test(id||''))return false
  const row=await rowById(env,id)
  if(!row||row.status!=='paid'||!row.provider_payment?.startsWith('infinitepay:'))return false
  await hold(env,row,'refunded')
  return true
}
