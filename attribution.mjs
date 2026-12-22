const clean=(v,max=200)=>typeof v==='string'?v.trim().slice(0,max).replace(/[\u0000-\u001f\u007f]/g,'')||null:null
export function sanitizeAttribution(input){
  if(!input||typeof input!=='object')return null
  const a={
    utm_source:clean(input.utm_source,100),utm_medium:clean(input.utm_medium,100),
    utm_campaign:clean(input.utm_campaign,150),utm_content:clean(input.utm_content,150),
    fbclid:clean(input.fbclid,300),referrer:clean(input.referrer,500),
  }
  // Referrer: keep origin+path only, never query (may carry personal tokens).
  if(a.referrer){try{const u=new URL(a.referrer);a.referrer=(u.origin+u.pathname).slice(0,500)}catch{a.referrer=null}}
  if(!Object.values(a).some(Boolean))return {utm_source:null,utm_medium:null,utm_campaign:null,utm_content:null,fbclid:null,referrer:null,channel:'direto'}
  const src=(a.utm_source||'').toLowerCase(),med=(a.utm_medium||'').toLowerCase()
  let channel='organico'
  if(/afiliad|affiliate|parceir/.test(src+' '+med))channel='afiliada'
  else if(a.fbclid||['meta','facebook','instagram','fb','ig','paid_social'].includes(src)||med==='paid_social')channel='meta'
  else if(src)channel=src.slice(0,50)
  else if(!a.referrer)channel='direto'
  return {...a,channel}
}
export function attributionFromHeader(req){
  try{
    const raw=req.headers.get('x-noel-attribution')
    if(!raw||raw.length>4000)return null
    return sanitizeAttribution(JSON.parse(decodeURIComponent(raw)))
  }catch{return null}
}
export async function rememberAttribution(req,env,id){
  const a=attributionFromHeader(req)
  if(!a)return
  try{
    await env.DB.prepare(`INSERT OR IGNORE INTO order_attribution(order_id,utm_source,utm_medium,utm_campaign,utm_content,fbclid,referrer,channel,captured_at) VALUES(?,?,?,?,?,?,?,?,?)`)
      .bind(id,a.utm_source,a.utm_medium,a.utm_campaign,a.utm_content,a.fbclid,a.referrer,a.channel,Date.now()).run()
  }catch{/* Migration 0006 may not be applied yet; attribution must never break checkout. */}
}
