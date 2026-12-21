import type { blank } from './services'
import { purchase } from './pixel'

const orderKey = 'noel-order',
  sessionKey = 'noel-session',
  pixKey = 'noel-pix'
export function clearCheckout() {
  for (const k of [orderKey, sessionKey, pixKey]) sessionStorage.removeItem(k)
}
export function currentPix() {
  return JSON.parse(sessionStorage.getItem(pixKey) || 'null')
}

async function request(path: string, data?: typeof blank) {
  const response = await fetch('/api/' + path, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Order-Id': sessionStorage.getItem(orderKey) || '',
      'X-Session-Id': sessionStorage.getItem(sessionKey) || '',
    },
    body: JSON.stringify(data),
    signal: AbortSignal.timeout(25000),
  })
  if (!response.ok)
    throw new Error(
      response.status === 503
        ? 'O pagamento está temporariamente indisponível.'
        : 'Não foi possível consultar o pagamento. Tente novamente.',
    )
  return response.json()
}

export async function startCheckout(pix: boolean, data: typeof blank) {
  if (!sessionStorage.getItem(orderKey))
    sessionStorage.setItem(orderKey, crypto.randomUUID())
  const result = await request(pix ? 'pix' : 'checkout', data)
  sessionStorage.setItem(sessionKey, result.id)
  if (pix) {
    sessionStorage.setItem(pixKey, JSON.stringify(result))
    return
  }
  if (new URL(result.url).origin !== 'https://checkout.stripe.com')
    throw new Error('Sessão inválida')
  location.assign(result.url)
}

export async function checkCheckout() {
  const id = sessionStorage.getItem(orderKey)
  const { paid, status, live } = await request('checkout/status')
  if (id !== sessionStorage.getItem(orderKey)) return 11
  if (paid === true) {
    if (live === true) purchase(id)
    return 12
  }
  return status === 'expired' && currentPix() ? 16 : 11
}

export function deliveryStatus() {
  return request('delivery')
}

