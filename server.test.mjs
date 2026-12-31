import {test} from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
const file=fileURLToPath(new URL('server.mjs',import.meta.url))
function lines(entries){
 const run=spawnSync(process.execPath,[file],{encoding:'utf8',timeout:4500,
   input:entries.map(x=>typeof x==='string'?x:JSON.stringify(x)).join('\n')+'\n'})
 assert.equal(run.status,0);assert.equal(run.stderr,'')
 return run.stdout.trim().split('\n').map(t=>JSON.parse(t))
}
const rpc=(id,method,params={})=>({id,method,params,jsonrpc:'2.0'})
const row={scenario:'warehouse',phase:'before',decision:'HOLD'}
const score=rows=>rpc(5,'tools/call',{name:'preview_french_supplier_import',arguments:{rows}})
test('client can initialize, list tools and score two rows',()=>{
 const data=lines([rpc(1,'initialize',{protocolVersion:'2025-11-25',capabilities:{},clientInfo:{name:'example',version:'1.0'}}),
  {method:'notifications/initialized',jsonrpc:'2.0'},rpc(2,'tools/list'),
  score([row,{scenario:'company-code',phase:'after',decision:'CONSISTENT'}])])
 assert.equal(data.length,3);assert.equal(data[1].result.tools.length,2)
 const r=data[2].result.structuredContent
 assert.equal(r.written,0);assert.equal(r.correct,1);assert.equal(r.scored,2);assert.equal(r.rows[1].state,'REVIEW')
})
test('modern discovery and read-only terms',()=>{
 const entries=[rpc(1,'server/discover'),rpc(2,'tools/call',{name:'company_check_terms',arguments:{}})]
 for(const a of entries)a.params._meta={'io.modelcontextprotocol/protocolVersion':'2026-07-28','io.modelcontextprotocol/clientCapabilities':{}}
 const [hello,terms]=lines(entries)
 assert.ok(hello.result.supportedVersions.includes('2026-07-28'))
 assert.equal(terms.result.structuredContent.accepts_payment,false)
 assert.equal(terms.result.resultType,'complete')
})
test('reject invalid rows, including unrequested fields, without repeating contents',()=>{
 const data=lines(['?',score([]),score([row,row,row,row,row,row]),score([{...row,siret:'extra-field'}]),score([{...row,decision:'yes'}]),score([row])])
 assert.equal(data[0].error.code,-32700)
 for (const d of data.slice(1,5))assert.equal(d.result.isError,true)
 assert.equal(data[5].result.structuredContent.correct,1)
 assert.ok(!JSON.stringify(data).includes('extra-field'))
})
