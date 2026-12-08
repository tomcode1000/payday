# Payday evals

Payday checks every buy before you sign it. This page reports what we measured, including a rule we tested and dropped because the data showed it did not work.

Anyone can re-run every number here:

```bash
cd server && npm install
npx tsx ../eval/run.mts            # offline evals, reads saved CoinGecko data in eval/data/
npx tsx src/scripts/sweep.ts 12 50 # live check of the top 12 stocks (needs network)
```

- Results file: [`docs/assets/eval-results.json`](assets/eval-results.json)
- Raw CoinGecko responses: [`eval/data/`](../eval/data/)
- Analysis code and its tests: [`eval/analysis.ts`](../eval/analysis.ts), [`eval/analysis.test.ts`](../eval/analysis.test.ts)

## 1. Live check: quotes compared with CoinGecko's price at the same moment

On Sunday 6 Dec 2026 (14:03 UTC, US market shut), we priced a $50 buy of each of the **25 largest tokenized stocks on Solana**. We took the real Jupiter quote, compared it with CoinGecko's price at the same moment (CoinGecko API key), and ran it through Payday's rules.

Saved run: [`docs/runs/2026-12-06-live-fair-price-sweep.json`](runs/2026-12-06-live-fair-price-sweep.json)

| Result | Count | Stocks and why |
|---|---|---|
| Buy | 18 of 25 | The quote was within 1% of CoinGecko, mostly within 0.2% (S&P 500, Nasdaq, Apple, Nvidia, Tesla, gold, …). |
| Wait | 3 | **STRCX 12.4% above CoinGecko** ($98.74 vs $87.95: $6.20 lost on $50); AVGOX 1.33%; TSMX 1.31%. |
| Block | 4 | **SNDKX: a broken pool at $842 a token, real price about $100 (8×).** **TQQQX: a broken pool at 2.1× the real price.** SKHYX and MRVLX: over 1% above CoinGecko, and the buy would move the pool by 4.1% and 7.7%. |

So **7 of the 25 biggest stocks** would have overcharged a $50 buyer at that moment, two of them absurdly so. A wallet that just takes the best route signs all seven.

Two rules came out of these runs, each now pinned by a test in [`src/core/fair-price.test.ts`](../src/core/fair-price.test.ts):
- **Broken-pool block:** any quote more than 25% away from a known real price (CoinGecko, even if hours old, or the last close) is blocked.
- **The "market moved" note uses CoinGecko's price against the close, never the quote.** An earlier version measured the quote, so it once called SNDKX's 8× markup "the market moving". The run above uses the fixed version.

## 2. A rule we tested and dropped: "wait for the market to reopen"

The idea: while the US market is shut, the on-chain price can drift above the last real close, so tell people to wait for the reopen.

The test: 90 days of hourly CoinGecko prices for the 10 most-traded tokenized stocks, about 16,000 closed-market hours in all. In every hour where the price sat more than 1.5% above the last close, we compared buying then with buying at the first price after the reopen.

| | |
|---|---|
| Closed-market hours checked | 16,202 |
| Hours more than 1.5% above the last close | 1,780 (11%) |
| Average move in those hours | +3.0% |
| Waiting for the reopen was cheaper | **42.5% of the time** |
| Average result of waiting | **cost 1.9% more** |

**Verdict: the rule does not work, and we removed it.** Moves while the market is shut mostly reflect real news, and the reopen tends to follow them. Payday now explains such a move ("up 2.5% since Friday's close. That is the market moving, not a markup") without holding the buy back.

What does hold up is section 1: a quote that differs from CoinGecko's price at the same moment. Every other market is charging less right then, so the gap is a markup, not news.

## 3. The habit, for scale (not a promise)

This is the Payday habit replayed on CoinGecko's daily prices for the S&P 500 token, 7 Dec 2025 to 6 Dec 2026: put 10% of a $500 payment into it every two weeks.

| | |
|---|---|
| Payments | 27 ($13,500 in total) |
| Invested in the S&P 500 token | $1,350 |
| Value at the end | $1,359.65 (+0.7%) |

It was a flat year for this token, so the gain is small. Past prices say nothing about future ones. Over the same year the naira went from ₦1,450 to ₦1,357 per dollar (CoinGecko USDC/NGN), so dollar savings bought fewer naira at the end. We show this for scale only; Payday does not promise returns.

## Limits

- CoinGecko history gives the token's price across all its venues, not past Jupiter quotes, so section 1 is a live snapshot, not a backtest. To build a longer record, the server can run the sweep on a schedule and save each run to `docs/runs/`.
- Market hours use the NYSE holiday and early-close calendar for 2026–2027 (in [`src/core/market-hours.ts`](../src/core/market-hours.ts)).
- Data by CoinGecko.
