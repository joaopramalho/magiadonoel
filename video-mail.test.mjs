import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { dispatchMail, resendMail } from './video-mail.mjs'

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
    .run(JSON.stringify({name:'Miguel',email:'client@example.test'}),Date.now(),Date.now()+3600000,live)
  db.exec("UPDATE orders SET paid=1; UPDATE jobs SET stage='ready'; UPDATE jobs SET stage='ready'")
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
  assert.ok(!sent[0].html.includes('Miguel'))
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
