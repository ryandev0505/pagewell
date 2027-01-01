import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { create } from 'zustand'
import { useT } from '../lib/app-store'
import { withAppName } from './AppName'
import { focusFirst, onDialogOpen, useDialogFocus } from './dialog-focus'
import { IconX } from './Icons'

interface ConfirmOptions {
  title: string
  body?: string
  /** a second paragraph: what is not done, say */
  note?: string
  okLabel?: string
  danger?: boolean
}

interface PromptOptions {
  title: string
  body?: string
  defaultValue?: string
  okLabel?: string
  placeholder?: string
  inputType?: 'text' | 'date' | 'number' | 'password'
}

interface ChoiceOptions<T extends string> {
  title: string
  body?: string
  okLabel?: string
  choices: { value: T; label: string; detail: string }[]
  /** the one chosen at first */
  chosen: T
}

type DialogRequest =
  | ({ kind: 'confirm'; resolve(v: boolean): void } & ConfirmOptions)
  | ({ kind: 'prompt'; resolve(v: string | null): void } & PromptOptions)
  | ({ kind: 'choice'; resolve(v: string | null): void } & ChoiceOptions<string>)

/** A button in a message, that undoes or changes what it tells of. */
interface ToastAction {
  label: string
  run(): void
}

interface DialogState {
  /** shown one after the other: one that comes while another is open waits for its answer */
  dialogs: (DialogRequest & { id: number })[]
  toast: { id: number; text: string; action?: ToastAction } | null
}

const useDialogStore = create<DialogState>(() => ({ dialogs: [], toast: null }))

let dialogsAsked = 0
function ask(dialog: DialogRequest): void {
  const id = ++dialogsAsked
  useDialogStore.setState(({ dialogs }) => ({ dialogs: [...dialogs, { ...dialog, id }] }))
}

export function confirmDialog(options: ConfirmOptions): Promise<boolean> {
  return new Promise((resolve) => {
    ask({ kind: 'confirm', resolve, ...options })
  })
}

export function promptDialog(options: PromptOptions): Promise<string | null> {
  return new Promise((resolve) => {
    ask({ kind: 'prompt', resolve, ...options })
  })
}

/** One of two or three ways to do something; null when it isn't to be done. */
export function choiceDialog<T extends string>(options: ChoiceOptions<T>): Promise<T | null> {
  return new Promise((resolve) => {
    ask({ kind: 'choice', ...options, resolve: (v) => resolve(v as T | null) })
  })
}

let toastTimer: ReturnType<typeof setTimeout> | null = null
export function showToast(text: string, ms = 2200, action?: ToastAction): void {
  const id = Date.now()
  useDialogStore.setState({ toast: { id, text, action } })
  if (toastTimer) clearTimeout(toastTimer)
  toastTimer = setTimeout(() => useDialogStore.setState({ toast: null }), ms)
}

function DialogView({ dialog }: { dialog: DialogRequest }): React.JSX.Element {
  const t = useT()
  const [value, setValue] = useState(dialog.kind === 'prompt' ? (dialog.defaultValue ?? '') : dialog.kind === 'choice' ? dialog.chosen : '')
  const inputRef = useRef<HTMLInputElement>(null)
  const okRef = useRef<HTMLButtonElement>(null)
  const cancelRef = useRef<HTMLButtonElement>(null)
  const formRef = useRef<HTMLFormElement>(null)
  const id = useId()
  useDialogFocus(formRef)

  const finish = (ok: boolean): void => {
    useDialogStore.setState(({ dialogs }) => ({ dialogs: dialogs.slice(1) }))
    if (dialog.kind === 'confirm') dialog.resolve(ok)
    else if (dialog.kind === 'choice') dialog.resolve(ok ? value : null)
    // (a password is as typed: spaces at its ends are part of it)
    else dialog.resolve(ok ? (dialog.inputType === 'password' ? value : value.trim()) || null : null)
  }

  useEffect(() => {
    if (dialog.kind === 'prompt') {
      inputRef.current?.focus()
      inputRef.current?.select()
    } else if (dialog.kind === 'choice') {
      // (the arrows choose, Enter goes on with it)
      inputRef.current?.focus()
    } else if (dialog.danger) {
      // a removal is chosen, never fallen into: Enter on the dialog as it opens cancels
      cancelRef.current?.focus()
    } else {
      okRef.current?.focus()
    }
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        finish(false)
      }
      // (a key held down since the question before this one answers nothing here)
      if (e.key === 'Enter' && e.repeat) e.preventDefault()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <div className="dialog-backdrop" onMouseDown={(e) => e.target === e.currentTarget && finish(false)}>
      <form
        ref={formRef}
        className="dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={`${id}-title`}
        aria-describedby={dialog.body ? `${id}-body${dialog.kind === 'confirm' && dialog.note ? ` ${id}-note` : ''}` : undefined}
        onSubmit={(e) => {
          e.preventDefault()
          finish(true)
        }}
      >
        <div className="dialog-body">
          <h3 id={`${id}-title`}>{withAppName(dialog.title)}</h3>
          {dialog.body && <p id={`${id}-body`}>{withAppName(dialog.body)}</p>}
          {dialog.kind === 'confirm' && dialog.note && <p id={`${id}-note`}>{withAppName(dialog.note)}</p>}
          {dialog.kind === 'prompt' && (
            <input
              ref={inputRef}
              value={value}
              placeholder={dialog.placeholder}
              type={dialog.inputType ?? 'text'}
              onChange={(e) => setValue(e.target.value)}
            />
          )}
          {dialog.kind === 'choice' && (
            <div className="dialog-choices" role="radiogroup" aria-labelledby={`${id}-title`}>
              {dialog.choices.map((choice, i) => (
                <label key={choice.value}>
                  <input
                    ref={choice.value === dialog.chosen ? inputRef : undefined}
                    type="radio"
                    name={id}
                    checked={value === choice.value}
                    aria-describedby={`${id}-choice-${i}`}
                    onChange={() => setValue(choice.value)}
                  />
                  <span>
                    <span className="dialog-choice-label">{choice.label}</span>
                    <span id={`${id}-choice-${i}`} className="dialog-choice-detail">
                      {choice.detail}
                    </span>
                  </span>
                </label>
              ))}
            </div>
          )}
        </div>
        {/* Windows content dialog: the primary (accent) button first, then Cancel */}
        <div className="dialog-buttons">
          <button ref={okRef} type="submit" className="push-btn primary">
            {dialog.okLabel ?? t('ok')}
          </button>
          <button ref={cancelRef} type="button" className="push-btn" onClick={() => finish(false)}>
            {t('cancel')}
          </button>
        </div>
      </form>
    </div>
  )
}

/**
 * A message with a button: it can be closed, as the reader's notices can, and goes as a dialog
 * opens, whose buttons it could lie over. The focus goes back to what had it as it came.
 */
function ToastActions({ action }: { action: ToastAction }): React.JSX.Element {
  const t = useT()
  const ref = useRef<HTMLDivElement>(null)
  const [from] = useState(() => document.activeElement)
  const close = (): void => useDialogStore.setState({ toast: null })
  useEffect(() => onDialogOpen(close), [])
  // (a layout effect: its clean-up runs while the buttons are still on the page)
  useLayoutEffect(() => {
    const box = ref.current
    return () => {
      if (box?.contains(document.activeElement)) focusFirst(from)
    }
  }, [from])
  return (
    <div ref={ref} className="toast-actions">
      <button
        className="btn"
        onClick={() => {
          close()
          action.run()
        }}
      >
        {action.label}
      </button>
      <button className="btn subtle icon" aria-label={t('close')} title={t('close')} onClick={close}>
        <IconX />
      </button>
    </div>
  )
}

export function DialogHost(): React.JSX.Element {
  const dialog = useDialogStore((s) => s.dialogs[0])
  const toast = useDialogStore((s) => s.toast)
  return (
    <>
      {dialog && <DialogView key={dialog.id} dialog={dialog} />}
      {toast && (
        <div key={toast.id} className={`toast${toast.action ? ' with-action' : ''}`} role="status">
          <span>{withAppName(toast.text)}</span>
          {toast.action && <ToastActions action={toast.action} />}
        </div>
      )}
    </>
  )
}
