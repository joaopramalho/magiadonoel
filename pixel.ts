import { theme } from './product'
const id = import.meta.env.VITE_META_PIXEL_ID
export const enabled = /^\d{6,25}$/.test(id || '') && ['/','/pagamento/retorno'].includes(location.pathname)
const preference = 'noel-marketing'
const safePage = () => location.pathname === '/' && !['order_nsu','transaction_nsu','slug','infinitepay_return','session_id'].some(k => new URLSearchParams(location.search).has(k))
export function consent() {
  try {
    return localStorage.getItem(preference)
  } catch {
    return 'no'
  }
}
type Pixel = ((...args: unknown[]) => void) & {
  queue: unknown[][]
  callMethod?: Function
  loaded: boolean
  version: string
  push?: Pixel
}
const host = window as Window & { fbq?: Pixel; _fbq?: Pixel }

function load() {
  if (host.fbq) return
  const fbq: Pixel = Object.assign(
    (...args: unknown[]) => {
      if (fbq.callMethod) fbq.callMethod(...args)
      else fbq.queue.push(args)
    },
    { queue: [], loaded: true, version: '2.0' },
  )
  fbq.push = fbq
  host.fbq = host._fbq = fbq
  fbq('set', 'autoConfig', false, id)
  fbq('init', id)
  const script = document.createElement('script')
  script.async = true
  script.src = 'https://connect.facebook.net/pt_BR/fbevents.js'
  document.head.append(script)
}

export function track(event: string, step?: number) {
  if (!enabled || !safePage() || consent() !== 'yes') return
  try {
    load()
    const standard = ['PageView', 'ViewContent', 'InitiateCheckout', 'Purchase']
    const data =
      event === 'Purchase' || event === 'InitiateCheckout'
        ? { currency: 'BRL', value: theme.price }
        : step
          ? { step }
          : {}
    host.fbq(standard.includes(event) ? 'track' : 'trackCustom', event, data)
  } catch {
    /* Analytics must never block checkout. */
  }
}

export function setConsent(allow: boolean) {
  try {
    const wasAllowed = consent() === 'yes'
    localStorage.setItem(preference, allow ? 'yes' : 'no')
    host.fbq?.('consent', allow ? 'grant' : 'revoke')
    if (allow && !wasAllowed) track('PageView')
    if (!allow) {
      for (const key of ['_fbp','_fbc']) document.cookie=key+'=; Max-Age=0; Path=/; SameSite=Lax'
      const id=sessionStorage.getItem('noel-order'), session=sessionStorage.getItem('noel-session')
      if(id&&session) void fetch('/api/marketing/revoke',{method:'POST',keepalive:true,
        headers:{'X-Order-Id':id,'X-Session-Id':session}}).catch(()=>{})
    }
  } catch {}
}

export async function purchase(order: string, cents: number) {
  if (!enabled || !safePage() || consent() !== 'yes' || !order || !Number.isSafeInteger(cents) || cents<=0) return
  try {
    const key = 'noel-purchase-' + order
    if (localStorage.getItem(key)) return
    const digest = await crypto.subtle.digest('SHA-256',new TextEncoder().encode('noel-meta-purchase:'+order))
    const eventID=Array.from(new Uint8Array(digest),v=>v.toString(16).padStart(2,'0')).join('')
    if (consent() !== 'yes' || localStorage.getItem(key)) return
    load()
    host.fbq?.('track','Purchase',{currency:'BRL',value:cents/100},{eventID})
    localStorage.setItem(key,'1')
  } catch {}
}
