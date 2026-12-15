# Payday

**Get paid. Already invested.** A freelancer shares a Payday link. When the client pays, one Solana transaction sends 90% to the freelancer as USDC and 10% into a US stock token such as the S&P 500, straight to their wallet, but only if CoinGecko says the price is fair at that second. The freelancer taps nothing, and the client can pay with whatever token they hold (SOL, BONK, JUP or USDC): it is converted in the same transaction, at a rate checked against CoinGecko. Paid some other way? A notification offers the same in two taps.

A native Android app for Solana Seeker (and any Android phone), built for [Long Tail: a CoinGecko API Hackathon on Solana](https://superteam.fun/earn/hackathon/long-tail), Seeker Mobile Apps track.

[![CI](https://github.com/tomcode1000/payday/actions/workflows/ci.yml/badge.svg)](https://github.com/tomcode1000/payday/actions/workflows/ci.yml)
[![CodeQL](https://github.com/tomcode1000/payday/actions/workflows/codeql.yml/badge.svg)](https://github.com/tomcode1000/payday/actions/workflows/codeql.yml)
[![tests](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fraw.githubusercontent.com%2Ftomcode1000%2Fpayday%2Fmain%2Fdocs%2Fassets%2Ftest-summary.json&query=%24.badge&label=tests&color=brightgreen)](docs/testing.md)
[![CoinGecko API](https://img.shields.io/badge/data-CoinGecko%20API-8DC63F)](#how-the-coingecko-api-is-used)
[![Solana Mobile](https://img.shields.io/badge/Solana%20Mobile-Mobile%20Wallet%20Adapter-9945FF)](#how-solana-mobile-is-used)
[![Jupiter](https://img.shields.io/badge/swaps-Jupiter-19FB9B)](#how-solana-is-used)
[![Expo](https://img.shields.io/badge/app-Expo%20%2F%20React%20Native-000020)](#run-it)
[![Demo video](https://img.shields.io/badge/demo-YouTube-FF0000?logo=youtube&logoColor=white)](https://youtu.be/DGB1V2RW5sc)

**Website:** [payday.quorumhq.xyz](https://payday.quorumhq.xyz) · **APK:** [download for Android](https://payday.quorumhq.xyz/download/android) · [GitHub release v1.0.0](https://github.com/tomcode1000/payday/releases/tag/v1.0.0) · **Demo video:** [watch on YouTube (2:28)](https://youtu.be/DGB1V2RW5sc)

## On a real phone, on mainnet

Two real-money payments through Payday links, both on Solana mainnet:

| Date | What happened | Proof |
|---|---|---|
| 12 Dec 2026 | A client paid a **$2 link**. One transaction landed **$1.40 as USDC and $0.60 as 0.0046851 NVIDIA xStock** in the freelancer's wallet: invested on the way in. | [Solscan](https://solscan.io/tx/5s2Sd7b688oMo1Mq68Ufube41yoRsptCFseBKDfHajUvE13ZN5Ek34wHjnwnV2Xy1kK1ggdFLqLmX7B7X8ZFY36k) · [saved run](docs/runs/2026-12-12-mainnet-real-link-payment-invested-on-the-way-in.json) |
| 11 Dec 2026 | A client paid a **$2 link with SOL**. One transaction converted it to **exactly 2 USDC** for the freelancer. The 20% share was under the $0.50 minimum, so it landed as USDC and was logged as skipped. | [Solscan](https://solscan.io/tx/4darChtvxQYoTV9JMg7QvM4gbKDJjUEKL58t9xbcPo1q3XcWD8PJHsHNHr8deRhE3Kb5NU2ZFxjFRVq5oVrMeQhQ) · [saved run](docs/runs/2026-12-11-mainnet-real-link-payment-paid-in-sol.json) |

**12 Dec: invested on the way in.**

<table>
<tr>
<td align="center"><img src="docs/assets/phone/link-invest-on-the-way.jpg" width="230" alt="Get paid: a $2 link with Invest on the way in turned on; if they pay now, $1.4 lands as USDC and $0.6 goes into NVIDIA xStock"><br><sub><b>The link.</b> $2, invest on the way in: on. The preview says what will land before the client pays.</sub></td>
<td align="center"><img src="docs/assets/phone/home-invested.jpg" width="230" alt="Home: Your money $2.00, $1.40 cash and $0.60 in stocks"><br><sub><b>Paid, already invested.</b> $1.40 cash and $0.60 in NVDAx, from one transaction.</sub></td>
</tr>
</table>

**11 Dec: paid with SOL.**

<table>
<tr>
<td align="center"><img src="docs/assets/phone/home-paid.jpg" width="230" alt="Home: You got paid $2.00, with the option to invest 20% in NVDAx"><br><sub><b>Paid.</b> The $2 arrived as USDC; Home offers to invest 20% in NVDAx.</sub></td>
<td align="center"><img src="docs/assets/phone/ledger-skipped.png" width="230" alt="Ledger: $0.40 skipped, would be $0.40 today"><br><sub><b>Ledger.</b> The $0.40 share was under the $0.50 minimum, so it is logged as skipped and tracked against today's price.</sub></td>
<td align="center"><img src="docs/assets/phone/price-guard.png" width="230" alt="Invest: Price is high, 0.26% above CoinGecko's market price"><br><sub><b>Price guard.</b> Minutes later the route was 0.26% over CoinGecko's price, above the limit, so Payday said wait.</sub></td>
</tr>
</table>

## For judges

Every claim below links to evidence you can check yourself.

| Claim | Evidence |
|---|---|
| One client payment arrives already invested, and it works on mainnet | A $100 link payment to a brand-new address, **simulated on Solana mainnet** (nothing signed or sent): the freelancer ends with **$90 USDC + 0.0137 SPYx**, above Jupiter's quoted minimum. [Saved run](docs/runs/2026-12-08-autopay-mainnet-simulation.json) · [code](server/src/autopay.ts) |
| It runs end to end today (test mode) | A real devnet link payment: 450 test USDC + 0.069 test SPYx landed, the memo `payday:auto:v1:<terms hash>` read back from the chain, and the watcher logged it as invested. [Explorer](https://explorer.solana.com/tx/4B9Jy6AYtVi96cWrbibvtn9crR2pVy4qj73uiSnB9MfySzFDTH1QVVtUvNWmNPapkR2sHbsWd1je2MFAHfZQaebG?cluster=devnet) · [saved run](docs/runs/2026-12-08-autopay-devnet-link-payment.json) |
| Only the wallet owner can change their settings; the repo was security-reviewed | Wallet sign-in (one free signature, ed25519 checked against a one-time nonce, HMAC session bound to the wallet) guards settings, recorded buys, payment pages and test mode. Per-client rate limits, a treasury-wide daily cap, a strict CSP on the payment page, and a full git-history secret scan. 9 findings fixed, each with a test. [Security review](docs/security.md) · [auth tests](server/src/auth.test.ts) |
| Clients see a verified Seeker name, not an address | The payment page and the wallet say **"Pay alice.skr"** with a **Verified Seeker owner** badge, both read from Solana mainnet with Solana Mobile's own `skr-domain` and `skr-genesis-token` packages, never typed in. Live check: `alice.skr` resolved, Genesis Token found, in 1.3 s. [Saved run](docs/runs/2026-12-08-seeker-identity.json) · [code](server/src/seeker.ts) · [rule + tests](src/core/seeker.test.ts) |
| Clients can pay with any token they hold, and it still works on mainnet | The same link, paid with **SOL, BONK or JUP**: one mainnet transaction converts the token to exactly the payment (Jupiter ExactOut), then splits it. Simulated on Solana mainnet, nothing signed or sent: the freelancer ends with exactly the USDC share plus the stock above Jupiter's minimum (up to 1190 of 1232 bytes). [SOL $500](docs/runs/2026-12-08-autopay-mainnet-simulation-paywith-sol.json) · [BONK $100](docs/runs/2026-12-08-autopay-mainnet-simulation-paywith-bonk.json) · [JUP $100](docs/runs/2026-12-08-autopay-mainnet-simulation-paywith-jup.json) · [code](server/src/convert.ts) |
| Paid some other way? Payday notices and asks: invest in two taps from the notification | On 11 Dec a real $2 mainnet payment to the wallet raised a push on an Android phone: *"You got paid $2. Invest 20% ($0.4) in NVIDIA xStock?"* Tap 1 opens the CoinGecko price check (fair); tap 2 is Buy, approved in your own wallet. The server watches only your public address. [Video, 1:44](https://youtu.be/DGB1V2RW5sc?t=104) · [watcher](server/src/watcher.ts) · [push wording](server/src/push.ts) · [watcher tests](server/src/watcher.test.ts) · [push tests](server/src/push-store.test.ts) |
| Ready to submit to the Solana dApp Store | Signed release APK ([v1.0.0](https://github.com/tomcode1000/payday/releases/tag/v1.0.0)), app id `com.toleexxzy.payday`, the store listing assets (icon, banner, editor's-choice art and six phone screens) in [`docs/assets/store/`](docs/assets/store/), and Android Digital Asset Links verified for the app's domain, so wallets can show Payday as verified. [Store assets](docs/assets/store/) · [assetlinks.json](https://payday.quorumhq.xyz/.well-known/assetlinks.json) |
| A real client payment arrived already invested on mainnet | On 12 Dec 2026 a client paid a **$2 link**. One mainnet transaction sent **$1.40 USDC** to the freelancer and bought **0.0046851 NVDAx** with the other **$0.60**, straight into the freelancer's wallet, with the memo `payday:auto:v1:<hash>`. [Solscan](https://solscan.io/tx/5s2Sd7b688oMo1Mq68Ufube41yoRsptCFseBKDfHajUvE13ZN5Ek34wHjnwnV2Xy1kK1ggdFLqLmX7B7X8ZFY36k) · [saved run](docs/runs/2026-12-12-mainnet-real-link-payment-invested-on-the-way-in.json) |
| A real client paid a Payday link with SOL on mainnet | On 11 Dec 2026 a separate client wallet paid a **$2 link with 0.0352 SOL**. One mainnet transaction converted it to **exactly 2 USDC** (Jupiter ExactOut) in the freelancer's wallet and wrote the memo `payday:paywith:v1:<hash>`. The invest share (20% = $0.40) was under the $0.50 minimum, so the whole payment landed as USDC and the ledger logged it as skipped, as designed. [Solscan](https://solscan.io/tx/4darChtvxQYoTV9JMg7QvM4gbKDJjUEKL58t9xbcPo1q3XcWD8PJHsHNHr8deRhE3Kb5NU2ZFxjFRVq5oVrMeQhQ) · [saved run](docs/runs/2026-12-11-mainnet-real-link-payment-paid-in-sol.json) |
| A client paid with SOL end to end (test mode) | A separate client wallet paid a $10 link with **0.1702 devnet SOL**, priced at CoinGecko's live SOL price; the freelancer got 9 test USDC + test SPYx; one memo `payday:paywith:v1:<hash>` binds the conversion and the invest terms; the watcher logged it. [Explorer](https://explorer.solana.com/tx/5yuwWgTKapKe18nNF1AB6weebAvQoVmuYuru6WrTZYwP5o3wvQH8D98tioeQZWGFfVHCTRtzArPL6quNQLYE2w4m?cluster=devnet) · [saved run](docs/runs/2026-12-08-paywith-devnet-e2e.json) |
| The client is never charged a bad conversion rate | Before converting, the swap rate is checked against CoinGecko's price for that token: over 2% worse, stale data, high price impact or no CoinGecko price, and the conversion is refused (the wallet says why). [Rules](src/core/pay-with.ts) · [tests](src/core/pay-with.test.ts) |
| Money is only invested when the price is fair | The server re-runs the CoinGecko check when the client opens the link; anything but a clean "buy" lands the whole payment as USDC. "Invested" is only claimed if the kept USDC and at least the quoted stock actually landed. [Tests](server/src/autopay.test.ts) · [watcher tests](server/src/watcher.test.ts) |
| Payday catches overpriced buys that other wallets would sign | Live run on 6 Dec 2026 over the 25 biggest tokenized stocks: **7 would have overcharged a $50 buyer**. STRCX was 12.4% over CoinGecko's price; **SNDKX routed through a pool at $842 a token when the real price was about $100 (8×)**; TQQQX was 2.1×. [Saved run](docs/runs/2026-12-06-live-fair-price-sweep.json) · [write-up](docs/eval.md#1-live-check-quotes-compared-with-coingeckos-price-at-the-same-moment) |
| Before you pick, Payday researches the stock: is its rise earned or borrowed? | 90 days of CoinGecko prices plus the live price, checked step by step: the move, how steady it was, whether a few days did the work, what it gave back, the worst day, trading volume. Verdict: **Earned** (a steady climb that held), **Borrowed** (choppy, a few big days, or already giving back) or **Not rising**. Fixed rules, not an AI model, and facts only: it never says buy. On 20 real stocks saved 9 Dec: Apple, Eli Lilly and McDonald's earned; GameStop and Palantir borrowed. [Rules](src/core/research.ts) · [tests](src/core/research.test.ts) · [saved CoinGecko data](docs/runs/research/) |
| Every rule is measured, including one we dropped | 90 days of CoinGecko hourly data over 16,202 closed-market hours showed "wait for Monday" **loses 1.9% on average**, so we removed it. [Eval](docs/eval.md#2-a-rule-we-tested-and-dropped-wait-for-the-market-to-reopen) · [raw CoinGecko data](eval/data/) · [results JSON](docs/assets/eval-results.json) |
| Every rule, money path and failure path is tested | [Test guide](docs/testing.md) · [test count](docs/assets/test-summary.json) · [CI runs](https://github.com/tomcode1000/payday/actions) |
| CoinGecko data is at the core, not decoration | [How the CoinGecko API is used](#how-the-coingecko-api-is-used) · [client](server/src/coingecko.ts) |
| The price check behind every investment is recorded on Solana | Link payments write `payday:auto:v1:<sha256 of the checked terms>` in a Memo ([example](https://explorer.solana.com/tx/4B9Jy6AYtVi96cWrbibvtn9crR2pVy4qj73uiSnB9MfySzFDTH1QVVtUvNWmNPapkR2sHbsWd1je2MFAHfZQaebG?cluster=devnet)); notification buys write `payday:v1:<hash>` ([code](server/src/judge.ts)). |
| The API key never ships in the APK | Every CoinGecko call goes through [our server](server/src/coingecko.ts); the app only talks to it. [`.env.example`](server/.env.example) has no real keys. |
| Judges can run the full flow without real money | [Test mode](#test-mode-devnet) (Settings → Network): a real devnet flow with test tokens; the server pays the fees. |

### What is live and what is simulated

| Part | Status |
|---|---|
| CoinGecko prices, tokenized-stock list, local currency, history | **Live** (CoinGecko API) |
| Fair-price check against real Jupiter quotes | **Live** (Solana mainnet quotes) |
| Link payments that invest on the way in (Solana Pay transaction requests) | **Mainnet: live**: a real $2 link payment invested $0.60 in NVDAx on the way in on 12 Dec ([run](docs/runs/2026-12-12-mainnet-real-link-payment-invested-on-the-way-in.json)), and a real $2 link payment paid in SOL on 11 Dec ([run](docs/runs/2026-12-11-mainnet-real-link-payment-paid-in-sol.json)). **Devnet: live** in test mode |
| `.skr` name and Seeker Genesis Token on the payment page, the wallet prompt and the app's home screen | **Live**, read from mainnet (needs the freelancer's wallet to have a `.skr` name or a Genesis Token) |
| Paying a link with another token (SOL, BONK, JUP, WIF, JTO or any token CoinGecko prices) | **Mainnet: live** with SOL (a real client payment on 11 Dec), simulated with BONK and JUP. **Devnet: live** with devnet SOL, converted at CoinGecko's live SOL price (test mode has no swap venue) |
| Mainnet buys from the notification (xStocks via Jupiter) | **Works on mainnet**: run through the live server on 9 Dec, the CoinGecko price check said "buy" and the Jupiter swap into the stock simulated successfully against live mainnet state. Buys are signed in your own wallet through Mobile Wallet Adapter |
| Test mode | **Devnet test tokens.** The price decision uses live mainnet data; only settlement uses test tokens. Labelled in the app. |
| "A client paid you" in test mode | **Simulated** by a demo client (the devnet treasury) paying test USDC, plainly or through your link |
| App screens: home, invest (verdict → wallet signature), Solana Pay QR "get paid", settings (invest %, stock, price guard, network, sounds) | **Tested on an Android phone** in test mode on 9 Dec: connect and sign-in, a notification invest, a link payment, the ledger |
| Push notifications ("already invested", or Invest 10% / Invest 20% / Not now) | **Live on an Android phone**: on 11 Dec a real $2 mainnet payment pushed *"You got paid $2. Invest 20% ($0.4) in NVIDIA xStock? Payday checks the price first."*; one tap opened the price check (fair), the next opened the wallet to buy ([video, 1:44](https://youtu.be/DGB1V2RW5sc?t=104)). Delivered with Firebase (FCM), also when the app is closed |
| Stock research (earned, borrowed or not rising) in Settings and on the Invest screen | **Live** (CoinGecko history plus the live price, asked again every time it opens) |
| Home-screen widget (Android): invested, skipped, last payday; tap the amounts to hide them (****), tap anywhere else to open Payday | **Live** on an Android phone (refreshes when the ledger loads and every 30 minutes from the server; the hidden setting is kept; labelled in test mode; cleared on disconnect or Delete my data) |

## The problem

Millions of people outside the US are paid in USDC: freelancers, remote workers, creators. Most cannot open a US brokerage account. Tokenized stocks on Solana (xStocks: S&P 500, Nasdaq, Apple, Nvidia, gold and more) fix access: anyone outside the US can hold them in a normal wallet. But nobody makes investing in them a habit, so the money sits in USDC or gets spent.

Buying them is also easy to get wrong. These tokens trade around the clock in pools of very different depth, and the best on-chain route can be far above the real market price. Our live run found 7 of the 25 biggest stocks overcharging at that moment, including a 12.4% markup and an 8× broken pool.

## How it works

Payday has one promise: **every payment invests a slice in US stocks, at a fair price.** It keeps it in two ways ([the plan](docs/plan.md)).

### Through your Payday link: zero taps

1. **Share the link.** Get paid → turn on *Invest on the way in* → enter the amount. Payday makes a Solana Pay link and QR code. Or tap **Share payment page**: the client gets a normal web link ([`invoice.ts`](server/src/invoice.ts)) that works in any chat or email. It shows the amount, what the payment is for and a QR code, has an *Open in wallet* button, and flips to *Paid* by itself once the payment lands.
2. **The client pays once.** Their wallet (Phantom, Solflare, any Solana Pay wallet) asks Payday's server for the transaction. At that moment the server runs the fair-price check on the 10%:
   - **fair:** one transaction pays 90% to you as USDC and swaps 10% through Jupiter into the stock, delivered to your wallet (the stock's Token-2022 account is created in the same transaction);
   - **not fair** (premium, thin pool, stale data, check down): the whole payment lands as USDC.
   The client's wallet shows exactly that before they sign: *"Pay $500 to 9X1m…: $450 in USDC and $50 into SP500 xStock for them, at a price checked against CoinGecko."*
   **No USDC? Pay with any token.** On the payment page the client picks SOL, BONK, JUP, WIF or JTO (any Solana token CoinGecko prices works). The same transaction first swaps it into exactly the payment through Jupiter, then splits it as above. Payday checks the swap rate against CoinGecko's price for that token first and refuses anything over 2% worse. The wallet shows: *"Pay about 8.53 SOL ($500 at a rate checked against CoinGecko) to 9X1m…: they receive $450 in USDC and $50 in SP500 xStock."*
3. **You get the news.** *"You got paid $500. $50 went into SP500 xStock on the way in, at a fair price. Nothing to do."* You sign nothing; Payday never holds the money.

### Paid any other way? Invest in two taps, right from the notification

A client paid by plain transfer, an exchange withdrawal or another app? Payday still notices, and asks. [See it on a real phone (video, 1:44)](https://youtu.be/DGB1V2RW5sc?t=104).

1. **Get paid.** Payday watches your wallet's USDC account; it needs only your public address.
2. **Push.** *"You got paid $500 (₦725,250). Invest 10% ($50) in stocks?"* with Invest buttons on the notification.
3. **Check, then sign.** Tap Invest; Payday prices the buy with a real Jupiter quote against CoinGecko. Tap Buy and approve in your wallet through Mobile Wallet Adapter.

### On your home screen: the Payday widget

Your totals, without opening the app: **invested**, **skipped** and your **last payday**, in your own currency.

1. Open Payday once and connect your wallet.
2. Long-press an empty spot on your home screen → **Widgets** → **Payday** → drag it onto the screen.
3. **Tap the amounts** to hide them as `****` (tap again to show them); tap anywhere else to open Payday.

It refreshes when the ledger loads and every 30 minutes from the server, and clears itself on disconnect or Delete my data.

### The fair-price check (both ways)

- within 1% of CoinGecko's price: **buy**;
- more than 1% over (the default price guard; each user can set it from 0.25% to 3% in Settings): **wait** ("you'd pay 12.4% above the market");
- 25%+ off any real price, CoinGecko data over 10 minutes old, or price impact over 2%: **blocked**;
- market shut: the move since the last close is **explained, never held against you** ([why](docs/eval.md#2-a-rule-we-tested-and-dropped-wait-for-the-market-to-reopen)).

The **Skipped ledger** shows every payment, invested or not, and what the skipped money would be worth today at CoinGecko's price.

## How the CoinGecko API is used

All calls go through [`server/src/coingecko.ts`](server/src/coingecko.ts), with caching, a stale copy on rate limits, and retry with back-off.

| Endpoint | Used for |
|---|---|
| `/coins/markets?category=xstocks-ecosystem` | The list of tokenized stocks, with prices, 24h change and volume (83 on Solana as of 6 Dec 2026) |
| `/coins/list?include_platform=true` | Each stock's Solana mint address |
| `/simple/price?include_last_updated_at=true` | The live reference price for every buy check, and how fresh it is |
| `/coins/{id}/market_chart/range` | The price at the last US market close |
| `/coins/{id}/market_chart` | Hourly and daily history for charts, the evals and the stock research (earned or borrowed) |
| `/simple/price?ids=usd-coin&vs_currencies=<fiat>` | Your balance and payments in local currency (40+ currencies, such as NGN) |
| `/simple/price?ids=solana` | The SOL in your wallet, counted in your balance on Home |
| `/simple/supported_vs_currencies` | The currency picker |
| `/simple/token_price/solana?contract_addresses=` | The reference price of whatever token a client pays with (SOL, BONK, JUP, any long-tail token), so a conversion is never done at a bad rate |

Data by [CoinGecko](https://www.coingecko.com/en/api).

**Where CoinGecko is credited.** Every place that shows CoinGecko data says so, following CoinGecko's [attribution guide](https://www.coingecko.com/en/api):

| Where | What it says |
|---|---|
| Home, under your balance (stocks and SOL valued at CoinGecko prices) | *Prices by CoinGecko* ([home.tsx](src/features/payday/screens/home.tsx)) |
| Invest, under every price check | *Price data by CoinGecko · Not financial advice*, plus *"You pay +0.22% versus CoinGecko's market price"* ([save.tsx](src/features/payday/screens/save.tsx)) |
| Stock research card | *Researching NVDAx on CoinGecko…* and the verdict built from CoinGecko prices ([research-card.tsx](src/features/payday/screens/research-card.tsx)) |
| Ledger (stock chart, what you skipped) | *Price data by CoinGecko* and *Prices: CoinGecko* ([ledger.tsx](src/features/payday/screens/ledger.tsx)) |
| Get paid (link preview) | *Price checked against CoinGecko just now* ([get-paid.tsx](src/features/payday/screens/get-paid.tsx)) |
| Settings (stock list, currencies, price guard) | *Stock list, prices and exchange rates by CoinGecko* ([settings.tsx](src/features/payday/screens/settings.tsx)) |
| The client's payment page | Footer link *Price data by CoinGecko* ([invoice.ts](server/src/invoice.ts), pinned by a test) |
| Every server answer with prices | `"attribution": "Price data by CoinGecko"` in the JSON ([app.ts](server/src/app.ts)) |
| Website and download page | *Price data by CoinGecko*, linked ([site/](site/)) |

## How Solana Mobile is used

- Built from the official template (`npx solana-mobile@latest create`, `expo-kit-wallet`), a native Expo/React Native app, not a web wrapper.
- Wallet connection and signing through **Mobile Wallet Adapter** ([`@wallet-ui/react-native-kit`](https://wallet-ui.dev/)), tested on an Android phone with a standard Solana wallet app. Phantom, Solflare and the Seeker's Seed Vault speak the same protocol; we have not tested on a Seeker device yet.
- **Seeker identity:** the freelancer's `.skr` name and Seeker Genesis Token, read from Solana mainnet with [`@solana-mobile/skr-domain`](https://www.npmjs.com/package/@solana-mobile/skr-domain) and [`@solana-mobile/skr-genesis-token`](https://www.npmjs.com/package/@solana-mobile/skr-genesis-token). Clients see *"Pay tolu.skr"* on the payment page, in their wallet's prompt ("Pay $500 to tolu.skr: …") and in the shared message, with a **Verified Seeker owner** badge when the wallet holds a Genesis Token: proof the person is a real Seeker owner, not an address someone pasted. The name shown is the wallet's chosen primary name (verified to still be owned by it), or else its only `.skr` name, and only if that name is non-transferable and owned by the wallet, so a name someone sent to the wallet is never shown. Names are cleaned and HTML-escaped, lookups are cached, time-limited and capped per minute, and a failed lookup just shows the address. ([`seeker.ts`](server/src/seeker.ts))
- **dApp Store ready:** a signed release APK ([v1.0.0](https://github.com/tomcode1000/payday/releases/tag/v1.0.0)), app id `com.toleexxzy.payday`, and the listing's icon, banner and screenshots in [`docs/assets/store/`](docs/assets/store/).
- Phone-only features: the Get paid screen makes the auto-invest Solana Pay link and QR code; **push notifications** that buy in two taps (tap the notification, then Buy, signed in your wallet through MWA) or say "already invested"; a **home-screen widget** with your totals and a privacy tap.

## How Solana is used

- **Payments in:** the server subscribes to the wallet's USDC account on Solana and reads each transaction's balance changes ([`payment-detect.ts`](src/core/payment-detect.ts)).
- **Auto-invest links:** Solana Pay **transaction requests** (`GET`/`POST /pay`). The server composes one v0 transaction: the USDC transfer to the freelancer (carrying a Solana Pay reference key), Jupiter `swap-instructions` with the freelancer's Token-2022 account as destination, and a Memo. The client is the only signer. ([`autopay.ts`](server/src/autopay.ts))
- **Paying with another token:** a Jupiter **ExactOut** swap (the client's token in, exactly the payment out in USDC) goes first in the same transaction. Two swaps must fit in Solana's 1232-byte limit, so Payday merges their compute budgets, drops duplicate account creations, writes one memo instead of two, and tries a smaller route if needed. If no route leaves room for the invest swap too, the token is still converted and the whole payment lands as USDC.
- **Buys from the notification:** Jupiter quotes and swap transactions into xStocks on mainnet, signed by the user's wallet.
- **Proof:** every investment carries a Memo with the hash of the checked terms; the watcher matches link payments by their reference key and checks the balances that actually landed.

## Test mode (devnet)

For judges who want to try everything with a test wallet and no money:

**Any Mobile Wallet Adapter wallet works**, including Solana Mobile's [Fake Wallet](https://github.com/solana-mobile/mock-mwa-wallet) (Mock MWA Wallet): Connect wallet opens Android's wallet picker, which lists every installed MWA wallet. Payday asks only for the standard MWA calls (authorize, sign in with a message signature, sign and send transactions), nothing specific to one wallet. Tested on a real Android phone with Phantom and Solflare.

1. The app starts on mainnet (real money). Switch to **Test mode** in Settings → Network: it runs on Solana devnet, every screen shows a "Test mode" label, and Home gets a **Try a test payment** card.
2. **Link payment (zero taps):** Get paid → *Invest on the way in* On → amount `500` → **Simulate the client paying through your link**. The demo client pays through your link; 450 test USDC and the test stock land in your wallet, and the push says *"$50 went into SP500 xStock on the way in"*. To pay the link from a second wallet instead, scan the QR code with Phantom on devnet.
3. **Pay with SOL instead of USDC:** tap **Simulate the client paying in SOL** to see the SOL amount at CoinGecko's live price. To see SOL actually move, share the payment page, pick **SOL**, and pay from a second devnet wallet (free devnet SOL at [faucet.solana.com](https://faucet.solana.com)).
4. **Notification payment (two taps):** with it Off, **Simulate the client paying**: 500 test USDC arrives, the push asks *"Invest 10% ($50) in stocks? Payday checks the price first."*, tap **Invest 10%**, then **Buy**, and approve. The server pays the fee, so you need no devnet SOL.

Either way the price decision uses live CoinGecko and Jupiter mainnet data; only settlement uses test tokens.

## Run it

Needs Node 22 and an Android phone or emulator. The app uses native modules, so it runs as a development build, not in Expo Go.

```bash
# server
cd server
cp .env.example .env        # add your CoinGecko key
npm install
npm run judge:setup         # devnet treasury + test mints -> data/judge-mints.json
                            # (if the faucet refuses, fund the printed address at faucet.solana.com, then re-run)
npm start                   # http://localhost:8787

# app
cd ..
npm install
npx eas-cli build --profile development --platform android   # cloud build of the dev APK
EXPO_PUBLIC_API_URL=http://<your-PC-LAN-IP>:8787 npm run dev   # start Metro, open the app on your phone
```

Checks:

```bash
npm test                     # full suite (see docs/testing.md)
npx tsc --noEmit             # typecheck
cd server && npm run eval    # re-run the evals from saved CoinGecko data
cd server && npm run sweep   # live price check of the top stocks right now
cd server && npm run simulate:link 100   # mainnet simulation of a $100 link payment (moves no money)
cd server && npm run simulate:link -- 100 BONK   # the same, paid with BONK (or SOL, JUP, any mint)
cd server && npm run e2e:paywith -- http://localhost:8787   # devnet: a client wallet pays a link with SOL
cd server && npm run seeker:check -- alice   # live mainnet: .skr name + Genesis Token lookup (read-only)
```

## Project layout

```
src/core/        rules shared by app and server: fair price, market hours, split, payment detection
src/app/         Expo Router screens: home, invest, get-paid, settings
src/features/payday/  Payday app: server client, settings, wallet signing, notifications, screens
src/features/    template features kept: wallet, cluster, settings shell
server/src/      CoinGecko proxy, Jupiter, payment watcher, push, test mode, HTTP routes
eval/            offline evals + saved CoinGecko data
docs/            eval write-up, testing guide, saved live runs, test summary
```

## Limits and honesty

- Tokenized stocks (xStocks) are not offered to US persons. Payday does not change that.
- Payday is not investment advice and promises no returns. The [habit backtest](docs/eval.md#3-the-habit-for-scale-not-a-promise) gained only 0.7% over a flat year.
- CoinGecko prices a stock token across all the venues it trades on, not the share on the US exchange.
- A transaction request cannot ask the payer for an amount, so an auto-invest link carries one. On mainnet the client pays the network fee and, the first time only, about 0.002 SOL of rent for the freelancer's stock account.
- Auto-invest links buy the heaviest stock in the freelancer's basket.
- Paying with another token: the client signs for the quoted amount plus up to 1% slippage; the freelancer always gets exactly the payment. Test mode converts devnet SOL only, at CoinGecko's price, because devnet has no real markets.

## License

Apache-2.0 (from the Solana Mobile template). See [LICENSE](LICENSE).
