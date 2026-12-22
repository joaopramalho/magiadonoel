import {z} from 'zod'
export const nameSchema=z.string().trim().regex(/^[\p{L}][\p{L}\p{M}’' -]{0,29}$/u)
export const emailSchema=z.email()
export const blank={recipient:'Criança',name:'',say:'',age:-1,achievement:'',custom:'',wish:'',adult:'',email:'',auth:false,terms:false}
export const sample={...blank,age:6,name:'Miguel',achievement:'Aprendeu a andar de bicicleta',wish:'Um telescópio'}
export function personalLine(text:string){
 const phrase=text.trim().replace(/\s+/g,' ')
 if(!phrase)return ''
 return phrase[0].toLocaleUpperCase('pt-BR')+phrase.slice(1)+(/[.!?…]$/.test(phrase)?'':'.')
}
export function letter(d:typeof blank){
 const age=d.age===0?'ainda nem tem um ano':d.age===1?'já tem um aninho':'já tem '+d.age+' anos'
 const clean=(v:string)=>v.trim().replace(/[.!?]+$/,'').replace(/^./,s=>s.toLowerCase())
 const achievement=d.achievement.startsWith('Quero')?' '+personalLine(d.custom):
  d.achievement&&!d.achievement.startsWith('Prefiro')?' Soube que você '+clean(d.achievement)+'. Que orgulho de você!':''
 return 'Ho, ho, ho! Olá, '+d.name.trim()+'! Você '+age+'!'+achievement+(d.wish.trim()?' Fiquei sabendo do seu sonho de Natal: '+clean(d.wish)+'.':'')+' Que seu Natal seja cheio de abraços e boas surpresas!'
}
export const key='noel-demo-v1'
export function recover(){try{return JSON.parse(localStorage.getItem(key)||'null')}catch{return null}}
export function save(stage:number,method:string){try{localStorage.setItem(key,JSON.stringify({stage,method}))}catch{}}
export function forget(){try{localStorage.removeItem(key)}catch{}}
