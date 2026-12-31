/**
 * Read-only evidence check for one direct mainnet payment. The merchant supplies
 * a trusted RPC reader and an immutable order. The ledger must separately bind
 * each signature to one order and atomically release the stored result.
 *
 * Supported scope: legacy or v0, existing token accounts, one owner-authorized
 * transferChecked or transfer, one Memo v2 and optional compute budget settings.
 * No account creation, delegates, multisig authority, CPI, fees taken from the
 * token amount, split payments or extra balance records. No signing or broadcast.
 *
 * Contract: https://github.com/CalibratedGhosts/slot-receipts/issues/4
 * RPC: https://solana.com/docs/rpc/http/gettransaction
 *      https://solana.com/docs/rpc/http/getsignaturestatuses
 *      https://solana.com/developers/docs/payments/accept-payments/verification-tools
 * Token accounting: https://solana.com/docs/tokens/basics/transfer-tokens
 */
export const MINT = 'Cv6bw86tS62ii3BzWkvDa6aawofoMXwkAgrYKHAEX3cA'
export const PROGRAM = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb'
export const DECIMALS = 6
const MAINNET = '5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d'
const MEMO_V2 = 'MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr'
const BUDGET = 'ComputeBudget111111111111111111111111111111'
const ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'
const failure = reason => ({ok:false, reason})
const positiveInt = n => Number.isSafeInteger(n) && n > 0

// Base58 is a wire encoding. Preserve leading zero bytes when checking lengths.
function bytes58(s, limit) {
  if (typeof s !== 'string' || !s.length || s.length > 2 * limit) return null
  let zeros = 0, n = 0n
  while (s[zeros] === '1') zeros++
  for (let i = zeros; i < s.length; i++) {
    const digit = ALPHABET.indexOf(s[i])
    if (digit < 0) return null
    n = 58n * n + BigInt(digit)
  }
  const bytes = []
  while (n > 0n) {
    bytes.push(Number(n & 255n))
    n >>= 8n
  }
  if (bytes.length + zeros > limit) return null
  return [...Array(zeros).fill(0), ...bytes.reverse()]
}

function nonzeroBytes(value, length) {
  const bytes = bytes58(value, length)
  return bytes?.length === length && bytes.some(b => b !== 0)
}

// Format checks only. The finalized ledger supplies signer and execution evidence.
export const addressOK = s => nonzeroBytes(s, 32)
export const signatureOK = s => nonzeroBytes(s, 64)

function units(s) {
  if (typeof s !== 'string' || !/^(?:0|[1-9][0-9]{0,19})$/.test(s)) return null
  const n = BigInt(s)
  return n <= 18446744073709551615n ? n : null
}

function memoMatches(ix, expected) {
  if (ix.parsed !== undefined)
    return ix.data === undefined && ix.parsed === expected
  const bytes = bytes58(ix.data, 256)
  return bytes !== null && bytes.length === expected.length
    && bytes.every((b, i) => b === expected.charCodeAt(i))
}

function balancePair(records, source, destination, order) {
  if (!Array.isArray(records) || records.length !== 2) return null
  const read = (index, owner) => {
    const row = records.find(r => r?.accountIndex === index)
    if (!row || row.mint !== MINT || row.programId !== PROGRAM || row.owner !== owner
        || row.uiTokenAmount?.decimals !== DECIMALS) return null
    return units(row.uiTokenAmount.amount)
  }
  const sent = read(source, order.payer)
  const received = read(destination, order.merchant)
  return sent === null || received === null ? null : {sent, received}
}

function succeeded(record) {
  if (record?.err !== null) return false
  // Some providers omit this deprecated field. Reject conflicting evidence.
  return record.status === undefined ||
    (record.status?.Ok === null && Object.keys(record.status).length === 1)
}

function inspect(tx, order, signature, finalizedSlot, now) {
  if (!tx) return failure('not_found')
  if (tx.slot !== finalizedSlot) return failure('slot_mismatch')
  if (!succeeded(tx.meta)) return failure('transaction_failed')
  if (!positiveInt(tx.blockTime) || tx.blockTime < order.issuedAt ||
      tx.blockTime >= order.expiresAt || tx.blockTime > now) return failure('outside_window')
  const {signatures, message} = tx.transaction ?? {}
  if (!Array.isArray(signatures) || signatures[0] !== signature || signatures.length > 256 ||
      new Set(signatures).size !== signatures.length ||
      !signatures.every(signatureOK)) return failure('signature_mismatch')
  const keys = message?.accountKeys
  if (![0,'legacy'].includes(tx.version) || !Array.isArray(keys) ||
      keys.length > 256 || !Array.isArray(message.instructions)) return failure('unsupported_transaction')
  const positions = new Map()
  for (const [i, k] of keys.entries()) {
    if (!addressOK(k?.pubkey) || positions.has(k.pubkey) || typeof k.signer !== 'boolean'
        || typeof k.writable !== 'boolean') return failure('unsupported_transaction')
    positions.set(k.pubkey, i)
  }
  // Fee sponsorship is allowed. Only the token owner's own signature authorizes this transfer.
  const payer = keys[positions.get(order.payer)]
  if (!payer?.signer || payer.source === 'lookupTable' || signatures.length > keys.length ||
      keys.some((k,i) => k.signer !== (i < signatures.length))) return failure('payer_not_signer')

  if (!Array.isArray(tx.meta.innerInstructions) || tx.meta.innerInstructions.length !== 0)
    return failure('unsupported_instructions')
  let memo, transfer
  for (const ix of message.instructions) {
    if (!positions.has(ix?.programId) || (ix.stackHeight != null && ix.stackHeight !== 1))
      return failure('unsupported_instructions')
    if (ix.programId === BUDGET) continue
    if (ix.programId === MEMO_V2 && !memo) memo = ix
    else if (ix.programId === PROGRAM && !transfer) transfer = ix
    else return failure('unsupported_instructions')
  }
  if (!memo || !memoMatches(memo, order.memo)) return failure('memo_mismatch')
  const {type, info} = transfer?.parsed ?? {}
  if (!info || info.authority !== order.payer || info.multisigAuthority !== undefined ||
      info.signers !== undefined || info.source === info.destination) return failure('transfer_mismatch')
  if (type === 'transferChecked') {
    if (!positions.has(MINT) || info.mint !== MINT || info.tokenAmount?.decimals !== DECIMALS ||
        info.tokenAmount.amount !== order.amountAtomic) return failure('transfer_mismatch')
  } else if (type === 'transfer') {
    // The unchecked form does not carry a mint. Require independent pre/post
    // records proving the program, mint and decimals on both token accounts.
    if (info.amount !== order.amountAtomic || (info.mint !== undefined && info.mint !== MINT))
      return failure('transfer_mismatch')
  } else return failure('unsupported_instructions')

  const from = positions.get(info.source), to = positions.get(info.destination)
  if (!keys[from]?.writable || !keys[to]?.writable ||
      [info.source, info.destination].some(s => s === order.payer || s === order.merchant))
    return failure('transfer_mismatch')
  const pre = balancePair(tx.meta.preTokenBalances, from, to, order)
  const post = balancePair(tx.meta.postTokenBalances, from, to, order)
  const amount = BigInt(order.amountAtomic)
  if (!pre || !post || pre.sent - post.sent !== amount ||
      post.received - pre.received !== amount) return failure('balance_mismatch')
  return {ok:true, slot:tx.slot, blockTime:tx.blockTime}
}

/** rpc(method, params) returns the JSON-RPC result, never the outer envelope. */
export async function verifyTransfer(input) {
  const {order, signature, rpc, now} = input ?? {}
  const {payer, merchant, amountAtomic, memo, issuedAt, expiresAt} = order ?? {}
  if (!addressOK(payer) || !addressOK(merchant) || merchant === payer ||
      typeof memo !== 'string' || !/^[\x20-\x7e]{1,256}$/.test(memo) || !memo.trim() ||
      !positiveInt(now) || !positiveInt(issuedAt) || !positiveInt(expiresAt) ||
      issuedAt > now || expiresAt <= issuedAt || !(units(amountAtomic) > 0n))
    return failure('invalid_order')
  if (!signatureOK(signature)) return failure('invalid_signature')
  const snapshot = {payer, merchant, amountAtomic, memo, issuedAt, expiresAt}
  try {
    if (await rpc('getGenesisHash', []) !== MAINNET) return failure('wrong_network')
    const statuses = await rpc('getSignatureStatuses', [[signature], {searchTransactionHistory:true}])
    const row = Array.isArray(statuses?.value) && statuses.value.length === 1 ? statuses.value[0] : null
    if (row?.confirmationStatus !== 'finalized' || row.confirmations !== null)
      return failure('not_finalized')
    if (!succeeded(row)) return failure('transaction_failed')
    if (!positiveInt(row.slot) || !positiveInt(statuses?.context?.slot) ||
        statuses.context.slot < row.slot) return failure('slot_mismatch')
    const tx = await rpc('getTransaction', [signature, {
      encoding:'jsonParsed', commitment:'finalized', maxSupportedTransactionVersion:0
    }])
    return inspect(tx, snapshot, signature, row.slot, now)
  } catch {
    return failure('rpc_unavailable')
  }
}
