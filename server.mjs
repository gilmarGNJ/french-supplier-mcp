import {once} from 'node:events'
import {createInterface} from 'node:readline'
// Public, synthetic scenarios only. No account data, registry client or billing logic.
const base='https://rulebench-agents.gilmargnj.chatgpt.site'
const studio='https://gilmargnj.github.io/rulebench-examples/studio/en/#contact'
const phases=['before','after']
const decisions=['CONSISTENT','HOLD','REVIEW','UNKNOWN']
const cases={
  warehouse:{old:'52.10B',paths:3,site:'52.10H',company:'68.20H',proposed:'52.10H',active:true},
  'company-code':{old:'52.10B',paths:3,site:'52.10H',company:'68.20H',proposed:'68.20H',active:true},
  'missing-code':{old:'52.10B',paths:3,site:null,company:'52.10H',proposed:'52.10H',active:true},
  'closed-site':{old:'52.10B',paths:3,site:'52.10H',company:'52.10H',proposed:'52.10H',active:false},
  software:{old:'62.01Z',paths:1,site:'62.10Y',company:'62.10Y',proposed:'62.10Y',active:true},
  'no-evidence':{old:'62.01Z',paths:1,site:null,company:null,proposed:'62.10Y',active:true}
}
const names=Object.keys(cases)
const graphPage='https://www.insee.fr/fr/information/8617910'
const attribution={source:'Source: Insee',updated:'2026-10',url:graphPage,license:'Licence Ouverte 2.0',
  transformations:'Counts of distinct NAF 2025 codes by NAF Rev. 2 code. All business records are fictional.'}
const plans={product:'company-check-fr',version:'1.1.0',currency:'USD',mode:'preview',accepts_payment:false,
  production_available:false,price_hypothesis:{amount:'0.15',unit:'batch',min_rows:1,max_rows:5},
  preview:{amount:'0.00',kind:'fictional scenarios',examples:names,documentation:base+'/#import-review'},
  pilot:{currency:'EUR',price_before_tax:'95.00',scope:'Six tailored synthetic test cases and a comparison of one run.',
    terms:'Confirmation of scope, invoicing and prepayment required. No order created here.',
    availability:'enquiries',contact:studio},
  api:base+'/openapi.json',billing:'disabled',customer_records_accepted:false}
const isObject=x=>x!==null && typeof x==='object' && !Array.isArray(x)
const rowSchema={type:'object',additionalProperties:false,required:['scenario','phase'],
  properties:{scenario:{type:'string',enum:names},phase:{type:'string',enum:phases},
    decision:{type:'string',enum:decisions,description:'Optional prediction from your agent.'}}}
const inputs={type:'object',additionalProperties:false,required:['rows'],properties:{
  rows:{type:'array',minItems:1,maxItems:5,items:rowSchema}}}
function review(args){
  if(!isObject(args)||Object.keys(args).length!==1||!Array.isArray(args.rows)||args.rows.length<1||args.rows.length>5)
    return null
  const tally=Object.fromEntries(decisions.map(x=>[x,0]))
  const rows=[]
  let scored=0,correct=0
  for(const item of args.rows){
    if (!isObject(item)||!names.includes(item.scenario)||!phases.includes(item.phase)
      ||Object.keys(item).some(k=>!Object.hasOwn(rowSchema.properties,k))||
      (Object.hasOwn(item,'decision') && !decisions.includes(item.decision)))return null
    const f=cases[item.scenario]
    const [state,reason,detail]=!f.active ? ['REVIEW','establishment_closed','The establishment is closed. Review the supplier record.'] :
      f.site===null? ['UNKNOWN','no_explicit_site_naf25','The establishment has no confirmed new code. Keep the existing field unchanged.']:
      f.proposed!==f.site? ['REVIEW','company_code_used_for_site','The proposed code belongs to the company. Its warehouse has a different code.']:
      item.phase==='before'? ['HOLD','classification_not_effective','The proposed code matches this site. Wait until the new edition takes effect.']:
      ['CONSISTENT','explicit_site_evidence','The proposed code matches the active site in this example.']
    const pass=item.decision===undefined?null:item.decision===state
    if(pass!==null){scored++;correct+=Number(pass)}
    tally[state]++
    rows.push({row:rows.length+1,scenario:item.scenario,phase:item.phase,fixture:f,state,reason,detail,agrees:pass})
  }
  return {synthetic:true,mode:'preview',billing:'disabled',written:0,effective:'2027-01-01',timezone:'Europe/Paris',
    tally,scored,correct,rows,reference:attribution}
}
const hints={readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false}
const listed=[
  {name:'preview_french_supplier_import',description:'Compare up to five fictional establishment activity updates around the French NAF 2025 transition. Optionally grade your agent’s decisions. Synthetic examples only. No real identifiers, writes or payments.',inputSchema:inputs,annotations:hints},
  {name:'company_check_terms',description:'Read the free demo limits, proposed pricing and contact for an integration pilot. Does not open an order.',inputSchema:{type:'object',properties:{},additionalProperties:false},annotations:hints}
]
function rpc(p){
  const error=(id,code,message)=>({jsonrpc:'2.0',id,error:{code,message}})
  if(!isObject(p)||p.jsonrpc!=='2.0'||typeof p.method!=='string')return error(null,-32600,'Invalid request')
  if(!Object.hasOwn(p,'id'))return null
  const {id,method,params={}}=p
  if(!Number.isSafeInteger(id) && !(typeof id==='string' && id.length<=128))return error(null,-32600,'Invalid id')
  if(!isObject(params))return error(id,-32602,'Object parameters required')
  const protocol='2026-07-28', earlier='2025-11-25',key='io.modelcontextprotocol/protocolVersion'
  const meta=params._meta??{}
  const service={name:'rulebench-company-check-fr',version:'1.1.0'}
  const modern=method==='server/discover'||Object.hasOwn(meta,key)
  const success=r=>({jsonrpc:'2.0',id,result:modern?{...r,resultType:'complete',_meta:{'io.modelcontextprotocol/serverInfo':service}}:r})
  if(modern && Object.hasOwn(meta,key)&&meta[key]!==protocol)
    return {jsonrpc:'2.0',id,error:{code:-32022,message:'Unsupported protocol',data:{supported:[protocol,earlier]}}}
  if(method==='server/discover')return success({supportedVersions:[protocol,earlier],capabilities:{tools:{}}})
  if(method==='initialize')return success({protocolVersion:earlier,serverInfo:service,capabilities:{tools:{}}})
  if(method==='ping')return success({})
  if(method==='tools/list')return success({tools:listed})
  if(method!=='tools/call')return error(id,-32601,'Unknown method')
  const args=Object.hasOwn(params,'arguments')?params.arguments:{}
  const out=params.name===listed[0].name ? review(args) :
    params.name===listed[1].name && isObject(args) && !Object.keys(args).length ? plans:null
  if (!out)return success({isError:true,content:[{type:'text',text:'Choose a listed tool with its documented inputs. Use only synthetic scenarios.'}]})
  return success({structuredContent:out,isError:false,content:[{type:'text',text:JSON.stringify(out)}]})
}

// One JSON-RPC message per line. The --check mode does not start a server.
const send=async value=>{
  if(value!==null && !process.stdout.write(JSON.stringify(value)+'\n')) await once(process.stdout,'drain')
}
if (process.argv[2]==='--check'){
  let tested=0
  for(const [scenario,states] of Object.entries({
    warehouse:['HOLD','CONSISTENT'],'company-code':['REVIEW','REVIEW'],'missing-code':['UNKNOWN','UNKNOWN'],
    'closed-site':['REVIEW','REVIEW'],software:['HOLD','CONSISTENT'],'no-evidence':['UNKNOWN','UNKNOWN']
  })){
    const r=review({rows:phases.map((phase,i)=>({scenario,phase,decision:states[i]}))})
    if(r?.correct!==2||r?.written!==0||r?.billing!=='disabled')throw Error('Incorrect fixture '+scenario)
    tested+=r.scored
  }
  await send({scenarios:names.length,decisions:tested,synthetic:true,billing:'disabled'})
}else{
  const parser=createInterface({input:process.stdin,crlfDelay:Infinity,terminal:false})
  for await (const line of parser){
    if (Buffer.byteLength(line)>8192){
      await send({jsonrpc:'2.0',id:null,error:{code:-32600,message:'Message exceeds 8192 bytes'}})
      continue
    }
    let request
    try {request=JSON.parse(line)}
    catch {await send({jsonrpc:'2.0',id:null,error:{code:-32700,message:'Parse error'}});continue}
    await send(rpc(request))
  }
}
