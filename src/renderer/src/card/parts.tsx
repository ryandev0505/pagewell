import type { ReactNode } from 'react'
import { CARD_SIZES, CardSize } from '@shared/quote-card'

/** Vermilion, the red of seals and of comments in a book's margin, on a light or a dark page. */
export const VERMILION = { light: '#b13a2c', dark: '#c9553f' }

const SEAL_FONT = "'Folio Noto Serif TC', 'PMingLiU', serif"

/**
 * The 頁頁 seal: a collector's seal (藏書印) stamped on the page, a tall seal with the
 * two characters one above the other, cut out of the red (白文). The ink is worn in
 * places and the edge roughened, as a stamp leaves them.
 */
export function Seal({ height, color, paper, tilt = -2 }: { height: number; color: string; paper: string; tilt?: number }): React.JSX.Element {
  return (
    <svg
      className="card-seal"
      width={Math.round(height * 0.56)}
      height={height}
      viewBox="0 0 56 100"
      style={{ transform: `rotate(${tilt}deg)` }}
      role="img"
      aria-label="頁頁"
    >
      <defs>
        <filter id="seal-ink" x="-5%" y="-5%" width="110%" height="110%">
          <feTurbulence type="fractalNoise" baseFrequency="0.75" numOctaves="3" seed="11" result="noise" />
          {/* specks where the ink didn't take */}
          <feColorMatrix in="noise" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  -5 0 0 0 3.9" result="mask" />
          <feComposite in="SourceGraphic" in2="mask" operator="in" result="worn" />
          <feDisplacementMap in="worn" in2="noise" scale="1.8" />
        </filter>
      </defs>
      <g filter="url(#seal-ink)">
        <rect x="2" y="2" width="52" height="96" rx="2.5" fill={color} />
        <text x="28" y="44" textAnchor="middle" fontSize="41" fontWeight="900" fill={paper} fontFamily={SEAL_FONT}>
          頁
        </text>
        <text x="28" y="88" textAnchor="middle" fontSize="41" fontWeight="900" fill={paper} fontFamily={SEAL_FONT}>
          頁
        </text>
      </g>
    </svg>
  )
}

/** A card scaled down as a preview in a dialog, as large as the window has room for (card.css). */
export function CardPreview({ size, children }: { size: CardSize; children: ReactNode }): React.JSX.Element {
  const { width, height } = CARD_SIZES[size]
  return (
    <div className="card-preview" style={{ '--card-w': width, '--card-h': height } as React.CSSProperties}>
      <div>{children}</div>
    </div>
  )
}

/** The frame of an old book's page (文武邊): a heavier outer line and a fine inner one. */
export function PageFrame({ children }: { children: ReactNode }): React.JSX.Element {
  return (
    <div className="card-frame">
      <div className="card-frame-inner">{children}</div>
    </div>
  )
}

/** An ellipse as a path: from its left end, round and back. */
const ellipse = (cx: number, cy: number, rx: number, ry: number): string =>
  `M${cx - rx} ${cy}a${rx} ${ry} 0 1 0 ${2 * rx} 0a${rx} ${ry} 0 1 0 ${-2 * rx} 0Z`

/**
 * A circle drawn round a date with the vermilion brush (圈點): closed, heavier on one
 * side as a brush leaves it, a little askew. Lighter for a short read.
 */
export function BrushCircle({ light, tilt }: { light: boolean; tilt: number }): React.JSX.Element {
  return (
    <svg className="brush-circle" viewBox="0 0 40 40" aria-hidden="true">
      <path
        d={ellipse(20, 20, 17, 15.6) + ellipse(20.9, 19.4, 14.6, 13.3)}
        fillRule="evenodd"
        fill="var(--vermilion)"
        opacity={light ? 0.5 : 0.95}
        transform={`rotate(${tilt} 20 20)`}
      />
    </svg>
  )
}

export interface LedgerRow {
  key: string
  /** a label or a number, small and grey, at the start of the line */
  head?: string
  /** what the line is about, straight after the head */
  main?: ReactNode
  /** the value, at the end of the line, after a row of dots */
  tail?: ReactNode
  /** a long main text, set smaller */
  long?: boolean
}

/**
 * Lines that run from a label to a value with a row of dots between, as in a contents
 * page: in vertical lines ruled apart, from the right (a Chinese colophon or contents
 * page), or in horizontal lines.
 */
export function Ledger({ rows, vertical, className }: { rows: LedgerRow[]; vertical: boolean; className: string }): React.JSX.Element {
  return (
    <ol className={`ledger ${vertical ? 'vertical' : 'horizontal'} ${className}`}>
      {rows.map((row) => (
        <li key={row.key}>
          {row.head !== undefined && <span className="ledger-head">{row.head}</span>}
          {row.main !== undefined && <span className={`ledger-main${row.long ? ' long' : ''}`}>{row.main}</span>}
          {row.tail !== undefined && (
            <>
              <span className="ledger-dots" aria-hidden="true" />
              <span className={`ledger-tail${row.long && row.main === undefined ? ' long' : ''}`}>{row.tail}</span>
            </>
          )}
        </li>
      ))}
    </ol>
  )
}
