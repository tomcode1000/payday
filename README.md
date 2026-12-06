# Payday

**When USDC lands in your Solana wallet, Payday asks: "You got paid $500. Put 10% into the S&P 500?" Tap Save on the notification, and it checks the price against CoinGecko before you sign.**

A native Android app for Solana Seeker (and any Android phone), built for [Long Tail: a CoinGecko API Hackathon on Solana](https://superteam.fun/earn/hackathon/long-tail), Seeker Mobile Apps track.

[![CI](https://github.com/tomcode1000/payday/actions/workflows/ci.yml/badge.svg)](https://github.com/tomcode1000/payday/actions/workflows/ci.yml)
[![CodeQL](https://github.com/tomcode1000/payday/actions/workflows/codeql.yml/badge.svg)](https://github.com/tomcode1000/payday/actions/workflows/codeql.yml)
[![tests](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fraw.githubusercontent.com%2Ftomcode1000%2Fpayday%2Fmain%2Fdocs%2Fassets%2Ftest-summary.json&query=%24.badge&label=tests&color=brightgreen)](docs/testing.md)
[![CoinGecko API](https://img.shields.io/badge/data-CoinGecko%20API-8DC63F)](#how-the-coingecko-api-is-used)
[![Solana Mobile](https://img.shields.io/badge/Solana%20Mobile-Mobile%20Wallet%20Adapter-9945FF)](#how-solana-mobile-is-used)
[![Jupiter](https://img.shields.io/badge/swaps-Jupiter-19FB9B)](#how-solana-is-used)
[![Expo](https://img.shields.io/badge/app-Expo%20%2F%20React%20Native-000020)](#run-it)

**Demo video:** coming before submission · **APK:** coming as a GitHub release

## For judges

Every claim below links to evidence you can check yourself.

| Claim | Evidence |
|---|---|
| Payday catches overpriced buys that other wallets would sign | Live run on 6 Dec 2026 over the 25 biggest tokenized stocks: **7 would have overcharged a $50 buyer**. STRCX was 12.4% over CoinGecko's price; **SNDKX routed through a pool at $842 a token when the real price was about $100 (8×)**; TQQQX was 2.1×. [Saved run](docs/runs/2026-12-06-live-fair-price-sweep.json) · [write-up](docs/eval.md#1-live-check-quotes-compared-with-coingeckos-price-at-the-same-moment) |
| Every rule is measured, including one we dropped | 90 days of CoinGecko hourly data over 16,202 closed-market hours showed "wait for Monday" **loses 1.9% on average**, so we removed it. [Eval](docs/eval.md#2-a-rule-we-tested-and-dropped-wait-for-the-market-to-reopen) · [raw CoinGecko data](eval/data/) · [results JSON](docs/assets/eval-results.json) |
| Every rule, money path and failure path is tested | [Test guide](docs/testing.md) · [test count](docs/assets/test-summary.json) · [CI runs](https://github.com/tomcode1000/payday/actions) |
| CoinGecko data is at the core, not decoration | [How the CoinGecko API is used](#how-the-coingecko-api-is-used) · [client](server/src/coingecko.ts) |
| The terms you approve are recorded on Solana | Each Judge-mode buy writes `payday:v1:<sha256 of the terms>` in a Memo instruction ([code](server/src/judge.ts)). Explorer links will be added from the first recorded runs. |
| The API key never ships in the APK | Every CoinGecko call goes through [our server](server/src/coingecko.ts); the app only talks to it. [`.env.example`](server/.env.example) has no real keys. |
| Judges can run the full flow without real money | [Judge mode](#judge-mode-devnet): a real devnet flow with test tokens; the server pays the fees. |

### What is live and what is simulated

| Part | Status |
|---|---|
| CoinGecko prices, tokenized-stock list, local currency, history | **Live** (CoinGecko API) |
| Fair-price check against real Jupiter quotes | **Live** (Solana mainnet quotes) |
| Mainnet buys of real tokenized stocks (xStocks) | **Live**: real money, signed in your own wallet |
| Judge mode | **Devnet test tokens.** The price decision uses live mainnet data; only settlement uses test tokens. Labelled in the app. |
| "A client paid you" in Judge mode | **Simulated** by a demo client wallet that sends devnet test USDC |
| App screens: home, save (verdict → wallet signature), Solana Pay QR "get paid", rule settings | Built; on-device testing in progress |
| Push with Save 10% / Save 20% / Not now buttons | Built; Android delivery needs Firebase (FCM) credentials, being set up |
| NFC tap-to-pay, home-screen widget | 🚧 not built yet |

## The problem

Millions of people outside the US are paid in USDC: freelancers, remote workers, creators. Most cannot open a US brokerage account. Tokenized stocks on Solana (xStocks: S&P 500, Nasdaq, Apple, Nvidia, gold and more) fix access: anyone outside the US can hold them in a normal wallet. But nobody makes saving into them a habit, so the money sits in USDC or gets spent.

Buying them is also easy to get wrong. These tokens trade around the clock in pools of very different depth, and the best on-chain route can be far above the real market price. Our live run found 7 of the 25 biggest stocks overcharging at that moment, including a 12.4% markup and an 8× broken pool.

## How it works

1. **Get paid.** Payday watches your wallet's USDC account; it needs only your public address. A payment can also be collected in person, with a QR code or an NFC tap (Solana Pay).
2. **Push.** Seconds later: *"You got paid $500 (₦725,250). Save 10% ($50) into stocks?"* with Save buttons on the notification.
3. **Check.** Payday prices the buy with a real Jupiter quote and compares it with CoinGecko's price at the same moment:
   - within 1% of CoinGecko: **buy**;
   - more than 1% over: **wait** ("you'd pay 12.4% above the market");
   - 25%+ off any real price, CoinGecko data over 10 minutes old, or price impact over 2%: **blocked**;
   - market shut: the move since the last close is **explained, never held against you** ([why](docs/eval.md#2-a-rule-we-tested-and-dropped-wait-for-the-market-to-reopen)).
4. **Sign.** Your wallet (Phantom, Solflare, Seed Vault) signs through Mobile Wallet Adapter. Payday never holds keys or money.
5. **Watch it grow.** A home-screen widget shows your stocks in your own currency.

## How the CoinGecko API is used

All calls go through [`server/src/coingecko.ts`](server/src/coingecko.ts), with caching, a stale copy on rate limits, and retry with back-off.

| Endpoint | Used for |
|---|---|
| `/coins/markets?category=xstocks-ecosystem` | The list of tokenized stocks, with prices, 24h change and volume (83 on Solana as of 6 Dec 2026) |
| `/coins/list?include_platform=true` | Each stock's Solana mint address |
| `/simple/price?include_last_updated_at=true` | The live reference price for every buy check, and how fresh it is |
| `/coins/{id}/market_chart/range` | The price at the last US market close |
| `/coins/{id}/market_chart` | Hourly and daily history for charts and the evals |
| `/simple/price?ids=usd-coin&vs_currencies=<fiat>` | Your balance and payments in local currency (40+ currencies, such as NGN) |
| `/simple/supported_vs_currencies` | The currency picker |

Data by [CoinGecko](https://www.coingecko.com/en/api).

## How Solana Mobile is used

- Built from the official template (`npx solana-mobile@latest create`, `expo-kit-wallet`), a native Expo/React Native app, not a web wrapper.
- Wallet connection and signing through **Mobile Wallet Adapter** ([`@wallet-ui/react-native-kit`](https://wallet-ui.dev/)), working with Seed Vault, Phantom, Solflare and the test wallets.
- **Seeker Genesis Token** check ("Seeker verified" badge) and `.skr` domain display, from the template's Solana Mobile packages.
- Phone-only features: push notifications with Save buttons that open the save screen, and a Solana Pay QR code to get paid. NFC tap-to-pay and a home-screen widget are 🚧 not built yet.

## How Solana is used

- **Payments in:** the server subscribes to the wallet's USDC account on Solana and reads each transaction's balance changes ([`payment-detect.ts`](src/core/payment-detect.ts)).
- **Buys:** Jupiter quotes and swap transactions into xStocks on mainnet, signed by the user's wallet.
- **Proof:** Judge-mode buys carry a Memo with the hash of the agreed terms.

## Judge mode (devnet)

For judges who want to try everything with a test wallet and no money:

1. The app starts in **Judge mode** (Settings → Network → Devnet). The home screen shows a "Judge mode · devnet" label.
2. Tap **Simulate a client payment**: the server's devnet treasury sends you 500 test USDC.
3. The push arrives: *"You got paid $500. Save 10%?"*
4. Tap **Save**: Payday runs the real fair-price check on live mainnet data, then your wallet signs a devnet buy that swaps test USDC for test stock tokens at CoinGecko's live price. The server pays the fee, so you need no devnet SOL.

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
```

## Project layout

```
src/core/        rules shared by app and server: fair price, market hours, split, payment detection
src/app/         Expo Router screens: home, save, get-paid, settings
src/features/payday/  Payday app: server client, settings, wallet signing, notifications, screens
src/features/    template features kept: wallet, cluster, settings shell
server/src/      CoinGecko proxy, Jupiter, payment watcher, push, Judge mode, HTTP routes
eval/            offline evals + saved CoinGecko data
docs/            eval write-up, testing guide, saved live runs, test summary
```

## Limits and honesty

- Tokenized stocks (xStocks) are not offered to US persons. Payday does not change that.
- Payday is not investment advice and promises no returns. The [habit backtest](docs/eval.md#3-the-habit-for-scale-not-a-promise) gained only 0.7% over a flat year.
- CoinGecko prices a stock token across all the venues it trades on, not the share on the US exchange.

## License

Apache-2.0 (from the Solana Mobile template). See [LICENSE](LICENSE).
