// OFFLINE TESTS ONLY. Fictional, non-payable example. Never send funds to these
// placeholder addresses or use this callback to authorize an actual delivery.
export const testPayer = '2'.repeat(44)
export const testMerchant = '3'.repeat(44)
export const testSignature = '2'.repeat(88)

// Keep independent constants here so a typo in the verifier cannot pass unnoticed.
const genesis = '5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d'
const mint = 'Cv6bw86tS62ii3BzWkvDa6aawofoMXwkAgrYKHAEX3cA'
const token = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb'
const memoV2 = 'MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr'
const slot = 424242
const amount = value => ({amount:value, decimals:6})

export function fixture(order, signature = testSignature) {
  const {payer, merchant, amountAtomic, issuedAt, memo} = order
  const [source, destination] = ['4','5','6','7'].map(c => c.repeat(44))
    .filter(address => address !== payer && address !== merchant)
  const accountKeys = [payer, source, destination, mint, token, memoV2].map((pubkey, i) =>
    ({pubkey, signer:i === 0, writable:i < 3, source:'transaction'}))
  const instructions = [
    {programId:memoV2, program:'spl-memo', parsed:memo, stackHeight:1},
    {programId:token, program:'spl-token', stackHeight:1, parsed:{
      type:'transferChecked',
      info:{authority:payer, source, destination, mint, tokenAmount:amount(amountAtomic)}
    }}
  ]
  const balance = (accountIndex, owner, value) =>
    ({accountIndex, owner, mint, programId:token, uiTokenAmount:amount(value)})
  const transaction = {
    slot, blockTime:issuedAt, version:0,
    transaction:{signatures:[signature], message:{accountKeys, instructions}},
    meta:{
      err:null, status:{Ok:null}, innerInstructions:[],
      preTokenBalances:[balance(1, payer, amountAtomic), balance(2, merchant, '0')],
      postTokenBalances:[balance(1, payer, '0'), balance(2, merchant, amountAtomic)]
    }
  }
  return async (method, params) => {
    if (method === 'getGenesisHash') return genesis
    if (method === 'getSignatureStatuses') return {
      context:{slot:slot + 32},
      value:params[0].map(id => id === signature ? {
        slot, confirmations:null, err:null, status:{Ok:null}, confirmationStatus:'finalized'
      } : null)
    }
    if (method === 'getTransaction') return params[0] === signature ? structuredClone(transaction) : null
    throw new Error('Unsupported offline fixture request')
  }
}
