import {test} from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import ts from 'typescript'
import {readFileSync} from 'node:fs'
import {purchaseEventId} from './meta-conversions.mjs'
const source=readFileSync('pixel.ts','utf8').replace("import { theme } from './product'","const theme={price:24.9}").replace('import.meta.env.VITE_META_PIXEL_ID',"'123456789'")
const code=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText
function pixel(path='/',search=''){
  const storage=new Map(),window={},scripts=[],exports={}
  const localStorage={getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v)}
  const loc={pathname:path,search}
  vm.runInNewContext(code,{exports,window,localStorage,sessionStorage:{getItem:()=>null},location:loc,
    URLSearchParams,TextEncoder,crypto,document:{createElement:()=>({}),head:{append:s=>scripts.push(s)}}})
  return {api:exports,window,scripts,storage,loc}
}
test('Pixel não carrega sem consentimento; compra real deduplicada com valor e ID CAPI',async()=>{
  const {api,window,scripts}=pixel()
  api.track('PageView')
  assert.equal(scripts.length,0)
  api.setConsent(true)
  assert.equal(scripts.length,1)
  api.track('ViewContent')
  api.track('InitiateCheckout')
  await api.purchase('fake-order',2490);await api.purchase('fake-order',2490)
  const calls=JSON.parse(JSON.stringify(window.fbq.queue))
  assert.ok(calls.some(c=>c[0]==='set'&&c[1]==='autoConfig'&&c[2]===false))
  assert.deepEqual(calls.filter(c=>c[0]==='track').map(c=>c[1]),['PageView','ViewContent','InitiateCheckout','Purchase'])
  assert.deepEqual(calls.find(c=>c[1]==='Purchase').slice(2),[{currency:'BRL',value:24.9},{eventID:await purchaseEventId('fake-order')}])
  api.setConsent(false)
  api.track('PageView')
  assert.equal(window.fbq.queue.filter(c=>c[0]==='track').length,4)
})
test('não carrega o Pixel em URL privada de retorno antes de limpar os parâmetros',()=>{
  const {api,scripts,storage,loc}=pixel('/pagamento/retorno','?order_nsu=private&slug=receipt')
  storage.set('noel-marketing','yes')
  api.track('PageView');assert.equal(scripts.length,0)
  loc.pathname='/';loc.search=''
  api.track('PageView');assert.equal(scripts.length,1)
})
