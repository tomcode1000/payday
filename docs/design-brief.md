> **Note (8 Dec 2026):** this brief was written before Stage 2. The current pitch is "Get paid. Already invested.", with "Paid any other way? Invest it in two taps." under it; see [plan.md](plan.md). The widget below was built later (9 Dec), as a 3×2 Android widget.

# Payday: design brief

## The product in one line

When a freelancer gets paid in USDC (a digital dollar) on Solana, Payday sends a notification: *"You got paid $500. Invest 10% in the S&P 500?"* Tapping Invest on the notification buys a slice of a tokenized US stock, after Payday checks that the price is fair.

## Who it's for

Freelancers and remote workers, often in Nigeria, Kenya, the Philippines or Brazil, who are paid by clients in USDC. Their local currency loses value, US stocks are hard to buy where they live, and investing is a decision they never get around to. Payday puts that decision in the one moment they feel rich: payday.

## What makes it different (the design should carry these)

1. **The notification is the product.** The key moment happens in an Android notification with buttons (Invest 10% / Invest 20% / Not now). The app is where you land after that tap.
2. **The fair-price check.** Before every buy, Payday compares the price you would pay with the market price from CoinGecko. You get one of three answers:
   - **Fair price:** buy.
   - **Price is high right now:** you can still buy anyway.
   - **Stopped:** no buy is allowed. Real example from our testing: one stock token was selling at 8× its real price. Payday blocked it.
3. **The Skipped ledger.** Every time you tap "Not now", Payday tracks what that money would be worth if you had invested it, in your own currency. It's honest both ways: "You skipped ₦72,500. It would be ₦81,900 today", or "Good call: it would be ₦68,000 today."
4. **Amounts in your own currency.** Every amount shows in the user's currency (₦ naira, KSh shilling, ₱ peso, R$ real) as well as dollars.

## Tone

Calm, trustworthy, a little warm. Closer to a good bank than to a crypto app. Plain sentence-case words: "You got paid", not "Incoming transfer detected".

**Avoid:**
- crypto clichés (neon, glowing coins, rockets, "to the moon", purple gradients);
- stock photos of people;
- generic card-grid templates;
- anything that suggests stocks only go up.

## Pages and screens

**Total: 2 website pages + 11 app screens, plus states. About 26 frames.**

### Website (desktop 1440 wide + mobile 390 wide for each)

**1. Landing page**
- **Hero:** the payday notification itself, shown on a phone ("You got paid $500…" with its Invest buttons). Headline idea: *"Get paid. Keep some."* Main button: Download for Android.
- **How it works (3 steps):** you get paid → Payday checks the price → you invest from the notification.
- **The fair-price check:** a real "buy / wait / stopped" example, including the 8× overpriced token we blocked.
- **The Skipped ledger:** what "Not now" really cost, shown in naira.
- **Who it's for:** freelancers paid in USDC.
- **Trust:**
  - you keep your own money (your wallet, your keys, Payday never holds funds);
  - open source;
  - every buy can be checked on the Solana blockchain;
  - price data by CoinGecko.
- **FAQ:**
  - Is this financial advice? (No.)
  - Which stocks? (S&P 500, Nasdaq, Apple, Nvidia, Tesla, gold and more, as tokenized "xStocks".)
  - What does it cost?
  - Do I need a special phone? (No, any Android phone.)
  - Who can use it? (xStocks aren't available to US persons.)
- **Footer:** "Price data by CoinGecko", disclaimer, GitHub link.

**2. Download page**
- A big "Download APK" button, plus a QR code to scan from a computer to get it on your phone.
- **Install in 3 steps:** download → allow install from your browser → open Payday.
- **Requirements:** Android phone, plus a Solana wallet app (Phantom or Solflare).
- **"Try it without money" box:** turn on test mode in Settings to try it with test money.
- **Coming soon:** Solana dApp Store badge.
- Version number and release notes, small.

### App (Android, 412 × 917 frame, light and dark)

| # | Screen | What's on it |
|---|---|---|
| 1 | **Welcome / connect** | One-line promise, short explainer, "Connect wallet" button, note "Want to try it first? Turn on test mode in Settings." |
| 2 | **Payday notification** | Android notification, collapsed and expanded with the 3 buttons; also shown on the lock screen. The most important frame. |
| 3 | **Home** | Total money in local currency (cash + stocks), list of stocks held, "Get paid" and "Invest now" buttons, Skipped ledger card, recent payments (each with an Invest button), test-mode label |
| 4 | **Invest: amount + checking** | "You got paid ₦725,000. Investing 10%", amount field, chosen stock, "Checking the price…" state |
| 5 | **Invest: Fair price** | Green verdict card: price you'd pay vs CoinGecko price, difference %, what you get, market open/closed. Button: "Buy $50 of SPYx" |
| 6 | **Invest: Price is high** | Amber verdict with the reason, button "Buy anyway" (secondary) |
| 7 | **Invest: Stopped** | Red verdict, plain reason ("This pool is selling at 8× the real price"), **no buy button** |
| 8 | **Invested (success)** | "Invested." with what was bought and a "Proof on the blockchain" note; button "View on Solana Explorer" |
| 9 | **Get paid** | Big QR code a client scans to pay, optional amount, "Copy payment link", in test mode a "Simulate the client paying" button |
| 10 | **Skipped ledger** | Each skipped investment: date, amount, what it's worth today (up or down), running total; honest gains and losses |
| 11 | **Settings** | Invest % (5 / 10 / 20 / 30), stock picker (logos + names), currency, network (Test mode vs Real money), theme |

**States to include:** loading, empty (no payments yet), error ("Can't reach Payday", with a retry), and wallet-signing hand-off (a brief "Waiting for your wallet…" while the wallet app opens).

**Optional extra:** a home-screen widget (2×2), e.g. "Invested ₦214,000 · Skipped ₦58,000".

## Must appear in the design

- **Test-mode label:** always visible when the app is in Judge (test) mode.
- **CoinGecko credit:** "Price data by CoinGecko" wherever prices show (the verdict card, the stock list).
- **Disclaimer:** "Not financial advice", small, on the Invest and Settings screens.
- **Accessibility:** touch targets at least 48 dp, text contrast at least 4.5:1, and a design that holds up at 1.3× text size.

## Assets needed

- App icon (adaptive Android icon, 512 × 512)
- Notification small icon (white, single colour)
- Splash screen
- Store listing: banner 1200 × 600 and 4–6 phone screenshots
- Website: favicon and social share image (1200 × 630)

## Starting point (open to change)

- Current brand colour: deep green `#0B6E4F` (money, calm). The designer may propose a full palette.
- Fonts: free web fonts only (Google Fonts), and one family is fine.

## Hand-off

- Figma file with components (buttons, verdict card, stock row, payment row) and colour/type styles, so screens can be built exactly.
- Real copy in the frames, not lorem ipsum. Example amounts: $500 payment, $50 invested, ₦725,000.
