import { save, type blank } from './services'
import { purchase, consent } from './pixel'
import { theme } from './product'
import { captureAttribution, attributionHeader } from './attribution-client'

const orderKey = 'noel-order',
  sessionKey = 'noel-session',
  pixKey = 'noel-pix',
  stripeKey = 'noel-stripe-url',
  infiniteKey='noel-infinitepay-url',
  adminKey='noel-admin-payment',
  proofKey='noel-infinitepay-proof'
export function clearCheckout() {
  for (const k of [orderKey, sessionKey, pixKey, stripeKey, infiniteKey, proofKey, adminKey]) sessionStorage.removeItem(k)
}
export function currentPix() {
  return JSON.parse(sessionStorage.getItem(pixKey) || 'null')
}

async function request(path: string, data?: object) {
  const response = await fetch('/api/' + path, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Checkout-Amount': String(Math.round(theme.price*100)),
      'X-Noel-Marketing': consent()==='yes'?'yes':'no',
      'X-Order-Id': sessionStorage.getItem(orderKey) || '',
      'X-Session-Id': sessionStorage.getItem(sessionKey) || '',
      'X-Noel-Attribution': attributionHeader(),
    },
    body: JSON.stringify(data),
    signal: AbortSignal.timeout(25000),
  })
  if (!response.ok) {
    const error=await response.json().catch(()=>null)
    if(error?.error==='price_changed')throw new Error('O preço foi atualizado. Recarregue a página para conferir o novo valor antes de pagar.')
    throw new Error(
      response.status === 409
        ? 'Já existe uma tentativa para este pedido. Consulte o pagamento ou fale com o atendimento antes de tentar novamente.'
        : response.status === 503
        ? 'O pagamento está temporariamente indisponível.'
        : 'Não foi possível consultar o pagamento. Tente novamente.',
    )
  }
  return response.json()
}

export async function startCheckout(pix: boolean, data: typeof blank) {
  captureAttribution()
  if (!sessionStorage.getItem(orderKey))
    sessionStorage.setItem(orderKey, crypto.randomUUID())
  const result = await request(pix ? 'pix' : 'checkout', data)
  sessionStorage.setItem(sessionKey, result.id)
  if(pix){
    if(!isInfiniteUrl(result.url))throw Error('Sessão inválida')
    sessionStorage.setItem(infiniteKey,result.url)
    sessionStorage.removeItem(pixKey)
    save(11,'Pix')
  }else{
    if(new URL(result.url).origin!=='https://checkout.stripe.com')throw Error('Sessão inválida')
    sessionStorage.setItem(stripeKey,result.url)
    save(11,'Cartão de crédito')
  }
  location.assign(result.url)

}

export async function checkCheckout() {
  const id = sessionStorage.getItem(orderKey)
  let hint
  try{hint=JSON.parse(sessionStorage.getItem(proofKey)||'null')||undefined}catch{}
  const { paid, status, live, amount } = await request('checkout/status',hint)
  if (id !== sessionStorage.getItem(orderKey)) return 11
  if (paid === true) {
    sessionStorage.removeItem(proofKey)
    if (live === true && !sessionStorage.getItem(adminKey)) await purchase(id, amount)
    return 12
  }
  return status === 'expired' ? 16 : ['refunded','disputed'].includes(status) ? 18 : 11
}

export function deliveryStatus() {
  return request('delivery')
}


export function resumeCardUrl() {
  const url=sessionStorage.getItem(stripeKey)
  try{return url&&new URL(url).origin==='https://checkout.stripe.com'?url:null}catch{return null}
}
export async function paymentMethods():Promise<{card:boolean,pix:boolean}> {
  try {
    const r=await fetch('/api/checkout/config',{cache:'no-store',signal:AbortSignal.timeout(5000)})
    if(!r.ok)return {card:false,pix:false}
    const {card,pix}=await r.json()
    return {card:card===true,pix:pix===true}
  } catch{return {card:false,pix:false}}
}

function isInfiniteUrl(value: string) {
  try {
    const u=new URL(value)
    return ['https://checkout.infinitepay.com.br','https://checkout.infinitepay.io'].includes(u.origin)&&!u.username&&!u.password&&u.pathname!=='/'
  }catch{return false}
}
export function resumeInfiniteUrl(){
  const url=sessionStorage.getItem(infiniteKey)
  return url&&isInfiniteUrl(url)?url:null
}
export function rememberInfiniteReturn(){
  const q=new URLSearchParams(location.search)
  if(location.pathname!=='/pagamento/retorno'&&!q.has('infinitepay_return')&&!(q.has('order_nsu')&&q.has('transaction_nsu')&&q.has('slug')))return false
  // Remove gateway receipt and transaction identifiers before analytics.
  history.replaceState(null,'','/')
  if(sessionStorage.getItem(orderKey)&&sessionStorage.getItem(sessionKey)&&resumeInfiniteUrl()){
    const hint={order_nsu:q.get('order_nsu'),transaction_nsu:q.get('transaction_nsu'),slug:q.get('slug')}
    if(Object.values(hint).every(v=>typeof v==='string'&&v.length<=200))
      sessionStorage.setItem(proofKey,JSON.stringify(hint))
  }
  return true
}
export function openAdminCheckout(order:string,result:{id:string,url?:string,gateway?:string}){
  if(!result.url)return
  const pix=result.gateway==='infinitepay'
  if(!(pix?isInfiniteUrl(result.url):new URL(result.url).origin==='https://checkout.stripe.com'))return
  clearCheckout()
  sessionStorage.setItem(adminKey,'1')
  sessionStorage.setItem(orderKey,order)
  sessionStorage.setItem(sessionKey,result.id)
  sessionStorage.setItem(pix?infiniteKey:stripeKey,result.url)
  save(11,pix?'Pix':'Cartão de crédito')
}
