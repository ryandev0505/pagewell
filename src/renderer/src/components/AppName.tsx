import { APP_NAME } from '@shared/types'

const NAMES = new RegExp(`(${[...new Set(Object.values(APP_NAME))].join('|')})`)

/**
 * Text with the app's name kept on one line. A Chinese line may break between any two
 * characters, so a sentence could end a line with 頁 and start the next with 頁. A span that
 * doesn't wrap keeps the name whole, and adds nothing to what is copied or read aloud (as a
 * word joiner between the two characters would).
 */
export function withAppName(text: string): React.ReactNode {
  const parts = text.split(NAMES)
  if (parts.length === 1) return text
  // split() with a group puts each name at an odd index
  return parts.map((part, i) =>
    i % 2 ? (
      <span key={i} className="app-name">
        {part}
      </span>
    ) : (
      part
    )
  )
}
