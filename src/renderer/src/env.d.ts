/// <reference types="vite/client" />
import type { FolioApi } from '@shared/types'

declare global {
  /** package.json version, injected at build time */
  const __APP_VERSION__: string
  interface Window {
    folio: FolioApi
  }
}

export {}
