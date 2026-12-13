const STEPS: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }

/**
 * The arrow keys move through a group of radio buttons (role="radio" in a role="radiogroup")
 * and choose as they go, as Windows radio buttons and segmented controls do; Home and End
 * go to the first and the last. Installed once per window, before the window's own keys.
 */
export function moveInRadioGroup(e: KeyboardEvent): void {
  const el = e.target
  if (!(el instanceof HTMLElement) || el.getAttribute('role') !== 'radio' || e.ctrlKey || e.altKey || e.metaKey) return
  const group = el.closest('[role="radiogroup"]')
  if (!group) return
  const radios = [...group.querySelectorAll<HTMLElement>('[role="radio"]')].filter(
    (r) => r.closest('[role="radiogroup"]') === group && !r.hasAttribute('disabled')
  )
  const here = radios.indexOf(el)
  let next: number
  if (e.key === 'Home') next = 0
  else if (e.key === 'End') next = radios.length - 1
  else if (STEPS[e.key]) next = (here + STEPS[e.key] + radios.length) % radios.length
  else return
  e.preventDefault()
  const target = radios[next]
  if (!target || target === el) return
  target.focus()
  target.click()
}
