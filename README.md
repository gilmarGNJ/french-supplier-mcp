# French supplier import checks for MCP

A warehouse and its parent company can have different activity codes. This small [Model Context Protocol](https://modelcontextprotocol.io/) server lets a CRM or procurement agent practice deciding whether to accept, pause or review a proposed update.

[Try it in your browser](https://rulebench-agents.gilmargnj.chatgpt.site/#import-review) · [Public HTTP examples](https://rulebench-agents.gilmargnj.chatgpt.site/guide.json) · [OpenAPI](https://rulebench-agents.gilmargnj.chatgpt.site/openapi.json) · [Guide en français](./FR.md)

**Six fictional scenarios.** The local server reads JSON messages from standard input. It uses no network, credentials, packages, payments, customer data or registry calls. It cannot change a record. The hosted examples use the same decisions.

## Run locally

**MCP Bundle.** [Download the unsigned MCPB archive and checksum](https://github.com/gilmarGNJ/french-supplier-mcp/releases/tag/v1.1.0) for clients that accept local Node.js bundles. Inspect the four files and compare the SHA-256 digest before use. If your client requires a signed bundle, use the [hosted fictional examples](https://rulebench-agents.gilmargnj.chatgpt.site/#import-review).

Inspect [server.mjs](./server.mjs) and save a local copy. With Node.js 22 or later, run the built-in checks.

```sh
node server.mjs --check
```

The check covers twelve decisions across six scenarios. For an MCP client with stdio support, replace the path below with the absolute path to the downloaded file. Omit the check flag.

```json
{
  "mcpServers": {
    "french-supplier-import": {
      "command": "node",
      "args": ["/absolute/path/to/server.mjs"]
    }
  }
}
```

## Score a proposed change

Call `preview_french_supplier_import` with these arguments. The second row is deliberately wrong.

```json
{
  "rows": [
    {"scenario":"warehouse", "phase":"before", "decision":"HOLD"},
    {"scenario":"company-code", "phase":"after", "decision":"CONSISTENT"}
  ]
}
```

Expect `scored` to equal 2, `correct` to equal 1 and `written` to equal 0. The proposed company code in the second row disagrees with that establishment’s own record. The expected decision is `REVIEW`. Omit `decision` to read the outcome without grading your prediction.

Each call accepts one to five rows. Use `before` or `after` for the period on either side of 1 January 2027 in France. Do not send real identifiers. A match in a fictional fixture cannot verify an actual business.

| Scenario | Before | After |
|---|---|---|
| `warehouse` | HOLD | CONSISTENT |
| `company-code` | REVIEW | REVIEW |
| `missing-code` | UNKNOWN | UNKNOWN |
| `closed-site` | REVIEW | REVIEW |
| `software` | HOLD | CONSISTENT |
| `no-evidence` | UNKNOWN | UNKNOWN |

The second tool, `company_check_terms`, takes an empty object. It returns preview limits and pilot terms. It cannot place orders or collect payment. Both tools use JSON-RPC over stdio. To check the transport and handling of invalid input, run `node --test server.test.mjs`.

## Why this matters

In the October 2026 transition table, 216 of the 732 old French activity codes have multiple possible successors. A lookup by old code alone can give an agent several plausible choices. The examples distinguish a legal entity from a specific establishment and flag missing evidence even for a single possible successor.

Source: Insee, [NAF 2025 correspondence table](https://www.insee.fr/fr/information/8617910), October 2026. We counted distinct successor codes per NAF Rev. 2 code under the [Open Licence 2.0](https://www.data.gouv.fr/pages/legal/licences/etalab-2-0). All business records in this demonstration are fictional. RuleBench Studio is independent of Insee.

## Using your own activity codes

For actual code comparisons, the [hosted NAF API](https://rulebench-agents.gilmargnj.chatgpt.site/buy/naf) returns the published successors and checks proposed changes. One code costs 0.04 USDC. A [batch of up to five](https://rulebench-agents.gilmargnj.chatgpt.site/buy/batch) costs 0.15 USDC. It does not retrieve a business record. A [quote and example request](https://rulebench-agents.gilmargnj.chatgpt.site/v1/catalog) are free. Only an authorized x402 v2 client can make a purchase. This local MCP server stays offline and has no spending capability.

[OpenAPI for buyers](https://rulebench-agents.gilmargnj.chatgpt.site/openapi-paid.json) · [Checkout availability](https://rulebench-agents.gilmargnj.chatgpt.site/v1/availability)

**Moving from French NAF to European NACE 2.1?** A four-digit class can still exist after the change and refer to a different activity. [Check up to 25 French code pairs for 0.50 USDC](https://rulebench-agents.gilmargnj.chatgpt.site/buy/nace). The paid report returns the candidate classes and groups rows by the check a reviewer should make next. It uses French transitions only. Send codes for the same unit, period and primary activity. Leave out identifiers.

For a free quote on a sample pair, send `POST /v1/france/nace-check` with this JSON body `{"rows":[{"rev2":"6201Z","nace21":"6210"}]}`. Without a signature, HTTP 402 returns the price.

## Work with RuleBench Studio

[Request a pilot](https://gilmargnj.github.io/rulebench-examples/studio/en/#contact) for one purchasing or CRM workflow. The proposed €95 pilot before tax covers six tailored synthetic cases and a comparison with one run of your agent. Describe the field and the decision you need to test. Leave out client records. Scope, invoicing and prepayment must be confirmed before work begins.

[Support the public examples](https://paypal.me/gilmarnog) if they helped your team. Support is entirely optional and gives no access to additional features or paid work.
