// Opens a book, closes its window and quits, over and over; tells how far a quit that never ends got.
// npx tsx quits.ts <root> <seconds> <lane> [wait ms between the reader's close and the quit]
import { execSync } from 'child_process'
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
const [, seconds, lane, gap = '0'] = process.argv.slice(2)
import { launchApp, importFixtures, openReader } from './launch'
const env = { PAGEWELL_STORE_APP: '1' }
const until = Date.now() + Number(seconds) * 1000
const after = (ms: number): Promise<string> => new Promise((r) => setTimeout(r, ms, 'late'))
/** Asks a stuck main process, over its own debugger, what it still has. */
async function interview(url: string): Promise<string> {
  const ws = new WebSocket(url)
  const opened = await Promise.race([new Promise((r) => { ws.onopen = () => r('open'); ws.onerror = () => r('refused') }), after(4000)])
  if (opened !== 'open') return `debugger: ${opened}`
  const ask = (id: number, expression: string): Promise<unknown> => Promise.race([new Promise((r) => { ws.addEventListener('message', (m: any) => { const d = JSON.parse(m.data); if (d.id === id) r(d.result?.result?.value ?? JSON.stringify(d).slice(0, 300)) }); ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, includeCommandLineAPI: true, returnByValue: true } })) }), after(4000)])
  const out = [`1+1: ${await ask(1, '1+1')}`]
  out.push(`windows: ${await ask(2, "JSON.stringify(require('electron').BrowserWindow.getAllWindows().map((w) => [w.webContents.getURL().slice(-50), w.isVisible(), w.isDestroyed(), w.webContents.isLoading(), w.webContents.isCrashed()]))")}`)
  out.push(`contents: ${await ask(3, "JSON.stringify(require('electron').webContents.getAllWebContents().map((w) => [w.getURL().slice(-50), w.isDestroyed(), w.getOSProcessId()]))")}`)
  out.push(`resources: ${await ask(4, 'JSON.stringify(process.getActiveResourcesInfo())')}`)
  out.push(`uptime ${await ask(5, 'process.uptime()')}`)
  ws.close()
  return out.join('\n')
}
const look = `(() => { const r = window.__folioReader.useReader.getState().relocation; return r && { left: r.pagesLeftInChapter, id: r.chapterId, label: r.chapterLabel } })()`
async function poll(reader: any, ok: (s: any) => boolean): Promise<any> {
  const end = Date.now() + 60000
  for (;;) { const s = await reader.evaluate(look); if (s && ok(s)) return s; if (Date.now() > end) throw new Error('never so: ' + JSON.stringify(s)); await reader.waitForTimeout(100) }
}
async function endAChapter(reader: any): Promise<void> {
  await poll(reader, (s) => s.left !== undefined)
  const third = await reader.evaluate(`(async () => { const { getEngine, useReader } = window.__folioReader; const toc = useReader.getState().toc; const item = toc.find((t) => /CHAPTER III\\b/.test(t.label)) ?? toc[4]; await getEngine().goToToc(item); return item.label })()`)
  const s = await poll(reader, (s) => s.label === third)
  await reader.keyboard.press('ArrowLeft'); await poll(reader, (n) => n.id !== s.id && n.left === 0)
  await reader.keyboard.press('ArrowRight'); await poll(reader, (n) => n.id === s.id)
}
function askAgain(dir: string): void {
  const file = join(dir, 'library', 'library.json'); const saved = JSON.parse(readFileSync(file, 'utf8'))
  const key = (n: number): string => { const d = new Date(Date.now() - n * 864e5); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
  saved.stats = { days: { [key(1)]: 900, [key(2)]: 900 } }; delete saved.settings.ratingAsked; writeFileSync(file, JSON.stringify(saved))
}
void (async () => {
  let rounds = 0, bad = 0
  const made = mkdtempSync(join(tmpdir(), 'pagewell-quits-'))
  const first = await launchApp(made, env)
  await importFixtures(first.library, ['alice.epub'])
  await first.app.close()
  while (Date.now() < until && bad < 3) {
    rounds++
    // (a book never opened before, as in the test that hung: its pages are being counted)
    const dir = mkdtempSync(join(tmpdir(), 'pagewell-quits-'))
    cpSync(made, dir, { recursive: true })
    askAgain(dir)
    const { app, library } = await launchApp(dir, env)
    const pid = app.process().pid
    const reader: any = await openReader(app, library, 'Alice')
    await reader.waitForFunction(() => !!(window as any).__folioReader?.useReader.getState().relocation, null, { timeout: 60000 })
    const url = String(await app.evaluate("process.getBuiltinModule('inspector').url()"))
    await endAChapter(reader)
    await reader.locator('[data-testid="rating-ask"]').waitFor({ timeout: 20000 })
    // (Playwright's own close, not the launcher's, which ends an app that stays)
    const closed = (async () => { await reader.close(); if (Number(gap)) await after(Number(gap)); await Object.getPrototypeOf(app).close.call(app); return 'gone' })()
    if ((await Promise.race([closed, after(15000)])) === 'late') {
      bad++
      const tell = (): string => { try { return execSync(`powershell -NoProfile -Command "$all = Get-CimInstance Win32_Process; $ids = @(${pid}); do { $n = $ids.Count; $ids = @($all | Where-Object { $ids -contains $_.ProcessId -or $ids -contains $_.ParentProcessId } | ForEach-Object { $_.ProcessId }) } while ($ids.Count -gt $n); $all | Where-Object { $ids -contains $_.ProcessId } | ForEach-Object { '{0} {1} cpu {2:n1}s threads {3} {4}' -f $_.ProcessId, $_.Name, (($_.KernelModeTime + $_.UserModeTime)/1e7), $_.ThreadCount, ([regex]::Match($_.CommandLine, '--type=[a-z-]+|--utility-sub-type=[a-zA-Z.]+').Value) }"`, { encoding: 'utf8' }) } catch (e) { return String(e).slice(0, 200) } }
      console.log(`[${lane}] round ${rounds} STAYS\n${tell()}`)
      console.log(await interview(url))
      await after(4000)
      console.log(`asked, it has ${app.process().exitCode === null ? 'still not quit' : 'quit'}\n${tell()}`)
      try { execSync(`taskkill /PID ${pid} /T /F`, { stdio: 'ignore' }) } catch { /* gone */ }
    }
  }
  console.log(`[${lane}] ${rounds} rounds, ${bad} stayed`)
  process.exit(0)
})().catch((e) => { console.log(`[${lane}] FAILED ${String(e).slice(0, 400)}`); process.exit(1) })
