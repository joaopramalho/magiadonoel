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

// The email only includes the first name in the body. Never put it in a URL or subject.
export function message(origin, token, expires, details = {}, support = '') {
  const url = origin + '/api/watch/' + token
  const raw = details.name || details.child_name
  const first = typeof raw === 'string' ? raw.normalize('NFC').trim().split(/\s+/)[0] : ''
  const name = /^[\p{L}][\p{L}\p{M}’'-]{0,29}$/u.test(first) ? first : ''
  const title = name ? 'Uma surpresa para ' + name + '!' : 'A surpresa está pronta!'
  const date = new Date(expires).toLocaleString('pt-BR', {
    timeZone:'America/Sao_Paulo', day:'2-digit', month:'2-digit', year:'numeric',
    hour:'2-digit', minute:'2-digit', hour12:false,
  }).replace(',', ' às')
  const contact = /^[a-z0-9._+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(support) ? support : ''
  const note = 'Se puder, grave a reação ao ouvir o próprio nome. É uma lembrança para guardar.'
  const privateNote = 'Quem tiver este link poderá assistir. Compartilhe apenas com pessoas de confiança.'
  const preheader = 'Seu vídeo está pronto. Assista em família e baixe uma cópia para guardar.'
  return {
    subject: 'Chegou sua mensagem do Papai Noel 🎄',
    text: [
      'Magia do Noel', title, note, 'Assistir ao vídeo: ' + url,
      'Baixar o vídeo: ' + url + '?download=1',
      'Disponível até ' + date + ' (horário de Brasília). ' + privateNote,
      'Dúvidas frequentes: ' + origin + '/#duvidas',
      ...(contact ? ['Atendimento: ' + contact] : []),
    ].join('\n\n'),
    html: `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light"><title>Magia do Noel</title>
<style>
@media only screen and (max-width:520px){
  .shell{padding:0!important}.paper{border-radius:0!important}
  .letter{padding:24px 20px 22px!important}.headline{font-size:30px!important;line-height:36px!important}
  .footer{padding:18px 20px 24px!important}.brand{padding:15px 0!important;font-size:24px!important}
}
</style></head>
<body style="margin:0;padding:0;background:#f2ecdf;color:#352b24;font-family:Arial,sans-serif">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all">${preheader}</div>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" bgcolor="#f2ecdf">
<tr><td align="center" class="shell" style="padding:26px 12px">
<!--[if mso]><table role="presentation" width="560" cellspacing="0" cellpadding="0"><tr><td><![endif]-->
<table role="presentation" width="100%" class="paper" cellspacing="0" cellpadding="0" border="0" bgcolor="#fffaf1" style="max-width:560px;border-radius:16px;overflow:hidden">
<tr><td align="center" bgcolor="#143f34" class="brand" style="padding:19px 0;color:#fff9eb;font:bold 27px/32px Georgia,serif;border-bottom:3px solid #d1ac65">
<span style="color:#e5c27c;font-size:19px">✦</span>&nbsp; Magia do Noel &nbsp;<span style="color:#e5c27c;font-size:19px">✦</span></td></tr>
<tr><td align="center" bgcolor="#143f34"><a href="${url}" style="color:#fff9eb;text-decoration:none">
<img src="${origin}/cartinha-noel.jpg" alt="Papai Noel com a sua cartinha" width="560" style="border:0;display:block;width:100%;max-width:560px;height:auto;font:16px/32px Arial,sans-serif;color:#fff9eb"></a></td></tr>
<tr><td align="center" class="letter" style="padding:28px 38px 24px">
<h1 class="headline" style="font:normal 36px/43px Georgia,serif;color:#133e33;margin:0 0 12px;overflow-wrap:anywhere">${name ? 'Uma surpresa para <strong style="color:#a41729">' + name + '!</strong>' : title}</h1>
<p style="font:17px/25px Arial,sans-serif;color:#493b31;margin:0 0 22px">${note}</p>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
<tr><td bgcolor="#ac172a" align="center" style="border-radius:10px;mso-padding-alt:16px 12px">
<a href="${url}" style="display:block;padding:16px 12px;color:#ffffff;font:bold 19px/24px Arial,sans-serif;text-decoration:none">Assistir ao vídeo</a></td></tr>
<tr><td height="12" style="height:12px;font-size:0;line-height:0">&nbsp;</td></tr>
<tr><td align="center" style="border:1px solid #9fafa0;border-radius:10px;mso-padding-alt:13px 10px">
<a href="${url}?download=1" style="display:block;padding:13px 10px;color:#154336;font:bold 17px/24px Arial,sans-serif;text-decoration:none">Baixar para guardar</a></td></tr></table>
<p style="margin:22px 0 0;font:italic 22px/28px Georgia,serif;color:#174437">Feliz Natal! <span style="color:#a47730">✦</span></p>
</td></tr>
<tr><td class="footer" align="center" style="padding:20px 34px 24px;border-top:1px solid #e3d5bc;color:#584c40;background:#f9f2e6;font:15px/22px Arial,sans-serif">
Disponível até <strong>${date}</strong> (horário de Brasília).
<p style="margin:8px 0 14px">${privateNote}</p>
<a href="${origin}/#duvidas" style="color:#194a3c;font-weight:bold;text-decoration:underline">Dúvidas frequentes</a>${contact ? ' &nbsp;·&nbsp; <a href="mailto:' + contact + '" style="color:#194a3c;font-weight:bold;text-decoration:underline">Falar com a gente</a>' : ''}
</td></tr></table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr></table></body></html>`,
  }
}

export async function dispatchMail(env, id, send = fetch) {
  const now = Date.now()
  const row = await sql(env, `UPDATE video_mail SET state='sending', available=?,
    attempts=attempts+1, first_try=coalesce(first_try,?)
    WHERE job=? AND available<=? AND state IN ('pending','sending')
    AND EXISTS (SELECT 1 FROM jobs j JOIN orders o ON o.id=j.id
      WHERE j.id=video_mail.job AND j.stage='ready' AND o.expires>?
      AND ((o.paid IS NOT NULL AND o.status='paid') OR o.authorized_test=1)) RETURNING *`,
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
      method:'POST', redirect:'manual', signal:AbortSignal.timeout(10000),
      headers:{Authorization:'Bearer '+env.RESEND_API_KEY,'Content-Type':'application/json',
        'Idempotency-Key':'video/'+id+'/'+row.nonce},
      body:JSON.stringify({from:'Magia do Noel <'+env.EMAIL_FROM+'>',to:[to],
         ...(valid(env.SUPPORT_EMAIL) ? { reply_to:env.SUPPORT_EMAIL } : {}),
         ...message(env.PUBLIC_ORIGIN,token,order.expires,JSON.parse(order.details || '{}'),env.SUPPORT_EMAIL)}),
    })
    // Older workerd dates reject redirect:error. Never follow a provider redirect.
    if (response.status >= 300 && response.status < 400) return finish('failed','redirect')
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

