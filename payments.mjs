import Stripe from 'stripe'
import { AbacatePay } from '@abacatepay/sdk'
import { Webhook } from 'standardwebhooks'
import { timingSafeEqual } from 'node:crypto'
import { theme } from './product.ts'
import { form } from './form.mjs'

const amount = Math.round(theme.price * 100)
const product = 'magia-do-noel'
const paths = [
  '/api/checkout',
  '/api/pix',
  '/api/checkout/status',
  '/api/admin/orders',
  '/api/webhooks/stripe',
  '/api/webhooks/abacatepay',
]

function authorized(header, token) {
  if (!token || token.length < 32 || !header) return false
  const a = Buffer.from(header),
    b = Buffer.from('Bearer ' + token)
  return a.length === b.length && timingSafeEqual(a, b)
}

function stripeStatus(s, row) {
  if (
    s.id !== row.session ||
    s.client_reference_id !== row.id ||
    s.metadata?.product !== product ||
    s.livemode !== false ||
    s.mode !== 'payment' ||
    s.currency !== 'brl' ||
    s.amount_total !== row.amount
  )
    return 'invalid'
  if (s.status === 'complete' && s.payment_status === 'paid') return 'paid'
  return s.status === 'expired' ? 'expired' : 'pending'
}

function pixStatus(p, row) {
  if (
    !p ||
    p.id !== row.session ||
    p.devMode !== true ||
    p.amount !== row.amount ||
    (p.externalId && p.externalId !== row.id)
  )
    return 'invalid'
  if (p.status === 'PAID') return 'paid'
  return ['EXPIRED', 'CANCELLED'].includes(p.status) ? 'expired' : 'pending'
}

export function paymentHandler(db, env, client, pixClient) {
  const origin = env.APP_ORIGIN || 'http://127.0.0.1:5173'
  const key = env.STRIPE_SECRET_KEY
  const stripe =
    key?.startsWith('sk_test_') &&
    (client || new Stripe(key, { timeout: 8000, maxNetworkRetries: 1 }))
  const pix =
    env.ABACATEPAY_DEV_KEY &&
    (pixClient || AbacatePay({ secret: env.ABACATEPAY_DEV_KEY }))

  async function handle(req, res, next) {
    const path = req.url.split('?')[0]
    if (!paths.includes(path)) return next()
    res.setHeader('Content-Type', 'application/json')
    res.setHeader('Cache-Control', 'no-store')
    function send(code, body) {
      res.writeHead(code)
      res.end(JSON.stringify(typeof body === 'string' ? { error: body } : body))
    }
    if (req.method !== 'POST') return send(405, 'method')
    const hook = path.startsWith('/api/webhooks/')
    if (!hook && req.headers.origin !== origin) return send(403, 'origin')
    if (path === '/api/admin/orders') {
      if (!authorized(req.headers.authorization, env.ADMIN_TOKEN))
        return send(401, 'unauthorized')
      return send(200, await db.dashboard())
    }
    try {
      const chunks = []
      let size = 0
      for await (const chunk of req) {
        size += chunk.length
        if (size > (hook ? 524288 : 8192)) return send(413, 'size')
        chunks.push(chunk)
      }
      const raw = Buffer.concat(chunks).toString('utf8')
      if (hook) {
        const card = path.endsWith('/stripe')
        const secret = card
          ? env.STRIPE_WEBHOOK_SECRET
          : env.ABACATEPAY_WEBHOOK_SECRET
        if (!secret || (card ? !stripe : !pix))
          return send(503, 'configuration')
        let event
        try {
          event = card
            ? await Stripe.webhooks.constructEventAsync(
                raw,
                req.headers['stripe-signature'],
                secret,
              )
            : new Webhook(
                secret,
                secret.startsWith('whsec_') ? {} : { format: 'raw' },
              ).verify(raw, req.headers)
        } catch {
          return send(400, 'signature')
        }
        if (
          card
            ? ![
                'checkout.session.completed',
                'checkout.session.expired',
              ].includes(event.type) || event.livemode !== false
            : event.type !== 'transparent.completed' || event.devMode !== true
        )
          return send(200, { ignored: true })
        const object = card ? event.data?.object : event.data?.transparent
        if (!object?.id) return send(400, 'payload')
        const row = await db.bySession(object.id)
        if (!row) return send(404, 'session')
        if (row.method !== (card ? 'stripe' : 'pix')) return send(409, 'method')
        const status = card
          ? stripeStatus(object, row)
          : pixStatus({ ...object, devMode: event.devMode }, row)
        if (status === 'invalid') return send(400, 'mismatch')
        await db.update(row.id, status)
        return send(200, { received: true })
      }

      const id = req.headers['x-order-id']
      if (
        typeof id !== 'string' ||
        !/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id)
      )
        return send(400, 'order')
      if (path === '/api/checkout/status') {
        const row = await db.get(id)
        if (!row?.session || row.session !== req.headers['x-session-id'])
          return send(404, 'session')
        if (row.status === 'pending') {
          const card = row.method === 'stripe'
          if (card ? !stripe : !pix) return send(503, 'configuration')
          const status = card
            ? stripeStatus(
                await stripe.checkout.sessions.retrieve(row.session),
                row,
              )
            : pixStatus((await pix.transparents.get(row.session)).data, row)
          if (status === 'invalid') return send(502, 'mismatch')
          await db.update(id, status)
        }
        const status = (await db.get(id)).status
        return send(200, { paid: status === 'paid', status, live: false })
      }

      const method = path === '/api/pix' ? 'pix' : 'stripe'
      if (method === 'pix' ? !pix : !stripe) return send(503, 'configuration')
      let input
      try {
        input = form.parse(JSON.parse(raw))
      } catch {
        return send(400, 'form')
      }
      const details = JSON.stringify(input)
      if (!(await db.reserve(id, method, amount, details))) {
        const row = await db.get(id)
        if (
          row.method !== method ||
          row.details !== details ||
          row.status !== 'pending'
        )
          return send(409, 'conflict')
        if (row.response) return send(200, JSON.parse(row.response))
      }

      let response
      if (method === 'pix') {
        const { data: p } = await pix.pix.create({
          amount,
          externalId: id,
          expiresIn: 900,
          description: theme.name,
        })
        if (
          !p?.id ||
          p.devMode !== true ||
          p.amount !== amount ||
          !p.brCode ||
          !p.brCodeBase64
        )
          return send(502, 'pix')
        response = {
          id: p.id,
          code: p.brCode,
          image: p.brCodeBase64,
          expiresAt: p.expiresAt,
        }
      } else {
        const s = await stripe.checkout.sessions.create(
          {
            mode: 'payment',
            payment_method_types: ['card'],
            client_reference_id: id,
            metadata: { product },
            line_items: [
              {
                quantity: 1,
                price_data: {
                  currency: 'brl',
                  unit_amount: amount,
                  product_data: { name: theme.product },
                },
              },
            ],
            success_url: origin + '/#stripe-success',
            cancel_url: origin + '/#stripe-cancel',
          },
          { idempotencyKey: product + '-' + id },
        )
        response = { id: s.id, url: s.url }
      }
      await db.attach(id, response)
      return send(200, JSON.parse((await db.get(id)).response))
    } catch {
      return send(502, 'provider')
    }
  }
  handle.close = db.close
  return handle
}

