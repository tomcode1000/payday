# Payday: the plan

One promise: **every payment a freelancer receives invests a slice in US stocks, at a fair price.**
It is delivered in two stages, built in this order.

## Stage 1: invest from the notification (built first)

Covers any payment, whoever sends it and however.

1. USDC lands in the freelancer's wallet.
2. Payday's server sees it and sends a push: "You got paid $500. Invest 10% in the S&P 500?"
3. The freelancer taps Invest. Payday runs the fair-price check (Jupiter quote against CoinGecko).
4. They tap Buy and approve in their wallet.

Two taps from the notification, plus the wallet approval. The Skipped ledger shows what skipped
investments would be worth today, priced by CoinGecko.

## Stage 2: invest on the way in (built second)

Covers payments made through the freelancer's own Payday link. This is zero taps.

1. The freelancer turns on "Invest on the way in" and shares their Payday link or QR code with the amount.
2. The client opens it in any Solana Pay wallet (Phantom, Solflare). The wallet asks Payday's server for
   the transaction (a Solana Pay *transaction request*).
3. At that second, the server runs the same fair-price check on the share to invest:
   - **fair:** one transaction sends 90% to the freelancer as USDC and swaps 10% through Jupiter into the
     stock token, delivered straight to the freelancer's wallet;
   - **not fair** (premium, thin pool, stale data, check unavailable): the whole payment lands as USDC and
     Stage 1's notification follows.
4. The client signs one payment. The freelancer signs nothing, and Payday never holds funds.
5. The freelancer gets: "You got paid $500. $50 went into the S&P 500 on the way in, at a fair price."

The price check moves from "advice before you buy" to the gate on every payment, which is what makes
it safe to invest someone's income automatically.

### Stage 2.1: the client pays with any token

A client without USDC pays the same link with SOL, BONK, JUP or any Solana token CoinGecko prices.
The same transaction first swaps it into exactly the payment (Jupiter ExactOut), then splits it as above.
Payday checks that swap rate against CoinGecko's price for the client's token first, and refuses a rate
more than 2% worse, so CoinGecko protects both sides: the client's conversion and the freelancer's
investment. One memo (`payday:paywith:v1:<hash>`) binds both checked terms. If both swaps cannot fit in
one Solana transaction, the token is still converted and the whole payment lands as USDC.

## How the two stages fit together

| Payment arrives | What happens |
| --- | --- |
| Through the Payday link, price fair | Invested on the way in. Nothing to tap. |
| Through the Payday link, price not fair | Lands as USDC; Stage 1 notification. |
| Through the Payday link, paid in another token | Converted to exactly the payment in the same transaction, then as above. |
| Any other way (exchange, plain address) | Stage 1 notification. |

Both stages write to the same ledger and the same on-chain memo format (`payday:v1:<terms hash>` for
notification buys, `payday:auto:v1:<terms hash>` for link payments), so every investment can be traced.

## Proof

- Mainnet: a link payment simulated on Solana mainnet, with no money moved
  ([docs/runs/2026-12-08-autopay-mainnet-simulation.json](runs/2026-12-08-autopay-mainnet-simulation.json)).
  A brand-new freelancer address received $90 USDC and 0.0137 SPYx from one $100 client payment, above
  Jupiter's quoted minimum.
- Devnet: a real link payment in judge mode
  ([docs/runs/2026-12-08-autopay-devnet-link-payment.json](runs/2026-12-08-autopay-devnet-link-payment.json)),
  with the memo and balances read back from the chain.
- Tests: split maths, link format, both transaction builders, the routes, and the watcher's checks
  (a link payment counts as invested only if the kept USDC and at least the quoted stock actually landed).

## Limits

- A Solana Pay transaction request cannot ask the payer for an amount, so a Stage 2 link carries one.
- On mainnet the client pays the network fee and, the first time only, about 0.002 SOL of account rent
  for the freelancer's stock account.
- Stage 2 buys the heaviest stock in the freelancer's basket.
