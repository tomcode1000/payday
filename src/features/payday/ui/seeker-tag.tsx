// The freelancer's identity on Seeker: their .skr name (what clients see as "Pay tolu.skr") and a
// "Seeker owner" mark when the wallet holds a Seeker Genesis Token. Both come from Solana mainnet.

import Ionicons from '@expo/vector-icons/Ionicons'
import { View } from 'react-native'

import { payeeLabel, type SeekerId } from '@/core/seeker'

import { T, useColors } from './kit'

export function SeekerTag({ id, owner }: { id?: SeekerId; owner: string }) {
  const c = useColors()
  if (!id?.name && !id?.genesis) return null
  return (
    <View style={{ alignItems: 'center', flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
      <View style={{ alignItems: 'center', backgroundColor: c.card, borderColor: c.border, borderRadius: 999, borderWidth: 1, flexDirection: 'row', gap: 6, paddingHorizontal: 12, paddingVertical: 6 }}>
        <Ionicons color={c.greenText} name="person-circle" size={16} />
        <T size={14} weight="bold">
          {payeeLabel(owner, id)}
        </T>
      </View>
      {id.genesis ? (
        <View
          accessibilityLabel="Verified Seeker owner: this wallet holds a Seeker Genesis Token"
          style={{ alignItems: 'center', backgroundColor: c.mintSoft, borderRadius: 999, flexDirection: 'row', gap: 5, paddingHorizontal: 10, paddingVertical: 6 }}
        >
          <Ionicons color={c.greenText} name="shield-checkmark" size={14} />
          <T color={c.greenText} size={13} weight="bold">
            Seeker owner
          </T>
        </View>
      ) : null}
    </View>
  )
}
