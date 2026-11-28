// Captures the real desktop (including native caption buttons) while Pagewell runs.
// `npx tsx e2e/desktop-shot.ts`
import { execFileSync } from 'child_process'
import { join } from 'path'
import { importFixtures, launchApp, openReader, SHOTS } from './launch'

/* eslint-disable @typescript-eslint/no-explicit-any */
function captureScreen(file: string): void {
  const ps = `
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
Add-Type @"
using System; using System.Runtime.InteropServices;
public class DPI { [DllImport("user32.dll")] public static extern bool SetProcessDPIAware(); }
"@
[DPI]::SetProcessDPIAware() | Out-Null
$b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
$bmp = New-Object System.Drawing.Bitmap $b.Width, $b.Height
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.CopyFromScreen($b.Location, [System.Drawing.Point]::Empty, $b.Size)
$bmp.Save('${file.replace(/\\/g, '\\\\')}')
`
  execFileSync('powershell.exe', ['-NoProfile', '-Command', ps])
}

async function main(): Promise<void> {
  const { app, library } = await launchApp()
  try {
    await importFixtures(library, ['alice.epub', 'xiyouji.epub', 'sample.pdf'])
    await app.evaluate(({ BrowserWindow }) => {
      const w = BrowserWindow.getAllWindows()[0]
      w.setBounds({ x: 40, y: 40, width: 1100, height: 720 })
      w.focus()
    })
    await library.waitForTimeout(800)
    captureScreen(join(SHOTS, '80-desktop-library.png'))
    const r = await openReader(app, library, '西遊記')
    await r.waitForFunction(() => (window as any).__folioReader?.useReader.getState().status === 'ready')
    await app.evaluate(({ BrowserWindow }) => {
      const w = BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().includes('reader'))!
      w.setBounds({ x: 200, y: 90, width: 1100, height: 760 })
      w.focus()
    })
    await r.waitForTimeout(600)
    await r.mouse.move(500, 300)
    await r.mouse.move(520, 320)
    await r.waitForTimeout(400)
    captureScreen(join(SHOTS, '81-desktop-reader.png'))
    await r.click('button[aria-label="閱讀設定"]')
    await r.click('.paper-swatch[aria-label="宣紙"]')
    await r.click('.type-item[aria-label="書卷"]')
    await r.keyboard.press('Escape')
    await r.waitForTimeout(800)
    await r.mouse.move(500, 300)
    captureScreen(join(SHOTS, '82-desktop-reader-rice.png'))
    await r.click('button[aria-label="閱讀設定"]')
    await r.click('.paper-swatch[aria-label="白紙"]')
    await r.click('.type-item[aria-label="原書"]')
  } finally {
    await app.close()
  }
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
