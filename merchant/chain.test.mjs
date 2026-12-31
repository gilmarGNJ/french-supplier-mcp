// All identities, signatures, balances and ledger replies are fictional.
// No wallet, signer, HTTP request or real transaction is involved.
import test, {mock, after} from 'node:test'
import assert from 'node:assert/strict'
import {MINT, PROGRAM, DECIMALS, addressOK, signatureOK, verifyTransfer} from './chain.mjs'
import {fixture, testMerchant, testPayer, testSignature} from './fixtures.mjs'

const noNetwork = mock.method(globalThis, 'fetch', () => { throw Error('Offline tests only') })
after(() => {
  const count = noNetwork.mock.callCount()
  noNetwork.mock.restore()
  assert.equal(count, 0)
})

const start = 1_800_000_000
const order = Object.freeze({payer:testPayer, merchant:testMerchant, memo:'RB-DEMO-001',
  amountAtomic:'1000001', issuedAt:start, expiresAt:start + 900})
const signature = testSignature
const initial = {order, signature, now:start + 100}
const accepted = {ok:true, slot:424242, blockTime:start}
const denied = reason => ({ok:false, reason})
const other = '8'.repeat(44)
const tokenIx = t => t.transaction.message.instructions[1]
const memoIx = t => t.transaction.message.instructions[0]
const keys = t => t.transaction.message.accountKeys

// Each edit sees a fresh copy of the public, synthetic fixture.
async function check({tx, status, now = initial.now, request = order} = {}) {
  const lookup = fixture(order, signature)
  const rpc = async (method, params) => {
    const data = await lookup(method, params)
    if (method === 'getSignatureStatuses') status?.(data.value[0], data)
    if (method === 'getTransaction') tx?.(data)
    return data
  }
  return verifyTransfer({order:request, signature, rpc, now})
}

async function rejectEach(reason, edits) {
  for (const [label,tx] of Object.entries(edits))
    assert.deepEqual(await check({tx}), denied(reason), label)
}

test('only three read methods and finalized JSON evidence are requested', async () => {
  const calls = []
  const read = fixture(order, signature)
  const rpc = async (method,params) => {
    calls.push([method,params])
    return read(method,params)
  }
  assert.deepEqual(await verifyTransfer({...initial,rpc}), accepted)
  assert.deepEqual(calls, [
    ['getGenesisHash', []],
    ['getSignatureStatuses', [[signature], {searchTransactionHistory:true}]],
    ['getTransaction', [signature, {encoding:'jsonParsed', commitment:'finalized', maxSupportedTransactionVersion:0}]]
  ])
})

test('Base58 validates decoded size, including leading zero bytes', () => {
  for (const x of [testPayer,testMerchant,MINT,PROGRAM,other,'1'.repeat(31)+'2']) assert.equal(addressOK(x),true)
  for (const x of ['','1'.repeat(32),'z'.repeat(44),'1'.repeat(33)+'2','2'.repeat(31),null,42,
    '0'.repeat(44),'O'.repeat(44),signature,' '+testPayer]) assert.equal(addressOK(x),false)
  for (const x of [signature,'1'.repeat(63)+'2']) assert.equal(signatureOK(x),true)
  for (const x of [testPayer,'1'.repeat(64),'z'.repeat(88),'d'.repeat(89),'l'.repeat(88),{},false])
    assert.equal(signatureOK(x),false)
  assert.equal(DECIMALS,6)
})

test('rejects invalid orders, ambiguous units and malformed signatures before RPC', async () => {
  let calls = 0
  const rpc = () => { calls++ }
  for (const patch of [
    {merchant:testPayer},{merchant:'bad'},{payer:signature},{memo:''},{memo:' '},
    {memo:'mémó'},{memo:'unwanted\n'},{memo:'x'.repeat(257)},
    {issuedAt:start+200},{issuedAt:0},{expiresAt:start},{expiresAt:1.5},
    ...['', '0','00','01','-1','1.0','1e6','18446744073709551616',23,null].map(amountAtomic => ({amountAtomic}))
  ]) assert.deepEqual(await verifyTransfer({...initial, order:{...order,...patch}, rpc}),denied('invalid_order'))
  assert.deepEqual(await verifyTransfer({...initial,rpc,signature:'x'}),denied('invalid_signature'))
  assert.equal(calls,0)
})

test('wrong genesis stops before status, missing and unfinalized evidence stop before transaction', async () => {
  for (const [replacement,reason,n] of [
    [{getGenesisHash:'another-network'},'wrong_network',1],
    [{getSignatureStatuses:{value:[null]}},'not_finalized',2],
    [{getSignatureStatuses:{value:[{confirmationStatus:'confirmed',confirmations:2}]}},'not_finalized',2],
    [{getTransaction:null},'not_found',3]
  ]) {
    const read = fixture(order,signature)
    let calls = 0
    const rpc = (method,params) => {
      calls++
      return Object.hasOwn(replacement,method) ? replacement[method] : read(method,params)
    }
    assert.deepEqual(await verifyTransfer({...initial,rpc}), denied(reason))
    assert.equal(calls,n)
  }
})

test('requires a consistent successful finalized slot and the exact first signature', async () => {
  for (const [status,reason] of [
    [s => s.confirmations = 2,'not_finalized'],
    [s => s.err = {InstructionError:[]},'transaction_failed'],
    [s => s.status = {Err:'failure'},'transaction_failed'],
    [s => s.slot = null,'slot_mismatch'],
    [(_,r) => r.context.slot = 100,'slot_mismatch']
  ]) assert.deepEqual(await check({status}),denied(reason))
  assert.deepEqual(await check({tx:t => t.slot++}),denied('slot_mismatch'))
  assert.deepEqual(await check({tx:t => t.transaction.signatures[0] = '3'.repeat(88)}),denied('signature_mismatch'))
  await rejectEach('transaction_failed',{
    unsuccessful:t => t.meta.err = 'failure',
    inconsistent:t => t.meta.status = {Err:'failure'},
    missing:t => t.meta = null
  })
})

test('inclusion is in [issuedAt,expiresAt) with later verification allowed', async () => {
  for (const blockTime of [start-1,order.expiresAt,order.expiresAt+1,null,NaN])
    assert.deepEqual(await check({now:order.expiresAt+10, tx:t => t.blockTime=blockTime}), denied('outside_window'))
  assert.deepEqual(await check({tx:t => t.blockTime=start+101}),denied('outside_window'))
  assert.deepEqual(await check({now:order.expiresAt+500}),accepted)
  assert.deepEqual(await check({now:order.expiresAt,tx:t => t.blockTime=order.expiresAt-1}),
    {...accepted,blockTime:order.expiresAt-1})
})

test('fee sponsorship still requires a separate signature from the token owner', async () => {
  const sponsor = t => {
    keys(t).unshift({pubkey:other,source:'transaction',signer:true,writable:true})
    keys(t)[1].writable = false
    keys(t)[2].source = 'lookupTable'
    keys(t)[3].source = 'lookupTable'
    t.transaction.signatures.push('3'.repeat(88))
    for (const balance of [...t.meta.preTokenBalances,...t.meta.postTokenBalances]) balance.accountIndex++
  }
  assert.deepEqual(await check({tx:sponsor}),accepted)
  assert.deepEqual(await check({tx:t => { sponsor(t); keys(t)[1].signer=false }}),denied('payer_not_signer'))
  assert.deepEqual(await check({tx:t => { sponsor(t); t.transaction.signatures[1]=signature }}),
    denied('signature_mismatch'))
})

test('the offline callback binds one signature, handles alternate test wallets and denies other methods', async () => {
  const sample = {...order,payer:'4'.repeat(44),merchant:'5'.repeat(44)}
  const read = fixture(sample)
  assert.deepEqual(await verifyTransfer({...initial,order:sample,rpc:read}),accepted)
  assert.deepEqual(await verifyTransfer({...initial,order:sample,rpc:read,signature:'3'.repeat(88)}),
    denied('not_finalized'))
  assert.equal(await read('getTransaction',['3'.repeat(88)]),null)
  await assert.rejects(() => read('unknown', []))
  assert.deepEqual(await verifyTransfer(null),denied('invalid_order'))
})

test('accepts raw Memo v2, optional compute budget, reordered balances and legacy transferChecked', async () => {
  const tx = t => {
    t.version = 'legacy'
    const x = memoIx(t)
    delete x.parsed
    delete x.program
    x.data = 'MQ62Mu6AwS7xqpt' // Base58 encoding of the exact demo reference
    const programId = 'ComputeBudget111111111111111111111111111111'
    keys(t).push({pubkey:programId, signer:false, writable:false})
    t.transaction.message.instructions.unshift({programId,accounts:[],data:'JjGfP'})
    t.meta.postTokenBalances.reverse()
  }
  assert.deepEqual(await check({tx}),accepted)
})

test('accepts direct transfer only with exact mint and decimal evidence from both accounts', async () => {
  const raw = t => {
    const ix = tokenIx(t).parsed
    ix.type = 'transfer'
    ix.info.amount = ix.info.tokenAmount.amount
    delete ix.info.tokenAmount
    delete ix.info.mint
  }
  assert.deepEqual(await check({tx:raw}),accepted)
  assert.deepEqual(await check({tx:t => { raw(t); tokenIx(t).parsed.info.amount='1' }}),denied('transfer_mismatch'))
  assert.deepEqual(await check({tx:t => { raw(t); t.meta.preTokenBalances[0].mint=other }}),denied('balance_mismatch'))
})

test('requires one exact memo and rejects instructions outside the supported scope', async () => {
  await rejectEach('memo_mismatch',{
    missing:t => t.transaction.message.instructions.shift(),
    case:t => memoIx(t).parsed = order.memo.toLowerCase(),
    padded:t => memoIx(t).parsed += ' ',
    conflicting:t => memoIx(t).data = 'MQ62Mu6AwS7xqpt',
    malformed:t => { delete memoIx(t).parsed; memoIx(t).data = 'bad0' }
  })
  await rejectEach('unsupported_instructions',{
    differentMemoProgram:t => memoIx(t).programId = other,
    duplicateMemo:t => t.transaction.message.instructions.push({...memoIx(t)}),
    duplicateTransfer:t => t.transaction.message.instructions.push({...tokenIx(t)}),
    wrongProgram:t => tokenIx(t).programId = other,
    extra:t => t.transaction.message.instructions.push({programId:testPayer}),
    cpi:t => t.meta.innerInstructions.push({index:1,instructions:[memoIx(t)]}),
    unknownInner:t => t.meta.innerInstructions = null,
    nested:t => tokenIx(t).stackHeight = 2,
    fee:t => tokenIx(t).parsed.type = 'transferCheckedWithFee'
  })
})

test('the signer, sending account, receiving account and checked instruction must match', async () => {
  await rejectEach('payer_not_signer',{
    absent:t => keys(t)[0].pubkey=other,
    unsigned:t => keys(t)[0].signer=false,
    lookupSigner:t => keys(t)[0].source='lookupTable',
    extraSigner:t => keys(t)[1].signer=true
  })
  await rejectEach('transfer_mismatch',{
    delegate:t => tokenIx(t).parsed.info.authority=other,
    multisig:t => tokenIx(t).parsed.info.signers=[other],
    amount:t => tokenIx(t).parsed.info.tokenAmount.amount='1000000',
    decimals:t => tokenIx(t).parsed.info.tokenAmount.decimals=5,
    mint:t => tokenIx(t).parsed.info.mint=other,
    source:t => tokenIx(t).parsed.info.source=other,
    destination:t => tokenIx(t).parsed.info.destination=testMerchant,
    self:t => tokenIx(t).parsed.info.destination=tokenIx(t).parsed.info.source,
    readonly:t => keys(t)[2].writable=false,
    missingTransfer:t => t.transaction.message.instructions.pop()
  })
})

test('requires two preexisting exact-owner accounts and exact net movement, including one atomic unit', async () => {
  for (const stage of ['preTokenBalances','postTokenBalances']) {
    for (const index of [0,1]) {
      const field = t => t.meta[stage][index]
      await rejectEach('balance_mismatch',{
        issuer:t => field(t).programId=other,
        wrongMint:t => field(t).mint=other,
        wrongOwner:t => field(t).owner=other,
        missingOwner:t => delete field(t).owner,
        wrongDecimals:t => field(t).uiTokenAmount.decimals=9,
        noncanonical:t => field(t).uiTokenAmount.amount='01',
        offByOne:t => field(t).uiTokenAmount.amount=String(BigInt(field(t).uiTokenAmount.amount)+1n),
        duplicateIndex:t => field(t).accountIndex = index===0 ? 2 : 1,
        extra:t => t.meta[stage].push({...field(t)}),
        missing:t => t.meta[stage].splice(index,1)
      })
    }
  }
})

test('integer accounting is exact above Number.MAX_SAFE_INTEGER and through the u64 limit', async () => {
  for (const amountAtomic of ['1','9007199254740993','18446744073709551615']) {
    const sample = {...order,amountAtomic}
    const rpc = fixture(sample, signature)
    assert.deepEqual(await verifyTransfer({...initial,order:sample,rpc}),accepted)
  }
  const sample = {...order,amountAtomic:'9007199254740993'}
  const read = fixture(sample, signature)
  const rpc = async (method, params) => {
    const data = await read(method, params)
    if (method === 'getTransaction') data.meta.postTokenBalances[1].uiTokenAmount.amount='9007199254740992'
    return data
  }
  assert.deepEqual(await verifyTransfer({...initial,order:sample,rpc}),denied('balance_mismatch'))
})

test('unavailable RPC or malformed messages never pass along raw evidence', async () => {
  const read = fixture(order, signature)
  for (const stage of ['getGenesisHash','getSignatureStatuses','getTransaction']) {
    const rpc = (method, params) => {
      if (stage === method) throw new Error('UNEXPECTED DETAILS')
      return read(method,params)
    }
    assert.deepEqual(await verifyTransfer({...initial,rpc}),denied('rpc_unavailable'))
  }
  await rejectEach('unsupported_transaction',{
    version:t => t.version=1,
    names:t => keys(t)[1] = 'wrong account encoding',
    duplicate:t => keys(t).push({...keys(t)[0]}),
    missing:t => delete t.transaction.message
  })
})
