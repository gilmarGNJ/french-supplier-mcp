// Public, nonpayable review. A closed fixture provides every RPC response.
import assert from 'node:assert/strict'
import {merchantStore} from './orders.mjs'
import {fixture,testMerchant,testPayer,testSignature} from './fixtures.mjs'
const input={proposed:'68.20H',company:'68.20H',site:'52.10H',status:'active',effectiveDate:'2027-01-02'}
const req={purchaseId:'review_001',payer:testPayer,input}
let fake=()=>{throw Error('No network')}
const db=merchantStore({path:':memory:',merchant:testMerchant,mode:'offline',amountAtomic:'1000000000',
  rpc:(...args)=>fake(...args)})
try{
 const q=db.quote(req)
 assert.equal(q.payable,false)
 assert.equal(q.status,'QUOTE')
 assert.equal(q.result,undefined)
 console.log('Offline fixture | No funds or live signatures')
 console.log('Quoted: '+q.amount+' '+q.token+' | payable: '+q.payable)
 console.log('Reference: '+q.orderRef)
 console.log('Proposed 68.20H | company 68.20H | site 52.10H')
 console.log('Result present in quote: '+Object.hasOwn(q,'result'))
 const claim={orderRef:q.orderRef,signature:testSignature,input}
 fake=fixture({...q,amountAtomic:'1'})
 const short=await db.redeem(claim)
 assert.equal(short.status,'WITHHELD')
 assert.equal(short.result,undefined)
 console.log('Wrong amount: '+short.status)
 fake=fixture(q)
 const changed=await db.redeem({...claim,input:{...input,status:'closed'}})
 assert.equal(changed.status,'WITHHELD')
 assert.equal(changed.result,undefined)
 console.log('Different supplier input: '+changed.status)
 const valid=await db.redeem(claim)
 assert.equal(valid.delivery,'first')
 assert.equal(valid.result.decision,'REVIEW')
 assert.equal(valid.result.reason,'company_code_used_for_site')
 console.log('Confirmed fixture: '+valid.result.decision+' / '+valid.result.reason)
 const retry=await db.redeem(claim)
 assert.equal(retry.delivery,'recovered')
 assert.deepEqual(retry.result,valid.result)
 console.log('Original order: '+retry.delivery+' identical result')
 const other=db.quote({...req,purchaseId:'review_002'})
 const duplicate=await db.redeem({...claim,orderRef:other.orderRef})
 assert.equal(duplicate.status,'WITHHELD')
 assert.equal(duplicate.result,undefined)
 console.log('Same receipt on another order: '+duplicate.status)
}finally{db.close()}
