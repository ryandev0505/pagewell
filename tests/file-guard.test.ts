import { describe, expect, it } from 'vitest'
import { allowedFileUrl } from '../src/main/file-guard'

const APP = 'C:\\Program Files\\Pagewell\\resources\\app.asar'
const STORE_APP = 'C:\\Program Files\\WindowsApps\\RyanTang.Pagewell_1.9.0.0_x64__abc\\app\\resources\\app.asar'

describe('file: URLs a window may load', () => {
  it("are the app's own files", () => {
    expect(allowedFileUrl('file:///C:/Program%20Files/Pagewell/resources/app.asar/out/renderer/index.html?view=library', [APP])).toBe(true)
    expect(allowedFileUrl('file:///c:/program files/pagewell/resources/app.asar/out/renderer/pdfjs/cmaps/UniGB-UCS2-H.bcmap', [APP])).toBe(true)
    expect(allowedFileUrl('file:///C:/Program%20Files/WindowsApps/RyanTang.Pagewell_1.9.0.0_x64__abc/app/resources/app.asar/out/renderer/index.html', [STORE_APP])).toBe(true)
    // a Chinese user name in the path
    expect(allowedFileUrl('file:///C:/Users/%E7%8E%8B/app/out/index.html', ['C:\\Users\\王\\app'])).toBe(true)
  })

  it('are not other files on the PC, nor a folder beside the app named like it', () => {
    expect(allowedFileUrl('file:///C:/Windows/win.ini', [APP])).toBe(false)
    expect(allowedFileUrl('file:///C:/Program%20Files/Pagewell/resources/app.asar.evil/x.png', [APP])).toBe(false)
    expect(allowedFileUrl('file:///C:/Program%20Files/Pagewell/resources/app.asar/..%2F..%2F..%2FWindows/win.ini', [APP])).toBe(false)
  })

  it('are never on a network share', () => {
    expect(allowedFileUrl('file://127.0.0.1/c$/Windows/win.ini', [APP])).toBe(false)
    expect(allowedFileUrl('file://evil.example/share/x.png', [APP])).toBe(false)
  })

  it('leave every other kind of URL to the rest of the app', () => {
    expect(allowedFileUrl('folio://book/abc', [APP])).toBe(true)
    expect(allowedFileUrl('blob:file:///0b6c0c0e-0000-4000-8000-000000000000', [APP])).toBe(true)
    expect(allowedFileUrl('not a url', [APP])).toBe(false)
  })
})
