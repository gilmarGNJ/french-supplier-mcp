// All values here are fictional. No live RPC, accounts, transfers or signatures.
import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {mkdtempSync,unlinkSync,rmdirSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {merchantStore} from './orders.mjs'
import {fixture,testMerchant,testPayer,testSignature} from './fixtures.mjs'
const input={proposed:'68.20H',company:'68.20H',site:'52.10H',status:'active',effectiveDate:'2027-01-02'}
const req={purchaseId:'purchase-T001',payer:testPayer,input}
const digest=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex')
const proof=q=>({orderRef:q.orderRef,signature:testSignature,input})
function temp(t){
 const dir=mkdtempSync(join(tmpdir(),'rulebench-'))
 const file=join(dir,'test.sqlite')
 t.after(()=>{unlinkSync(file);rmdirSync(dir)})
 return file
}
function shop(path=':memory:'){
 const s={now:1800000000,calls:0,impl:async()=>null}
 const opts={path,merchant:testMerchant,amountAtomic:'1000000000',mode:'offline',clock:()=>s.now,
   rpc:async (...args)=>{s.calls++;return s.impl(...args)}}
 s.open=()=>merchantStore(opts)
 s.db=s.open()
 return s
}
const denied=x=>{
 assert.equal(x.status,'WITHHELD')
 for(const field of ['result','decision','request','salt','receipt'])assert.equal(Object.hasOwn(x,field),false)
 assert.ok(!JSON.stringify(x).includes('company_code_used_for_site'))
}
test('quotes bind input and price, exclude the decision and deduplicate one purchase intent',()=>{
 const s=shop()
 try{
  const q=s.db.quote(req)
  assert.equal(q.status,'QUOTE')
  assert.equal(q.payable,false)
  assert.equal(q.amount,'1000.000000')
  assert.equal(q.requestDigest,digest(input))
  assert.equal(q.memo,'rb1:'+q.orderRef+':'+q.resultCommitment)
  assert.ok(!JSON.stringify(q).includes('company_code_used_for_site'))
  assert.ok(!q.result&&!q.salt)
  assert.deepEqual(s.db.quote(req),q)
  denied(s.db.quote({...req,input:{...input,status:'closed'}}))
  denied(s.db.quote({...req,payer:testMerchant}))
  denied(s.db.quote({...req,amountAtomic:'1'}))
  denied(s.db.quote({...req,input:{...input,contact:'unwanted'}}))
  assert.equal(s.calls,0)
 }finally{s.db.close()}
})
test('unmatched input, unconfirmed proof and RPC failure withhold the result',async()=>{
 const s=shop()
 try{
  const q=s.db.quote(req)
  s.impl=fixture(q)
  denied(await s.db.redeem({...proof(q),input:{...input,proposed:'52.10H'}}))
  denied(await s.db.redeem({...proof(q),signature:'fake'}))
  assert.equal(s.calls,0)
  s.impl=fixture({...q,memo:'different-order'})
  denied(await s.db.redeem(proof(q)))
  s.impl=async()=>{throw Error('offline')}
  denied(await s.db.redeem(proof(q)))
  s.impl=fixture(q)
  const report=await s.db.redeem(proof(q))
  assert.equal(report.status,'PAID')
  assert.deepEqual(report.result,{decision:'REVIEW',reason:'company_code_used_for_site'})
  assert.equal(digest(['supplier-site-evidence/v1','offline',q.merchant,q.payer,q.amountAtomic,q.issuedAt,q.expiresAt,q.orderRef,q.requestDigest,JSON.stringify(report.result),report.salt]),q.resultCommitment)
 }finally{s.db.close()}
})
test('SQLite restart recovers the same paid result and denies reuse on another order',async t=>{
 const s=shop(temp(t))
 let q,paid
 try{
  q=s.db.quote(req)
  s.impl=fixture(q)
  paid=await s.db.redeem(proof(q))
  assert.equal(paid.delivery,'first')
 }finally{s.db.close()}
 const db=s.open()
 try{
  s.impl=async()=>{throw Error('no network after restart')}
  const before=s.calls
  s.now+=4000
  assert.deepEqual(await db.redeem(proof(q)),{...paid,delivery:'recovered'})
  assert.equal(db.quote(req).status,'ALREADY_PAID')
  const other=db.quote({...req,purchaseId:'purchase-T002'})
  assert.notEqual(q.orderRef,other.orderRef)
  denied(await db.redeem(proof(other)))
  denied(await db.redeem({...proof(q),input:{...input,site:'68.20H'}}))
  assert.equal(s.calls,before)
 }finally{db.close()}
})
test('two clients racing for one signature commit only once',async t=>{
 const s=shop(temp(t)), db=s.open()
 try{
  const q=s.db.quote(req)
  s.impl=fixture(q)
  const both=await Promise.all([db.redeem(proof(q)),s.db.redeem(proof(q))])
  assert.deepEqual(both.map(v=>v.delivery).sort(),['first','recovered'])
  assert.deepEqual(both[0].result,both[1].result)
 }finally{s.db.close();db.close()}
})
test('a late lookup can recover timely inclusion, a late transfer is denied',async()=>{
 const s=shop()
 try{
  const q=s.db.quote(req)
  s.now=q.expiresAt+1
  assert.equal(s.db.quote(req).status,'EXPIRED')
  s.impl=fixture({...q,issuedAt:q.expiresAt})
  denied(await s.db.redeem(proof(q)))
  s.impl=fixture(q)
  assert.equal((await s.db.redeem(proof(q))).status,'PAID')
 }finally{s.db.close()}
})
test('CLI is offline by default and sample quotes are explicitly unpayable',()=>{
 const bin=fileURLToPath(new URL('./merchant.mjs',import.meta.url))
 const run=action=>JSON.parse(spawnSync(process.execPath,[bin,action],{env:{},encoding:'utf8',input:'{}'}).stdout)
 assert.equal(run('example').payable,false)
 for(const action of ['quote','redeem'])assert.equal(run(action).reason,'mainnet_disabled')
})
test('mainnet refuses temporary storage or a nonpositive price',()=>{
 const base={path:':memory:',merchant:testMerchant,rpc:async()=>null,amountAtomic:'1000000',mode:'mainnet'}
 assert.throws(()=>merchantStore(base),RangeError)
 for(const x of ['0','-1','1.2','1e6','18446744073709551616'])assert.throws(()=>merchantStore({...base,mode:'offline',amountAtomic:x}),RangeError)
})
