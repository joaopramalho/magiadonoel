import React,{useState,useEffect,useRef} from 'react'
import {createRoot} from 'react-dom/client'
import {Gift,Check,Minus,Plus,Volume2,Copy,Download,MessageCircle,RotateCcw,Play,PenLine,ChevronDown,CreditCard,QrCode,ChevronLeft,Snowflake} from 'lucide-react'
import {Home,Modal,Player,Logo,Divider} from './Home'
import {theme as t,price,phases,nextLabels,steps,recipients,achievements,wishes,info} from './product'
import {personalLine,blank,nameSchema,emailSchema,letter,track,payment,video,recover,save,forget} from './services'
import './style.css'
function DeliveryPlayer(){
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
  <video ref={ref} poster={t.poster} src={t.sample} controls={mode==='watching'} playsInline preload="none"
    aria-label="Amostra do Miguel, com música e legendas"
    onPlay={()=>{change('watching');track('VideoPlay')}} onEnded={()=>change('ended')} onError={()=>change('error')}/>
  {mode!=='watching'&&<button onClick={watch}><span>{mode==='ended'?<RotateCcw/>:<Play fill="currentColor"/>}
    {mode==='ended'?'Assistir novamente':mode==='error'?'Tentar novamente':'Assistir ao vídeo'}</span></button>}
 </div>
}
function App(){
const [n,page]=useState(0),[d,data]=useState(blank),[modal,open]=useState(location.hash==='#exemplo'?'Assistir exemplo':''),[method,pick]=useState(recover()?.method||'Pix'),[msg,tell]=useState(''),[edit,editing]=useState(false),[fail,setFail]=useState(false),[stage,setStage]=useState(0),[playing,play]=useState(false)
const title=useRef<HTMLHeadingElement>(null),sound=useRef<HTMLAudioElement|null>(null)
const saved=recover(),pix=method==='Pix',support='Atendimento',shared=location.origin+location.pathname+'#exemplo'
const set=(k:keyof typeof blank,v:string|boolean|number)=>{data(old=>({...old,[k]:v}));tell('')}
function stop(){window.speechSynthesis?.cancel();sound.current?.pause();play(false)}
function go(to:number,prefill?:string){if(to===1&&n===0){track('StartPersonalization');if(prefill)data(old=>({...old,name:prefill}))}stop();tell('');open('');page(to);if(to===0||to===17)editing(false);window.scrollTo(0,0)}
useEffect(()=>{track('PageView')},[])
useEffect(()=>{
title.current?.focus({preventScroll:true})
if(n>0&&n<17)save(n,method)
let live=true
const later=(v:number)=>{if(live)go(v)}
if(n===10)payment.verify(fail).then(later)
if(n===12)track('Purchase')
if(n===13){setStage(0);video.generate(fail).then(later)}
const timer=n===13?setInterval(()=>setStage(s=>Math.min(s+1,2)),1800):undefined
return ()=>{live=false;clearInterval(timer)}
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
track('InitiateCheckout')
}
track('PersonalizationStepCompleted',n)
if(n===4&&(omit||!d.achievement||d.achievement===achievements[7]))set('achievement',achievements[7])
if(n===5)track('PersonalizationCompleted')
if(edit){editing(false);go(6)}else go(n+1)
}
function input(k:'name'|'say'|'custom'|'wish'|'adult'|'email',label:string,hint=''){return <label>{label}<input autoComplete="off" type={k==='email'?'email':'text'} placeholder={hint} maxLength={k==='name'||k==='adult'?30:110} value={d[k]} onChange={e=>set(k,e.target.value)}/></label>}
function choices(k:'recipient'|'achievement',list:string[]){return <div className="options">{list.map(v=><button key={v} aria-pressed={d[k]===v} onClick={()=>{set(k,k==='achievement'&&d.achievement===v?'':v);}}>{v}{d[k]===v&&<Check/>}</button>)}</div>}
function action(label:string,fn:()=>void,primary=false){return <button className={primary?'primary':'outline'} onClick={fn}>{label}</button>}
async function copy(value:string){try{await navigator.clipboard.writeText(value);tell(value===shared?'Link da amostra copiado!':'Código de demonstração copiado!');if(value===shared)track('VideoShared')}catch{tell('Selecione e copie manualmente: '+value)}}
function verify(error=false){setFail(error);go(10)}
function generate(error=false){setStage(0);setFail(error);go(13)}
function back(){if(n===8&&(!d.name||!d.email)){go(1);return}if(edit){editing(false);go(6)}else go(n===17?0:n===16||n===11?8:n-1)}
const labels=['',...steps,'Revise seu pedido','Aguardando pagamento','Verificando pagamento…','Pagamento não aprovado','Pagamento confirmado','O Papai Noel está preparando sua mensagem!','Seu vídeo está pronto!','Não conseguimos preparar o vídeo','O Pix expirou','Meu pedido']
const review=[d.recipient,d.name+(d.say?' ('+d.say+')':''),d.age===0?'Menos de um ano':d.age+' ano'+(d.age===1?'':'s'),d.achievement===achievements[6]?d.custom:d.achievement===achievements[7]?'Não informada':d.achievement,d.wish||'Sem pedido']
const resume=saved?.stage<=7&&!d.name?1:saved?.stage
function tests(children:React.ReactNode){return <details className="tests"><summary>Testar falhas da simulação</summary>{children}</details>}
const skip=(n===4&&(!d.achievement||d.achievement===achievements[7]))||(n===5&&!d.wish.trim())
const summary=<div className="summary"><b>{t.product}</b><p>{d.name?'Para '+d.name:'Vídeo de exemplo'} {d.email?' · '+d.email:''}</p><strong>Total · {price}</strong><small>Pagamento único, sem assinatura</small>{n===8&&d.email&&<button className="link" onClick={()=>go(7)}>Corrigir e-mail</button>}</div>
return <>
{!n?<Home go={go} open={open}/>:<>
<header><div className="wrap nav"><Logo home={()=>go(0)}/><button onClick={()=>go(n===17?0:17)}>{n===17?'Início':'Meu pedido'}</button></div></header>
<main className={"flow step"+n} key={n}>
{(n<=9||[11,16,17].includes(n))&&<button className="back" onClick={back}><ChevronLeft size={20}/>Voltar</button>}
{n<=7?<><small>{edit?'Editar resposta':n+' de 7 · '+phases[n]}</small><progress aria-label="Progresso da personalização" value={n} max={7}/></>:<Divider/>}
{n>=8&&n<=16&&<small>Simulação • Sem cobrança ou envio real</small>}
<h1 ref={title} tabIndex={-1}>{labels[n]}</h1>
{n===1&&<><p className="hint">Vídeo para uma criança · {price}<br/>Simulação sem cobrança.</p>{choices('recipient',recipients)}</>}
{n===2&&<><p>Use só o primeiro nome ou apelido. Para testar, escolha um nome fictício.</p>{input('name','Primeiro nome','Ex.: Miguel')}{input('say','Como se pronuncia? (opcional)','Ex.: Mi-guél')}</>}
{n===3&&<><p>Use os botões para ajustar a idade de {d.name}.</p>
<div className="age">
<button aria-label="Diminuir idade" disabled={d.age===0} onClick={()=>set('age',d.age-1)}><Minus/></button>
<strong aria-live="polite" aria-atomic="true">{review[2]}</strong>
<button aria-label="Aumentar idade" disabled={d.age===17} onClick={()=>set('age',d.age+1)}><Plus/></button>
</div></>}
{n===4&&<>
<p>Escreva uma frase para {d.name} ou escolha uma das sugestões.</p>
<div className="compose">
<button className="write" aria-expanded={custom} aria-controls="compose-body" onClick={()=>set('achievement',custom?'':achievements[6])}><PenLine/>{achievements[6]}<ChevronDown/></button>
<div id="compose-body" hidden={!custom}>
<label htmlFor="phrase">O que o Papai Noel deve dizer a {d.name}?</label>
<p id="example">Escreva a frase inteira, como se estivesse falando com {d.name}.<br/>Exemplo: “Que orgulho de ver você nadando sem boia!”</p>
<textarea id="phrase" aria-describedby="example" rows={3} maxLength={160} value={d.custom} placeholder="Escreva aqui a sua frase" onChange={e=>set('custom',e.target.value)}/>
{d.custom.trim()&&<div className="linePreview" aria-live="polite"><b>Prévia da frase</b>“{personalLine(d.custom)}”</div>}
</div></div>
<div className="suggestions">Sugestões de conquistas</div>
{choices('achievement',achievements.slice(0,6))}
</>}
{n===5&&<>{input('wish','Desejo de Natal (opcional)','Ex.: uma bicicleta')}<div className="chips">{wishes.map(w=><button key={w} aria-pressed={d.wish===w} onClick={()=>set('wish',d.wish===w?'':w)}>{w}</button>)}</div><p>A mensagem fala do sonho sem prometer o presente.</p></>}
{n===6&&<><p>Confira o nome e a idade. Para mudar um detalhe, toque em Editar abaixo da carta.</p><div className="letter">{letter(d)}<b>Papai Noel</b></div><button className="outline" onClick={listen}><Volume2/>{playing?'Parar leitura':'Ouvir exemplo da carta'}</button><button className="link" onClick={()=>open('Assistir exemplo')}>Assistir ao vídeo de exemplo</button>{review.map((v,i)=><div className="row" key={i}><span>{['Para','Nome','Idade','Conquista','Desejo'][i]} · {v}</span><button aria-label={["Editar destinatário","Editar nome","Editar idade","Editar conquista","Editar desejo"][i]} onClick={()=>{editing(true);go(i+1)}}>Editar</button></div>)}<h3>{price} · Pagamento único</h3></>}
{n===7&&<><p>O e-mail é do adulto que vai receber o vídeo. Use dados fictícios neste teste. Não enviaremos e-mail.</p>{input('adult','Seu primeiro nome')}{input('email','Seu e-mail para entrega','voce@exemplo.com')}<label><input type="checkbox" checked={d.auth} onChange={e=>set('auth',e.target.checked)}/>Sou adulto e tenho autorização para fornecer as informações da criança.</label><label><input type="checkbox" checked={d.terms} onChange={e=>set('terms',e.target.checked)}/>Li e aceito os Termos de Uso.</label>{['Termos de Uso','Política de Privacidade'].map(s=><button className="link" key={s} onClick={()=>open(s)}>{s}</button>)}</>}
{n===8&&<>{summary}<button className="link" onClick={()=>go(d.name&&d.email?6:1)}>Editar pedido</button><h3>Escolha a forma de pagamento</h3><div className="options">{['Pix','Cartão de crédito'].map((v,i)=><button key={v} aria-pressed={method===v} onClick={()=>{pick(v);track('PaymentMethodSelected')}}>{i?<CreditCard/>:<QrCode/>}{v}</button>)}</div><p>{pix?'Veja como seria o pagamento por Pix. Não faça uma transferência.':'Use o cartão fictício da demonstração. Nenhum dado bancário será solicitado.'}</p>{action(pix?'Simular Pix':'Simular pagamento com cartão',()=>pix?go(9):verify(),true)}{!pix&&tests(action('Simular recusa',()=>verify(true)))}</>}
{n===9&&<><QrCode size={110}/><p>QR ilustrativo · {price}</p><p>Fique nesta tela e toque em “Simular pagamento”. Não abra o banco.</p><button className="outline" onClick={()=>copy(payment.code)}><Copy/>Copiar código Pix</button>{action('Simular pagamento',()=>verify(),true)}<details><summary>Como funciona o Pix na compra real?</summary><ol><li>Copie o código Pix.</li><li>No aplicativo do banco, escolha Pix Copia e Cola.</li><li>Confira os dados e confirme. Volte ao site e abra Meu pedido.</li></ol></details>{tests(<div className="chips">{action('Simular expiração',()=>go(16))}{action('Simular falha',()=>verify(true))}</div>)}</>}
{(n===10||n===13)&&<div role="status"><Snowflake className="spin" size={66}/><p>{n===10?'Consultando a confirmação de teste…':['Preparando sua mensagem…','Gravando a voz do Papai Noel…','Finalizando seu vídeo…'][stage]}</p></div>}
{(n===11||n===16)&&<><p>Nenhum valor foi cobrado.</p>{action(n===16?'Gerar novo Pix de teste':'Tentar novamente',()=>go(n===16?9:8),true)}</>}
{n===12&&<>{summary}{action('Preparar meu vídeo',()=>generate(),true)}{tests(action('Simular erro de preparação',()=>generate(true)))}</>}
{n===15&&action('Tentar novamente',()=>generate(),true)}
{n===14&&<>
<DeliveryPlayer/>
<div className="saveVideo">
<a className="primary" download="Magia-do-Noel.mp4" href={t.sample} onClick={()=>track('VideoDownloaded')}><Download/>Baixar vídeo</a>
<p>Guarde a amostra do Miguel no seu aparelho para assistir sem internet.</p>
</div>
<section className="shareVideo">
<h3>Compartilhar com a família</h3>
<p>O link abre a amostra para quem tem acesso ao site. Para enviar o vídeo a qualquer pessoa, baixe o arquivo e anexe na conversa.</p>
<a className="outline" target="_blank" rel="noopener noreferrer" href={'https://wa.me/?text='+encodeURIComponent('Veja este exemplo da Magia do Noel! '+shared)} onClick={()=>track('VideoShared')}><MessageCircle/>Enviar link pelo WhatsApp</a>
<button className="link" onClick={()=>copy(shared)}><Copy size={18}/>Copiar link</button>
{msg&&<p className="notice" role="status">{msg}</p>}
</section>
<button className="link" onClick={()=>{data(blank);forget();go(1)}}><Gift size={19}/>Criar outro vídeo</button>
</>}
{n===17&&(saved?<><h3>{labels[saved.stage]}</h3><p>{saved.stage>=8?t.product+' · '+price+' · '+saved.method:'Etapa '+saved.stage+' de 7'}</p><p>Guardamos só o progresso neste navegador. Se você recarregou a página, as respostas foram apagadas. Depois do checkout, você pode retomar com a amostra.</p>{action('Retomar pedido',()=>go(resume),true)}{action('Apagar progresso',()=>{forget();data(blank);go(0)})}</>:<><p>Você ainda não começou um pedido neste navegador.</p>{action(t.cta,()=>go(1),true)}</>)}
{n>7&&n!==14&&msg&&<p className="notice" role="alert">{msg}</p>}
{n<=7&&<div className="advance">{msg&&<p className="notice" role="alert">{msg}</p>}
{n===4?<>{!skip&&action(edit?'Salvar alteração':'Continuar',()=>next(),true)}<button className="skip" onClick={()=>next(true)}>Pular esta etapa</button></>:action(skip?'Continuar sem desejo':edit?'Salvar alteração':nextLabels[n],()=>next(),true)}</div>}
<button className="link" onClick={()=>open(support)}>{support}</button>
</main></>}
{modal&&<Modal title={modal} close={()=>open('')}>{modal==='Assistir exemplo'?<><Player start={location.hash!=='#exemplo'}/><p>Esta é a amostra do Miguel, com música e legendas. Na demonstração, você personaliza a carta e recebe este mesmo vídeo.</p>{action(n===6?'Voltar à minha carta':'Criar meu vídeo por '+price,()=>n===6?open(''):go(1),true)}</>:<><p>{info[modal]}</p>{modal===support&&action('Ver meu pedido',()=>go(17))}</>}</Modal>}
</>}
createRoot(document.getElementById('root')!).render(<App/>)
