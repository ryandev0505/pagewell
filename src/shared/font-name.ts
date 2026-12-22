// The names of installed fonts: read from files and from a library that another PC may have
// written, and shown in the reading settings.

/** Before an installed font's name in the font key the settings keep; the keys of our own fonts have no colon. */
export const INSTALLED_PREFIX = 'local:'

/** The longest name kept, in characters: Windows' own fonts have 40 at most. */
const LONGEST = 100

/**
 * Characters that can't be seen, and so could make two names look the same, or that turn the
 * text around them: control and format characters, line separators, fillers, half a pair.
 */
const UNSEEN = /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}]/gu

/** A font's name as it is kept and shown: what can be seen of it, up to a length. */
export function fontName(text: string): string {
  return [...text.replace(UNSEEN, '').trim()].slice(0, LONGEST).join('').trim()
}

/** A font key as the settings may keep it, from one stored: an installed font's name is cleaned, and what is no key is dropped. */
export function storedFontKey(key: unknown): string | undefined {
  if (typeof key !== 'string') return undefined
  const prefix = key.startsWith(INSTALLED_PREFIX) ? INSTALLED_PREFIX : ''
  const name = fontName(key.slice(prefix.length))
  return name ? prefix + name : undefined
}
