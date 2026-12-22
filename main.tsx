import {stages} from './generation'
import {Admin} from './Admin'
import {LegalPage,LegalContent} from './LegalPage'
import {policies,seller} from './legal'
import {track,enabled,consent,setConsent} from './pixel'
import {captureAttribution} from './attribution-client'
captureAttribution()
import {deliveryStatus,currentPix,startCheckout,checkCheckout,clearCheckout,paymentMethods,resumeCardUrl,resumeInfiniteUrl,rememberInfiniteReturn} from './checkout'
import React,{useState,useEffect,useRef} from 'react'
import {createRoot} from 'react-dom/client'
import {Gift,Check,Volume2,Copy,Download,MessageCircle,RotateCcw,Play,PenLine,ChevronDown,CreditCard,QrCode,ChevronLeft,Snowflake} from 'lucide-react'
import {Home,Modal,Player,Logo,Divider} from './Home'
import {theme as t,price,phases,nextLabels,steps,recipients,achievements,wishes,info} from './product'
import {personalLine,blank,nameSchema,emailSchema,letter,recover,save,forget} from './services'
import './style.css'
function DeliveryPlayer({url}:{url:string}){
 const ref=useRef<HTMLVideoElement>(null)
 const [mode,change]=useState<'ready'|'watching'|'ended'|'error'>('ready')
 function watch(){
  const el=ref.current
  if(!el)return
  if(mode==='error')el.load()
  if(mode==='ended')el.currentTime=0
  el.play().catch(()=>change('error'))
 }
 return <div className="deliveryPlayer">
  <video ref={ref} src={url} controls={mode==='watching'} playsInline preload="none"
    aria-label="Mensagem personalizada de Natal"
    onPlay={()=>{change('watching');track('VideoPlay')}} onEnded={()=>change('ended')} onError={()=>change('error')}/>
  {mode!=='watching'&&<button onClick={watch}><span>{mode==='ended'?<RotateCcw/>:<Play fill="currentColor"/>}
    {mode==='ended'?'Assistir novamente':mode==='error'?'Tentar novamente':'Assistir ao vídeo'}</span></button>}
 </div>
}
function App(){
const [mail,setMail]=useState('disabled')
const [methods,setMethods]=useState({card:false,pix:false})
const checkoutOpen=methods.card||methods.pix
useEffect(()=>{paymentMethods().then(setMethods)},[])
const [n,page]=useState(0),[d,data]=useState(blank),[modal,open]=useState(location.hash==='#exemplo'?'Assistir exemplo':''),[method,pick]=useState(recover()?.method||'Pix'),[msg,tell]=useState(''),[edit,editing]=useState(false),[delivery,setDelivery]=useState({url:'',expires:0}),[stage,setStage]=useState('queued'),[playing,play]=useState(false)
useEffect(()=>{if(methods.card&&!methods.pix)pick('Cartão de crédito');if(methods.pix&&!methods.card)pick('Pix')},[methods.card,methods.pix])
const title=useRef<HTMLHeadingElement>(null),sound=useRef<HTMLAudioElement|null>(null)
const saved=recover(),pix=method==='Pix',support='Atendimento',shared=delivery.url?new URL(delivery.url,location.origin).href:''
const set=(k:keyof typeof blank,v:string|boolean|number)=>{data(old=>({...old,[k]:v}));tell('')}
function stop(){window.speechSynthesis?.cancel();sound.current?.pause();play(false)}
function go(to:number,prefill?:string){if(to===1&&n===0){clearCheckout();track('StartPersonalization');if(prefill)data(old=>({...old,name:prefill}))}stop();tell('');open('');page(to);if(to===0||to===17)editing(false);window.scrollTo(0,0)}
const [marketing,showMarketing]=useState(enabled&&!consent())
const qr=n===9?currentPix():null
const [busy,setBusy]=useState(false)
useEffect(()=>{
  const reset=()=>setBusy(false)
  window.addEventListener("pageshow",reset)
  return ()=>window.removeEventListener("pageshow",reset)
},[])
useEffect(()=>{
  const returned=returnedFromPix
  track('PageView')
  if(returned){pick('Pix');go(resumeInfiniteUrl()?10:19);return}
  const hash=location.hash
  if(hash==='#stripe-success'||hash==='#stripe-cancel'){
    history.replaceState(null,'',location.pathname)
    pick('Cartão de crédito')
    if(hash==='#stripe-success') go(10)
    else {
      go(11)
      tell('O checkout foi fechado. Confira o pagamento antes de tentar novamente.')
    }
  }else track('ViewContent')
},[])
async function checkout(){
  if(!checkoutOpen||!(pix?methods.pix:methods.card)){tell('O pagamento está temporariamente indisponível.');return}
  setBusy(true)
  tell('')
  try {
    if(!d.email){setBusy(false);go(1);return}
    await startCheckout(pix,{...d,email:d.email.trim()})
    setBusy(false)
  }
  catch(error) {
    setBusy(false)
    tell(error.message)
  }
}
useEffect(()=>{
title.current?.focus({preventScroll:true})
if(n>0&&n<17)save(n,method)
let live=true
const later=(v:number)=>{if(live)go(v)}
if(n===10){
  checkCheckout().then(later).catch(()=>{
    if(live){
      go(11)
      tell('Não foi possível verificar o pagamento. Consulte novamente nesta aba.')
    }
  })
}
let poll
if(n===9){
  const refresh=async()=>{
    try{
      const result=await checkCheckout()
      if(!live)return
      if(result!==11){later(result);return}
    }catch{if(live)tell('Consulta indisponível. Tentaremos novamente.')}
    if(live)poll=setTimeout(refresh,6000)
  }
  poll=setTimeout(refresh,4000)
}
if(n===12||n===13){
  const refresh=async()=>{
    try{
      const result=await deliveryStatus()
      if(!live)return
      setMail(result.mail || 'disabled')
      if(result.url){
        setDelivery(result)
        go(14)
        return
      }
      setStage(result.stage)
      if(['failed','manual_review'].includes(result.stage)){go(15);return}
      tell('')
    }catch{if(live)tell('Não conseguimos consultar o pedido. Verifique a conexão e mantenha esta aba aberta.')}
    if(live)poll=setTimeout(refresh,5000)
  }
  refresh()
}
return ()=>{live=false;clearTimeout(poll)}
},[n,method])
function listen(){
if(playing){stop();return}
if(t.audio){const a=sound.current=new Audio(t.audio);a.onended=stop;a.play().catch(()=>{stop();tell('Áudio indisponível.')});play(true);return}
const voice=window.speechSynthesis?.getVoices().find(v=>v.localService&&v.lang.toLowerCase().startsWith('pt'))
if(!voice){tell('Não encontramos uma voz em português instalada. Você pode ler a carta ou assistir ao exemplo.');return}
const line=new SpeechSynthesisUtterance(letter(d));line.voice=voice;line.rate=.88;line.pitch=.85;line.onend=()=>play(false);line.onerror=()=>play(false);play(true);window.speechSynthesis.speak(line)
}
const custom=d.achievement===achievements[6]
function next(omit=false){
if(n===1&&!d.recipient)return tell('Escolha para quem é a surpresa.')
if(n===2&&!nameSchema.safeParse(d.name).success)return tell('Digite apenas o primeiro nome, usando letras.')
if(n===3&&d.age<0)return tell("Escolha a idade para continuar.")
if(n===4&&!omit&&custom&&!/\p{L}/u.test(d.custom))return tell('Escreva uma frase para a criança ou escolha uma sugestão.')
if(n===7){
if(!nameSchema.safeParse(d.adult).success)return tell('Informe o primeiro nome do adulto.')
if(!emailSchema.safeParse(d.email.trim()).success)return tell('Confira o e-mail. Exemplo: voce@exemplo.com')
if(!d.auth||!d.terms)return tell('Confirme a autorização e aceite os termos para continuar.')
clearCheckout();track('InitiateCheckout')
}
track('PersonalizationStepCompleted',n)
if(n===4&&(omit||!d.achievement||d.achievement===achievements[7]))set('achievement',achievements[7])
if(n===5)track('PersonalizationCompleted')
if(edit){editing(false);go(6)}else go(n+1)
}
const ages=Array.from({length:18},(_,i)=>i)
function advance(step:number){track('PersonalizationStepCompleted',step);if(edit){editing(false);go(6)}else go(step+1)}
function input(k:'name'|'say'|'custom'|'wish'|'adult'|'email',label:string,hint=''){return <label>{label}<input autoComplete="off" type={k==='email'?'email':'text'} placeholder={hint} maxLength={k==='name'||k==='adult'?30:110} value={d[k]} onChange={e=>set(k,e.target.value)}/></label>}
function choices(k:'recipient'|'achievement',list:string[]){return <div className="options">{list.map(v=><button type="button" key={v} aria-pressed={d[k]===v} onClick={()=>{if(k==='recipient'){set('recipient',v);advance(1);return}set(k,d.achievement===v?'':v)}}>{v}{d[k]===v&&<Check/>}</button>)}</div>}
function action(label:string,fn:()=>void,primary=false){return <button type="button" className={primary?'primary':'outline'} onClick={fn}>{label}</button>}
async function copy(value:string){try{await navigator.clipboard.writeText(value);tell(value===shared?'Link privado copiado!':'Código Pix copiado!');if(value===shared)track('VideoShared')}catch{tell('Selecione e copie manualmente: '+value)}}


function back(){if(n===8&&(!d.name||!d.email)){go(1);return}if(edit){editing(false);go(6)}else go(n===17?0:n===16||n===11?8:n-1)}
const labels=['',...steps,'Revise seu pedido','Aguardando pagamento','Verificando pagamento…','Pagamento não confirmado','Pagamento confirmado','O Papai Noel está preparando sua mensagem!','Seu vídeo está pronto!','Não conseguimos preparar o vídeo','O pagamento expirou','Meu pedido']
const review=[d.recipient,d.name+(d.say?' ('+d.say+')':''),d.age<0?'Idade não escolhida':d.age===0?'Menos de um ano':d.age+' ano'+(d.age===1?'':'s'),d.achievement===achievements[6]?d.custom:d.achievement===achievements[7]?'Não informada':d.achievement,d.wish||'Sem pedido']
const resume=saved?.stage>=10&&saved.stage<=15?10:(saved?.stage<=8&&!d.name)||(saved?.stage===9&&!currentPix())?1:saved?.stage

const skip=(n===4&&(!d.achievement||d.achievement===achievements[7]))||(n===5&&!d.wish.trim())
const showAdvance=n<=7&&(n!==7||checkoutOpen)&&!(n===1&&!d.recipient)&&!(n===3&&d.age<0)
const summary=<div className="summary checkout-summary"><b>{t.product}</b><p>{d.name?'Para '+d.name:'Mensagem personalizada'}{d.email?' · '+d.email:''}</p><strong>Total · {price}</strong><small>Pagamento único, sem assinatura</small><div className="summary-links">{n===8&&d.email&&<button type="button" className="link" onClick={()=>go(7)}>Corrigir e-mail</button>}{n===8&&<button type="button" className="link" onClick={()=>go(d.name&&d.email?6:1)}>Editar pedido</button>}</div></div>
return <>
{marketing&&<aside className="marketing" role="region" aria-label="Consentimento de cookies"><div className="wrap marketing-inner"><p><b>Cookies de medição:</b> usamos o Meta Pixel sem enviar dados da criança.</p>
<div className="marketing-actions"><button type="button" className="outline" onClick={()=>{setConsent(false);showMarketing(false)}}>Recusar</button>
<button type="button" className="primary" onClick={()=>{setConsent(true);if(n===0)track('ViewContent');showMarketing(false)}}>Aceitar</button></div></div></aside>}
{!n?<Home checkoutOpen={checkoutOpen} go={go} open={v=>{if(v==='Preferências de anúncios'){showMarketing(true);window.scrollTo({top:0,behavior:'smooth'})}else open(v)}}/>:<>
<header><div className="wrap nav"><Logo home={()=>go(0)}/><button onClick={()=>go(n===17?0:17)}>{n===17?'Início':'Meu pedido'}</button></div></header>
<main className={"flow step"+n} key={n}>
{(n<=8||[16,17].includes(n))&&<button className="back" onClick={back}><ChevronLeft size={20}/>Voltar</button>}
{n<=7?<><small>{edit?'Editar resposta':n+' de 7 · '+phases[n]}</small><progress aria-label="Progresso da personalização" value={n} max={7}/></>:<Divider/>}

<h1 ref={title} tabIndex={-1}>{n===19?'Acompanhe sua mensagem':n===18?'Pagamento em revisão':(n===7||n===8)&&!checkoutOpen?'Sua carta está pronta!':labels[n]}</h1>
{n===1&&<><p className="hint">Vídeo para uma criança · {price}</p>{choices('recipient',recipients)}</>}
{n===2&&<><p>Use só o primeiro nome ou apelido. Não informe sobrenome ou outros dados pessoais.</p>{input('name','Primeiro nome','Ex.: Miguel')}{input('say','Como se pronuncia? (opcional)','Ex.: Mi-guél')}</>}
{n===3&&<><p>Toque na idade de {d.name}.</p>
<div className="age-grid" role="group" aria-label="Idade da criança">
{ages.map(age=><button type="button" key={age} className={age===0?'age-zero':undefined} aria-pressed={d.age===age} aria-label={age===0?'Menos de um ano':age===1?'1 ano':age+' anos'} onClick={()=>{set('age',age);advance(3)}}>{age===0?'Menos de 1 ano':age===1?'1 ano':age+' anos'}</button>)}
</div></>}
{n===4&&<>
<p>Escreva uma frase para {d.name} ou escolha uma das sugestões.</p>
<div className="compose">
<button className="write" aria-expanded={custom} aria-controls="compose-body" onClick={()=>set('achievement',custom?'':achievements[6])}><PenLine/>{achievements[6]}<ChevronDown/></button>
<div id="compose-body" hidden={!custom}>
<label htmlFor="phrase">O que o Papai Noel deve dizer a {d.name}?</label>
<p id="example">Escreva a frase inteira, como se estivesse falando com {d.name}.<br/>Exemplo: “Que orgulho de ver você nadando sem boia!”</p>
<textarea id="phrase" aria-describedby="example" rows={3} maxLength={110} value={d.custom} placeholder="Escreva aqui a sua frase" onChange={e=>set('custom',e.target.value)}/>
{d.custom.trim()&&<div className="linePreview" aria-live="polite"><b>Prévia da frase</b>“{personalLine(d.custom)}”</div>}
</div></div>
<div className="suggestions">Sugestões de conquistas</div>
{choices('achievement',achievements.slice(0,6))}
</>}
{n===5&&<>{input('wish','Desejo de Natal (opcional)','Ex.: uma bicicleta')}<div className="chips">{wishes.map(w=><button key={w} aria-pressed={d.wish===w} onClick={()=>set('wish',d.wish===w?'':w)}>{w}</button>)}</div><p>A mensagem fala do sonho sem prometer o presente.</p></>}
{n===6&&<><p>Confira o nome e a idade. Para mudar um detalhe, toque em Editar abaixo da carta.</p><div className="letter">{letter(d)}<b>Papai Noel</b></div><button className="outline" onClick={listen}><Volume2/>{playing?'Parar leitura':'Ouvir exemplo da carta'}</button><button className="link" onClick={()=>open('Assistir exemplo')}>Assistir ao vídeo de exemplo</button>{review.map((v,i)=><div className="row" key={i}><span>{['Para','Nome','Idade','Conquista','Desejo'][i]} · {v}</span><button aria-label={["Editar destinatário","Editar nome","Editar idade","Editar conquista","Editar desejo"][i]} onClick={()=>{editing(true);go(i+1)}}>Editar</button></div>)}<h3>{price} · Pagamento único</h3><p className="promise">Pronto em até 10 minutos, direto no seu e-mail. Pedidos até 24/12 às 12h.</p><p className="promise">Pix ou cartão · reembolso em 7 dias</p></>}
{n===7&&checkoutOpen&&<><p>Informe o e-mail do adulto que receberá o vídeo.</p>{input('adult','Seu primeiro nome')}{input('email','Seu e-mail para entrega','voce@exemplo.com')}<label><input type="checkbox" checked={d.auth} onChange={e=>set('auth',e.target.checked)}/>Tenho 18 anos ou mais e sou pai, mãe ou responsável legal, ou obtive consentimento específico e informado do responsável legal para personalizar e entregar o vídeo utilizando os dados fornecidos.</label><label><input type="checkbox" checked={d.terms} onChange={e=>set('terms',e.target.checked)}/>Li e aceito os Termos de Uso e estou ciente das políticas de privacidade e reembolso.</label>{['Termos de Uso','Política de Privacidade','Política de Reembolso'].map(s=><button className="link" key={s} onClick={()=>open(s)}>{s}</button>)}</>}
{n===8&&checkoutOpen&&<>
{summary}
<div className="payment-box">
<div className="payment-selected" role="status" aria-live="polite">
{pix?<QrCode size={22}/>:<CreditCard size={22}/>}
<div><strong>{pix?'Pix (InfinitePay)':'Cartão de crédito'}</strong><span>{pix?'Aprovação na hora · checkout seguro':'Checkout seguro Stripe'}</span></div>
{pix&&<span className="payment-badge">Principal</span>}
</div>
{methods.pix&&methods.card&&<button type="button" className="alt-method" disabled={busy} onClick={()=>{clearCheckout();pick(pix?'Cartão de crédito':'Pix');track('PaymentMethodSelected')}}>{pix?<><CreditCard size={18}/>Prefiro pagar com cartão</>:<><QrCode size={18}/>Voltar para Pix (InfinitePay)</>}</button>}
<ol className="checkout-steps">
<li>Você paga no checkout seguro da {pix?'InfinitePay':'Stripe'}</li>
<li>Volta para esta página automaticamente</li>
<li>Recebe o vídeo no seu e-mail em até 10 minutos</li>
</ol>
</div>
</>}
{(n===7||n===8)&&!checkoutOpen&&<><div className="summary"><b>Compras em breve</b><p>Sua mensagem pode ser personalizada e revisada. Estamos finalizando a abertura dos pagamentos.</p><strong>{price}</strong><small>Pagamento único, sem assinatura</small></div><button className="primary" onClick={()=>go(6)}>Voltar à minha carta</button><a className="outline" href={'mailto:'+seller.email}>Falar com atendimento</a></>}
{n===9&&qr&&<>
<p>{qr.live===true?'Abra o aplicativo do seu banco, escolha Pix e pague o valor informado no QR Code ou com o código copia e cola.':'Este código pertence a uma sessão de teste anterior. Não faça uma transferência.'}</p>
<img className="pix-code" alt={qr.live===true?"QR Code Pix":"QR Code Pix de teste"} src={qr.image.startsWith('data:image/png;base64,')?qr.image:'data:image/png;base64,'+qr.image}/>
<p>Válido até {new Date(qr.expiresAt).toLocaleTimeString('pt-BR')}</p>
<input readOnly value={qr.code} aria-label="Pix Copia e Cola"/>
{action('Copiar código Pix',()=>copy(qr.code),true)}
<p role="status">Consultando o pagamento automaticamente…</p>
{action('Verificar agora',()=>go(10))}
</>}
{n===10&&<div role="status"><Snowflake className="spin" size={66}/>Verificando pagamento…</div>}
{(n===12||n===13)&&<div role="status">
<Snowflake className="spin" size={56}/>
<p>{stages[stage]?.[1]}</p><progress value={stages[stage]?.[0]||0} max={100}/>
<p>{mail==='disabled'?'A produção continua em segundo plano. Acompanhe em Meu pedido nesta mesma aba.':'O vídeo vai aparecer aqui assim que ficar pronto. Você também receberá um link por e-mail, mesmo se fechar a página.'}</p>
</div>}
{n===11&&<><p>Ainda não temos confirmação do pagamento. Se você já pagou, não pague novamente.</p>{action('Consultar pagamento',()=>go(10),true)}{currentPix()&&action('Ver código Pix',()=>go(9))}{(resumeInfiniteUrl()||resumeCardUrl())&&action('Voltar ao checkout',()=>location.assign((resumeInfiniteUrl()||resumeCardUrl())!))}</>}
{n===16&&<><p>O prazo deste pagamento terminou. Se pagou e não recebeu confirmação, fale com o atendimento antes de criar outra cobrança.</p>{action('Voltar ao pedido',()=>{clearCheckout();go(d.email?8:1)},true)}</>}
{n===19&&<><p>Se o pagamento foi aprovado, vamos preparar o vídeo e enviar o link para o e-mail informado no pedido. Não pague novamente. Você também pode retornar à aba original para acompanhar.</p><a className="primary" href={'mailto:'+seller.email}>Falar com atendimento</a></>}
{n===18&&<><p>Seu pagamento está em revisão. Fale com o atendimento para verificar o pedido. Não faça outro pagamento.</p><a className="primary" href={'mailto:'+seller.email}>Falar com atendimento</a></>}
{n===15&&<><p>{stages[stage]?.[1]}. Não pague novamente.</p>{action('Consultar novamente',()=>go(13),true)}</>}
{n===14&&<>
<DeliveryPlayer url={delivery.url}/>
{mail!=='disabled'&&<p role="status">{mail==='failed'?'O envio por e-mail falhou. Baixe o vídeo aqui para guardar uma cópia.':mail==='accepted'?'Enviamos o link por e-mail. Se precisar, confira a pasta de spam.':'O envio por e-mail está na fila. Você já pode assistir e baixar o vídeo.'}</p>}
<div className="saveVideo">
<a className="primary" download="Magia-do-Noel.mp4" href={shared+'?download=1'} onClick={()=>track('VideoDownloaded')}><Download/>Baixar vídeo</a>
<p>Guarde seu vídeo no seu aparelho para assistir sem internet.</p>
</div>
<section className="shareVideo">
<h3>Compartilhar com a família</h3>
<p>Qualquer pessoa com o link poderá assistir até {new Date(delivery.expires).toLocaleString('pt-BR')}. Compartilhe apenas com pessoas de confiança.</p>
<a className="outline" target="_blank" rel="noopener noreferrer" href={'https://wa.me/?text='+encodeURIComponent('Veja a mensagem do Papai Noel! '+shared)} onClick={()=>track('VideoShared')}><MessageCircle/>Enviar link pelo WhatsApp</a>
<button className="link" onClick={()=>copy(shared)}><Copy size={18}/>Copiar link</button>
{msg&&<p className="notice" role="status">{msg}</p>}
</section>
<button className="link" onClick={()=>{data(blank);forget();clearCheckout();go(1)}}><Gift size={19}/>Criar outro vídeo</button>
</>}
{n===17&&(saved?<><h3>{labels[saved.stage]}</h3><p>{saved.stage>=8?t.product+' · '+price+' · '+saved.method:'Etapa '+saved.stage+' de 7'}</p><p>Este navegador guarda o progresso. Retome o pagamento na mesma aba. O servidor guarda as respostas por até sete dias após iniciar o checkout.</p>{action('Retomar pedido',()=>go(resume),true)}{action('Apagar progresso',()=>{forget();clearCheckout();data(blank);go(0)})}</>:<><p>Você ainda não começou um pedido neste navegador.</p>{action(t.cta,()=>go(1),true)}</>)}
{n>7&&!(n===8&&checkoutOpen)&&n!==14&&msg&&<p className="notice" role="alert">{msg}</p>}
{showAdvance&&<div className="advance">{msg&&<p className="notice" role="alert">{msg}</p>}
{n===4?<>{!skip&&action(edit?'Salvar alteração':'Continuar',()=>next(),true)}<button className="skip" onClick={()=>next(true)}>Pular esta etapa</button></>:action(skip?'Continuar sem desejo':edit?'Salvar alteração':(n===6&&!checkoutOpen?'Concluir personalização':nextLabels[n]),()=>next(),true)}</div>}
{n===8&&checkoutOpen&&<div className="advance">{msg&&<p className="notice" role="alert">{msg}</p>}<button type="button" className="primary" disabled={busy} onClick={checkout}>{busy?'Aguarde…':!d.email?'Preencher pedido':pix?'Pagar '+price+' com Pix':'Pagar '+price+' com cartão'}</button><p className="promise">Pagamento seguro · reembolso em 7 dias</p></div>}
<button className="link" onClick={()=>open(support)}>{support}</button>
</main></>}
{modal&&<Modal title={modal==='Assistir exemplo'?'O vídeo do Miguel':modal} close={()=>open('')}>{modal==='Assistir exemplo'?<><div className="sample-player"><Player start={location.hash!=='#exemplo'}/></div><p className="sample-note">Miguel, 6 anos · 40 segundos. No seu vídeo, o Papai Noel falará o nome e os detalhes da sua criança.</p>{action(n===6?'Voltar à minha carta':'Criar meu vídeo por '+price,()=>n===6?open(''):go(1),true)}</>:policies[modal]?<><LegalContent title={modal}/><a className="link" href={policies[modal].path} target="_blank" rel="noreferrer">Abrir documento completo</a></>:<><p>{info[modal]}</p>{modal===support&&<><a className="primary" href={'mailto:'+seller.email}>Enviar e-mail</a>{action('Ver meu pedido',()=>go(17))}<a className="link" href="/reembolso" target="_blank" rel="noreferrer">Solicitar reembolso</a></>}</>}</Modal>}
</>}
const returnedFromPix=['/','/pagamento/retorno'].includes(location.pathname)&&rememberInfiniteReturn()
const currentPath=location.pathname.replace(/\/$/,'') || '/'
const policyTitle=Object.keys(policies).find(k=>policies[k].path===currentPath)
if(policyTitle)document.title=policyTitle+' | Magia do Noel'
else if(currentPath==='/admin')document.title='Administração | Magia do Noel'
createRoot(document.getElementById('root')!).render(currentPath==='/admin'?<Admin/>:policyTitle?<LegalPage title={policyTitle}/>:<App/>)


