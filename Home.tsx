import {track,enabled} from './pixel'
import React,{useState,useEffect,useRef} from 'react'
import {Gift,Mail,Play,Check,Plus,X,ShieldCheck,Clock} from 'lucide-react'
import {theme as t,price,faq,how,legalLinks} from './product'
import {seller} from './legal'
export function Star(){return <svg aria-hidden="true" className="star" viewBox="0 0 40 48"><path fill="currentColor" d="M20 0Q22 22 40 24Q22 26 20 48Q18 26 0 24Q18 22 20 0"/></svg>}
export function Logo({home}:{home:()=>void}){return <button className="logo" onClick={home}><Star/>{t.name}<Star/></button>}
export function Divider(){return <div className="divider"><Star/></div>}
export function PaymentBadges(){return <div className="pay-badges" aria-label="Formas de pagamento aceitas: Pix, Visa, Mastercard e Elo">
<span className="pay-badge pay-pix"><svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24"><path fill="#2bb5a0" d="M12 2.4 16.8 7.2 12 12 7.2 7.2zm0 9.6 4.8 4.8L12 21.6 7.2 16.8zM2.4 12 7.2 7.2 12 12 7.2 16.8zm14.4-4.8L21.6 12l-4.8 4.8L12 12z"/></svg>Pix</span>
<span className="pay-badge"><svg aria-hidden="true" width="32" height="12" viewBox="0 0 48 16"><text x="24" y="13" textAnchor="middle" fill="#1a1f71" fontFamily="sans-serif" fontWeight="800" fontStyle="italic" fontSize="14" letterSpacing="-.5">VISA</text></svg></span>
<span className="pay-badge" aria-label="Mastercard"><svg aria-hidden="true" width="24" height="15" viewBox="0 0 28 18"><circle cx="10.5" cy="9" r="6.5" fill="#eb001b"/><circle cx="17.5" cy="9" r="6.5" fill="#f79e1b" fillOpacity=".88"/></svg></span>
<span className="pay-badge"><svg aria-hidden="true" width="24" height="13" viewBox="0 0 36 16"><text x="18" y="13" textAnchor="middle" fill="#231f20" fontFamily="sans-serif" fontWeight="800" fontSize="13">elo</text></svg></span>
</div>}
function christmasUrgency(){
try{
const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',month:'2-digit',day:'2-digit'}).formatToParts(new Date())
const m=Number(parts.find(p=>p.type==='month')?.value||0),day=Number(parts.find(p=>p.type==='day')?.value||0)
if(m===12&&day===25)return 'É Natal! Vídeo pronto em até 10 min'
if(m===12&&day===24)return 'Véspera de Natal · receba hoje em até 10 min'
if(m===12&&day>=1&&day<=23){const left=25-day;return (left===1?'Falta 1 dia':'Faltam '+left+' dias')+' para o Natal · pronto em até 10 min'}
}catch{}
return 'Vídeo pronto em até 10 minutos no seu e-mail'
}
export function Modal({title,close,children}:{title:string,close:()=>void,children:React.ReactNode}){
const ref=useRef<HTMLDialogElement>(null)
useEffect(()=>{ref.current?.showModal();return ()=>ref.current?.close()},[])
return <dialog aria-label={title} ref={ref} onCancel={close} onClick={e=>{if(e.target===ref.current)close()}}><article><button aria-label="Fechar" className="close" onClick={close}><X/></button><h2>{title}</h2>{children}</article></dialog>}
export function Player({start=false}:{start?:boolean}){const [error,set]=useState(false);return error?<button className="outline" onClick={()=>set(false)}>Falha ao carregar. Tentar novamente</button>:<video poster={t.poster} src={t.sample} controls playsInline autoPlay={start} preload="none" onError={()=>set(true)} onPlay={()=>track('SampleVideoPlay')} onEnded={()=>track('SampleVideoCompleted')} aria-label="Vídeo personalizado do Miguel, com música e legendas"/>}
export type Actions={go:(n:number,name?:string)=>void,open:(s:string)=>void,checkoutOpen:boolean}
export function Home({go,open}:Actions){
const [stick,sticky]=useState(false)
const buy=useRef<HTMLButtonElement>(null)
useEffect(()=>{function scroll(){
const occupied=Array.from(document.querySelectorAll('.personalize .primary,.pricing .primary,.end .primary')).some(el=>{
const r=el.getBoundingClientRect()
return r.top<window.innerHeight+10&&r.bottom>0
})
sticky(!occupied&&(buy.current?.getBoundingClientRect().bottom||0)<0 && (document.querySelector('.end')?.getBoundingClientRect().top??Infinity)>window.innerHeight-80)}scroll();window.addEventListener('scroll',scroll);return ()=>window.removeEventListener('scroll',scroll)},[])
function begin(){go(1)}
function showSample(){track('SampleVideoOpened');open('Assistir exemplo')}
return <>
<header><div className="wrap nav"><Logo home={()=>window.scrollTo(0,0)}/><nav><a href="#como">Como funciona</a><a href="#duvidas">Dúvidas</a><button className="order" onClick={()=>go(17)}><Mail size={19}/>Meu pedido</button></nav></div></header>
<main><section className="hero wrap">
<div className="headline"><div className="eyebrow"><Star/> Vídeo personalizado de Natal <Star/></div><h1>{t.title} <em>{t.accent}</em></h1><p>{t.description}</p></div>
<button className="poster sample-card" aria-label="Assistir ao vídeo do Miguel, 40 segundos" onClick={showSample}><img src={t.poster} alt="Papai Noel no vídeo personalizado do Miguel" fetchPriority="high"/><span className="watch"><i><Play size={30} fill="currentColor"/></i><span><b>Ver o vídeo do Miguel</b><small>Exemplo real · 40 segundos</small></span></span></button>
<div className="offer"><div className="urgency-pill"><Clock size={15}/>{christmasUrgency()}</div><div className="price"><strong>{price}</strong><span>Pagamento único</span></div><button ref={buy} className="primary" onClick={begin}><Gift/>{t.cta}</button><div className="hero-trust"><span><Check size={18}/>Pronto em até 10 minutos, direto no seu e-mail</span><span><ShieldCheck size={18}/>Pix ou cartão · reembolso em 7 dias</span><span><Mail size={18}/>Sem cadastro e sem foto da criança</span></div><PaymentBadges/></div>
</section>
<section id="como" className="how"><Divider/><h2>Um pouquinho de magia em <em>três passos</em></h2><div className="wrap trio">{how.map((s,i)=><div key={s}><img loading="lazy" src={'/passo'+i+'.webp'} alt=""/><h3>{s}</h3><p>{["Use só o primeiro nome e a idade. A conquista e o desejo são opcionais.","Confira a carta e ajuste os detalhes antes de seguir para o pagamento.","Assista no celular, receba o link por e-mail, baixe e compartilhe pelo WhatsApp."][i]}</p></div>)}</div></section>
<section className="wrap personalize"><div><h2>Uma mensagem feita <em>só para ela</em></h2><p>No exemplo, o Miguel tem 6 anos, aprendeu a andar de bicicleta e sonha com um telescópio. Você pode escolher detalhes que deixam a mensagem da sua criança especial.</p><button className="outline" onClick={showSample}><Play size={20}/>Assistir ao exemplo completo</button></div><div className="personal-list"><h3>O que você escolhe</h3><p><Check size={20}/>Nome que o Papai Noel vai falar</p><p><Check size={20}/>Idade da criança</p><p><Check size={20}/>Uma conquista que deu orgulho (opcional)</p><p><Check size={20}/>Um desejo de Natal (opcional)</p><button className="primary" onClick={begin}><Gift/>Criar meu vídeo por {price}</button></div></section>
<section className="family" style={{backgroundImage:'linear-gradient(90deg,#1d0b03b0,transparent),url('+t.family+')'}}><div className="wrap"><h2>Uma lembrança que vai muito além do Natal.</h2><p>Para assistir em família, guardar a lembrança de quando eram pequenos e rever em outros Natais.</p></div></section>
<section className="pricing"><Divider/><h2>{t.product}</h2><div className="price"><strong>{price}</strong> Pagamento único</div>{['Vídeo personalizado com nome e idade','Conquista e desejo de Natal opcionais','Receba por e-mail, baixe e envie pelo WhatsApp'].map(s=><p key={s}><Check/>{s}</p>)}<button className="primary" onClick={begin}><Gift/>{t.cta}</button><PaymentBadges/></section>
<section className="faq" id="duvidas"><h2>Dúvidas frequentes</h2>{faq.map(([q,a])=><details key={q}><summary>{q}<Plus/></summary><p>{a}</p></details>)}</section>
<section className="end"><Divider/><h2>Neste Natal, dê uma lembrança que vai ficar para sempre.</h2><button className="primary" onClick={begin}>Criar meu vídeo por {price}</button></section></main>
<footer><Logo home={()=>window.scrollTo(0,0)}/><div className="footer-links">{legalLinks.map(l=><a key={l.title} href={l.path}>{l.title}</a>)}<button onClick={()=>go(17)}>Recuperar pedido</button>{enabled&&<button onClick={()=>open('Preferências de anúncios')}>Preferências de anúncios</button>}</div><small>Imagens e narração produzidas com inteligência artificial.</small><small className="seller-details">{seller.name} · CNPJ {seller.cnpj}<br/>{seller.address}<br/><a href={'mailto:'+seller.email}>{seller.email}</a></small></footer>
{stick&&<div className="sticky"><button className="primary" onClick={begin}>Criar meu vídeo por {price}</button><small>Pix ou cartão · pronto em até 10 minutos</small></div>}
</>}


