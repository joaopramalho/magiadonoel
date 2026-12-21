import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { dispatchMail, resendMail, message } from './video-mail.mjs'

function setup(live=1) {
  const db=new DatabaseSync(':memory:')
  for(const file of ['0001_orders','0002_video_email'])
    db.exec(readFileSync('migrations/'+file+'.sql','utf8'))
  const env={PUBLIC_ORIGIN:'https://example.test',EMAIL_FROM:'noel@example.test',
    RESEND_API_KEY:'dummy',DB:{prepare(query){
      const statement=db.prepare(query)
      return {bind:(...args)=>({first:()=>statement.get(...args),run:()=>statement.run(...args)})}
    }}}
  db.prepare("INSERT INTO orders(id,method,amount,details,created,expires,live_payment) VALUES('abc','stripe',2490,?,?,?,?)")
    .run(JSON.stringify({name:'Miguel Silva',email:'client@example.test'}),Date.now(),Date.now()+3600000,live)
  db.exec("UPDATE orders SET paid=1,status='paid'; UPDATE jobs SET stage='ready'; UPDATE jobs SET stage='ready'")
  return {db,env,state:()=>db.prepare('SELECT * FROM video_mail').get()}
}
test('browser closed, concurrent completion, private playback and explicit resend',async()=>{
  const {db,env,state}=setup()
  const sent=[]
  const send=async(url,opts)=>{
    sent.push(JSON.parse(opts.body))
    return Response.json({id:'mail-id'})
  }
  await Promise.all([dispatchMail(env,'abc',send),dispatchMail(env,'abc',send)])
  assert.equal(sent.length,1)
  assert.deepEqual(sent[0].to,['client@example.test'])
  assert.match(sent[0].html, /Miguel!/)
  assert.ok(!sent[0].subject.includes('Miguel'))
  assert.ok(!JSON.stringify(sent[0]).includes('Silva'))
  const token=sent[0].text.match(/watch\/([a-f0-9]{64})/)[1]
  assert.equal(db.prepare('select hash from links').get().hash,createHash('sha256').update(token).digest('hex'))
  assert.equal(state().state,'accepted')
  assert.equal(await resendMail(env,'abc'),false)
  db.exec("UPDATE video_mail SET sent=1")
  assert.equal(await resendMail(env,'abc'),true)
  await dispatchMail(env,'abc',send)
  assert.equal(sent.length,2)
  assert.notEqual(sent[0].text,sent[1].text)
  db.exec('DELETE FROM orders')
  assert.equal(state(),undefined)
})
test('sandbox never mails an arbitrary customer',async()=>{
  const {env,state}=setup(0)
  let calls=0
  env.EMAIL_TEST_TO='other@example.test'
  await dispatchMail(env,'abc',async()=>{calls++})
  assert.equal(calls,0)
  assert.equal(state().state,'disabled')
  env.EMAIL_TEST_TO='client@example.test'
  assert.equal(await resendMail(env,'abc'),true)
  await dispatchMail(env,'abc',async()=>Response.json({id:'ok'}))
  assert.equal(state().state,'accepted')
})
test('temporary outage retries the same request, no second render',async()=>{
  const {env,state,db}=setup()
  let attempts=[]
  const send=async(url,opts)=>{
    attempts.push([opts.headers['Idempotency-Key'],opts.body])
    return attempts.length===1?new Response('',{status:503}):Response.json({id:'accepted'})
  }
  await dispatchMail(env,'abc',send)
  assert.equal(state().state,'pending')
  db.exec('UPDATE video_mail SET available=0')
  await dispatchMail(env,'abc',send)
  assert.deepEqual(attempts[0],attempts[1])
  assert.equal(state().state,'accepted')
  assert.equal(db.prepare('SELECT count(*) n FROM links').get().n,1)
})
test('expired, missing credentials and blocked recipient stay private',async()=>{
  for(const mode of ['expired','disabled','failed']){
    const {env,db,state}=setup()
    if(mode==='expired') db.exec('UPDATE orders SET expires=1')
    if(mode==='disabled') delete env.RESEND_API_KEY
    let calls=0
    await dispatchMail(env,'abc',async()=>{calls++;return new Response('',{status:403})})
    assert.equal(calls,mode==='failed'?1:0)
    assert.equal(state().state,mode==='expired'?'pending':mode)
  }
})

test('mobile letter keeps the two actions without images or rich HTML', () => {
  const origin = 'https://example.test'
  const token = '1'.repeat(64)
  const mail = message(origin, token, Date.UTC(2026,11,28,18,30), {child_name:'Ana Júlia'}, 'ajuda@example.test')
  assert.match(mail.html, /Ana!/)
  assert.match(mail.html, /mailto:ajuda@example.test/)
  assert.match(mail.html, /28\/12\/2026 às 15:30/)
  assert.ok(!mail.html.includes('Júlia'))
  assert.ok(!mail.subject.includes('Ana'))
  assert.ok(mail.html.includes('src="'+origin+'/cartinha-noel.jpg"'))
  assert.ok(readFileSync('public/cartinha-noel.jpg').length < 200000)
  const stripped = mail.html.replace(/<img[^>]*>/g,'')
  for (const extra of ['', '?download=1']) {
    const link=origin+'/api/watch/'+token+extra
    assert.ok(stripped.includes('href="'+link+'"'))
    assert.ok(mail.text.includes(link))
  }
  assert.ok(stripped.indexOf('Assistir ao vídeo') < stripped.indexOf('Baixar para guardar'))
})

test('malformed names and unconfigured support do not inject content', () => {
  const mail = message('https://example.test','a'.repeat(64),Date.now(),{name:'<iframe>'},'a@b.co"onclick="do')
  assert.ok(!mail.html.includes('iframe'))
  assert.ok(!mail.html.includes('mailto:'))
  assert.match(mail.html, /A surpresa está pronta!/)
  assert.match(mail.html, /#duvidas/)
})

test('letter fits small mobile screens, long names and desktop in Chromium', {skip:!process.env.CI}, async (t) => {
  const {execFileSync} = await import('node:child_process')
  const {mkdtempSync, writeFileSync, rmSync, existsSync} = await import('node:fs')
  const {tmpdir} = await import('node:os')
  const chrome = ['/usr/bin/google-chrome','/usr/bin/chromium-browser'].find(existsSync)
  if (!chrome) return t.skip('Chrome unavailable')
  const dir=mkdtempSync(tmpdir()+'/noel-mail-')
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const poster='data:image/jpeg;base64,'+readFileSync('public/cartinha-noel.jpg').toString('base64')
  const cases=[[320,'A'.repeat(30),false],[390,'Miguel',true],[720,'Ana',true]]
  const frames=cases.map(([width,name,picture])=>{
    let {html}=message('https://example.test','1'.repeat(64),Date.now(),{name})
    html=html.replace('https://example.test/cartinha-noel.jpg',poster)
    if(!picture) html=html.replace(/<img[^>]*>/g,'')
    return '<iframe width="'+width+'" height="1400" frameborder="0" srcdoc="'+html.replaceAll('&','&amp;').replaceAll('"','&quot;')+'"></iframe>'
  })
  writeFileSync(dir+'/check.html',frames.join('')+`<script>
    window.onload=()=>{
      const ok=Array.from(document.querySelectorAll('iframe')).every(frame=>{
        const d=frame.contentDocument
        const links=Array.from(d.links).filter(a=>a.textContent.trim() && a.href.includes('/api/watch/'))
        return d.documentElement.scrollWidth<=Number(frame.width) && links.length===2 &&
          links.every(a=>a.offsetHeight>=44) && Array.from(d.images).every(i=>i.naturalWidth===1120)
      })
      document.body.textContent=ok?'layout-ok':'layout-error'
    }
  </script>`)
  const result=execFileSync(chrome,['--headless','--disable-gpu','--disable-background-networking','--user-data-dir='+dir+'/profile','--dump-dom','file://'+dir+'/check.html'],{encoding:'utf8',timeout:25000,maxBuffer:3000000})
  assert.ok(result.includes('<body>layout-ok</body>'))
})

