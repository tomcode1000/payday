// Get paid: a Solana Pay QR code any Solana wallet can scan.
// v2: with "Invest on the way in" on and an amount set, the code is an
// auto-invest link (a Solana Pay transaction request): the client pays once and
// the saved share goes into the stock as the money arrives, if the price is fair.

import Ionicons from '@expo/vector-icons/Ionicons'
import { useQuery } from '@tanstack/react-query'
import * as Clipboard from 'expo-clipboard'
import { useEffect, useState } from 'react'
import { Share, TextInput, View } from 'react-native'
import QRCode from 'react-native-qrcode-svg'

import { autopayLink } from '@/core/autopay'
import { payeeLabel } from '@/core/seeker'
import { fromBaseUnits } from '@/core/money'
import { formatTokenAmount } from '@/core/pay-with'
import { buildTransferRequest } from '@/core/solana-pay'
import { formatError } from '@/features/wallet/util/format-error'

import { api, ApiError, type LinkPreview } from '../api'
import { API_URL, MAINNET_USDC } from '../config'
import { useSession } from '../session'
import { updateSettings, useSettings } from '../settings'
import { useJudgeConfig, useOwner, usePaydayMode, useSeekerId } from '../use-payday'
import { Dayo, moodForLinkPayment, type DayoMood } from '../ui/dayo'
import { Btn, Card, F, H1, Logo, Screen, Segmented, T, TestModePill, useColors } from '../ui/kit'
import { Welcome } from './welcome'

const AMOUNT = /^\d+(\.\d{1,6})?$/
const usd = (base: string) => `$${fromBaseUnits(BigInt(base), 6)}`

function useDebounced<V>(v: V, ms: number): V {
  const [d, setD] = useState(v)
  useEffect(() => {
    const t = setTimeout(() => setD(v), ms)
    return () => clearTimeout(t)
  }, [v, ms])
  return d
}

function PreviewLine({ p }: { p: LinkPreview }) {
  if (p.decision === 'invest') {
    return (
      <Card tone="green">
        <T weight="semibold">{`If they pay now: ${usd(p.keep)} lands as USDC and ${usd(p.invest)} goes into ${p.check?.stock.name ?? 'the stock'}.`}</T>
        <T muted size={13}>
          Price checked against CoinGecko just now. It is checked again the moment they pay.
        </T>
      </Card>
    )
  }
  const why = p.decision === 'small' ? 'The share to invest is too small.' : (p.reasons[0] ?? 'The price is not fair right now.')
  return (
    <Card tone="amber">
      <T weight="semibold">{`If they pay now: all ${usd(p.total)} lands as USDC.`}</T>
      <T muted size={13}>{`${why} You'll get the usual invest prompt instead.`}</T>
    </Card>
  )
}

export function GetPaid() {
  const c = useColors()
  const owner = useOwner()
  const { mode, apiCluster } = usePaydayMode()
  const s = useSettings()
  const judge = useJudgeConfig()
  const seeker = useSeekerId()
  const [amount, setAmount] = useState('')
  const [copied, setCopied] = useState(false)
  const [paying, setPaying] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const [reaction, setReaction] = useState<DayoMood | null>(null)
  const [what, setWhat] = useState('')
  const [sharing, setSharing] = useState(false)
  const [copying, setCopying] = useState(false)
  const [copyNote, setCopyNote] = useState<string | null>(null)
  const session = useSession(owner)

  const amt = amount.trim()
  const amountOk = AMOUNT.test(amt) && Number(amt) > 0
  // Wallets only call https endpoints, so the link needs the hosted server.
  const linkReady = s.autoInvest && amountOk && API_URL.startsWith('https://')
  const debounced = useDebounced(amt, 500)
  const preview = useQuery({
    queryKey: ['pay-preview', owner, apiCluster, debounced, s.percentBps, s.stockId],
    queryFn: () => api.payPreview(owner!, apiCluster, debounced),
    enabled: Boolean(owner && linkReady && debounced === amt),
    staleTime: 30_000,
  })

  if (!owner) return <Welcome />

  const mint = mode === 'live' ? MAINNET_USDC : judge.data?.testUsdcMint
  let url: string | null = null
  let error: string | null = null
  try {
    if (linkReady) url = autopayLink({ server: API_URL, owner, cluster: apiCluster, amount: amt })
    else if (mint) url = buildTransferRequest({ recipient: owner, amount: amt || undefined, splToken: mint, label: 'Payday' })
  } catch (e) {
    error = formatError(e)
  }

  /** A web page the client opens from any chat or email: amount, QR and an "Open in wallet" button. */
  async function sharePage() {
    setSharing(true)
    setNote(null)
    try {
      const page = { url: await paymentPageUrl() }
      const from = seeker.data?.name ? ` from ${seeker.data.name}` : ''
      await Share.share({ message: `Payment request${from}: $${amt}${what.trim() ? ` for ${what.trim()}` : ''}. Pay here: ${page.url}` })
    } catch (e) {
      setNote(formatError(e))
    } finally {
      setSharing(false)
    }
  }

  /**
   * What "Copy" puts on the clipboard: something a person can tap in a chat or email. With invest on the
   * way in, that is the https payment page (the solana: link inside the QR code is only for wallet
   * scanners). Without it, it is the wallet address.
   */
  /**
   * The payment page is made by the server for the signed-in wallet. With no session on this phone for the
   * connected wallet (new install, another account, expired), sign in first (a free message, not a
   * transaction), then make the page.
   */
  async function paymentPageUrl() {
    const make = async () => (await api.createInvoice(owner!, apiCluster, amt, what.trim())).url
    try {
      return await make()
    } catch (e) {
      if (!(e instanceof ApiError) || (e.status !== 401 && e.status !== 403)) throw e
      if (!(await session.signIn())) throw new Error('Sign in with your wallet to make the payment link.')
      return await make()
    }
  }

  async function copyLink() {
    setCopyNote(null)
    setCopying(true)
    try {
      const text = linkReady ? await paymentPageUrl() : owner!
      await Clipboard.setStringAsync(text)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch (e) {
      setCopyNote(formatError(e))
    } finally {
      setCopying(false)
    }
  }

  async function simulate(pay?: 'SOL') {
    setPaying(true)
    setNote(null)
    setReaction(null)
    try {
      if (s.autoInvest) {
        const r = await api.judgeLinkPay(owner!, amt || '500', pay)
        // The demo client is Payday's test wallet, so its SOL stays put; a real client's wallet sends it.
        const via = r.paidWith
          ? ` Priced at ${formatTokenAmount(BigInt(r.paidWith.amount), r.paidWith.decimals)} ${r.paidWith.symbol} at CoinGecko's live price. To see SOL move, pay your payment page from a second devnet wallet.`
          : ''
        setNote(
          r.decision === 'invest'
            ? `Paid through your link: ${usd(r.keep)} landed as USDC and ${usd(r.invest)} went into ${r.check?.stock.name ?? 'the stock'}.${via} Your notification arrives in a few seconds.`
            : `Paid through your link. The price wasn't fair, so all ${usd(r.total)} landed as USDC.${via} Watch for the invest prompt.`,
        )
        setReaction(moodForLinkPayment(r.decision))
      } else {
        await api.judgePay(owner!, amt || '500')
        setNote('Payment sent. Your notification arrives in a few seconds.')
        setReaction('paid')
      }
    } catch (e) {
      setNote(formatError(e))
    } finally {
      setPaying(false)
    }
  }

  return (
    <Screen right={mode === 'judge' ? <TestModePill /> : undefined}>
      <H1 align="center">Get paid</H1>
      <T align="center" muted>
        {linkReady
          ? `Your client pays once. ${s.percentBps / 100}% is invested as the money arrives, if the price is fair.`
          : 'Clients scan this with any Solana wallet to pay you in USDC.'}
      </T>

      <View style={{ alignItems: 'center', alignSelf: 'center', backgroundColor: '#FFFFFF', borderColor: c.border, borderRadius: 24, borderWidth: 1, padding: 18 }}>
        {url ? (
          <View>
            <QRCode color="#0F1A14" ecl="H" size={220} value={url} />
            <View style={{ alignItems: 'center', bottom: 0, justifyContent: 'center', left: 0, position: 'absolute', right: 0, top: 0 }}>
              <View style={{ backgroundColor: '#FFFFFF', borderRadius: 12, padding: 6 }}>
                <Logo size={36} />
              </View>
            </View>
          </View>
        ) : (
          <View style={{ alignItems: 'center', height: 220, justifyContent: 'center', width: 220 }}>
            <T muted>{error ?? 'Loading…'}</T>
          </View>
        )}
      </View>
      <T align="center" muted size={13}>
        {`${payeeLabel(owner, seeker.data)} · ${linkReady ? `${amt} USDC · invests on the way in` : 'USDC on Solana'}`}
      </T>

      <Btn
        busy={copying}
        disabled={!url}
        icon={copied ? 'checkmark' : 'copy-outline'}
        kind="soft"
        label={copied ? 'Copied' : linkReady ? 'Copy payment link' : 'Copy wallet address'}
        onPress={() => void copyLink()}
      />
      {copyNote ? (
        <T align="center" size={13}>
          {copyNote}
        </T>
      ) : null}

      <View style={{ gap: 8 }}>
        <T weight="semibold">{s.autoInvest ? 'Amount' : 'Amount (optional)'}</T>
        <View style={{ alignItems: 'center', backgroundColor: c.card, borderColor: c.border, borderRadius: 16, borderWidth: 1, flexDirection: 'row', gap: 10, paddingHorizontal: 14 }}>
          <Ionicons color={c.greenText} name="logo-usd" size={18} />
          <TextInput
            accessibilityLabel="Amount in USDC"
            keyboardType="decimal-pad"
            onChangeText={(v) => setAmount(v.replace(',', '.'))}
            placeholder={s.autoInvest ? 'e.g. 500' : 'Client types it, e.g. 50'}
            placeholderTextColor={c.faint}
            style={{ color: c.ink, flex: 1, fontFamily: F.medium, fontSize: 16, minHeight: 50 }}
            value={amount}
          />
        </View>
        {s.autoInvest && !amountOk ? (
          <T muted size={13}>
            Enter the amount to make an invest-on-the-way-in link. Without one, the client gets a plain USDC link.
          </T>
        ) : null}
      </View>

      <View style={{ gap: 8 }}>
        <T weight="semibold">Invest on the way in</T>
        <Segmented
          onChange={(k) => updateSettings({ autoInvest: k === 'on' })}
          options={[
            { key: 'on', label: 'On' },
            { key: 'off', label: 'Off' },
          ]}
          value={s.autoInvest ? 'on' : 'off'}
        />
      </View>

      {linkReady ? (
        <View style={{ gap: 8 }}>
          <T weight="semibold">What it&apos;s for (optional)</T>
          <TextInput
            accessibilityLabel="What the payment is for"
            maxLength={80}
            onChangeText={setWhat}
            placeholder="e.g. Logo design"
            placeholderTextColor={c.faint}
            style={{ backgroundColor: c.card, borderColor: c.border, borderRadius: 16, borderWidth: 1, color: c.ink, fontFamily: F.medium, fontSize: 16, minHeight: 50, paddingHorizontal: 14 }}
            value={what}
          />
          <Btn busy={sharing} icon="share-outline" label="Share payment page" onPress={() => void sharePage()} />
          <T muted size={13}>
            Sends a web link your client can open anywhere: it shows the amount and opens their wallet.
          </T>
        </View>
      ) : null}

      {linkReady && preview.data ? <PreviewLine p={preview.data} /> : null}
      {linkReady && preview.error ? (
        <T muted size={13}>
          {formatError(preview.error)}
        </T>
      ) : null}

      {mode === 'judge' ? (
        <Btn busy={paying} icon="send" label={s.autoInvest ? 'Simulate the client paying through your link' : 'Simulate the client paying'} onPress={() => void simulate()} />
      ) : null}
      {mode === 'judge' && s.autoInvest ? (
        <Btn busy={paying} icon="swap-horizontal" kind="soft" label="Simulate the client paying in SOL" onPress={() => void simulate('SOL')} />
      ) : null}
      {reaction ? <Dayo mood={reaction} size={120} /> : null}
      {note ? (
        <T align="center" size={13}>
          {note}
        </T>
      ) : null}
    </Screen>
  )
}
