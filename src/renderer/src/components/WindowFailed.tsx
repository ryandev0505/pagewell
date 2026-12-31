import { Component, type ReactNode } from 'react'
import { useAppStore } from '../lib/app-store'
import { translate } from '../lib/i18n'

/**
 * What a window shows when drawing it failed: React takes everything away then, and an empty
 * window with nothing to click was all that was left. The library, and the place in a book,
 * are saved as they change: the window comes back as it was.
 */
export class WindowFailed extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true }
  }

  render(): ReactNode {
    if (!this.state.failed) return this.props.children
    const { language } = useAppStore.getState().settings
    return (
      <div className="window-failed drag" role="alert">
        <strong>{translate(language, 'windowFailed')}</strong>
        <span>{translate(language, 'windowFailedBody')}</span>
        <button className="btn accent" autoFocus onClick={() => window.location.reload()}>
          {translate(language, 'windowReload')}
        </button>
      </div>
    )
  }
}
