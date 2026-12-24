import { useState } from 'react'
import { Pressable, Text } from 'react-native'
import type { TextStyle } from 'react-native'
import { toDisplayText, toFullText } from './display-text.ts'

type ExpandableTextProps = { prefix: string; text: string; style: TextStyle }

export const ExpandableText = ({ prefix, text, style }: ExpandableTextProps) => {
  const [expanded, setExpanded] = useState(false)
  const full = toFullText(text)
  const collapsed = toDisplayText(text)
  return (
    <>
      <Text style={style}>{`${prefix}${expanded ? full : collapsed}`}</Text>
      {full === collapsed ? null : (
        <Pressable
          onPress={() => setExpanded(!expanded)}
          accessibilityRole="button"
          accessibilityState={{ expanded }}
          style={{ minHeight: 44, justifyContent: 'center' }}
        >
          <Text style={{ color: style.color, fontSize: 13, fontWeight: '600' }}>{expanded ? 'Show less' : 'Show more'}</Text>
        </Pressable>
      )}
    </>
  )
}
