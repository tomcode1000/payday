// Get paid: a Solana Pay QR code a client scans to send you USDC.

import * as Clipboard from 'expo-clipboard'
import { useMobileWallet } from '@wallet-ui/react-native-kit'
import { Button } from 'heroui-native/button'
import { Card } from 'heroui-native/card'
import { Input } from 'heroui-native/input'
import { useToast } from 'heroui-native/toast'
import { useState } from 'react'
import { Text, View } from 'react-native'
import QRCode from 'react-native-qrcode-svg'

import { buildTransferRequest } from '@/core/solana-pay'
import { ShellUiPage } from '@/features/shell/ui/shell-ui-page'
import { WalletUiConnectButton } from '@/features/wallet/ui/wallet-ui-connect-button'
import { formatError } from '@/features/wallet/util/format-error'

import { api } from './api'
import { MAINNET_USDC } from './config'
import { useJudgeConfig, useOwner, usePaydayMode } from './use-payday'

export function PaydayGetPaid() {
  const owner = useOwner()
  const { connect } = useMobileWallet()
  const { mode } = usePaydayMode()
  const judge = useJudgeConfig()
  const { toast } = useToast()
  const [amount, setAmount] = useState('')
  const [paying, setPaying] = useState(false)

  if (!owner) {
    return (
      <ShellUiPage centered>
        <WalletUiConnectButton connect={connect} size="lg">
          Connect wallet
        </WalletUiConnectButton>
      </ShellUiPage>
    )
  }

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
    try {
      await api.judgePay(owner!, amount.trim() || '500')
      toast.show({ label: 'Test payment sent', description: 'Your Payday notification is on its way.', variant: 'success' })
    } catch (e) {
      toast.show({ label: 'Payment failed', description: formatError(e), variant: 'danger' })
    } finally {
      setPaying(false)
    }
  }

  return (
    <ShellUiPage>
      <Text className="text-muted">Clients scan this with any Solana wallet to pay you in USDC.</Text>
      <View className="gap-2">
        <Text className="font-semibold text-foreground">Amount (optional)</Text>
        <Input keyboardType="decimal-pad" onChangeText={setAmount} placeholder="Client types it" value={amount} />
      </View>
      <Card className="items-center gap-4 p-6">
        {url ? (
          <View className="rounded-xl bg-white p-4">
            <QRCode size={240} value={url} />
          </View>
        ) : (
          <Text className="text-muted">{error ?? 'Loading…'}</Text>
        )}
        <Text className="text-center text-xs text-muted" selectable>
          {owner}
        </Text>
      </Card>
      <Button
        variant="outline"
        isDisabled={!url}
        onPress={() => {
          if (!url) return
          void Clipboard.setStringAsync(url)
          toast.show({ label: 'Payment link copied', variant: 'success' })
        }}
      >
        Copy payment link
      </Button>
      {mode === 'judge' ? (
        <Button isDisabled={paying} variant="secondary" onPress={() => void simulate()}>
          {paying ? 'Sending…' : 'Simulate the client paying'}
        </Button>
      ) : null}
      <Text className="text-center text-xs text-muted">
        {mode === 'judge' ? 'Judge mode: devnet test USDC.' : 'Live: real USDC on Solana mainnet.'}
      </Text>
    </ShellUiPage>
  )
}
