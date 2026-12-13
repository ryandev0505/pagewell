/**
 * A row of filter chips, one of which is chosen: a radio group, so Tab reaches the chosen
 * chip and the arrow keys choose another (components/radio-keys.ts).
 */
export function ChipGroup<K extends string>({
  label,
  value,
  options,
  onChange
}: {
  label: string
  value: K
  options: { key: K; label: string }[]
  onChange(key: K): void
}): React.JSX.Element {
  return (
    <div className="chip-group" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.key}
          className={`chip${value === o.key ? ' selected' : ''}`}
          role="radio"
          aria-checked={value === o.key}
          tabIndex={value === o.key ? 0 : -1}
          data-key={o.key}
          onClick={() => onChange(o.key)}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}
