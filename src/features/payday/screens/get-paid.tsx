// Get paid: a Solana Pay QR code any Solana wallet can scan.

import Ionicons from '@expo/vector-icons/Ionicons'
import * as Clipboard from 'expo-clipboard'
import { useState } from 'react'
import { TextInput, View } from 'react-native'
import QRCode from 'react-native-qrcode-svg'

import { buildTransferRequest } from '@/core/solana-pay'
import { formatError } from '@/features/wallet/util/format-error'

import { api } from '../api'
import { MAINNET_USDC } from '../config'
import { useJudgeConfig, useOwner, usePaydayMode } from '../use-payday'
import { Btn, F, H1, Logo, Screen, T, TestModePill, useColors } from '../ui/kit'
import { Welcome } from './welcome'

export function GetPaid() {
  const c = useColors()
  const owner = useOwner()
  const { mode } = usePaydayMode()
  const judge = useJudgeConfig()
  const [amount, setAmount] = useState('')
  const [copied, setCopied] = useState(false)
  const [paying, setPaying] = useState(false)
  const [note, setNote] = useState<string | null>(null)

  if (!owner) return <Welcome />

  const mint = mode === 'live' ? MAINNET_USDC : judge.data?.testUsdcMint
  let url: string | null = null
  let error: string | null = null
  try {
    if (mint) url = buildTransferRequest({ recipient: owner, amount: amount.trim() || undefined, splToken: mint, label: 'Payday' })
  } catch (e) {
    error = formatError(e)
  }

  async function simulate() {
    setPaying(true)
    setNote(null)
    try {
      await api.judgePay(owner!, amount.trim() || '500')
      setNote('Payment sent. Your notification arrives in a few seconds.')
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
        Clients scan this with any Solana wallet to pay you in USDC.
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
      <T align="center" muted size={13}>{`${owner.slice(0, 6)}…${owner.slice(-6)} · USDC on Solana`}</T>

      <Btn
        disabled={!url}
        icon={copied ? 'checkmark' : 'copy-outline'}
        kind="soft"
        label={copied ? 'Copied' : 'Copy payment link'}
        onPress={() => {
          if (!url) return
          void Clipboard.setStringAsync(url)
          setCopied(true)
          setTimeout(() => setCopied(false), 1500)
        }}
      />

      <View style={{ gap: 8 }}>
        <T weight="semibold">Amount (optional)</T>
        <View style={{ alignItems: 'center', backgroundColor: c.card, borderColor: c.border, borderRadius: 16, borderWidth: 1, flexDirection: 'row', gap: 10, paddingHorizontal: 14 }}>
          <Ionicons color={c.greenText} name="logo-usd" size={18} />
          <TextInput
            accessibilityLabel="Amount in USDC"
            keyboardType="decimal-pad"
            onChangeText={(v) => setAmount(v.replace(',', '.'))}
            placeholder="Client types it, e.g. 50"
            placeholderTextColor={c.faint}
            style={{ color: c.ink, flex: 1, fontFamily: F.medium, fontSize: 16, minHeight: 50 }}
            value={amount}
          />
        </View>
      </View>

      {mode === 'judge' ? <Btn busy={paying} icon="send" label="Simulate the client paying" onPress={() => void simulate()} /> : null}
      {note ? (
        <T align="center" size={13}>
          {note}
        </T>
      ) : null}
    </Screen>
  )
}
