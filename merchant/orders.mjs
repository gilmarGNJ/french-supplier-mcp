// RuleBench Studio. This merchant-side ledger needs no private key.
import {DatabaseSync} from 'node:sqlite'
import {createHash,randomBytes} from 'node:crypto'
import {assess} from './supplier.mjs'
import {MINT,PROGRAM,DECIMALS,addressOK,signatureOK,verifyTransfer} from './chain.mjs'

const VERSION='supplier-site-evidence/v1'
const TOKEN='FEEMOTH'
const PAYMENT='Token-2022 transferChecked plus one SPL Memo v2'
const digest=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex')
const ref=()=>randomBytes(20).toString('hex')
const uniqueId=x=>typeof x==='string' && /^[a-zA-Z0-9._-]{8,64}$/.test(x)
const unix=()=>Math.floor(Date.now()/1000)
const plain=x=>x!==null && typeof x==='object' && !Array.isArray(x)
const fields=(x,names)=>plain(x)&&Object.keys(x).sort().join('|')===names.split(' ').sort().join('|')&&Object.keys(x).length===names.split(' ').length
function positiveAmount(x){
 if(typeof x!=='string'|| !/^[1-9]\d{0,19}$/.test(x) || BigInt(x)>18446744073709551615n)throw new RangeError('Set a positive price in atomic units.')
 return x
}
const fixed=x=>{const s=x.padStart(DECIMALS+1,'0');return s.slice(0,-DECIMALS)+'.'+s.slice(-DECIMALS)}
const advice='The merchant and payer need existing token accounts. The sender pays network fees in SOL. Creating an account can require SOL for rent. Neither cost is included. Only pay a current quote once. Retain the order reference and transaction signature for recovery.'
function publicOrder(p){
 return {status:'QUOTE',product:VERSION,purchase:'One decision and one reason comparing the proposed activity with evidence for this establishment. No registry lookup or CRM write.',
   network:p.mode==='mainnet'?'solana-mainnet-beta':'offline-synthetic',payable:p.mode==='mainnet',
   orderRef:p.ref,requestDigest:p.request_digest,resultCommitment:p.commitment,
   payer:p.payer,merchant:p.merchant,mint:MINT,program:PROGRAM,token:TOKEN,decimals:DECIMALS,
   amountAtomic:p.amount,amount:fixed(p.amount),memo:p.memo,issuedAt:p.issued,expiresAt:p.expires,clock:'Unix seconds, UTC. Inclusion before expiry is required.',
   payment:PAYMENT,fees:advice,
   limits:'One direct transfer. Use the quoted wallet owners, token, amount and unmodified memo. No other transfers or inner instructions. Finalized payments only. Do not send a key or seed phrase.'}
}
const deny=reason=>({status:'WITHHELD',reason})
const reveal=(row,delivery)=>({status:'PAID',delivery,orderRef:row.ref,requestDigest:row.request_digest,
   receipt:{signature:row.tx,slot:row.slot,blockTime:row.block_time},result:JSON.parse(row.result),
   resultCommitment:row.commitment,salt:row.salt})
const integrity=p=>digest([VERSION,p.mode,p.merchant,p.payer,p.amount,p.issued,p.expires,p.ref,p.request_digest,p.result,p.salt])
function consistent(row){
 return row.request_digest===digest(JSON.parse(row.request)) && integrity(row)===row.commitment &&
   row.memo==='rb1:'+row.ref+':'+row.commitment
}
const dbSchema='CREATE TABLE IF NOT EXISTS rb_orders_v1 ('+
 'ref TEXT PRIMARY KEY NOT NULL, scope TEXT NOT NULL UNIQUE, mode TEXT NOT NULL, merchant TEXT NOT NULL, payer TEXT NOT NULL,'+
 'amount TEXT NOT NULL, issued INTEGER NOT NULL, expires INTEGER NOT NULL, memo TEXT NOT NULL UNIQUE, '+
 'request TEXT NOT NULL,request_digest TEXT NOT NULL, result TEXT NOT NULL, salt TEXT NOT NULL, commitment TEXT NOT NULL, '+
 'tx TEXT UNIQUE, slot INTEGER, block_time INTEGER, verified_at INTEGER,'+
 'CHECK ((tx IS NULL AND slot IS NULL AND block_time IS NULL AND verified_at IS NULL) OR '+
 '(tx IS NOT NULL AND slot IS NOT NULL AND block_time IS NOT NULL AND verified_at IS NOT NULL))'+
 ') STRICT;'
export function merchantStore({path,merchant,amountAtomic,mode='offline',rpc,clock=unix}){
 if(!addressOK(merchant)||!['offline','mainnet'].includes(mode)||!path||typeof rpc!=='function')throw new RangeError('Merchant configuration missing.')
 if(mode==='mainnet'&&(path===':memory:'||!path.trim()))throw new RangeError('Use durable storage.')
 positiveAmount(amountAtomic)
 const sql=new DatabaseSync(path)
 sql.exec('PRAGMA busy_timeout=5000;PRAGMA synchronous=FULL;'+dbSchema)
 const read=sql.prepare('SELECT * FROM rb_orders_v1 WHERE ref=? AND merchant=? AND mode=?')
 const byScope=sql.prepare('SELECT * FROM rb_orders_v1 WHERE scope=?')
 const txUsed=sql.prepare('SELECT ref FROM rb_orders_v1 WHERE tx=?')
 const insert=sql.prepare('INSERT INTO rb_orders_v1(ref,scope,mode,merchant,payer,amount,issued,expires,memo,request,request_digest,result,salt,commitment) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(scope) DO NOTHING')
 const settle=sql.prepare('UPDATE rb_orders_v1 SET tx=?,slot=?,block_time=?,verified_at=? WHERE ref=? AND tx IS NULL AND commitment=?')
 const quote=x=>{
   if(!fields(x,'payer purchaseId input')||!addressOK(x.payer)||x.payer===merchant||!uniqueId(x.purchaseId))return deny('invalid_quote_request')
   let item
   try{item=assess(x.input)}catch{return deny('invalid_supplier_input')}
   const t=clock()
   const row={ref:ref(),scope:digest([VERSION,mode,merchant,x.payer,x.purchaseId]),mode,merchant,payer:x.payer,
     amount:amountAtomic,issued:t,expires:t+1800,request:JSON.stringify(item.request),request_digest:digest(item.request),
     result:JSON.stringify(item.result),salt:ref()}
   row.commitment=integrity(row)
   row.memo='rb1:'+row.ref+':'+row.commitment
   insert.run(row.ref,row.scope,mode,merchant,row.payer,row.amount,t,row.expires,row.memo,row.request,row.request_digest,row.result,row.salt,row.commitment)
   const saved=byScope.get(row.scope)
   if(!saved||!consistent(saved))return deny('ledger_inconsistency')
   if(saved.request!==row.request)return deny('purchase_id_already_used')
   if(saved.tx)return {status:'ALREADY_PAID',orderRef:saved.ref,info:'Recover with the original signature. Do not pay again.'}
   if(t>=saved.expires)return {status:'EXPIRED',orderRef:saved.ref,info:'If payment was sent in time, recover it with the original signature. Otherwise request a new purchase ID.'}
   return publicOrder(saved)
 }
 async function redeem(x){
   if(!fields(x,'orderRef signature input')||typeof x.orderRef!=='string'||!/^[a-f0-9]{40}$/.test(x.orderRef)||!signatureOK(x.signature))return deny('invalid_receipt')
   let request
   try{request=assess(x.input).request}catch{return deny('invalid_supplier_input')}
   const row=read.get(x.orderRef,merchant,mode)
   if(!row||row.request!==JSON.stringify(request)||!consistent(row))return deny('order_input_mismatch')
   if(row.tx)return row.tx===x.signature?reveal(row,'recovered'):deny('order_already_paid')
   if(txUsed.get(x.signature))return deny('receipt_already_used')
   let verdict
   try{
     verdict=await verifyTransfer({order:{payer:row.payer,merchant:row.merchant,amountAtomic:row.amount,memo:row.memo,
       issuedAt:row.issued,expiresAt:row.expires},signature:x.signature,rpc,now:clock()})
   }catch{return deny('unconfirmed_or_unavailable')}
   if(verdict?.ok!==true||!Number.isSafeInteger(verdict.slot)||verdict.slot<1||!Number.isSafeInteger(verdict.blockTime)||
     verdict.blockTime<row.issued||verdict.blockTime>=row.expires||verdict.blockTime>clock())return deny('payment_not_confirmed_for_this_order')
   // Commit before releasing. Distinct workers on one local SQLite file see the same unique receipt.
   sql.exec('BEGIN IMMEDIATE')
   let saved,first=false
   try{
     const current=read.get(row.ref,merchant,mode)
     if(!current||current.commitment!==row.commitment||!consistent(current))throw Error()
     if(!current.tx&&!txUsed.get(x.signature)){
       first=settle.run(x.signature,verdict.slot,verdict.blockTime,clock(),row.ref,row.commitment).changes===1
     }
     saved=read.get(row.ref,merchant,mode)
     sql.exec('COMMIT')
   }catch{
     try{sql.exec('ROLLBACK')}catch{}
     return deny('ledger_unavailable')
   }
   if(!saved||saved.tx!==x.signature||!consistent(saved))return deny('receipt_conflict')
   return reveal(saved,first?'first':'recovered')
 }
 return {quote,redeem,close:()=>sql.close()}
}
