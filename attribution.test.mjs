import test from 'node:test'
import assert from 'node:assert/strict'
import {sanitizeAttribution} from './attribution.mjs'
test('meta via utm/fbclid',()=>{
  assert.equal(sanitizeAttribution({utm_source:'meta',utm_medium:'paid_social',utm_campaign:'magia_natal_2026'}).channel,'meta')
  assert.equal(sanitizeAttribution({fbclid:'abc'}).channel,'meta')
})
test('afiliada, organico, direto',()=>{
  assert.equal(sanitizeAttribution({utm_source:'afiliada-maria'}).channel,'afiliada')
  assert.equal(sanitizeAttribution({referrer:'https://www.google.com/search?q=x'}).channel,'organico')
  assert.equal(sanitizeAttribution({}).channel,'direto')
})
test('referrer query stripped, junk sanitized',()=>{
  const a=sanitizeAttribution({referrer:'https://example.com/p?token=secret',utm_source:'x'.repeat(500)})
  assert.equal(a.referrer,'https://example.com/p'); assert.equal(a.utm_source.length,100)
})
