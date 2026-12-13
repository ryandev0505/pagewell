import { mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { describe, expect, it } from 'vitest'
import { defaultAppsUri, installedFor, packageFamilyFromPath } from '../src/main/default-apps'

describe("Windows' Default apps page for Pagewell", () => {
  it("knows a Store package's family from where it is installed", () => {
    expect(packageFamilyFromPath('C:\\Program Files\\WindowsApps\\12345Ryandev0505.Pagewell_1.9.0.0_x64__abcdefghjkmnp\\app\\Pagewell.exe')).toBe(
      '12345Ryandev0505.Pagewell_abcdefghjkmnp'
    )
    expect(packageFamilyFromPath('C:\\Users\\me\\AppData\\Local\\Programs\\Pagewell\\Pagewell.exe')).toBeNull()
    expect(packageFamilyFromPath('D:\\Apps\\WindowsApps-backup\\Pagewell.exe')).toBeNull()
  })

  it("opens Pagewell's own page where Windows knows it, else Default apps", () => {
    expect(defaultAppsUri({ packageFamily: '12345Ryandev0505.Pagewell_abcdefghjkmnp' })).toBe(
      'ms-settings:defaultapps?registeredAUMID=12345Ryandev0505.Pagewell_abcdefghjkmnp!Pagewell'
    )
    expect(defaultAppsUri({ installedFor: 'user' })).toBe('ms-settings:defaultapps?registeredAppUser=Pagewell')
    expect(defaultAppsUri({ installedFor: 'all' })).toBe('ms-settings:defaultapps?registeredAppMachine=Pagewell')
    expect(defaultAppsUri({})).toBe('ms-settings:defaultapps')
  })

  it('knows a copy the GitHub installer put in place, and for whom, without asking the registry', () => {
    const dir = mkdtempSync(join(tmpdir(), 'pagewell-install-'))
    const exe = join(dir, 'Pagewell.exe')
    try {
      writeFileSync(exe, '')
      expect(installedFor(exe)).toBeNull()
      writeFileSync(join(dir, 'Uninstall Pagewell.exe'), '')
      expect(installedFor(exe)).toBe('user')
      writeFileSync(join(dir, 'install-mode.txt'), 'CurrentUser')
      expect(installedFor(exe)).toBe('user')
      writeFileSync(join(dir, 'install-mode.txt'), 'all')
      expect(installedFor(exe)).toBe('all')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
