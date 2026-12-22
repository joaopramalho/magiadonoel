import { price } from './product'
import { openAdminCheckout } from './checkout'
import { useState, useEffect, useCallback, useRef } from 'react'
import { Activity, AlertCircle, ArrowDownToLine, ArrowLeft, ArrowRight, CheckCircle2, Clock, CreditCard, Eye, Film, Gift, LogOut, Mail, Monitor, Plus, RefreshCw, Search, X } from 'lucide-react'
import { stages, reasons } from './generation'
import './admin.css'

type Metrics = { usd?: number; brl?: number; hits?: number; misses?: number; chars?: number; calls?: number; seconds?: number; runtime?: number; film_hit?: boolean; mock?: boolean }
type Row = {
  id: string; created: number; expires: number; paid?: number; method: string; status: string
  provider_capture?: string; provider_order?: string; provider_invoice?: string; provider_payment?: string;
  live_payment?: number; checkout_mode?: string; authorized_test?: number; mail_state?: string; mail_reason?: string; mail_attempts?: number; mail_sent?: number
  stage?: string; started?: number; ended?: number; reason?: string; attempt?: number; until_ms?: number
  history?: { num: number; started: number; ended?: number; reason?: string }[]
  metrics?: Metrics; amount: number
  attribution?: {channel:string;utm_source?:string;utm_medium?:string;utm_campaign?:string;utm_content?:string;fbclid?:string;referrer?:string}|null
}
type Dashboard = {
  totals: { total: number; paid: number; revenue: number; sandbox_paid?: number }
  rows: Row[]; origins?: {channel:string;orders:number;paid:number;revenue:number}[]; mac?: { seen: number; id: string }
  production?: { queued: number; running: number; ready: number; attention: number; mail_attention: number; mail_accepted: number; mail_pending: number }
  configuration?: { checkout: string; email: boolean; payments?: {cardReady:boolean;pixReady:boolean;card:boolean;pix:boolean} }; retention?: number
}
type Detail = { child?: string; age?: number; adult?: string; email?: string; achievement?: string; wish?: string }
const money = (v = 0) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const date = (v?: number) => v ? new Date(v).toLocaleString('pt-BR', {timeZone:'America/Sao_Paulo', day:'2-digit', month:'2-digit', hour:'2-digit', minute:'2-digit'}) : '—'
const elapsed = (s?: number) => !s ? '—' : s < 60 ? Math.round(s)+' s' : Math.floor(s/60)+' min '+Math.round(s%60)+' s'
const mailLabels: Record<string,string> = { pending:'Na fila', sending:'Enviando', accepted:'Aceito pelo provedor', failed:'Falhou', disabled:'Não enviado' }
const statusLabels: Record<string,string> = { test:'Teste interno', paid:'Pago', pending:'Aguardando pagamento', expired:'Expirado', refunded:'Reembolsado / em revisão',disputed:'Em disputa' }
const originLabels:Record<string,string>={meta:'Meta Ads',organico:'Orgânico',direto:'Direto',afiliada:'Afiliada'}
const originLabel=(r:Row)=>r.attribution?(originLabels[r.attribution.channel]||r.attribution.channel):'Sem registro'
const isLive = (r:Row) => r.checkout_mode === 'live' || r.live_payment === 1
const isAttention = (r:Row) => ['refunded','disputed'].includes(r.status)||['failed','manual_review'].includes(r.stage || '') || ['failed','disabled'].includes(r.mail_state || '') || (!!r.until_ms && r.until_ms <= Date.now() && !['queued','ready','failed','manual_review'].includes(r.stage || ''))
function Badge({tone='neutral',children}:{tone?:string; children:React.ReactNode}){return <span className={'ad-badge '+tone}>{children}</span>}
function stageTone(stage?:string){return stage==='ready'?'success':stage==='failed'||stage==='manual_review'?'danger':stage==='queued'?'warn':stage?'blue':'neutral'}
function Stage({row}:{row:Row}){return <Badge tone={stageTone(row.stage)}>{stages[row.stage || '']?.[1] || 'Não iniciada'}</Badge>}
function Metric({label,value,note,icon}:{label:string;value:React.ReactNode;note:string;icon:React.ReactNode}){
  return <div className="ad-card ad-kpi"><div className="ad-kpi-title">{label}<span>{icon}</span></div><div className="ad-kpi-num">{value}</div><p>{note}</p></div>
}
function AdminModal({children,close,label,side=false}:{children:React.ReactNode;close:()=>void;label:string;side?:boolean}){
  const ref=useRef<HTMLDialogElement>(null)
  useEffect(()=>{const el=ref.current;el?.showModal();return()=>el?.close()},[])
  return <dialog ref={ref} className={'ad-native-dialog '+(side?'ad-native-side':'')} aria-label={label} onCancel={e=>{e.preventDefault();close()}} onClick={e=>{if(e.target===ref.current)close()}}>{children}</dialog>
}
export function Admin(){
  const [token,setToken]=useState(''), [report,setReport]=useState<Dashboard>(), [error,setError]=useState(''), [notice,setNotice]=useState('')
  const [busy,setBusy]=useState(false), [auto,setAuto]=useState(true), [updated,setUpdated]=useState(0)
  const [scope,setScope]=useState('all'), [filter,setFilter]=useState('all'), [search,setSearch]=useState('')
  const [selected,setSelected]=useState(''), [detail,setDetail]=useState<Detail>(), [detailError,setDetailError]=useState(''), [preview,setPreview]=useState('')
  const [testOpen,setTestOpen]=useState(false)
  const [liveOpen,setLiveOpen]=useState(false),[liveResult,setLiveResult]=useState<{id:string;url?:string;gateway?:string;expiresAt?:string}>(),[liveError,setLiveError]=useState(''),[liveOrder,setLiveOrder]=useState('')
  const request=useCallback(async(path:string,data?:object)=>{
    const res=await fetch('/api/admin/'+path,{method:'POST',headers:{Authorization:'Bearer '+token.trim(),'Content-Type':'application/json'},body:data?JSON.stringify(data):undefined,signal:AbortSignal.timeout(20000)})
    if(!res.ok) throw Error(String(res.status))
    return res.json()
  },[token])
  const update=useCallback(async()=>{
    setBusy(true);setError('')
    try{setReport(await request('orders'));setUpdated(Date.now())}
    catch(e){if((e as Error).message==='401'){setReport(undefined);setSelected('');setDetail(undefined);setPreview('');setToken('');setError('Token inválido ou acesso não autorizado.')}else setError('Não foi possível atualizar o painel. Tente novamente.')}
    finally{setBusy(false)}
  },[request])
  useEffect(()=>{
    if(!report || !auto || busy) return
    const timer=setTimeout(update,10000);return ()=>clearTimeout(timer)
  },[report,auto,busy,updated,update])
  useEffect(()=>{
    if(!selected)return
    let active=true
    setDetail(undefined);setDetailError('');setPreview('')
    request('detail',{id:selected}).then(d=>{if(active)setDetail(d)}).catch(()=>{if(active)setDetailError('Não foi possível carregar os dados do pedido.')})
    return ()=>{active=false}
  },[selected,request])
  async function action(path:string,data:object){
    setBusy(true);setNotice('');setError('')
    try {
      const result=await request(path,data)
      if(result.url){setPreview(result.url)}
      else {setNotice(path==='infinitepay-refund'?'Estorno registrado. Produção e entrega bloqueadas.':path==='resend'?'Envio solicitado. Acompanhe a situação do e-mail.':'Pedido colocado na fila.');setTestOpen(false);await update()}
    }catch(e){
      setNotice((e as Error).message==='409'?'A ação não está disponível neste estado. Atualize o pedido.':'Operação indisponível. Verifique o status e tente novamente.')
    }finally{setBusy(false)}
  }
  async function createLive(method:'card'|'pix',email:string){
    setBusy(true);setLiveError('')
    const id=liveOrder||crypto.randomUUID();setLiveOrder(id)
    try {
      const res=await fetch('/api/admin/live-'+method,{method:'POST',headers:{Authorization:'Bearer '+token.trim(),'Content-Type':'application/json','X-Order-Id':id},signal:AbortSignal.timeout(20000),body:JSON.stringify({recipient:'Meu filho',name:'Miguel',age:6,adult:'Teste',email,auth:true,terms:true,say:'',achievement:'Aprendeu a andar de bicicleta',custom:'',wish:'um telescópio'})})
      if(!res.ok)throw Error(String(res.status))
      setLiveResult(await res.json())
      await update()
    }catch(e){setLiveError('Não foi possível criar a cobrança. Confira as credenciais e consulte o pedido antes de criar outra tentativa. Código '+(e as Error).message)}
    finally{setBusy(false)}
  }
  function logout(){setLiveOpen(false);setLiveResult(undefined);setLiveOrder('');setToken('');setReport(undefined);setSelected('');setDetail(undefined);setPreview('');setNotice('');setError('');setTestOpen(false)}
  if(!report)return <main className="ad-login">
    <a className="ad-brand" href="/"><span className="ad-brand-icon"><Gift/></span>Magia do Noel</a>
    <form className="ad-card" onSubmit={e=>{e.preventDefault();update()}}>
      <span className="ad-eyebrow">Área restrita</span><h1>Administração</h1><p>Entre para acompanhar pedidos, produção e entregas.</p>
      <label htmlFor="admin-token">Token administrativo</label><input id="admin-token" type="password" autoComplete="off" required value={token} onChange={e=>setToken(e.target.value)} placeholder="Digite seu token"/>
      <button type="submit" className="ad-primary" disabled={busy}>{busy?'Verificando…':'Entrar no painel'}<ArrowRight size={18}/></button>
      {error&&<p className="ad-error" role="alert">{error}</p>}
    </form>
    <a href="/" className="ad-back"><ArrowLeft size={16}/> Voltar ao site</a>
  </main>
  const all=report.rows
  const p=report.production
  const online=!!report.mac && Date.now()-report.mac.seen<100000
  const rows=all.filter(r=>(scope==='all'||(scope==='live'?isLive(r):!isLive(r)))&&(filter==='all'||(filter==='attention'?isAttention(r):filter==='running'?['processing','generating_voice','generating_lipsync','rendering','uploading'].includes(r.stage||''):filter==='pending'?r.status==='pending':r.stage===filter))&&r.id.toLowerCase().includes(search.trim().toLowerCase()))
  const row=all.find(r=>r.id===selected)
  const measured=all.filter(r=>r.metrics)
  const cost=measured.reduce((sum,r)=>sum+(r.metrics?.brl||0),0)
  const hits=measured.reduce((sum,r)=>sum+(r.metrics?.hits||0),0)
  const misses=measured.reduce((sum,r)=>sum+(r.metrics?.misses||0),0)
  function focusOrders(v='all'){setFilter(v);setScope('all');document.getElementById('ad-orders')?.scrollIntoView({behavior:'smooth',block:'start'})}
  return <div className="ad-shell">
    <aside className="ad-sidebar">
      <a className="ad-brand" href="/admin"><span className="ad-brand-icon"><Gift size={21}/></span><span>Magia do Noel<small>Administração</small></span></a>
      <nav aria-label="Painel"><a href="#ad-overview"><Activity size={19}/> Visão geral</a><a href="#ad-orders" onClick={()=>{setFilter('all');setScope('all')}}><Film size={19}/> Pedidos</a><a href="#ad-operations"><Monitor size={19}/> Operação</a></nav>
      <div className="ad-sidebar-bottom"><a href="/" target="_blank" rel="noreferrer"><Eye size={18}/> Abrir o site</a><button onClick={logout}><LogOut size={18}/> Sair</button></div>
    </aside>
    <main className="ad-main" id="ad-overview">
      <header className="ad-top"><div><span className="ad-eyebrow">Painel de controle</span><h1>Visão geral</h1><p>Pedidos, vídeos e entregas em um só lugar.</p></div>
        <div className="ad-header-actions"><button className="ad-btn" onClick={()=>{setLiveOpen(true);setLiveResult(undefined);setLiveOrder('');setLiveError('')}}><CreditCard size={16}/> Homologar pagamento</button><button className="ad-btn" onClick={update} disabled={busy}><RefreshCw size={16} className={busy?'ad-rotating':''}/>Atualizar</button><button className="ad-primary" onClick={()=>setTestOpen(true)}><Plus size={18}/> Pedido de teste</button></div>
      </header>
      <div className="ad-statusbar"><span><span className={'ad-dot '+(online?'ok':'offline')}/> Gerador {online?'online':'offline'}</span><span><CreditCard size={16}/> Checkout {report.configuration?.checkout==='closed'?'ainda não liberado':'liberado'}</span><span>Cartão: {report.configuration?.payments?.cardReady?'credenciais presentes':'pendente'} · InfinitePay: {report.configuration?.payments?.pixReady?'credenciais presentes':'pendente'}</span><label><input type="checkbox" checked={auto} onChange={e=>setAuto(e.target.checked)}/> Atualização automática</label><span className="ad-muted">Atualizado {date(updated)}</span></div>
      {error&&<div className="ad-alert" role="alert"><AlertCircle size={18}/>{error}</div>}
      {notice&&<div className="ad-notice" role="status">{notice}<button aria-label="Fechar aviso" onClick={()=>setNotice('')}><X size={16}/></button></div>}
      <div className="ad-kpis">
        <Metric label="Receita confirmada" value={money(report.totals.revenue/100)} note="Pagamentos reais · valor bruto" icon={<CreditCard size={18}/>}/>
        <Metric label="Vendas confirmadas" value={report.totals.paid} note={String(report.totals.sandbox_paid||0)+' pagamentos de teste separados'} icon={<CheckCircle2 size={18}/>}/>
        <Metric label="Em produção" value={(p?.running||0)+(p?.queued||0)} note={String(p?.queued||0)+' na fila · '+(p?.running||0)+' executando'} icon={<Clock size={18}/>}/>
        <Metric label="Vídeos prontos" value={p?.ready||0} note="Inclui pedidos de teste" icon={<Film size={18}/>}/>
      </div>
      {(!!p?.attention || !!p?.mail_attention || (!online && !!p?.queued))&&<div className="ad-alert"><AlertCircle size={20}/><div><b>Precisa de atenção</b><span>{p?.attention||0} produção · {p?.mail_attention||0} e-mail{!online&&p?.queued?' · gerador offline com fila':''}</span></div><button className="ad-btn" onClick={()=>focusOrders(!online && p?.queued && !p?.attention && !p?.mail_attention?'queued':'attention')}>Ver pedidos <ArrowRight size={16}/></button></div>}
      <section id="ad-operations" className="ad-ops">
        <div className="ad-card"><div className="ad-card-heading"><Monitor size={19}/><h2>Gerador</h2><Badge tone={online?'success':'danger'}>{online?'Online':'Offline'}</Badge></div><dl><dt>Instância</dt><dd>{report.mac?.id||'Sem conexão registrada'}</dd><dt>Último contato</dt><dd>{date(report.mac?.seen)}</dd></dl><div className="ad-progress-label"><span>Fila</span><b>{p?.queued||0} aguardando</b></div><button className="ad-text" onClick={()=>focusOrders('queued')}>Ver fila <ArrowRight size={15}/></button></div>
        <div className="ad-card"><div className="ad-card-heading"><Mail size={19}/><h2>Entrega por e-mail</h2><Badge tone={report.configuration?.email?'success':'warn'}>{report.configuration?.email?'Configurado':'Pendente'}</Badge></div><dl><dt>Aceitos pelo provedor</dt><dd>{p?.mail_accepted||0}</dd><dt>Em envio / fila</dt><dd>{p?.mail_pending||0}</dd><dt>Falhas / não enviados</dt><dd>{p?.mail_attention||0}</dd></dl><p className="ad-caption">Aceitação não confirma chegada à caixa de entrada.</p></div>
        <div className="ad-card"><div className="ad-card-heading"><Activity size={19}/><h2>Custos e cache</h2></div><dl><dt>Custo estimado</dt><dd>{money(cost)}</dd><dt>Cache</dt><dd>{hits+misses?Math.round(hits/(hits+misses)*100)+'% de acerto':'—'}</dd><dt>Vídeos reutilizados</dt><dd>{measured.filter(r=>r.metrics?.film_hit).length}</dd></dl><p className="ad-caption">Últimas métricas reportadas dos {all.length} pedidos listados; não é lucro nem fatura.</p></div>
      </section>
      <section className="ad-card"><div className="ad-card-heading"><Activity size={19}/><h2>Origem dos pedidos</h2></div>{report.origins?.length?<dl>{report.origins.map(o=><div key={o.channel}><dt>{originLabels[o.channel]||o.channel}</dt><dd>{o.paid} vendas · {o.orders} pedidos · {money(o.revenue/100)}</dd></div>)}</dl>:<p className="ad-caption">Sem origem registrada ainda (migration 0006 pendente ou pedidos anteriores à captura).</p>}</section>
      <section id="ad-orders" className="ad-card ad-orders">
        <div className="ad-section-head"><div><h2>Pedidos</h2><p>Histórico disponível por {report.retention||7} dias · até 200 pedidos recentes</p></div><span className="ad-count">{rows.length} de {all.length}</span></div>
        <div className="ad-filters"><div className="ad-tabs" aria-label="Tipo de pedido">{[['all','Todos'],['live','Reais'],['test','Testes']].map(([v,l])=><button key={v} aria-pressed={scope===v} onClick={()=>setScope(v)}>{l}</button>)}</div><label className="ad-search"><Search size={17}/><input aria-label="Buscar pelo ID do pedido" placeholder="Buscar ID do pedido" value={search} onChange={e=>setSearch(e.target.value)}/></label><select aria-label="Situação do pedido" value={filter} onChange={e=>setFilter(e.target.value)}>{[['all','Todas as situações'],['pending','Aguardando pagamento'],['queued','Na fila'],['running','Em produção'],['ready','Pronto'],['attention','Precisa de atenção']].map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></div>
        <div className="ad-table-wrap"><table><thead><tr><th>Pedido / data</th><th>Pagamento</th><th>Origem</th><th>Produção</th><th>E-mail</th><th>Custo estimado</th><th></th></tr></thead><tbody>{rows.map(r=><tr key={r.id}><td><button className="ad-id" title={r.id} onClick={()=>setSelected(r.id)}>#{r.id.slice(0,8)} <ArrowRight size={13}/></button><span className="ad-sub">{date(r.created)} · {isLive(r)?'Real':r.authorized_test?'Teste interno':'Sandbox'}</span></td><td><Badge tone={isLive(r)&&r.status==='paid'?'success':r.status==='pending'?'warn':'neutral'}>{statusLabels[r.status]||r.status}</Badge><span className="ad-sub">{r.method==='test'?'Admin':(r.provider_capture==='credit_card'?'Cartão (InfinitePay)':r.provider_capture==='pix'?'Pix (InfinitePay)':r.provider_order?'InfinitePay':r.method==='pix'?'Pix':'Cartão')+' · '+money(r.amount/100)}</span></td><td><Badge tone={r.attribution?.channel==='meta'?'blue':'neutral'}>{originLabel(r)}</Badge>{r.attribution?.utm_campaign&&<span className="ad-sub">{r.attribution.utm_campaign}{r.attribution.utm_content?' · '+r.attribution.utm_content:''}</span>}</td><td><Stage row={r}/>{r.stage&&!['ready','failed','manual_review'].includes(r.stage)&&<progress value={stages[r.stage]?.[0]||0} max={100}/>}</td><td><Badge tone={r.mail_state==='accepted'?'success':['failed','disabled'].includes(r.mail_state||'')?'danger':r.mail_state?'warn':'neutral'}>{mailLabels[r.mail_state||'']||'—'}</Badge></td><td>{r.metrics?money(r.metrics.brl):'—'}</td><td><button className="ad-btn ad-view" onClick={()=>setSelected(r.id)}>Detalhes <ArrowRight size={14}/></button></td></tr>)}</tbody></table>{rows.length===0&&<div className="ad-empty"><Film size={32}/><h3>Nenhum pedido encontrado</h3><p>{all.length?'Altere os filtros para encontrar outros pedidos.':'Os pedidos aparecerão aqui assim que entrarem no sistema.'}</p></div>}</div>
      </section>
      <p className="ad-footer">Horário de Brasília · Dados reais do Worker. Vendas em teste não compõem a receita.</p>
    </main>
    {row&&<AdminModal label="Detalhes do pedido" side close={()=>{setSelected('');setPreview('')}}><section className="ad-drawer">
      <div className="ad-drawer-head"><div><span className="ad-eyebrow">{isLive(row)?'Pedido real':'Pedido de teste'}</span><h2>#{row.id.slice(0,8)}</h2><p>{date(row.created)}</p></div><button className="ad-btn" aria-label="Fechar detalhes" onClick={()=>{setSelected('');setPreview('')}}><X size={19}/></button></div>
      <div className="ad-detail-block"><h3>Produção</h3><Stage row={row}/><progress max={100} value={stages[row.stage||'']?.[0]||0}/><dl><dt>Tentativa</dt><dd>{row.attempt||0}</dd><dt>Tempo da última execução</dt><dd>{row.started?elapsed(Math.max(0,((row.ended||Date.now())-row.started)/1000)):'—'}</dd><dt>Expira em</dt><dd>{date(row.expires)}</dd></dl>{row.reason&&<p className="ad-error">{reasons[row.reason]||row.reason}</p>}</div>
      <div className="ad-detail-block"><h3>Dados do pedido</h3>{detailError?<p className="ad-error">{detailError}</p>:!detail?<p>Carregando…</p>:<dl><dt>Criança</dt><dd>{detail.child||'—'}{typeof detail.age==='number'?' · '+detail.age+' anos':''}</dd>{detail.adult&&<><dt>Responsável</dt><dd>{detail.adult}</dd></>}{detail.email&&<><dt>E-mail</dt><dd>{detail.email}</dd></>}<dt>Conquista</dt><dd>{detail.achievement||'—'}</dd><dt>Desejo</dt><dd>{detail.wish||'—'}</dd></dl>}<dl><dt>Identificador</dt><dd className="ad-code">{row.id}</dd><dt>Pagamento</dt><dd>{statusLabels[row.status]} · {money(row.amount/100)}</dd></dl></div>
      {row.provider_order&&<div className="ad-detail-block"><h3>InfinitePay</h3><dl><dt>Referência do pedido</dt><dd className="ad-code">{row.provider_order}</dd><dt>Transação</dt><dd className="ad-code">{row.provider_payment?.replace('infinitepay:','')||'—'}</dd><dt>Fatura</dt><dd className="ad-code">{row.provider_invoice||'—'}</dd><dt>Método confirmado</dt><dd>{row.provider_capture==='credit_card'?'Cartão':row.provider_capture==='pix'?'Pix':'—'}</dd></dl>{row.status==='paid'&&<button className="ad-btn ad-full" disabled={busy} onClick={()=>{if(confirm('Você já confirmou o estorno no aplicativo InfinitePay? Esta ação bloqueia a produção e os links do pedido, mas NÃO movimenta dinheiro.')){setPreview('');action('infinitepay-refund',{id:row.id})}}}>Registrar estorno confirmado no gateway</button>}</div>}
      <div className="ad-detail-block"><h3>Entrega</h3><dl><dt>E-mail</dt><dd>{mailLabels[row.mail_state||'']||'Ainda não enviado'}</dd><dt>Tentativas</dt><dd>{row.mail_attempts||0}</dd><dt>Aceito em</dt><dd>{date(row.mail_sent)}</dd>{row.mail_reason&&<><dt>Motivo</dt><dd>{row.mail_reason}</dd></>}</dl>
        {row.stage==='ready'&&!['refunded','disputed'].includes(row.status)&&<><button className="ad-primary ad-full" disabled={busy} onClick={()=>action('link',{id:row.id})}><Eye size={18}/> Assistir / baixar</button>{['accepted','failed','disabled'].includes(row.mail_state||'')&&<button className="ad-btn ad-full" disabled={busy} onClick={()=>{if(confirm('Reenviar o link privado ao destinatário autorizado?'))action('resend',{id:row.id})}}><Mail size={17}/> Reenviar e-mail</button>}</>}
        {preview&&<div className="ad-video"><video controls playsInline src={preview}/><a className="ad-btn ad-full" href={preview+'?download=1'}><ArrowDownToLine size={18}/> Baixar MP4</a></div>}
      </div>
      {row.metrics&&<div className="ad-detail-block"><h3>Uso da geração</h3><dl><dt>Estimativa</dt><dd>{money(row.metrics.brl)} (US$ {(row.metrics.usd||0).toFixed(4)})</dd><dt>Cache</dt><dd>{row.metrics.hits||0} acertos / {row.metrics.misses||0} faltas</dd><dt>Caracteres de voz</dt><dd>{row.metrics.chars||0}</dd><dt>Chamadas</dt><dd>{row.metrics.calls||0}</dd><dt>Vídeo reutilizado</dt><dd>{row.metrics.film_hit?'Sim':'Não'}</dd><dt>Modo</dt><dd>{row.metrics.mock?'Mock':'Real'}</dd></dl></div>}
      <div className="ad-detail-block"><h3>Histórico de execução</h3>{row.history?.length?row.history.map(a=><div className="ad-history" key={a.num}><b>#{a.num} · {date(a.started)}</b><span>{a.reason?(reasons[a.reason]||a.reason):a.ended?'Concluída':'Em execução'}</span></div>):<p className="ad-caption">Nenhuma tentativa registrada.</p>}{!['refunded','disputed'].includes(row.status)&&['failed','manual_review','ready'].includes(row.stage||'')&&<button className="ad-btn ad-full" disabled={busy} onClick={()=>{if(confirm('Reprocessar este pedido? Isso pode consumir créditos.'))action('retry',{id:row.id})}}><RefreshCw size={16}/> Reprocessar vídeo</button>}</div>
      {notice&&<p role="status" className="ad-notice">{notice}</p>}
    </section></AdminModal>}
    {liveOpen&&<AdminModal label="Homologar pagamento real" close={()=>setLiveOpen(false)}><section className="ad-test-modal ad-card"><div className="ad-drawer-head"><h2>Homologar pagamento real</h2><button className="ad-btn" aria-label="Fechar" onClick={()=>setLiveOpen(false)}><X size={18}/></button></div><p>Uma cobrança de {price} para um vídeo fictício do Miguel. Você só será cobrado quando pagar voluntariamente no gateway. O checkout público pode continuar fechado.</p>{!liveResult?<form onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);createLive(f.get('method')==='pix'?'pix':'card',String(f.get('email')))}}><label>Seu e-mail de teste<input name="email" type="email" required placeholder="Seu e-mail" maxLength={110}/></label><label>Forma de pagamento<select name="method" required disabled={busy||!!liveOrder}>{report.configuration?.payments?.cardReady&&<option value="card">Cartão (Stripe)</option>}{report.configuration?.payments?.pixReady&&<option value="pix">Pix ou cartão (InfinitePay)</option>}</select></label><button className="ad-primary ad-full" disabled={busy||!!liveOrder||!(report.configuration?.payments?.cardReady||report.configuration?.payments?.pixReady)}>Criar cobrança para homologação</button></form>:<><p>Pedido: {liveOrder}</p>{liveResult.url&&<a className="ad-primary ad-full" href={liveResult.url} onClick={()=>openAdminCheckout(liveOrder,liveResult)}>{liveResult.gateway==='infinitepay'?'Abrir checkout InfinitePay':'Abrir checkout Stripe'}</a>}<p>Acompanhe o status no painel. Após pagamento confirmado, o gerador processará o vídeo e enviará o e-mail.</p></>}{liveError&&<p role="alert" className="ad-error">{liveError}</p>}</section></AdminModal>}
    {testOpen&&<AdminModal label="Criar pedido de teste" close={()=>setTestOpen(false)}><section className="ad-test-modal ad-card"><div className="ad-drawer-head"><h2>Novo pedido de teste</h2><button className="ad-btn" aria-label="Fechar" onClick={()=>setTestOpen(false)}><X size={18}/></button></div><p>Use dados fictícios. O modo do Mac pode consumir créditos reais de IA. O e-mail é enviado apenas ao endereço de teste autorizado.</p><form onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);action('test',{...Object.fromEntries(f),child_age:Number(f.get('child_age'))})}}><label>Nome<input name="child_name" defaultValue="Miguel" required maxLength={30}/></label><label>Idade<input name="child_age" type="number" min={0} max={17} required defaultValue={6}/></label><label>Conquista<input name="achievement" maxLength={110} defaultValue="aprendeu a andar de bicicleta"/></label><label>Desejo<input name="gift_wish" maxLength={110} defaultValue="um telescópio"/></label><button className="ad-primary ad-full" disabled={busy}>Autorizar geração de teste</button></form>{notice&&<p role="status">{notice}</p>}</section></AdminModal>}
  </div>
}
