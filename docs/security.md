# Security review

Reviewed on 8 Dec 2026: every server route, the transaction builders, the payment page, the app's API
client, the dependencies and the full git history. Each fix has a test; the file links are below.

## What protects the money

- **Payday never holds funds or keys.** Every payment and every buy is signed by the payer in their own
  wallet through Mobile Wallet Adapter. The server only builds transactions; it cannot sign for a user.
- **The client sees exactly what they pay.** A link payment is one Solana Pay transaction request. The
  wallet shows the amount and the split before signing, and the server re-runs the fair-price check at that moment.
  A client-supplied quote is never trusted ([`app.ts`](../server/src/app.ts), `POST /swap` and `POST /pay`).
- **Bad prices are refused.** A price more than 1% over CoinGecko is held (each user's price guard, 0.25% to 3%, enforced by the server), and blocked above 2% price impact,
  with data older than 10 minutes, or when a pool is more than 25% off. A conversion more than 2% worse is
  refused ([`fair-price.ts`](../src/core/fair-price.ts), [`pay-with.ts`](../src/core/pay-with.ts)).
- **The only server key is a devnet test treasury.** It pays test-mode fees and mints test tokens. It can
  only countersign transactions the server built itself, and `/judge/submit` rejects any transaction with
  other programs or missing signatures ([`judge.ts`](../server/src/judge.ts)).

## Found and fixed in this review

| # | Finding | Risk | Fix | Test |
|---|---|---|---|---|
| 1 | **Settings had no login.** Anyone who knew a wallet address could call `POST /register` to change that wallet's invest percentage (up to 100%), stock or auto-invest switch, or point its payment notifications at their own phone. | High | **Wallet sign-in.** The wallet signs one free message, which is not a transaction. The server checks the ed25519 signature against a one-time nonce it issued, valid for 5 minutes, and returns a session token signed with HMAC-SHA256, valid for 30 days and bound to that wallet. Settings, recorded buys, scans, payment pages and test-mode actions now need that wallet's session. | [`auth.test.ts`](../server/src/auth.test.ts), [`app.test.ts`](../server/src/app.test.ts) "security" |
| 2 | Anyone could add fake "invested" records to another wallet's ledger (`POST /saved`). | Medium | Needs the wallet's session (as in 1). | `app.test.ts` |
| 3 | Anyone could create payment pages for any wallet, with any note, on our domain. | Medium | Needs the wallet's session. The note is escaped and capped at 80 characters. | `app.test.ts`, [`invoice.test.ts`](../server/src/invoice.test.ts) |
| 4 | **The test-mode treasury could be drained** by calling the test endpoints from many fresh wallets: the cap was per wallet only, and each new wallet costs account rent. | Medium (devnet only) | A daily cap across all wallets, plus sign-in. | `app.test.ts` |
| 5 | **No per-client limits.** One caller could burn the CoinGecko, Jupiter and RPC quotas. | Medium | Each IP is limited to 120 requests a minute. Behind Caddy, the client IP is read from the proxy's own `X-Forwarded-For` entry, trusted only from loopback so it cannot be forged. | [`rate-limit.test.ts`](../server/src/rate-limit.test.ts) |
| 6 | A flood of link requests could push a real client's pending payment out of the store before it landed. Each request also re-scanned every record. | Medium | Expired records go first: a blockhash dies within about 2 minutes, and records are kept for 1 hour. The sweep runs at most once a minute, with a hard cap of the newest 5,000. | [`push-store.test.ts`](../server/src/push-store.test.ts) |
| 7 | The stock list in settings was not shape-checked, and its ids end up in CoinGecko request paths. | Low | Up to 10 items, each id must be `[a-z0-9-]`, weights must be numbers. | `app.test.ts` |
| 8 | The payment page had no Content-Security-Policy. | Low (defence in depth) | Strict CSP: `default-src 'none'`. Only the page's own script runs, using a fresh nonce on every load. No frames, forms or plugins. | `app.test.ts` |
| 9 | Seeker names: a `.skr` name someone sent to a wallet could have shown as that wallet's own. | Low | A fallback name must be non-transferable and owned by the wallet. Lookups are capped and time-limited. | [`seeker.test.ts`](../server/src/seeker.test.ts) |

## Checked, no change needed

- **Secrets:** the full git history (every branch and commit) has no keys, tokens or keypairs. Only the `.env.example`
  files were ever committed. `.env*`, `server/data/` and the session secret are git-ignored. The APK
  carries no API key: CoinGecko is called only by the server.
- **Injection:** every HTML value on the payment page is escaped, and JSON in the page script escapes `<`.
  `.skr` names are allow-listed characters only. Request bodies are capped at 64 KB and must be JSON objects.
  Wallet addresses are parsed as public keys. Amounts have 6 decimals and are capped at $10,000.
- **No server-side request forgery:** the server only calls fixed hosts (CoinGecko, Jupiter, Solana RPC,
  Expo push). The only user values in those URLs are validated ids and mints.
- **CORS:** `*` is safe here, because sessions travel in the `Authorization` header and never in cookies, so
  another site cannot use a visitor's session.
- **Errors:** unexpected errors return "Internal error" with no stack trace. CoinGecko errors drop the query string.
- **Link payments:** a payment page id must match the link's recipient, cluster and amount. A reference key
  can be matched only once. The watcher counts a payment as invested only if the kept USDC *and* at least
  the quoted stock actually landed ([`watcher.test.ts`](../server/src/watcher.test.ts)).
- **CI:** tests run on every push, with GitHub CodeQL scanning ([`.github/workflows`](../.github/workflows)).

## Known limits (accepted)

- **Dependencies:** `npm audit` reports 3 high and 7 moderate issues on the server, all inside Solana's
  `@solana/web3.js` / `@solana/spl-token` stack (`bigint-buffer`, `jayson`, `uuid`, `stream-json`), with no
  fixed version upstream. They affect parsing of RPC responses and on-chain account data from our own RPC
  provider, not user input. The app reports 3 moderate `minimatch` issues in build tooling only.
- **Public reads:** payment history (`GET /events`, `/ledger`) can be read by wallet address. It is the same
  data anyone can already read from Solana.
- **Lookalike names:** the "Verified Seeker owner" badge proves the wallet owns that exact `.skr` name and
  a Seeker Genesis Token. It does not prove who the person is: someone could register a lookalike name.
- **Single server:** limits and sessions live in one process. Sessions survive restarts (the secret is
  kept in a file), but limits reset on restart.

## Running it safely

- Production: set `BIND_HOST=127.0.0.1` so only Caddy (HTTPS) can reach the server, and keep `server/.env`
  `chmod 600`. The session secret is created automatically in `server/data/session-secret`, or set `SESSION_SECRET`.
- Never put a mainnet key in `JUDGE_TREASURY_SECRET`: it is a devnet test treasury.
- Wallet verification: the server serves `/.well-known/assetlinks.json` for the app's package and signing key, so
  wallets can show Payday as verified. If the dApp Store build is signed with a different key, add its SHA-256
  fingerprint to `ANDROID_CERT_SHA256` in `server/.env`.
