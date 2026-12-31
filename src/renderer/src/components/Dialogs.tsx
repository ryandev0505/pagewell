import { useEffect, useId, useRef, useState } from 'react'
import { create } from 'zustand'
import { useT } from '../lib/app-store'
import { withAppName } from './AppName'
import { useDialogFocus } from './dialog-focus'

interface ConfirmOptions {
  title: string
  body?: string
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

type DialogRequest =
  | ({ kind: 'confirm'; resolve(v: boolean): void } & ConfirmOptions)
  | ({ kind: 'prompt'; resolve(v: string | null): void } & PromptOptions)

interface DialogState {
  /** shown one after the other: one that comes while another is open waits for its answer */
  dialogs: (DialogRequest & { id: number })[]
  toast: { id: number; text: string } | null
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

let toastTimer: ReturnType<typeof setTimeout> | null = null
export function showToast(text: string, ms = 2200): void {
  const id = Date.now()
  useDialogStore.setState({ toast: { id, text } })
  if (toastTimer) clearTimeout(toastTimer)
  toastTimer = setTimeout(() => useDialogStore.setState({ toast: null }), ms)
}

function DialogView({ dialog }: { dialog: DialogRequest }): React.JSX.Element {
  const t = useT()
  const [value, setValue] = useState(dialog.kind === 'prompt' ? (dialog.defaultValue ?? '') : '')
  const inputRef = useRef<HTMLInputElement>(null)
  const okRef = useRef<HTMLButtonElement>(null)
  const cancelRef = useRef<HTMLButtonElement>(null)
  const formRef = useRef<HTMLFormElement>(null)
  const id = useId()
  useDialogFocus(formRef)

  const finish = (ok: boolean): void => {
    useDialogStore.setState(({ dialogs }) => ({ dialogs: dialogs.slice(1) }))
    if (dialog.kind === 'confirm') dialog.resolve(ok)
    // (a password is as typed: spaces at its ends are part of it)
    else dialog.resolve(ok ? (dialog.inputType === 'password' ? value : value.trim()) || null : null)
  }

  useEffect(() => {
    if (dialog.kind === 'prompt') {
      inputRef.current?.focus()
      inputRef.current?.select()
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
        aria-describedby={dialog.body ? `${id}-body` : undefined}
        onSubmit={(e) => {
          e.preventDefault()
          finish(true)
        }}
      >
        <div className="dialog-body">
          <h3 id={`${id}-title`}>{withAppName(dialog.title)}</h3>
          {dialog.body && <p id={`${id}-body`}>{withAppName(dialog.body)}</p>}
          {dialog.kind === 'prompt' && (
            <input
              ref={inputRef}
              value={value}
              placeholder={dialog.placeholder}
              type={dialog.inputType ?? 'text'}
              onChange={(e) => setValue(e.target.value)}
            />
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

export function DialogHost(): React.JSX.Element {
  const dialog = useDialogStore((s) => s.dialogs[0])
  const toast = useDialogStore((s) => s.toast)
  return (
    <>
      {dialog && <DialogView key={dialog.id} dialog={dialog} />}
      {toast && (
        <div key={toast.id} className="toast" role="status">
          <span>{withAppName(toast.text)}</span>
        </div>
      )}
    </>
  )
}
