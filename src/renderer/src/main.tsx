import { createRoot } from 'react-dom/client'
import { WindowFailed } from './components/WindowFailed'
import { moveInRadioGroup } from './components/radio-keys'
import './styles/base.css'

const params = new URLSearchParams(window.location.search)
const windowKind = params.get('window') ?? 'library'
const bookId = params.get('bookId') ?? ''

document.documentElement.dataset.window = windowKind

// Windows dims a title bar while its window is inactive; the title bars here follow.
{
  const root = document.documentElement
  const update = (): void => {
    root.dataset.windowActive = String(document.hasFocus())
  }
  window.addEventListener('focus', update)
  window.addEventListener('blur', update)
  update()
}

// Arrow keys move through radio groups in every window, before the window's own keys.
window.addEventListener('keydown', moveInRadioGroup, true)

// Bundled open-licensed reading fonts (EPUB pages @import the same file).
{
  const link = document.createElement('link')
  link.rel = 'stylesheet'
  link.href = new URL('fonts/folio-fonts.css', document.baseURI).href
  document.head.append(link)
}

// StrictMode is intentionally not used: the reading engines (epub.js / pdf.js)
// own imperative DOM state and dev-only double mounting would diverge from prod.
// Each kind of window loads its own code first and then renders: a lazy component under
// Suspense made React hold the first commit about 200 ms (its fallback throttle), and the
// reader's book only began to load after it.
async function start(): Promise<void> {
  const root = createRoot(document.getElementById('root')!)
  if (windowKind === 'reader') {
    const { default: ReaderApp } = await import('./reader/ReaderApp')
    root.render(<WindowFailed><ReaderApp bookId={bookId} /></WindowFailed>)
  } else if (windowKind === 'audio') {
    const { default: AudioPlayerApp } = await import('./audio/AudioPlayerApp')
    root.render(<WindowFailed><AudioPlayerApp bookId={bookId} /></WindowFailed>)
  } else if (windowKind === 'card') {
    const { default: CardWindow } = await import('./card/CardWindow')
    root.render(<CardWindow />)
  } else {
    const { default: LibraryApp } = await import('./library/LibraryApp')
    root.render(<WindowFailed><LibraryApp /></WindowFailed>)
  }
}
void start()
