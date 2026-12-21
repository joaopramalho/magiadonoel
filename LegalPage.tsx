import { ArrowLeft, Mail } from 'lucide-react'
import { legalDate, policies, seller } from './legal'
export function LegalContent({title}:{title:string}){
 const policy=policies[title]
 if(!policy)return null
 return <div className="legal-copy"><p className="legal-date">Atualizado em {legalDate}</p>
 {policy.sections.map(s=><section key={s.heading}><h3>{s.heading}</h3>{s.paragraphs.map(p=><p key={p}>{p}</p>)}</section>)}
 <a className="outline" href={'mailto:'+seller.email}><Mail size={18}/> Falar com atendimento</a>
 </div>
}
export function LegalPage({title}:{title:string}){
 return <main className="wrap legal-page"><a className="legal-back" href="/"><ArrowLeft size={18}/> Voltar ao Magia do Noel</a><h1>{title}</h1><LegalContent title={title}/><nav aria-label="Documentos legais">{Object.entries(policies).filter(([key])=>key!==title).map(([key,p])=><a key={key} href={p.path}>{key}</a>)}</nav></main>
}
