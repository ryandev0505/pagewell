// Writes the Microsoft Store package images to build/appx/, where electron-builder's
// appx target looks for them: the app icon (build/icon.svg, or icon-small.svg at 50 px
// and smaller) centred on a transparent
// tile of each size. Run with: npx electron scripts/make-store-assets.cjs
const { app, BrowserWindow } = require('electron')
const { readFileSync, writeFileSync, mkdirSync } = require('fs')
const { join } = require('path')

const root = join(__dirname, '..')
const svg = readFileSync(join(root, 'build', 'icon.svg'), 'utf8')
// the upright, simpler icon where it is drawn 50 px or smaller
const smallSvg = readFileSync(join(root, 'build', 'icon-small.svg'), 'utf8')
const OUT = join(root, 'build', 'appx')

// name, tile width and height, icon size as a share of the tile's shorter side
const ASSETS = [
  ['StoreLogo.png', 50, 50, 1],
  ['Square44x44Logo.png', 44, 44, 1],
  ['SmallTile.png', 71, 71, 0.72],
  ['Square150x150Logo.png', 150, 150, 0.6],
  ['Wide310x150Logo.png', 310, 150, 0.6],
  ['LargeTile.png', 310, 310, 0.6]
]

async function render(win, width, height, share) {
  const size = Math.round(Math.min(width, height) * share)
  const src = `data:image/svg+xml;base64,${Buffer.from(size <= 50 ? smallSvg : svg).toString('base64')}`
  await win.loadURL('data:text/html,<html><body style="margin:0;background:transparent"></body></html>')
  const dataUrl = await win.webContents.executeJavaScript(`new Promise(async (resolve) => {
    const img = new Image(); img.src = ${JSON.stringify(src)}; await img.decode(); await new Promise((r) => setTimeout(r, 250));
    const c = document.createElement('canvas'); c.width = ${width}; c.height = ${height};
    c.getContext('2d').drawImage(img, ${Math.round((width - size) / 2)}, ${Math.round((height - size) / 2)}, ${size}, ${size});
    resolve(c.toDataURL('image/png'));
  })`)
  return Buffer.from(dataUrl.split(',')[1], 'base64')
}

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, width: 400, height: 400, webPreferences: { offscreen: true } })
  try {
    mkdirSync(OUT, { recursive: true })
    for (const [name, width, height, share] of ASSETS) {
      writeFileSync(join(OUT, name), await render(win, width, height, share))
      console.log(`wrote build/appx/${name} (${width}x${height})`)
    }
  } finally {
    win.destroy()
    app.quit()
  }
})
