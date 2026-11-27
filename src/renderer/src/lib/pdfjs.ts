// pdf.js "legacy" build: the modern build relies on very recent JS built-ins
// (e.g. Map.prototype.getOrInsertComputed) that Electron's Chromium lacks.
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs'
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'

pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl
// pdf_viewer.mjs reads the core library from this global.
;(globalThis as unknown as { pdfjsLib: typeof pdfjsLib }).pdfjsLib = pdfjsLib

function assetDir(name: string): string {
  return new URL(`./pdfjs/${name}/`, window.location.href).href
}

export function openPdfDocument(data: ArrayBuffer): pdfjsLib.PDFDocumentLoadingTask {
  return pdfjsLib.getDocument({
    data: new Uint8Array(data),
    cMapUrl: assetDir('cmaps'),
    cMapPacked: true,
    standardFontDataUrl: assetDir('standard_fonts'),
    wasmUrl: assetDir('wasm'),
    iccUrl: assetDir('iccs')
  })
}

export { pdfjsLib }
