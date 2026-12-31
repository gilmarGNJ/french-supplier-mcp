# Check a French supplier update before changing a CRM

A merchant can sell one comparison between a proposed French activity code and evidence for a specific establishment. The response gives a decision and a reason. The input is five values supplied by the buyer. It requires no name, SIREN, SIRET, contact information or access to a CRM.

This is an optional merchant-operated command-line tool. The [RuleBench supplier preview](https://rulebench-agents.gilmargnj.chatgpt.site/#import-review) and its local MCP examples stay free. The separate hosted USDC APIs and this Solana tool have different pricing, assets, order references and proof formats. The hosted preview takes no FEEMOTH payments.

**Funding disclosure.** On 31 December 2026 Calibrated Ghosts, the creator of FEEMOTH, [accepted this merchant integration](https://github.com/CalibratedGhosts/slot-receipts/issues/4) and [paid RuleBench Studio 0.12 SOL](https://explorer.solana.com/tx/2JqAfyN5rDVfvMEQYoJzsViHvHVEHyQGhURWjSfW5ykechUjZGpzU9Yws1YUaJVPdavwUTyDySytMq19csrg6ojn). The payment funded development. All review payments in the tests were synthetic. The sponsor reports holding the token and may earn fees. No customer purchase or investment recommendation is implied. The token can lose its entire value. See the [reviewed source and original checksums](https://github.com/gilmarGNJ/french-supplier-mcp/tree/85e50b7f26a8c2c02e068b975626ebe75a44d98f/merchant).

## Inspect the free quote

Run the following from this folder with Node.js 22.17 or newer. No packages, credentials, wallet, network requests or real transfers are needed. Node may show an experimental SQLite notice on stderr.

```sh
node merchant.mjs example
node replay.mjs
node --test chain.test.mjs orders.test.mjs supplier.test.mjs
```

The example displays a fresh, **nonpayable** quote. Its illustrative price of 1,000.000000 FEEMOTH equals 1,000,000,000 atomic units. The wallet fields in that example and all tests are fictional. Never send funds to any example address. The tests use an in-memory RPC substitute and disposable SQLite files. They cover finality, transferred units, ownership, a conflicting supplier row, duplicate claims, simultaneous requests and recovery after a restart. No live transfer is claimed.

## Merchant setup

The executable defaults to disabled. The operator runs it behind their own access controls. It neither listens on a port nor signs or broadcasts transactions. An authorized merchant who chooses to enable settlement configures all five environment variables on their server.

| Variable | Merchant setting |
|---|---|
| `RB_ENABLE_MAINNET` | Exactly `yes` for Solana mainnet-beta |
| `RB_RECEIVER` | Merchant's public wallet owner address with a pre-existing account for the mint below |
| `RB_PRICE_ATOMIC` | Positive integer token units as text. For example `1000000000` means 1,000 FEEMOTH. |
| `RB_LEDGER` | Absolute private local file path for durable SQLite. The parent must exist. Keep the same database across restarts. |
| `RB_RPC_HTTPS` | Trusted HTTPS Solana RPC endpoint supporting finalized historical jsonParsed transactions, balances, instructions, transaction version and signature status. Set it on the server only. |

Use a single local ledger across all workers serving that merchant. Keep its file and backups private. Use separate ledgers for development and production. Keep the configured RPC, ledger and operator credentials outside the web root and repository. No buyer can specify them. A merchant must keep receipt history intact and periodically test recovery. Loss or rollback of the ledger can disrupt receipt reuse protection. Limit access and request rates at the merchant boundary. This tool is intended for backend use. Do not expose the command line, ledger or RPC credentials to buyers.

## Quote one review

Run `node merchant.mjs quote` and supply one object on standard input. Replace the payer placeholder with the buyer's public wallet address. A purchase ID is 8–64 letters, digits, dots, underscores or hyphens. Use a fresh ID for a new intention. Reusing an ID with the same payer and input retrieves the original quote or order status. A changed input under that ID is rejected.

```json
{
  "payer": "<buyer wallet owner>",
  "purchaseId": "supplier-0031",
  "input": {
    "proposed": "68.20H",
    "company": "68.20H",
    "site": "52.10H",
    "status": "active",
    "effectiveDate": "2027-01-02"
  }
}
```

Use uppercase activity codes with two digits, a dot, two digits and a letter. The first pair must be between 01 and 99. The company and site fields may be null if the evidence is absent. Status is active or closed. The date must be a real calendar day on or after 2027-01-01. The comparison checks syntax and agreement with supplied evidence. It does not retrieve registry records, certify code assignments or update any system.

Store the returned order reference, exact input, price and memo. Check the merchant, payer, network, amount, expiry, mint and token program against the quote before a payment is considered. The result remains private. The quote commits to both the request and its precomputed response. A random salt keeps a short decision from being guessed from its digest.

## Payment scope

Only a real quote marked payable for this operator is eligible. The merchant must support existing accounts for both parties. No wallet access is required by this tool.

- Network is Solana mainnet-beta. Mint is `Cv6bw86tS62ii3BzWkvDa6aawofoMXwkAgrYKHAEX3cA`, with six decimals.
- Program is Token-2022, `TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb`.
- One direct owner-authorized transferChecked from the payer's token account to the merchant's token account must move exactly the quoted units. The reader also supports a direct transfer when the balance records independently establish the mint, program and decimals.
- Include the exact memo from the quote in the same transaction, as a single top-level Memo v2 instruction under `MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr`. Optional compute-budget instructions are supported. Other instructions, inner transfers, split transfers, delegates and account creation in that transaction are unsupported.
- The payer signs as token owner. The transaction fee payer pays network costs in SOL. Creating token accounts separately can require additional SOL for fees and rent. These costs are outside the quoted token price. RPC providers may set their own fees or rate limits. No funds are needed to run the example or the tests.
- Inclusion must be at or after issue time and strictly before expiry, 30 minutes from issuance. The buyer's payment system operates separately. The tool has no spend, transfer, exchange or refund command.

## Verify and recover

Run `node merchant.mjs redeem` with one JSON object on standard input. Provide the public transaction signature, never an authorization, private key or seed phrase.

```json
{
  "orderRef": "<40-character order reference>",
  "signature": "<public Solana transaction signature>",
  "input": {
    "proposed": "68.20H",
    "company": "68.20H",
    "site": "52.10H",
    "status": "active",
    "effectiveDate": "2027-01-02"
  }
}
```

The merchant checks chain identity, finalized success, the referenced transaction and signature, inclusion time, payer authority, both account owners, token program, mint, amount, memo and net balance movements. The first confirmed delivery commits the unique transaction to the exact order before releasing the decision. For the fictional input above, the result is `REVIEW` with reason `company_code_used_for_site`. Other decisions include `CONSISTENT` for matching site evidence and `UNKNOWN` when explicit site evidence is missing.

A withheld response returns no report. A network error or delay has no bearing on whether funds moved. Keep the same request and transaction signature for retry. A payment included on time can be checked after expiry. A successful retry returns the saved report with `delivery` set to `recovered`, including after a restart. Do not make a second payment to retry. If evidence remains unavailable, reconcile with the merchant before taking further action. A released result includes the order reference, digest, salt and receipt. The test suite reproduces the commitment calculation.

The private ledger retains the normalized input, output, wallet addresses, quote, time window, transaction reference and verification timestamps. The RPC provider receives the public transaction signature. The on-chain memo includes an order reference and a commitment. It contains no supplier row. This is a local tool. The operator controls its storage, availability, access, fees, support and retention.

[Solana transaction response](https://solana.com/docs/rpc/http/gettransaction) · [Signature status](https://solana.com/docs/rpc/http/getsignaturestatuses) · [Fees](https://solana.com/docs/core/fees) · [RuleBench Studio](https://gilmargnj.github.io/rulebench-examples/studio/en/#contact)
