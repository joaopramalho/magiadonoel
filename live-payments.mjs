import Stripe from 'stripe'
import { createHmac, timingSafeEqual } from 'node:crypto'
import { form } from './form.mjs'
import { theme } from './product.ts'

const product = 'magia-do-noel'
const amount = Math.round(theme.price * 100)
const orderId = /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/
const abacatePublicKey = 't9dXRhHHo3yDEj5pVDYz0frf7q6bMKyMRmxxCPIPp3RCplBfXRxqlC6ZpiWmOqj4L63qEaeUOtrCI8P0VMUgo6iIga2ri9ogaHFs0WIIywSMg0q7RmBfybe1E5XJcfC4IW3alNqym0tXoAKkzvfEjZxV6bE0oG2zJrNNYmUCKZyV0KZ3JS8Votf9EAWWYdiDkMkpbMdPggfh1EqHlVkMiTady6jOR3hyzGEHrIz2Ret0xHKMbiqkr9HS1JhNHDX9'
const headers = { 'Cache-Control':'private, no-store', 'X-Content-Type-Options':'nosniff' }
const json = (status, value) => Response.json(value, {status, headers})
const fail = (status, error) => json(status, {error})
const sql = (env, query, ...args) => env.DB.prepare(query).bind(...args)
const rowById = (env,id) => sql(env,"SELECT * FROM orders WHERE id=? AND checkout_mode='live' AND expires>?",id,Date.now()).first()
const rowBySession = (env,id) => sql(env,"SELECT * FROM orders WHERE session=? AND checkout_mode='live' AND expires>?",id,Date.now()).first()
const safeEqual = (a,b) => typeof a==='string' && typeof b==='string' && Buffer.byteLength(a)===Buffer.byteLength(b) && timingSafeEqual(Buffer.from(a),Buffer.from(b))

function productionOrigin(env) {
  try {
    const u = new URL(env.PUBLIC_ORIGIN)
    return u.protocol === 'https:' && u.pathname==='/' && !u.search && !u.hash && !u.username && !u.password ? u.origin : ''
  } catch { return '' }
}
export function paymentConfig(env, origin) {
  const production = !!productionOrigin(env) && productionOrigin(env)===origin
  const cardReady = production && /^(rk|sk)_live_\S+$/.test(env.STRIPE_LIVE_KEY||'') && /^whsec_\S+$/.test(env.STRIPE_LIVE_WEBHOOK_SECRET||'')
  const pixReady = production && /^abc_prod_\S+$/.test(env.ABACATEPAY_LIVE_KEY||'') && (env.ABACATEPAY_LIVE_WEBHOOK_SECRET||'').length>=32
  const emailReady = !!(env.RESEND_API_KEY && env.EMAIL_FROM)
  const open = env.PAYMENTS_PUBLIC_OPEN==='true' && emailReady
  return { cardReady, pixReady, card:open&&cardReady, pix:open&&pixReady }
}
function stripe(env) {
  if (!/^(rk|sk)_live_\S+$/.test(env.STRIPE_LIVE_KEY||'')) throw Error('configuration')
  return new Stripe(env.STRIPE_LIVE_KEY,{timeout:8000,maxNetworkRetries:1})
}
async function abacate(env, path, data) {
  if (!/^abc_prod_\S+$/.test(env.ABACATEPAY_LIVE_KEY||'')) throw Error('configuration')
  const result = await fetch('https://api.abacatepay.com/v2/transparents/'+path,{
    method:data?'POST':'GET',redirect:'manual',signal:AbortSignal.timeout(10000),
    headers:{Authorization:'Bearer '+env.ABACATEPAY_LIVE_KEY,'Content-Type':'application/json'},
    ...(data?{body:JSON.stringify(data)}:{})
  })
  if(!result.ok) throw Error('provider')
  const response=await result.json()
  if(response.success!==true||!response.data) throw Error('provider')
  return response.data
}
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
function pixMatches(p,row) {
  return p && typeof p.id==='string' && p.id.startsWith('pix_char_') && (!row.session||p.id===row.session) &&
    p.devMode===false && p.amount===row.amount && p.externalId===row.id && row.method==='pix'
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
async function pixReconcile(env,row,p) {
  if(!pixMatches(p,row)) return false
  if(p.status==='PAID') await confirm(env,row,p.id,p.id)
  else if(['EXPIRED','CANCELLED'].includes(p.status)) await expire(env,row)
  return true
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
async function pixWebhook(req,env,raw) {
  if((env.ABACATEPAY_LIVE_WEBHOOK_SECRET||'').length<32)return fail(503,'configuration')
  const signature=createHmac('sha256',abacatePublicKey).update(raw).digest('base64')
  if(!safeEqual(req.headers.get('x-webhook-secret'),env.ABACATEPAY_LIVE_WEBHOOK_SECRET)||!safeEqual(req.headers.get('x-webhook-signature'),signature))return fail(401,'signature')
  let evt
  try{evt=JSON.parse(raw.toString('utf8'))}catch{return fail(400,'payload')}
  if(evt.devMode!==false||evt.apiVersion!==2||!['transparent.completed','transparent.refunded','transparent.disputed','transparent.lost'].includes(evt.event))return json(200,{ignored:true})
  const p=evt.data?.transparent
  if(!orderId.test(p?.externalId||'')||evt.data?.payerInformation?.method!=='PIX')return json(200,{ignored:true})
  const row=await rowById(env,p.externalId)
  if(!row)return json(200,{ignored:true})
  if(!pixMatches(p,row))return fail(400,'mismatch')
  // The published HMAC key is public. Independently verify the actual
  // payment with our private production API key before granting fulfillment.
  const current=await abacate(env,'get?id='+encodeURIComponent(p.id))
  if(!pixMatches(current,row))return fail(400,'mismatch')
  if(current.status==='REFUNDED')await hold(env,row,'refunded')
  else if(current.status==='UNDER_DISPUTE')await hold(env,row,'disputed')
  else if(!await pixReconcile(env,row,current))return fail(400,'mismatch')
  return json(200,{received:true})
}
async function create(req,env,method,test=false) {
  const origin=productionOrigin(env)
  const config=paymentConfig(env,new URL(req.url).origin)
  if(!origin||req.headers.get('origin')!==origin)return fail(403,'origin')
  if(!(method==='stripe'?(test?config.cardReady:config.card):(test?config.pixReady:config.pix)))return fail(503,'configuration')
  const id=req.headers.get('x-order-id')
  if(!orderId.test(id||''))return fail(400,'order')
  let details
  try{details=JSON.stringify(form.parse(JSON.parse((await readRaw(req,8192)).toString('utf8'))))}catch{return fail(400,'form')}
  const now=Date.now(), expires=now+86400000*Math.min(90,Math.max(1,Number(env.RETENTION_DAYS)||7))
  const reserve=await sql(env,`INSERT OR IGNORE INTO orders(id,method,amount,details,created,expires,checkout_mode)
    VALUES(?,?,?,?,?,?,'live')`,id,method,amount,details,now,expires).run()
  const row=await rowById(env,id)
  if(!row||row.method!==method||row.details!==details||row.status!=='pending')return fail(409,'conflict')
  if(row.response)return json(200,JSON.parse(row.response))
  // Pix only promises deduplication while a charge is pending; never issue
  // another charge for an ambiguous create. Stripe provides durable idempotency.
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
    response={id:s.id,url:s.url,live:true}
  } else {
    const p=await abacate(env,'create',{method:'PIX',data:{amount,externalId:id,expiresIn:900,description:theme.name,metadata:{product}}})
    if(!pixMatches(p,row)||p.status!=='PENDING'||typeof p.brCode!=='string'||typeof p.brCodeBase64!=='string'||!p.expiresAt)return fail(502,'mismatch')
    response={id:p.id,code:p.brCode,image:p.brCodeBase64,expiresAt:p.expiresAt,live:true}
  }
  await sql(env,"UPDATE orders SET session=?,response=? WHERE id=? AND checkout_mode='live' AND session IS NULL AND status='pending'",response.id,JSON.stringify(response),id).run()
  const saved=await rowById(env,id)
  return saved?.response?json(200,JSON.parse(saved.response)):fail(409,'conflict')
}
async function status(req,env,row) {
  if(req.headers.get('origin')!==productionOrigin(env))return fail(403,'origin')
  if(!row.session||req.headers.get('x-session-id')!==row.session)return fail(404,'session')
  if(row.status==='pending') {
    const ok=row.method==='stripe'?await stripeReconcile(env,row,await stripe(env).checkout.sessions.retrieve(row.session)):
      await pixReconcile(env,row,await abacate(env,'get?id='+encodeURIComponent(row.session)))
    if(!ok)return fail(502,'mismatch')
  }
  const final=await rowById(env,row.id)
  return json(200,{paid:final?.status==='paid'&&final?.live_payment===1,status:final?.status||'expired',live:final?.live_payment===1})
}
export async function livePayment(req,env,path,{admin=false}={}) {
  // Never use live credentials on a Workers preview or alternate domain.
  if(new URL(req.url).origin!==productionOrigin(env))return fail(403,'origin')
  try {
    if(path==='/api/checkout/config')return json(200,(({card,pix})=>({card,pix}))(paymentConfig(env,new URL(req.url).origin)))
    if(path==='/api/webhooks/stripe-live')return await stripeWebhook(req,env,await readRaw(req,524288))
    if(path==='/api/webhooks/abacatepay-live')return await pixWebhook(req,env,await readRaw(req,524288))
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
