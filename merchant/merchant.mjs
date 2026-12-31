// Command-line merchant adapter, Node 22.17+. Input is one JSON object on stdin.
// No server, npm dependency, private key, wallet or write RPC.
import {isAbsolute} from 'node:path'
import {merchantStore} from './orders.mjs'
import {addressOK} from './chain.mjs'

const SAMPLE_INPUT={proposed:'68.20H',company:'68.20H',site:'52.10H',status:'active',effectiveDate:'2027-01-02'}
const sampleMerchant='3'.repeat(44)
const samplePayer='2'.repeat(44)
const allowed=new Set(['getGenesisHash','getSignatureStatuses','getTransaction'])
async function input(){
 const parts=[]
 let n=0
 for await(const chunk of process.stdin){
   n+=chunk.length
   if(n>4096)throw Error()
   parts.push(chunk)
 }
 return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(parts)))
}
function reader(target){
 const url=new URL(target)
 if(url.protocol!=='https:'||url.username||url.password||url.hash||url.port)throw Error()
 return async(method,params)=>{
  if(!allowed.has(method))throw Error()
  const response=await fetch(url,{method:'POST',redirect:'error',signal:AbortSignal.timeout(12000),
   headers:{'content-type':'application/json',accept:'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})})
  if(!response.ok||!response.body)throw Error()
  const chunks=[]
  let bytes=0
  for await(const chunk of response.body){
   bytes+=chunk.byteLength
   if(bytes>1048576)throw Error()
   chunks.push(chunk)
  }
  const msg=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks)))
  if(msg.jsonrpc!=='2.0'||msg.id!==1||msg.error!==undefined||!Object.hasOwn(msg,'result'))throw Error()
  return msg.result
 }
}
async function run(){
 const [action,...extras]=process.argv.slice(2)
 if(extras.length)throw Error()
 if(action==='example'){
   const db=merchantStore({path:':memory:',merchant:sampleMerchant,amountAtomic:'1000000000',
     rpc:()=>{throw Error('offline')}})
   try{
    const q=db.quote({purchaseId:'sample_A01',payer:samplePayer,input:SAMPLE_INPUT})
    if(q.status!=='QUOTE')throw Error()
    return {...q,warning:'Fictional addresses. Offline quote only. Never pay this example.',input:SAMPLE_INPUT}
   }finally{db.close()}
 }
 if(action!=='quote' && action!=='redeem')return {status:'WITHHELD',reason:'choose_example_quote_or_redeem'}
 const {RB_ENABLE_MAINNET:enabled,RB_RECEIVER:merchant,RB_PRICE_ATOMIC:amountAtomic,RB_LEDGER:path,RB_RPC_HTTPS:url}=process.env
 if(enabled!=='yes')return {status:'WITHHELD',reason:'mainnet_disabled'}
 if(!addressOK(merchant)||merchant===sampleMerchant||merchant===samplePayer||!path||!isAbsolute(path)||!url)throw Error()
 const args=await input()
 if(args?.payer===samplePayer||args?.payer===sampleMerchant)return {status:'WITHHELD',reason:'example_only'}
 const db=merchantStore({path,merchant,amountAtomic,rpc:reader(url),mode:'mainnet'})
 try{return action==='quote'?db.quote(args):await db.redeem(args)}finally{db.close()}
}
try{
 const answer=await run()
 console.log(JSON.stringify(answer,null,2))
 if(answer.status==='WITHHELD')process.exitCode=2
}catch{
 console.log(JSON.stringify({status:'WITHHELD',reason:'invalid_configuration_input_or_storage'}))
 process.exitCode=2
}
