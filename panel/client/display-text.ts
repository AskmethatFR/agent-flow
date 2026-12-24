export const MAX_DISPLAY_LENGTH = 200

const UNSAFE =
  // biome-ignore lint/suspicious/noControlCharactersInRegex: matching control characters in order to strip them is the point
  /[\u0000-\u001f\u007f-\u009f\u061c\u200b\u200e\u200f\u2028-\u202e\u2060-\u2064\u2066-\u2069\u206a-\u206f\ufeff\u{e0000}-\u{e007f}]/gu

// Stripped but not bounded: only for text the operator has asked to read in full.
export const toFullText = (text: string): string => text.replace(UNSAFE, '')

export const toDisplayText = (text: string): string => {
  const codePoints = Array.from(toFullText(text))
  return codePoints.length > MAX_DISPLAY_LENGTH
    ? `${codePoints.slice(0, MAX_DISPLAY_LENGTH - 1).join('')}\u2026`
    : codePoints.join('')
}
