import {test} from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync} from 'node:fs'
import {purchaseEventId,rememberMarketing,revokeMarketing,retryMetaPurchases} from './meta-conversions.mjs'

test('CAPI só para compras confirmadas e consentidas, sem dados da criança',async t=>{
  const db=new DatabaseSync(':memory:')
  t.after(()=>db.close())
  db.exec('PRAGMA foreign_keys=ON; CREATE TABLE orders(id TEXT PRIMARY KEY, session TEXT, amount INTEGER, paid INTEGER, status TEXT, checkout_mode TEXT, authorized_test INTEGER, live_payment INTEGER, details TEXT);')
  db.exec(readFileSync('migrations/0005_meta_purchases.sql','utf8'))
  const DB={prepare:q=>({bind:(...args)=>({
    run:async()=>({meta:{changes:Number(db.prepare(q).run(...args).changes)}}),
    all:async()=>({results:db.prepare(q).all(...args)})
  })})}
  const env={DB,META_PIXEL_ID:'123456789',META_CAPI_ACCESS_TOKEN:'fixture',PUBLIC_ORIGIN:'https://example.org'}
  const add=(id,paid,status='paid',test=0)=>db.prepare('INSERT INTO orders VALUES(?,?,?,?,?,?,?,?,?)').run(id,'session',2490,paid,status,'live',test,paid?1:0,'{"name":"Criança","email":"adult@example.org"}')
  const req=(id,consent='yes')=>new Request('https://example.org/api/checkout',{method:'POST',headers:{
    origin:'https://example.org','x-order-id':id,'x-session-id':'session','x-noel-marketing':consent,
    'user-agent':'test-browser','cf-connecting-ip':'192.0.2.10',cookie:'_fbp=fb.1.1234567890123.1234567; _fbc=fb.1.1234567890123.click-abc'
  }})
  const now=Date.now()
  for(const id of ['paid','refused','revoked','test','refund','pending','expired'])add(id,id==='pending'?null:id==='expired'?now-49*3600000:now,id==='refund'?'refunded':id==='pending'?'pending':'paid',id==='test'?1:0)
  for(const id of ['paid','revoked','test','refund','pending','expired'])await rememberMarketing(req(id),env,id)
  await rememberMarketing(req('refused','no'),env,'refused')
  await revokeMarketing(req('revoked'),env)
  let sent=[]
  t.mock.method(globalThis,'fetch',async(url,opts)=>{
    assert.equal(url,'https://graph.facebook.com/v25.0/123456789/events')
    assert.equal(opts.headers.Authorization,'Bearer fixture')
    sent.push(JSON.parse(opts.body))
    return Response.json({events_received:1})
  })
  await retryMetaPurchases(env)
  await retryMetaPurchases(env)
  assert.equal(sent.length,1)
  const event=sent[0].data[0]
  assert.deepEqual(event.custom_data,{currency:'BRL',value:24.9})
  assert.equal(event.event_id,await purchaseEventId('paid'))
  assert.equal(event.event_source_url,'https://example.org/')
  assert.equal(event.event_name,'Purchase')
  assert.equal(event.event_time,Math.floor(now/1000))
  const payload=JSON.stringify(event)
  assert.ok(!payload.includes('Criança')&&!payload.includes('adult@example.org')&&!payload.includes('session'))
  assert.deepEqual(Object.keys(event.user_data).sort(),['client_ip_address','client_user_agent','fbc','fbp'])
})
