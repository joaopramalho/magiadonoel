import { revokeMarketing, retryMetaPurchases } from './meta-conversions.mjs'
import { dispatchMail, retryMail, resendMail, recipient } from './video-mail.mjs'
import { onRequestGet } from './functions/api/health.js'
import { line } from './form.mjs'
import { paymentHandler } from './payments.mjs'
import { livePayment, paymentConfig, recordInfiniteRefund } from './live-payments.mjs'
import { timingSafeEqual } from 'node:crypto'
import { z } from 'zod'
import { nameSchema } from './services.ts'

const leaseMs = 120000
const privateHeaders = {
  'Cache-Control': 'private, no-store',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'X-Robots-Tag': 'noindex',
}
const json = (body, status = 200) =>
  Response.json(body, { status, headers: privateHeaders })
const error = (code) => json({ error: code }, code)
const sql = (env, q, ...args) => env.DB.prepare(q).bind(...args)
const random = () =>
  crypto.randomUUID().replaceAll('-', '') +
  crypto.randomUUID().replaceAll('-', '')
async function hash(value) {
  return Buffer.from(
    await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)),
  ).toString('hex')
}
function authorized(req, key) {
  if (!key || key.length < 32) return false
  const given = Buffer.from(req.headers.get('authorization') || '')
  const token = Buffer.from('Bearer ' + key)
  return given.length === token.length && timingSafeEqual(given, token)
}
function expiry(env) {
  return (
    Date.now() +
    86400000 * Math.min(90, Math.max(1, Number(env.RETENTION_DAYS) || 7))
  )
}
async function allowed(req, env, scope, max) {
  const now = Date.now()
  const key = await hash(
    scope + ':' + (req.headers.get('cf-connecting-ip') || 'local'),
  )
  const row = await sql(
    env,
    `INSERT INTO rates VALUES(?,?,1) ON CONFLICT(key) DO UPDATE SET
 count=CASE WHEN until_ms<=? THEN 1 ELSE count+1 END, until_ms=CASE WHEN until_ms<=? THEN excluded.until_ms ELSE until_ms END RETURNING count`,
    key,
    now + 60000,
    now,
    now,
  ).first()
  return row.count <= max
}
async function body(req) {
  const reader = req.body?.getReader()
  if (!reader) return {}
  let text = ''
  const decoder = new TextDecoder()
  while (true) {
    const { value, done } = await reader.read()
    if (done) break
    text += decoder.decode(value, { stream: true })
    if (text.length > 8192) throw new TypeError()
  }
  return JSON.parse(text + decoder.decode() || '{}')
}
function cloudOrders(env) {
  const query = (q, ...args) => sql(env, q, ...args)
  return {
    get: (id) =>
      query(
        "SELECT * FROM orders WHERE id=? AND expires>? AND checkout_mode='sandbox'",
        id,
        Date.now(),
      ).first(),
    bySession: (id) =>
      query(
        "SELECT * FROM orders WHERE session=? AND expires>? AND checkout_mode='sandbox'",
        id,
        Date.now(),
      ).first(),
    async reserve(id, method, amount, details) {
      return (
        await query(
          'INSERT OR IGNORE INTO orders(id,method,amount,details,created,expires) VALUES(?,?,?,?,?,?)',
          id,
          method,
          amount,
          details,
          Date.now(),
          expiry(env),
        ).run()
      ).meta.changes
    },
    attach: (id, data) =>
      query(
        'UPDATE orders SET session=?,response=? WHERE id=? AND session IS NULL',
        data.id,
        JSON.stringify(data),
        id,
      ).run(),
    update: (id, status) =>
      query(
        `UPDATE orders SET status=?,paid=?,response=NULL WHERE id=? AND checkout_mode='sandbox' AND paid IS NULL AND ? IN ('paid','expired')`,
        status,
        status === 'paid' ? Date.now() : null,
        id,
        status,
      ).run(),
  }
}

const input = z.object({
  child_name: nameSchema,
  child_age: z.number().int().min(0).max(17),
  pronunciation: line,
  achievement: line,
  gift_wish: line,
})
function payload(row) {
  const d = JSON.parse(row.details)
  const details = row.authorized_test
    ? d
    : {
        child_name: d.name,
        child_age: d.age,
        pronunciation: d.say,
        achievement: d.achievement.startsWith('Prefiro')
          ? ''
          : d.achievement.startsWith('Quero')
            ? d.custom
            : d.achievement,
        gift_wish: d.wish,
      }
  return { ...input.parse(details), order_id: row.id, locale: 'pt-BR' }
}

async function admin(req, env, path, ctx) {
  if (!authorized(req, env.ADMIN_TOKEN)) return error(401)
  const db = (q, ...args) => sql(env, q, ...args)
  const now = Date.now()
  if (path === '/api/admin/orders') {
    const [totals, rows, attempts, mac, production] = await env.DB.batch([
      db(
        `SELECT count(*) total,
          coalesce(sum(CASE WHEN live_payment=1 AND status='paid' AND paid IS NOT NULL THEN 1 ELSE 0 END),0) paid,
          coalesce(sum(CASE WHEN live_payment=1 AND status='paid' AND paid IS NOT NULL THEN amount ELSE 0 END),0) revenue,
          coalesce(sum(CASE WHEN live_payment=0 AND paid IS NOT NULL THEN 1 ELSE 0 END),0) sandbox_paid
          FROM orders WHERE authorized_test=0 AND expires>?`,
        now,
      ),
      db(
        `SELECT o.id,o.created,o.expires,o.method,o.amount,o.status,o.paid,o.authorized_test,o.live_payment,o.checkout_mode,o.provider_capture,o.provider_order,o.provider_invoice,o.provider_payment,j.stage,j.started,j.ended,j.until_ms,j.reason,j.metrics,j.attempt,m.state mail_state,m.reason mail_reason,m.attempts mail_attempts,m.sent mail_sent FROM orders o LEFT JOIN jobs j ON o.id=j.id LEFT JOIN video_mail m ON m.job=o.id WHERE o.expires>? ORDER BY created DESC LIMIT 200`,
        now,
      ),
      db(
        'SELECT job,num,started,ended,reason FROM attempts ORDER BY started DESC LIMIT 600',
      ),
      db('SELECT id,seen FROM generators ORDER BY seen DESC LIMIT 1'),
      db(`SELECT
        coalesce(sum(CASE WHEN j.stage='queued' THEN 1 ELSE 0 END),0) queued,
        coalesce(sum(CASE WHEN j.stage IN ('processing','generating_voice','generating_lipsync','rendering','uploading') THEN 1 ELSE 0 END),0) running,
        coalesce(sum(CASE WHEN j.stage='ready' THEN 1 ELSE 0 END),0) ready,
        coalesce(sum(CASE WHEN j.stage IN ('failed','manual_review') OR (j.stage NOT IN ('queued','ready','failed','manual_review') AND j.until_ms<=?) THEN 1 ELSE 0 END),0) attention,
        coalesce(sum(CASE WHEN j.stage='ready' AND m.state IN ('failed','disabled') THEN 1 ELSE 0 END),0) mail_attention,
        coalesce(sum(CASE WHEN j.stage='ready' AND m.state='accepted' THEN 1 ELSE 0 END),0) mail_accepted,
        coalesce(sum(CASE WHEN j.stage='ready' AND m.state IN ('pending','sending') THEN 1 ELSE 0 END),0) mail_pending
        FROM jobs j JOIN orders o ON o.id=j.id LEFT JOIN video_mail m ON j.id=m.job WHERE o.expires>?`, now, now),
    ])
    let attribution={},origins=[]
    try{
      const a=await db('SELECT order_id,utm_source,utm_medium,utm_campaign,utm_content,fbclid,referrer,channel FROM order_attribution').all()
      attribution=Object.fromEntries(a.results.map(x=>[x.order_id,x]))
      const o=await db(`SELECT a.channel,count(*) orders,coalesce(sum(CASE WHEN o.live_payment=1 AND o.status='paid' THEN 1 ELSE 0 END),0) paid,coalesce(sum(CASE WHEN o.live_payment=1 AND o.status='paid' THEN o.amount ELSE 0 END),0) revenue FROM order_attribution a JOIN orders o ON o.id=a.order_id WHERE o.expires>? GROUP BY a.channel ORDER BY paid DESC,orders DESC`,now).all()
      origins=o.results
    }catch{/* migration 0006 pending */}
    return json({
      totals: totals.results[0], origins,
      rows: rows.results.map((r) => ({
        ...r, attribution: attribution[r.id]||null,
        metrics: JSON.parse(r.metrics),
        history: attempts.results.filter((a) => a.job === r.id),
      })),
      mac: mac.results[0],
      production: production.results[0],
      configuration: { checkout: paymentConfig(env,new URL(req.url).origin).card||paymentConfig(env,new URL(req.url).origin).pix?'open':'closed', payments:paymentConfig(env,new URL(req.url).origin), email: !!(env.RESEND_API_KEY && env.EMAIL_FROM && env.PUBLIC_ORIGIN) },
      retention: Math.min(90, Math.max(1, Number(env.RETENTION_DAYS) || 7)),
    })
  }
  if (['/api/admin/live-card','/api/admin/live-pix'].includes(path)) return livePayment(req,env,path,{admin:true})
  const data = await body(req)
  if (path === '/api/admin/detail') {
    const row = await db('SELECT details,authorized_test FROM orders WHERE id=? AND expires>?', data.id, now).first()
    if (!row) return error(404)
    const d = JSON.parse(row.details || '{}')
    // No payment/session secrets or unrelated customer data in the report.
    return json(row.authorized_test
      ? { child: d.child_name, age: d.child_age, achievement: d.achievement, wish: d.gift_wish }
      : { child: d.name, age: d.age, adult: d.adult, email: d.email, achievement: d.achievement?.startsWith('Quero') ? d.custom : d.achievement, wish: d.wish })
  }
  if (path === '/api/admin/test') {
    const id = crypto.randomUUID()
    await db(
      "INSERT INTO orders(id,method,status,amount,authorized_test,created,expires,details) VALUES(?,'test','test',0,1,?,?,?)",
      id,
      now,
      expiry(env),
      JSON.stringify(input.parse(data)),
    ).run()
    return json({ id }, 201)
  }
  if (path === '/api/admin/infinitepay-refund') {
    if(!await recordInfiniteRefund(env,data.id))return error(409)
    return json({recorded:true})
  }
  if (path === '/api/admin/resend') {
    if (!await resendMail(env, data.id)) return error(409)
    ctx.waitUntil(dispatchMail(env, data.id))
    return json({ queued: true })
  }
  if (path === '/api/admin/retry') {
    const job = await db(
      `UPDATE jobs SET stage='queued',available=0,reason=NULL,ended=NULL,lease=NULL,until_ms=NULL WHERE id=? AND stage IN ('failed','manual_review','ready') AND id IN (SELECT id FROM orders WHERE ((paid IS NOT NULL AND status='paid') OR authorized_test=1) AND expires>?) RETURNING id`,
      data.id,
      now,
    ).first()
    return job ? json(job) : error(409)
  }
  if (path === '/api/admin/link') return link(env, data.id)
  return error(404)
}
async function link(env, id, extra = {}) {
  const token = random()
  const expires =
    Date.now() + Math.max(1, Number(env.LINK_HOURS) || 48) * 3600000
  const row = await sql(
    env,
    `INSERT INTO links SELECT ?,j.id,min(?,o.expires) FROM jobs j JOIN orders o ON j.id=o.id WHERE j.id=? AND j.stage='ready' AND ((o.paid IS NOT NULL AND o.status='paid') OR o.authorized_test=1) AND o.expires>? RETURNING expires`,
    await hash(token),
    expires,
    id,
    Date.now(),
  ).first()
  return row
    ? json({ url: '/api/watch/' + token, expires: row.expires, ...extra })
    : error(404)
}
async function watch(req, env, path) {
  if (!/^\/api\/watch\/[a-f0-9]{64}$/.test(path)) return error(404)
  const row = await sql(
    env,
    `SELECT object_key FROM links JOIN jobs ON jobs.id=links.job JOIN orders o ON o.id=jobs.id WHERE links.hash=? AND links.expires>? AND jobs.stage='ready' AND ((o.paid IS NOT NULL AND o.status='paid') OR o.authorized_test=1)`,
    await hash(path.split('/').pop()),
    Date.now(),
  ).first()
  if (!row) return error(404)
  const object = await env.VIDEOS.get(row.object_key, { range: req.headers })
  if (!object) return error(404)
  const headers = new Headers({
    ...privateHeaders,
    'Content-Type': 'video/mp4',
    'Accept-Ranges': 'bytes',
    'Content-Length': String(object.size),
  })
  if (new URL(req.url).searchParams.has('download'))
    headers.set(
      'Content-Disposition',
      'attachment; filename="Magia-do-Noel.mp4"',
    )
  if (object.range) {
    const { offset, length } = object.range
    headers.set(
      'Content-Range',
      `bytes ${offset}-${offset + length - 1}/${object.size}`,
    )
    headers.set('Content-Length', length)
  }
  return new Response(req.method === 'HEAD' ? null : object.body, {
    headers,
    status: object.range ? 206 : 200,
  })
}

async function delivery(req, env) {
  if (req.headers.get('origin') !== new URL(req.url).origin) return error(403)
  const row = await sql(
    env,
    `SELECT j.id,j.stage,j.reason,o.details,o.paid,o.live_payment,o.authorized_test,m.state mail_state FROM orders o JOIN jobs j ON o.id=j.id LEFT JOIN video_mail m ON m.job=j.id WHERE o.id=? AND session=? AND paid IS NOT NULL AND o.status='paid' AND o.expires>?`,
    req.headers.get('x-order-id'),
    req.headers.get('x-session-id'),
    Date.now(),
  ).first()
  if (!row) return error(404)
  const mail = recipient(env, row) ? (row.mail_state || 'pending') : 'disabled'
  return row.stage === 'ready' ? link(env, row.id, { mail }) : json({ stage: row.stage, mail })
}

const metrics = z
  .object({
    chars: z.number().nonnegative(),
    seconds: z.number().nonnegative(),
    hits: z.number().nonnegative(),
    misses: z.number().nonnegative(),
    calls: z.number().nonnegative(),
    usd: z.number().nonnegative(),
    brl: z.number().nonnegative(),
    runtime: z.number().optional(),
    mock: z.boolean().optional(),
    film_hit: z.boolean().optional(),
  })
  .partial()
async function internal(req, env, path, ctx) {
  if (!authorized(req, env.GENERATOR_TOKEN))
    return error((await allowed(req, env, 'internal', 15)) ? 401 : 429)
  const db = (q, ...args) => sql(env, q, ...args)
  const now = Date.now()
  if (path === '/api/internal/jobs/health') return json({ ok: true })
  const mac = req.headers.get('x-generator-id') || 'mac-m4'
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(mac)) return error(400)
  const ping = () =>
    db('INSERT OR REPLACE INTO generators VALUES(?,?)', mac, Date.now()).run()
  if (path === '/api/internal/jobs/claim' && req.method === 'POST') {
    await ping()
    const lease = random()
    // A single SQLite statement serializes claims, including recovery after a crash.
    const job = await db(
      `UPDATE jobs SET lease=?,until_ms=?,attempt=attempt+1,stage='processing',started=?,ended=NULL,reason=NULL
   WHERE id=(SELECT j.id FROM jobs j JOIN orders o ON j.id=o.id
    WHERE ((o.paid IS NOT NULL AND o.status='paid') OR o.authorized_test=1) AND o.expires>? AND j.available<=?
    AND (j.stage='queued' OR j.until_ms<=?) AND NOT EXISTS(SELECT 1 FROM jobs WHERE until_ms>?)
    ORDER BY o.created LIMIT 1) RETURNING id,attempt`,
      lease,
      now + leaseMs,
      now,
      now,
      now,
      now,
      now,
    ).first()
    if (!job) return json({ job: null })
    const order = await db(
      'SELECT id,authorized_test,details FROM orders WHERE id=?',
      job.id,
    ).first()
    return json({ job: { ...job, lease, order: payload(order) } })
  }
  const match = path.match(
    /^\/api\/internal\/jobs\/([a-zA-Z0-9_-]{1,80})\/(.+)$/,
  )
  if (!match) return error(404)
  const [, id, action] = match
  const lease = req.headers.get('x-lease')
  if (!lease) return error(409)
  const where =
    ` WHERE id=? AND lease=? AND until_ms>? AND id IN (SELECT id FROM orders WHERE expires>? AND ((paid IS NOT NULL AND status='paid') OR authorized_test=1))`
  const active = () => [id, lease, Date.now(), Date.now()]
  const row = await db('SELECT * FROM jobs' + where, ...active()).first()
  if (!row) {
    if (
      action === 'complete' &&
      (await db(
        "SELECT id FROM jobs WHERE id=? AND stage='ready' AND object_key=?",
        id,
        `orders/${id}/${lease}/final.mp4`,
      ).first())
    )
      return json({ ok: true })
    return error(409)
  }
  const change = async (set, ...values) => {
    const changed = await db(
      'UPDATE jobs SET ' + set + where,
      ...values,
      ...active(),
    ).run()
    return changed.meta.changes ? json({ ok: true }) : error(409)
  }
  const finalKey = `orders/${id}/${lease}/final.mp4`
  const cache = action.match(
    /^cache\/(intros\/[a-f0-9]{64}\.mp4|voices\/[a-f0-9]{64}\.json)$/,
  )
  if (cache || action === 'file') {
    const key = cache ? action : finalKey
    if (cache && ['GET', 'HEAD'].includes(req.method)) {
      const entry = await db(
        'SELECT key FROM assets WHERE key=? AND expires>?',
        key,
        now,
      ).first()
      if (req.method === 'HEAD')
        return entry && (await env.VIDEOS.head(key))
          ? new Response(null, { headers: privateHeaders })
          : error(404)
      const object = entry && (await env.VIDEOS.get(key))
      return object
        ? new Response(object.body, { headers: privateHeaders })
        : error(404)
    }
    const length = Number(req.headers.get('content-length'))
    if (req.method !== 'PUT' || !req.body || length < 1 || length > 95000000)
      return error(400)
    if (!cache && (row.stage !== 'uploading' || length < 10000))
      return error(409)
    const sha = req.headers.get('x-sha256')
    if (!/^[a-f0-9]{64}$/.test(sha)) return error(400)
    await env.VIDEOS.put(key, req.body, { sha256: sha })
    await db(
      'INSERT OR REPLACE INTO assets VALUES(?,?)',
      key,
      expiry(env),
    ).run()
    return json({ ok: true })
  }
  if (req.method !== 'POST') return error(405)
  if (action === 'heartbeat') {
    await ping()
    return change('until_ms=?', now + leaseMs)
  }
  const data = await body(req)
  const stats = JSON.stringify(metrics.parse(data.metrics || {}))
  if (action === 'progress') {
    const stage = z
      .enum([
        'generating_voice',
        'generating_lipsync',
        'rendering',
        'uploading',
      ])
      .parse(data.stage)
    return change(
      'stage=?,metrics=?,external_id=coalesce(?,external_id)',
      stage,
      stats,
      data.external_id || null,
    )
  }
  if (action === 'complete') {
    if (row.stage !== 'uploading' || !(await env.VIDEOS.head(finalKey)))
      return error(409)
    const completed = await change(
      "stage='ready',object_key=?,metrics=?,ended=?,lease=NULL,until_ms=NULL",
      finalKey,
      stats,
      now,
    )
    if (completed.ok) ctx.waitUntil(dispatchMail(env, id))
    return completed
  }
  if (action === 'fail') {
    const reason = z
      .string()
      .regex(/^[a-z_]{1,40}$/)
      .parse(data.reason)
    const stage = data.manual
      ? 'manual_review'
      : row.attempt >= 3
        ? 'failed'
        : 'queued'
    return change(
      'stage=?,metrics=?,ended=?,reason=?,available=?,lease=NULL,until_ms=NULL',
      stage,
      stats,
      now,
      reason,
      now + Math.min(300000, 5000 * 2 ** row.attempt),
    )
  }
  return error(404)
}

async function payments(req, env, path) {
  const handler = paymentHandler(cloudOrders(env), {
    ...env,
    APP_ORIGIN: new URL(req.url).origin,
  })
  const headers = Object.fromEntries(req.headers)
  let result, status
  const res = {
    setHeader() {},
    writeHead(code) {
      status = code
    },
    end(text) {
      result = new Response(text, {
        status,
        headers: { ...privateHeaders, 'Content-Type': 'application/json' },
      })
    },
  }
  await handler(
    {
      url: path,
      method: req.method,
      headers,
      async *[Symbol.asyncIterator]() {
        if (req.body) yield* req.body
      },
    },
    res,
    () => {},
  )
  return result || error(404)
}

export default {
  async fetch(req, env, ctx) {
    const path = new URL(req.url).pathname
    try {
      if (path === '/api') return error(404)
      if (path === '/api/health') {
        if (req.method !== 'GET')
          return Response.json({ error: 'Method not allowed' }, {
            status: 405, headers: { ...privateHeaders, Allow: 'GET' },
          })
        return onRequestGet({ env })
      }
      if (!path.startsWith('/api/')) return env.ASSETS.fetch(req)
      if (path.startsWith('/api/internal/'))
        return await internal(req, env, path, ctx)
      if (
        path.startsWith('/api/watch/') &&
        ['GET', 'HEAD'].includes(req.method)
      ) {
        if (!(await allowed(req, env, 'watch', 240))) return error(429)
        return await watch(req, env, path)
      }
      if (path==='/api/checkout/config' && req.method==='GET') return livePayment(req,env,path)
      if (req.method !== 'POST') return error(405)
      if (
        !(await allowed(
          req,
          env,
          path.startsWith('/api/admin/') ? 'admin' : 'orders',
          90,
        ))
      )
        return error(429)
      if (path.startsWith('/api/admin/')) return await admin(req, env, path, ctx)
      if (path === '/api/marketing/revoke') { await revokeMarketing(req,env); return new Response(null,{status:204,headers:privateHeaders}) }
      if (path === '/api/delivery') return await delivery(req, env)
      if (
        ['/api/checkout', '/api/pix'].includes(path) &&
        !(await allowed(req, env, 'create', 10))
      )
        return error(429)
      if (['/api/checkout','/api/pix','/api/checkout/status','/api/webhooks/stripe-live','/api/webhooks/abacatepay-live','/api/webhooks/infinitepay'].includes(path)) {
        const response=await livePayment(req,env,path)
        if(response)return response
      }
      return await payments(req, env, path)
    } catch (e) {
      return error(
        e instanceof z.ZodError ||
          e instanceof SyntaxError ||
          e instanceof TypeError
          ? 400
          : 500,
      )
    }
  },
  async scheduled(event, env) {
    if (event.cron === '*/5 * * * *') {
      await Promise.all([retryMail(env),retryMetaPurchases(env).catch(()=>{})])
      return
    }
    const now = Date.now()
    const expired = await sql(
      env,
      'SELECT key FROM assets WHERE expires<=? LIMIT 500',
      now,
    ).all()
    if (expired.results.length) {
      await env.VIDEOS.delete(expired.results.map((r) => r.key))
      await sql(
        env,
        'DELETE FROM assets WHERE expires<=? AND key IN (SELECT value FROM json_each(?))',
        now,
        JSON.stringify(expired.results.map((r) => r.key)),
      ).run()
    }
    await env.DB.batch(
      [
        'DELETE FROM links WHERE expires<=?',
        'DELETE FROM orders WHERE expires<=?',
        'DELETE FROM rates WHERE until_ms<=?',
      ].map((q) => sql(env, q, now)),
    )
  },
}

