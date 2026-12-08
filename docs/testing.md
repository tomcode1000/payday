# Testing

Every rule, money path and failure path in Payday has a test. The whole suite runs offline in about 10 seconds, with fake CoinGecko, Jupiter, Solana and push services. CI runs it on every push (see [`.github/workflows/ci.yml`](../.github/workflows/ci.yml)).

```bash
npm install && (cd server && npm install)
npm test                 # run everything
npm run test:summary     # run everything and refresh docs/assets/test-summary.json (README badge)
npx tsc --noEmit         # typecheck app, core logic and eval
(cd server && npx tsc --noEmit -p .)   # typecheck server
```

The current count is in [`docs/assets/test-summary.json`](assets/test-summary.json), with a per-file breakdown.

## What each test file covers

### Core rules (`src/core/`): shared by the server and the app

| File | What it proves |
|---|---|
| [`fair-price.test.ts`](../src/core/fair-price.test.ts) | **The buy check.** Buys when the quote matches CoinGecko; waits when it is more than 1% over; blocks on no price, a zero price, CoinGecko data over 10 minutes old, price impact over 2%, an empty quote, or a broken pool (25%+ off the real price, even against stale data or the last close). A block wins over a wait. Moves while the market is shut are explained but never hold a buy back (see [eval](eval.md)). The real STRCX (12.9%) and SNDKX (8×) quotes from the live run are replayed as tests. |
| [`market-hours.test.ts`](../src/core/market-hours.test.ts) | US market clock. Open and close to the second (9:30 and 16:00 ET), winter and summer time including the day clocks change, weekends, NYSE holidays (Christmas, Thanksgiving, Juneteenth, Good Friday 2027), 13:00 early closes, and the "last close" anchor across weekends and holidays. |
| [`split.test.ts`](../src/core/split.test.ts) | **The money path.** 10% of $500 is exactly $50; rounding always goes down to the base unit; minimum payment and cap; rules with bad percentages, empty baskets, duplicate stocks, zero weights or weights not adding to 100% are rejected. Baskets split exactly with no unit lost, checked on 200 random baskets. |
| [`payment-detect.test.ts`](../src/core/payment-detect.test.ts) | Spotting a payment in a Solana transaction: amount and sender; a first payment into a new token account. Ignored: failed transactions, the owner's own transactions (so a Payday buy never triggers another prompt), outgoing transfers, other tokens, dust, and moves between the owner's own accounts. |
| [`app-logic.test.ts`](../src/core/app-logic.test.ts) | What the app screens decide: Invest 10% / Invest 20% / Not now buttons map to the right percent (tapping the push body uses the user's rule); save amounts round down and reject bad percents; route params from a push are validated (junk amounts and percents fall back safely); the verdict card wording, with no buy button on a blocked buy. |
| [`solana-pay.test.ts`](../src/core/solana-pay.test.ts) | The "Get paid" QR code: a valid Solana Pay transfer request (recipient, amount, USDC mint, label, message encoding), amount optional, and bad recipients, amounts (zero, negative, `1e3`), tokens and references rejected. Build → parse round trip. |
| [`autopay.test.ts`](../src/core/autopay.test.ts) | **Auto-invest split.** Invested + kept always equals the payment exactly (checked across amounts and percents); the invested share rounds down; shares under $0.50 are not invested; oversize payments and bad percents are rejected. Link format: the Solana Pay transaction-request URL is URL-encoded, round-trips through parse, and refuses http, bad recipients, amounts and clusters. Memo wording for invested and skipped payments. |
| [`money.test.ts`](../src/core/money.test.ts) | Exact decimal-to-base-unit conversion both ways (rejects negatives, junk and too many decimals), round trips, and local currency formatting (naira) with a fallback for unknown codes. |

### Server (`server/src/`)

| File | What it proves |
|---|---|
| [`app.test.ts`](../server/src/app.test.ts) | Every HTTP route on a real local server. `/check` returns the verdict and keeps the raw quote server-side. `/swap` re-runs the check itself, refuses blocked buys (409), and needs an explicit `force` for a "wait". Input checks: amounts, wallet addresses, push tokens, currencies, baskets, invalid JSON, bodies over 64 KB. Judge mode: off means 404; config shows public keys only; demo payments are capped; buys are priced at CoinGecko; the submit route rejects unsigned or foreign transactions; there is a per-wallet daily limit. |
| [`autopay.test.ts`](../server/src/autopay.test.ts) | **Invest on the way in.** The plan invests only on a clean "buy": no registration, switch off, tiny share, a premium (wait), a thin pool (block) or a CoinGecko outage all land the whole payment as USDC. The client's wallet message says exactly where the money goes. Devnet transaction: keep to the freelancer with the reference key, invest to the treasury, stock minted at CoinGecko's price; the treasury signs but the client's signature is still required; only token, ATA and memo programs. Mainnet transaction: the client is the fee payer and only signer, the swap delivers to the freelancer's Token-2022 account, and a skipped payment has no swap at all. |
| [`check.test.ts`](../server/src/check.test.ts) | The check end to end: the right Jupiter request (USDC to the stock mint, exact amount); Friday's close is fetched only while the market is shut; stale data and high impact block; unknown stocks are rejected; the terms hash changes when any term changes. Jupiter client errors are surfaced. |
| [`coingecko.test.ts`](../server/src/coingecko.test.ts) | Pro and Demo key headers, keyless mode, keeping only stocks with a Solana mint, caching, a stale copy served when rate-limited, back-off and retry on HTTP 429 (honouring Retry-After) up to a retry limit, and currency code checks before any call. |
| [`watcher.test.ts`](../server/src/watcher.test.ts) | The payment watcher: pushes when a payment lands (by scan or by account subscription); never pushes for payments made before watching began; exactly one push per payment, even with repeated or concurrent scans; oldest first; ignores dust and the owner's own buys; logs payments with no push token; unsubscribes cleanly. Link payments: matched by reference and logged as payment + automatic save with the "already invested" push; a reference can vouch for only one transaction; less stock than quoted, short USDC, a payment that was not invested, or another person's reference all fall back to the normal push. |
| [`seeker.test.ts`](../src/core/seeker.test.ts) · [`seeker.test.ts`](../server/src/seeker.test.ts) | Seeker identity: `.skr` names cleaned (no markup, no other TLDs or subdomains); the primary name wins, else the only name owned, never one of several; the lookup is cached per wallet, gives up on a slow RPC within its time limit, never throws, and retries a failed lookup sooner. The page, the wallet label (`GET /pay`) and the signed message show the name; the badge appears only with a Genesis Token. |
| [`invoice.test.ts`](../server/src/invoice.test.ts) | Payment pages: random base58 ids; notes trimmed and capped; every note HTML-escaped (no script injection); the page shows the amount, the recipient, a QR code and an *Open in wallet* link; it tells the client plainly what share is invested and that they pay the same; devnet pages are labelled test mode; paid pages say so and stop polling; pages are not indexed. Routes (in `app.test.ts`): `POST /invoice` validation, `GET /i/:id` HTML with safe headers and a 404 for unknown ids, a link payment must match its page, the icon wallets show. Watcher: the page is marked paid when the payment lands, invested or not, but not for a short payment. |
| [`pay-with.test.ts`](../src/core/pay-with.test.ts) · [`convert.test.ts`](../server/src/convert.test.ts) | Paying with any token: the conversion rate is accepted only within 2% of CoinGecko's price for that token (exact limits tested both sides), a 25% gap either way counts as broken data, and a stale or missing CoinGecko price, high price impact or nonsense quote is refused; test-mode SOL rounds up so the payment is always covered; links carry `pay=<mint>` and round-trip; the ExactOut quote asks for exactly the payment, with the route size passed through; a route that delivers less than the payment is refused; test mode accepts SOL only. Builders (in `autopay.test.ts`): the conversion swap runs first (SOL wrapped, other tokens not), compute budgets merge into one limit and one price, duplicate account creates are dropped, one memo binds both terms, only the client signs; if both swaps do not fit, a smaller route is tried, then the payment lands all as USDC with the reason; a conversion that failed its check is never built; test mode moves the client's SOL to the treasury, which pays the USDC. Routes, page picker, watcher and push: tested in `app.test.ts`, `invoice.test.ts`, `watcher.test.ts`, `push-store.test.ts`. |
| [`judge.test.ts`](../server/src/judge.test.ts) | Devnet judge transactions, with no network: demo payments are signed by the treasury alone (the judge is not a signer, so they count as incoming). Buys need exactly the treasury and the judge to sign, carry the terms hash in a memo, and are priced exactly. The relay check rejects missing signatures, transactions the treasury doesn't pay for, and any program outside token, ATA and memo (so a SOL drain from the treasury is refused). |
| [`push-store.test.ts`](../server/src/push-store.test.ts) | Push wording ("You got paid $500 (₦725,250)"), the Invest-button category, the data the app needs, Expo token checks and error reporting. Store: one registration per wallet per cluster, signature dedupe with a bounded table, events newest first, and saving to and reloading from disk. |

### Eval (`eval/`)

| File | What it proves |
|---|---|
| [`analysis.test.ts`](../eval/analysis.test.ts) | The eval maths: price lookups, closed-hour detection, the reopen price, wait-rule statistics (including the case where waiting costs more), and the habit backtest. |

## Bugs the tests caught

- **Seen-payments table got slow at scale.** After 5,000 payments, every new one re-sorted the whole table. Found by `push-store.test.ts > bounds the seen table` timing out. Fixed: the table now trims to 4,000, so the sort runs about once per 1,000 payments.
- **The weekend rule was wrong.** The eval showed that waiting for the reopen costs more on average, so the rule became information only. The tests now pin that behaviour.
- **A broken pool was described as "the market moving".** In the 25-stock live run, SNDKX's 8× markup also came with the note "up 723% since Friday's close. That is the market moving". The note measured the quote against the close. It now measures CoinGecko's own price against the close, and stays silent for broken pools. Pinned by three tests in `fair-price.test.ts`.
