import { lazy, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import './styles/base.css'

const LibraryApp = lazy(() => import('./library/LibraryApp'))
const ReaderApp = lazy(() => import('./reader/ReaderApp'))
const AudioPlayerApp = lazy(() => import('./audio/AudioPlayerApp'))
const CardWindow = lazy(() => import('./card/CardWindow'))

const params = new URLSearchParams(window.location.search)
const windowKind = params.get('window') ?? 'library'
const bookId = params.get('bookId') ?? ''

document.documentElement.dataset.window = windowKind

// The Windows accent colour, and the Mica material behind the library / audiobook windows.
{
  const root = document.documentElement
  const setAccent = (accent: string): void => root.style.setProperty('--accent-base', accent)
  void window.folio.getSystemAppearance().then(({ accent, mica }) => {
    setAccent(accent)
    if (mica) root.dataset.mica = ''
  })
  window.folio.onAccentChanged(setAccent)
}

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

// Bundled open-licensed reading fonts (EPUB pages @import the same file).
{
  const link = document.createElement('link')
  link.rel = 'stylesheet'
  link.href = new URL('fonts/folio-fonts.css', document.baseURI).href
  document.head.append(link)
}

// StrictMode is intentionally not used: the reading engines (epub.js / pdf.js)
// own imperative DOM state and dev-only double mounting would diverge from prod.
createRoot(document.getElementById('root')!).render(
  <Suspense fallback={null}>
    {windowKind === 'reader' ? (
      <ReaderApp bookId={bookId} />
    ) : windowKind === 'audio' ? (
      <AudioPlayerApp bookId={bookId} />
    ) : windowKind === 'card' ? (
      <CardWindow />
    ) : (
      <LibraryApp />
    )}
  </Suspense>
)
