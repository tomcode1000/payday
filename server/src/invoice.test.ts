import { describe, expect, it } from 'vitest'
import { autopayLink } from '../../src/core/autopay'
import { cleanNote, escapeHtml, INVOICE_ID, MAX_NOTE, newInvoiceId, renderInvoicePage, type Invoice } from './invoice'

const OWNER = '9X1mfkNLvYkFXx9J7BJgCMtQXBtdnrx56AwzE7ThQJen'
const inv = (over: Partial<Invoice> = {}): Invoice => ({ id: 'AbCdEfGh12', owner: OWNER, cluster: 'mainnet', amount: '500', note: 'Logo design', createdAtMs: 1, ...over })
const link = autopayLink({ server: 'https://payday.example.io', owner: OWNER, cluster: 'mainnet', amount: '500', invoice: 'AbCdEfGh12' })

describe('invoice ids', () => {
  it('are random, base58 and the right length', () => {
    const ids = new Set(Array.from({ length: 200 }, newInvoiceId))
    expect(ids.size).toBe(200)
    for (const id of ids) expect(INVOICE_ID.test(id)).toBe(true)
  })
})

describe('cleanNote', () => {
  it('trims, collapses spaces and caps the length', () => {
    expect(cleanNote('  Logo \n\t design  ')).toBe('Logo design')
    expect(cleanNote('x'.repeat(500))).toHaveLength(MAX_NOTE)
  })
  it('ignores anything that is not text', () => {
    expect(cleanNote(42)).toBe('')
    expect(cleanNote(null)).toBe('')
  })
})

describe('escapeHtml', () => {
  it('escapes every HTML-significant character', () => expect(escapeHtml(`<a href="x">'&'</a>`)).toBe('&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;'))
})

describe('renderInvoicePage', () => {
  it('names the freelancer by their .skr name and shows the verified Seeker badge', async () => {
    const html = await renderInvoicePage({ invoice: inv(), link, investBps: 1000, stockName: 'SP500 xStock', seeker: { name: 'tolu.skr', genesis: true } })
    expect(html).toContain('<b class="skr">tolu.skr</b>')
    expect(html).toContain('9X1m…QJen') // the address is still shown next to the name
    expect(html).toContain('Verified Seeker owner')
    expect(html).toContain('<title>Pay tolu.skr · Payday</title>')
  })

  it('shows no badge without a Genesis Token, and the short address without a name', async () => {
    const html = await renderInvoicePage({ invoice: inv(), link, investBps: 1000, stockName: 'x', seeker: { name: null, genesis: false } })
    expect(html).not.toContain('Verified Seeker owner')
    expect(html).not.toContain('class="skr"')
    expect(html).toContain('USDC to 9X1m…QJen')
  })

  it('escapes the name even though it comes from the chain', async () => {
    const html = await renderInvoicePage({ invoice: inv(), link, investBps: null, stockName: 'x', seeker: { name: '<img src=x>', genesis: false } })
    expect(html).not.toContain('<img src=x>')
  })

  it('shows the amount, the recipient, the note and a wallet button with the link', async () => {
    const html = await renderInvoicePage({ invoice: inv(), link, investBps: 1000, stockName: 'SP500 xStock' })
    expect(html).toContain('<h1>$500.00</h1>')
    expect(html).toContain('USDC to 9X1m…QJen')
    expect(html).toContain('Logo design')
    expect(html).toContain(`href="${escapeHtml(link)}"`)
    expect(html).toContain('<svg')
  })
  it('tells the client plainly that part is invested for the freelancer, and that they pay the same', async () => {
    const html = await renderInvoicePage({ invoice: inv(), link, investBps: 1000, stockName: 'SP500 xStock' })
    expect(html).toContain('10% of this payment is invested for them')
    expect(html).toContain('SP500 xStock')
    expect(html).toContain('You pay the same $500.00 either way.')
    expect(html).toContain('Price data by CoinGecko')
  })
  it('with auto-invest off it is a plain USDC payment', async () => {
    const html = await renderInvoicePage({ invoice: inv(), link, investBps: null, stockName: 'x' })
    expect(html).toContain('Paid in USDC on Solana.')
    expect(html).not.toContain('invested for them')
  })
  it('never renders a note as HTML', async () => {
    const html = await renderInvoicePage({ invoice: inv({ note: '<script>alert(1)</script>' }), link, investBps: null, stockName: 'x' })
    expect(html).not.toContain('<script>alert(1)</script>')
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;')
  })
  it('labels devnet pages as test money', async () => {
    const html = await renderInvoicePage({ invoice: inv({ cluster: 'devnet' }), link, investBps: null, stockName: 'x' })
    expect(html).toContain('Test mode')
  })
  it('a paid page says so and stops polling', async () => {
    const html = await renderInvoicePage({ invoice: inv({ paid: { signature: 's', atMs: 2, invested: true } }), link, investBps: 1000, stockName: 'x' })
    expect(html).toContain('Paid. Thank you.')
    expect(html).not.toContain('setInterval')
  })
  it('an unpaid page polls its status', async () => {
    const html = await renderInvoicePage({ invoice: inv(), link, investBps: null, stockName: 'x' })
    expect(html).toContain("/invoice/status?id=AbCdEfGh12")
  })
  it('is not indexed by search engines', async () => {
    expect(await renderInvoicePage({ invoice: inv(), link, investBps: null, stockName: 'x' })).toContain('name="robots" content="noindex"')
  })
})

describe('renderInvoicePage: pay with', () => {
  const other = { symbol: 'SOL', link: autopayLink({ server: 'https://payday.example.io', owner: OWNER, cluster: 'mainnet', amount: '500', invoice: 'AbCdEfGh12', pay: 'So11111111111111111111111111111111111111112' }) }
  it('one QR code per option; only the first (USDC) is shown at first', async () => {
    const html = await renderInvoicePage({ invoice: inv(), link, payWith: [other], investBps: 1000, stockName: 'x' })
    expect(html.match(/<div class="code/g)).toHaveLength(2)
    expect(html).toContain('<div class="code" data-i="0">')
    expect(html).toContain('<div class="code hidden" data-i="1">')
    expect(html).toContain('class="chip on" data-i="0">USDC<')
  })
  it('no picker when there is only USDC', async () => {
    const html = await renderInvoicePage({ invoice: inv(), link, investBps: 1000, stockName: 'x' })
    expect(html).not.toContain('aria-label="Pay with"')
    expect(html).not.toContain('id="convert"')
  })
  it('token names are escaped', async () => {
    const html = await renderInvoicePage({ invoice: inv(), link, payWith: [{ symbol: '<b>X</b>', link }], investBps: null, stockName: 'x' })
    expect(html).toContain('&lt;b&gt;X&lt;/b&gt;')
  })
})
