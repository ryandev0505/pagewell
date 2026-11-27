import { useT } from '../lib/app-store'

/** A Windows toggle switch: "On" / "Off" followed by the switch. */
export function ToggleSwitch({ on, label, onChange }: { on: boolean; label: string; onChange(v: boolean): void }): React.JSX.Element {
  const t = useT()
  return (
    <span className="toggle-wrap">
      <span className="toggle-state">{on ? t('on') : t('off')}</span>
      <button className={`toggle${on ? ' on' : ''}`} role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)} />
    </span>
  )
}
