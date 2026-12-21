import { createHash, createHmac } from 'node:crypto'

const sql = (env, query, ...args) => env.DB.prepare(query).bind(...args)
const valid = value => typeof value === 'string' && /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/.test(value)

export function recipient(env, order) {
  if (!env.RESEND_API_KEY || !valid(env.EMAIL_FROM) ||
      !/^https:\/\/[a-z0-9.-]+$/i.test(env.PUBLIC_ORIGIN || '')) return null
  const email = JSON.parse(order.details || '{}')?.email
  if (order.live_payment && order.paid && !order.authorized_test)
    return valid(email) ? email : null
  // No arbitrary recipients on the public payment simulator.
  if (!valid(env.EMAIL_TEST_TO)) return null
  if (order.authorized_test || (order.paid && email === env.EMAIL_TEST_TO))
    return env.EMAIL_TEST_TO
  return null
}

export function message(origin, token, expires) {
  const url = origin + '/api/watch/' + token
  const date = new Date(expires).toLocaleString('pt-BR', {timeZone:'America/Sao_Paulo'})
  const notice = 'Link privado até ' + date + ' (horário de Brasília). Quem tiver o link poderá assistir. Salve uma cópia antes desse prazo.'
  return {
    subject: 'Seu vídeo do Papai Noel está pronto 🎄',
    text: 'A surpresa está pronta!\n\nAssistir ao vídeo: ' + url +
      '\nBaixar o vídeo: ' + url + '?download=1\n\n' + notice,
    html: `<div style="font:18px/1.5 Arial,sans-serif;background:#fffaf2;color:#153f33;padding:28px;text-align:center">
      <p>Magia do Noel</p><h1 style="font: bold 28px Georgia">A surpresa está pronta!</h1>
      <p>Escolha um momento especial para assistir em família.</p>
      <p><a href="${url}" style="display:inline-block;padding:14px 24px;background:#a6192e;color:white;border-radius:10px;text-decoration:none;font-weight:bold">Assistir ao vídeo</a></p>
      <p><a style="color:#153f33" href="${url}?download=1">Baixar o vídeo</a></p>
      <p style="font-size:14px">${notice}</p></div>`,
  }
}

export async function dispatchMail(env, id, send = fetch) {
  const now = Date.now()
  const row = await sql(env, `UPDATE video_mail SET state='sending', available=?,
    attempts=attempts+1, first_try=coalesce(first_try,?)
    WHERE job=? AND available<=? AND state IN ('pending','sending')
    AND EXISTS (SELECT 1 FROM jobs j JOIN orders o ON o.id=j.id
      WHERE j.id=video_mail.job AND j.stage='ready' AND o.expires>?
      AND (o.paid IS NOT NULL OR o.authorized_test=1)) RETURNING *`,
    now+120000, now, id, now, now).first()
  if (!row) return
  const finish = (state, reason=null, next=0) => sql(env,
    "UPDATE video_mail SET state=?,reason=?,available=?,sent=? WHERE job=? AND nonce=? AND attempts=? AND state='sending'",
    state, reason, next, state==='accepted'?Date.now():null, id,row.nonce,row.attempts).run()
  const order = await sql(env,'SELECT details,expires,paid,authorized_test,live_payment FROM orders WHERE id=?',id).first()
  if (!order) return
  const to = recipient(env,order)
  if (!to) return finish('disabled','configuration_or_test')
  if (now-row.first_try >= 23*3600000 || row.attempts>6)
    return finish('failed','retry_limit')
  // Same private link and same Resend key on retries. Only its hash goes in links.
  const token = createHmac('sha256',env.RESEND_API_KEY).update('video/'+id+'/'+row.nonce).digest('hex')
  await sql(env,'INSERT OR IGNORE INTO links(hash,job,expires) VALUES(?,?,?)',
    createHash('sha256').update(token).digest('hex'),id,order.expires).run()
  let reason = 'network'
  try {
    const response = await send('https://api.resend.com/emails', {
      method:'POST', redirect:'error', signal:AbortSignal.timeout(10000),
      headers:{Authorization:'Bearer '+env.RESEND_API_KEY,'Content-Type':'application/json',
        'Idempotency-Key':'video/'+id+'/'+row.nonce},
      body:JSON.stringify({from:'Magia do Noel <'+env.EMAIL_FROM+'>',to:[to],
        ...message(env.PUBLIC_ORIGIN,token,order.expires)}),
    })
    if (response.ok && (await response.json()).id) return finish('accepted')
    reason='http_'+response.status
    if (response.status>=400 && response.status<500 && ![408,409,429].includes(response.status))
      return finish('failed',reason)
  } catch { /* Never log the API key, recipient or private link. */ }
  if (row.attempts>=6) return finish('failed',reason)
  return finish('pending',reason,now+60000*2**(row.attempts-1))
}

export async function retryMail(env) {
  const now=Date.now()
  const due=await sql(env,`SELECT m.job FROM video_mail m JOIN jobs j ON j.id=m.job JOIN orders o ON o.id=m.job
    WHERE m.state IN ('pending','sending') AND m.available<=? AND o.expires>? AND j.stage='ready'
    ORDER BY m.available LIMIT 5`,now,now).all()
  for (const row of due.results) await dispatchMail(env,row.job)
}

export async function resendMail(env,id) {
  const order=await sql(env,`SELECT o.* FROM orders o JOIN jobs j ON j.id=o.id
    WHERE o.id=? AND o.expires>? AND j.stage='ready'`,id,Date.now()).first()
  if (!order || !recipient(env,order)) return false
  return !!(await sql(env,`UPDATE video_mail SET state='pending', attempts=0, first_try=NULL,
    available=0, reason=NULL, sent=NULL, nonce=lower(hex(randomblob(24)))
    WHERE job=? AND state IN ('accepted','disabled','failed') AND coalesce(sent,0)<? RETURNING job`,id,Date.now()-60000).first())
}
