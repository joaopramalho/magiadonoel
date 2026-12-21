// Optional, consent-based Purchase outbox. Never read the order details,
// customer email, payment credentials or personalized video for analytics.
const sql = (env, query, ...args) => env.DB.prepare(query).bind(...args)
const enabled = env => /^\d{6,25}$/.test(env.META_PIXEL_ID || '') && !!env.META_CAPI_ACCESS_TOKEN
const browserCookie = (req, name) => {
  const value = (req.headers.get('cookie') || '').split(';').map(s => s.trim()).find(s => s.startsWith(name+'='))?.slice(name.length+1)
  return typeof value === 'string' && /^fb\.\d+\.\d{10,16}\.[A-Za-z0-9._-]{1,300}$/.test(value) ? value : null
}
export async function purchaseEventId(id) {
  const bytes = await crypto.subtle.digest('SHA-256',new TextEncoder().encode('noel-meta-purchase:'+id))
  return Array.from(new Uint8Array(bytes),v=>v.toString(16).padStart(2,'0')).join('')
}
export async function rememberMarketing(req,env,id) {
  if(!enabled(env) || req.headers.get('x-noel-marketing')!=='yes')return
  // Only technical identifiers from the consenting buyer's browser.
  const ua = req.headers.get('user-agent')?.slice(0,512)
  const ip = req.headers.get('cf-connecting-ip')?.slice(0,64)
  const fbp = browserCookie(req,'_fbp'), fbc=browserCookie(req,'_fbc')
  if(!ua || !(ip||fbp||fbc))return
  try {
    await sql(env,`INSERT OR IGNORE INTO meta_purchases(order_id,fbp,fbc,ua,ip)
      VALUES(?,?,?,?,?)`,id,fbp,fbc,ua,ip||null).run()
  } catch { /* Marketing must never prevent checkout. */ }
}
export async function revokeMarketing(req,env) {
  const id=req.headers.get('x-order-id'), session=req.headers.get('x-session-id')
  if(!id||!session||req.headers.get('origin')!==env.PUBLIC_ORIGIN?.replace(/\/$/,''))return
  try {
    await sql(env,`DELETE FROM meta_purchases WHERE order_id=? AND EXISTS
      (SELECT 1 FROM orders WHERE id=? AND session=?)`,id,id,session).run()
  }catch{}
}
export async function retryMetaPurchases(env) {
  if(!enabled(env))return
  const now=Date.now(), cutoff=now-48*3600000
  // Do not resend late purchases outside the browser/server deduplication window.
  await sql(env,`DELETE FROM meta_purchases WHERE order_id IN (
    SELECT id FROM orders WHERE paid<=? OR status IN ('refunded','disputed'))`,cutoff).run()
  const {results}=await sql(env,`SELECT m.*,o.amount,o.paid FROM meta_purchases m JOIN orders o ON o.id=m.order_id
    WHERE o.checkout_mode='live' AND o.authorized_test=0 AND o.live_payment=1
    AND o.status='paid' AND o.paid>? AND m.next_attempt<=?
    ORDER BY o.paid LIMIT 8`,cutoff,now).all()
  for(const row of results){
    const lease=await sql(env,`UPDATE meta_purchases SET next_attempt=?,attempts=attempts+1
      WHERE order_id=? AND next_attempt<=?`,now+10*60000,row.order_id,now).run()
    if(!lease.meta.changes)continue
    const user_data={client_user_agent:row.ua}
    if(row.ip)user_data.client_ip_address=row.ip
    if(row.fbp)user_data.fbp=row.fbp
    if(row.fbc)user_data.fbc=row.fbc
    try {
      const event={event_name:'Purchase',event_time:Math.floor(row.paid/1000),
        event_id:await purchaseEventId(row.order_id),action_source:'website',
        event_source_url:new URL('/',env.PUBLIC_ORIGIN).href,user_data,
        custom_data:{currency:'BRL',value:row.amount/100}}
      const response=await fetch('https://graph.facebook.com/v25.0/'+env.META_PIXEL_ID+'/events',{
        method:'POST',redirect:'error',signal:AbortSignal.timeout(7000),
        headers:{'Content-Type':'application/json',Authorization:'Bearer '+env.META_CAPI_ACCESS_TOKEN},
        body:JSON.stringify({data:[event]})
      })
      const result=await response.json().catch(()=>null)
      if(response.ok&&result?.events_received===1){
        await sql(env,'DELETE FROM meta_purchases WHERE order_id=?',row.order_id).run()
        continue
      }
    }catch{}
    // Keep errors isolated from payment and mail delivery; retry with backoff.
    await sql(env,'UPDATE meta_purchases SET next_attempt=? WHERE order_id=?',
      Date.now()+Math.min(3600000,300000*2**Math.min(row.attempts,4)),row.order_id).run()
  }
}
