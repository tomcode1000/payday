// Shareable payment pages. A `solana:` link is not clickable in WhatsApp,
// Telegram or email, so the freelancer shares a normal https link instead:
// https://<server>/i/<id> opens a small page with the amount, the QR code and
// an "Open in wallet" button carrying the Solana Pay transaction request.

import { randomBytes } from 'node:crypto'
import bs58 from 'bs58'
import QRCode from 'qrcode'
import type { SeekerId } from '../../src/core/seeker'
import type { Cluster } from './store'

export interface Invoice {
  id: string
  owner: string
  cluster: Cluster
  /** Decimal USDC, e.g. "500" or "12.5". */
  amount: string
  note: string
  createdAtMs: number
  paid?: { signature: string; atMs: number; invested: boolean; invest?: string; stockName?: string; paidWith?: string }
}

export const INVOICE_ID = /^[1-9A-HJ-NP-Za-km-z]{10,16}$/
export const MAX_NOTE = 80

export function newInvoiceId(): string {
  return bs58.encode(randomBytes(8)).slice(0, 11).padEnd(10, '1')
}

/** Trim a free-text note to something safe and short; never rendered unescaped. */
export function cleanNote(v: unknown): string {
  if (typeof v !== 'string') return ''
  return v.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, MAX_NOTE)
}

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
}

export interface PageInfo {
  invoice: Invoice
  /** The Solana Pay transaction-request link the wallet opens (paying in USDC). */
  link: string
  /** The same payment paid with other tokens (converted to the USDC amount in the same transaction). */
  payWith?: { symbol: string; link: string }[]
  /** Share of each payment invested on the way in (basis points); null when auto-invest is off. */
  investBps: number | null
  stockName: string
  /** The freelancer's .skr name and Seeker Genesis Token, verified on Solana mainnet. */
  seeker?: SeekerId
  /** Content-Security-Policy nonce for the page's one inline script. */
  scriptNonce?: string
}

const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`

export async function renderInvoicePage(p: PageInfo): Promise<string> {
  const inv = p.invoice
  const options = [{ symbol: 'USDC', link: p.link }, ...(p.payWith ?? [])]
  const qrs = await Promise.all(
    options.map((o) => QRCode.toString(o.link, { type: 'svg', errorCorrectionLevel: 'M', margin: 1, color: { dark: '#0F1A14', light: '#FFFFFF' } })),
  )
  const qr = qrs.map((svg, i) => `<div class="code${i ? ' hidden' : ''}" data-i="${i}">${svg}</div>`).join('')
  const chips =
    options.length > 1
      ? `<div class="paywith" role="group" aria-label="Pay with">${options
          .map((o, i) => `<button type="button" class="chip${i ? '' : ' on'}" data-i="${i}">${escapeHtml(o.symbol)}</button>`)
          .join('')}</div>`
      : ''
  const amount = Number(inv.amount).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 6 })
  const note = inv.note ? `<p class="note">${escapeHtml(inv.note)}</p>` : ''
  const test = inv.cluster === 'devnet' ? '<p class="test">Test mode · Solana devnet test tokens, no real money</p>' : ''
  const invest =
    p.investBps != null
      ? `<div class="info"><b>${p.investBps / 100}% of this payment is invested for them</b> in ${escapeHtml(p.stockName)}, only if the price is fair when you pay (checked against CoinGecko). You pay the same $${amount} either way.</div>`
      : `<div class="info">Paid in USDC on Solana.</div>`
  const convertNote =
    options.length > 1
      ? `<div class="info" id="convert" hidden>Your <b id="sym">token</b> is converted to exactly $${amount} in USDC in the same payment, at a rate checked against CoinGecko. Your wallet shows the exact amount before you approve.</div>`
      : ''
  const paid = inv.paid ? ' paid' : ''
  const name = p.seeker?.name ? escapeHtml(p.seeker.name) : null
  const payee = name
    ? `<p class="to">USDC to <b class="skr">${name}</b> <span class="addr">${short(inv.owner)}</span></p>`
    : `<p class="to">USDC to ${short(inv.owner)}</p>`
  const badge = p.seeker?.genesis
    ? `<p class="seeker" title="This wallet holds a Seeker Genesis Token, checked on Solana mainnet just now."><span aria-hidden="true">✓</span> Verified Seeker owner</p>`
    : ''
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="robots" content="noindex" />
<title>Pay ${name ?? '$' + amount} · Payday</title>
<link rel="icon" href="/icon.png" />
<style>
  :root { --green:#0E7A4F; --ink:#0F1A14; --muted:#5b6b63; --mint:#E8F6EE; --line:#DCE8E1; }
  * { box-sizing:border-box; }
  body { margin:0; font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif; color:var(--ink); background:#F6FAF7; }
  main { max-width:420px; margin:0 auto; padding:28px 20px 40px; text-align:center; }
  .brand { display:flex; align-items:center; justify-content:center; gap:8px; font-weight:700; color:var(--green); }
  .brand img { width:28px; height:28px; border-radius:8px; }
  h1 { font-size:44px; margin:22px 0 4px; letter-spacing:-0.02em; }
  .to { color:var(--muted); margin:0; }
  .skr { color:var(--ink); font-size:18px; }
  .addr { font-size:13px; }
  .seeker { display:inline-block; margin:10px 0 0; padding:5px 12px; border-radius:999px; background:var(--mint); color:var(--green); font-weight:700; font-size:13px; }
  .note { margin:10px 0 0; font-size:16px; }
  .qr { background:#fff; border:1px solid var(--line); border-radius:22px; padding:14px; width:240px; margin:22px auto 0; }
  .qr svg { width:100%; height:auto; display:block; }
  .btn { display:block; margin:18px 0 0; padding:16px; border-radius:999px; background:var(--green); color:#fff; font-weight:700; font-size:17px; text-decoration:none; border:0; width:100%; cursor:pointer; }
  .btn.soft { background:var(--mint); color:var(--green); margin-top:10px; }
  .info { margin:20px 0 0; padding:14px 16px; border-radius:16px; background:var(--mint); text-align:left; font-size:14px; line-height:1.45; }
  .status { margin:18px 0 0; font-weight:600; color:var(--muted); }
  .paid .status { color:var(--green); }
  .test { margin:14px 0 0; font-size:13px; color:#8a5a00; }
  .paywith { display:flex; flex-wrap:wrap; gap:8px; justify-content:center; margin:20px 0 0; }
  .chip { border:1px solid var(--line); background:#fff; color:var(--ink); border-radius:999px; padding:8px 14px; font-weight:600; font-size:14px; cursor:pointer; }
  .chip.on { background:var(--green); border-color:var(--green); color:#fff; }
  .hidden { display:none; }
  .hint { margin:12px 0 0; font-size:13px; color:var(--muted); }
  footer { margin-top:28px; font-size:12px; color:var(--muted); }
  footer a { color:var(--muted); }
</style>
</head>
<body>
<main class="${paid.trim()}">
  <div class="brand"><img src="/icon.png" alt="" />Payday</div>
  <h1>$${amount}</h1>
  ${payee}
  ${badge}
  ${note}
  ${chips}
  <div class="qr" aria-label="Payment QR code">${qr}</div>
  <a class="btn" id="open" href="${escapeHtml(p.link)}">Open in wallet</a>
  <button class="btn soft" id="copy" type="button">Copy payment link</button>
  <p class="hint">On a computer? Scan the code with Phantom or Solflare on your phone.</p>
  ${convertNote}
  ${invest}
  <p class="status" id="status">${inv.paid ? 'Paid. Thank you.' : 'Waiting for payment…'}</p>
  ${test}
  <footer>Payday · <a href="https://www.coingecko.com/en/api" rel="noopener">Price data by CoinGecko</a></footer>
</main>
<script${p.scriptNonce ? ` nonce="${escapeHtml(p.scriptNonce)}"` : ''}>
  var links = ${JSON.stringify(options.map((o) => o.link)).replace(/</g, '\\u003c')};
  var syms = ${JSON.stringify(options.map((o) => o.symbol)).replace(/</g, '\\u003c')};
  var link = links[0];
  Array.prototype.forEach.call(document.querySelectorAll('.chip'), function (b) {
    b.onclick = function () {
      var i = Number(b.getAttribute('data-i'));
      link = links[i];
      Array.prototype.forEach.call(document.querySelectorAll('.chip'), function (c) { c.className = 'chip' + (c === b ? ' on' : ''); });
      Array.prototype.forEach.call(document.querySelectorAll('.code'), function (c) { c.className = 'code' + (Number(c.getAttribute('data-i')) === i ? '' : ' hidden'); });
      document.getElementById('open').setAttribute('href', link);
      var cv = document.getElementById('convert');
      if (cv) { cv.hidden = i === 0; document.getElementById('sym').textContent = syms[i]; }
    };
  });
  document.getElementById('copy').onclick = function () {
    navigator.clipboard && navigator.clipboard.writeText(link).then(function () { document.getElementById('copy').textContent = 'Copied'; });
  };
  ${
    inv.paid
      ? ''
      : `var t = setInterval(function () {
    fetch('/invoice/status?id=${inv.id}').then(function (r) { return r.json(); }).then(function (s) {
      if (!s.paid) return;
      clearInterval(t);
      document.querySelector('main').className = 'paid';
      document.getElementById('status').textContent = s.paidWith ? 'Paid with ' + s.paidWith + '. Thank you.' : 'Paid. Thank you.';
    }).catch(function () {});
  }, 4000);`
  }
</script>
</body>
</html>`
}
