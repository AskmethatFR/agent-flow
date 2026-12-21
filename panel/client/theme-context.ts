import { createContext, useContext } from 'react'
import type { PluginWorkspacePanelProps } from '@getpaseo/plugin/client'

export type ThemeColors = PluginWorkspacePanelProps['theme']['colors']

// The mockup's dark palette, so a part rendered without the panel (a direct render) still draws.
const MOCKUP_COLORS: ThemeColors = {
  surface0: '#0d1117',
  surface1: '#1a1d23',
  surface2: '#242833',
  border: '#2a2e36',
  foreground: '#e8e9ec',
  foregroundMuted: '#9aa1ad',
  accent: '#6ea8fe',
  accentForeground: '#0d1117',
  statusSuccess: '#3fb950',
  statusWarning: '#d29922',
  statusDanger: '#f85149',
}

export const ThemeColorsContext = createContext<ThemeColors>(MOCKUP_COLORS)

export const useThemeColors = (): ThemeColors => useContext(ThemeColorsContext)

// The theme has colours only: these are the panel's fixed card and pill shapes.
export const cardStyle = (colors: ThemeColors) => ({
  backgroundColor: colors.surface1,
  borderWidth: 1,
  borderColor: colors.border,
  borderRadius: 12,
  padding: 16,
  gap: 12,
})

export const pillStyle = { alignSelf: 'flex-start', borderRadius: 999, paddingHorizontal: 8, fontSize: 12, fontWeight: '600' } as const

// Decorative shapes say nothing a Text does not already say.
export const decorative = { accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' } as const
