import { theme } from './product'
const id = import.meta.env.VITE_META_PIXEL_ID
export const enabled = /^\d{6,25}$/.test(id || '') && ['/','/pagamento/retorno'].includes(location.pathname)
const preference = 'noel-marketing'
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
  if (!enabled || consent() !== 'yes') return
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
  localStorage.setItem(preference, allow ? 'yes' : 'no')
  host.fbq?.('consent', allow ? 'grant' : 'revoke')
  if (allow) track('PageView')
}

export function purchase(order: string) {
  if (!enabled || consent() !== 'yes') return
  try {
    const key = 'noel-purchase-' + order
    if (localStorage.getItem(key)) return
    track('Purchase')
    localStorage.setItem(key, '1')
  } catch {}
}

