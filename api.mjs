import { orders } from './orders.mjs'
import { paymentHandler } from './payments.mjs'
export function checkoutApi(env, client, pixClient) {
  return paymentHandler(orders(env.ORDERS_DB), env, client, pixClient)
}

if (import.meta.main) {
  const { createServer } = await import('node:http')
  const handle = checkoutApi(process.env)
  createServer((req, res) =>
    handle(req, res, () => res.writeHead(404).end()),
  ).listen(3000, '127.0.0.1')
}
