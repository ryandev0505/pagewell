// Rasterises build/icon.svg (and build/icon-small.svg for 32 px and smaller) with Electron and writes:
//   resources/icon.png (512px, window/taskbar icon)
//   build/icon.png     (512px, electron-builder)
//   build/icon.ico     (16–256px, PNG-compressed entries)
// Run with: npx electron scripts/make-icons.cjs
const { app, BrowserWindow } = require('electron')
const { readFileSync, writeFileSync, mkdirSync } = require('fs')
const { join } = require('path')

const root = join(__dirname, '..')
const svg = readFileSync(join(root, 'build', 'icon.svg'), 'utf8')
// upright and simpler, so a taskbar-sized icon stays sharp
const smallSvg = readFileSync(join(root, 'build', 'icon-small.svg'), 'utf8')
const SMALL_MAX = 32
const SIZES = [16, 20, 24, 32, 40, 48, 64, 128, 256]

async function render(win, size) {
  const source = size <= SMALL_MAX ? smallSvg : svg
  const html = `<html><body style="margin:0;background:transparent">
    <img src="data:image/svg+xml;base64,${Buffer.from(source).toString('base64')}" width="${size}" height="${size}" style="display:block"></body></html>`
  await win.loadURL(`data:text/html;base64,${Buffer.from(html).toString('base64')}`)
  return win.webContents.executeJavaScript(`new Promise(async (resolve) => {
    const img = document.querySelector('img'); await img.decode(); await new Promise((r) => setTimeout(r, 250));
    const c = document.createElement('canvas'); c.width = ${size}; c.height = ${size};
    c.getContext('2d').drawImage(img, 0, 0, ${size}, ${size});
    resolve(c.toDataURL('image/png'));
  })`)
}

function toBuffer(dataUrl) {
  return Buffer.from(dataUrl.split(',')[1], 'base64')
}

function buildIco(images) {
  const header = Buffer.alloc(6)
  header.writeUInt16LE(0, 0)
  header.writeUInt16LE(1, 2)
  header.writeUInt16LE(images.length, 4)
  const entries = []
  let offset = 6 + 16 * images.length
  for (const { size, png } of images) {
    const e = Buffer.alloc(16)
    e.writeUInt8(size >= 256 ? 0 : size, 0)
    e.writeUInt8(size >= 256 ? 0 : size, 1)
    e.writeUInt8(0, 2)
    e.writeUInt8(0, 3)
    e.writeUInt16LE(1, 4)
    e.writeUInt16LE(32, 6)
    e.writeUInt32LE(png.length, 8)
    e.writeUInt32LE(offset, 12)
    offset += png.length
    entries.push(e)
  }
  return Buffer.concat([header, ...entries, ...images.map((i) => i.png)])
}

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, width: 600, height: 600, webPreferences: { offscreen: true } })
  try {
    const big = toBuffer(await render(win, 512))
    mkdirSync(join(root, 'resources'), { recursive: true })
    writeFileSync(join(root, 'resources', 'icon.png'), big)
    writeFileSync(join(root, 'build', 'icon.png'), big)
    const images = []
    for (const size of SIZES) images.push({ size, png: toBuffer(await render(win, size)) })
    writeFileSync(join(root, 'build', 'icon.ico'), buildIco(images))
    console.log('icons written')
  } catch (err) {
    console.error(err)
    process.exitCode = 1
  } finally {
    app.quit()
  }
})
