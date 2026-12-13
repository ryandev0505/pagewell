import { mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { describe, expect, it } from 'vitest'
import { defaultAppsUri, installedByInstaller, packageFamilyFromPath } from '../src/main/default-apps'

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
    expect(defaultAppsUri({ registeredForUser: true })).toBe('ms-settings:defaultapps?registeredAppUser=Pagewell')
    expect(defaultAppsUri({})).toBe('ms-settings:defaultapps')
  })

  it('knows a copy the GitHub installer put in place by its uninstaller, without asking the registry', () => {
    const dir = mkdtempSync(join(tmpdir(), 'pagewell-install-'))
    try {
      writeFileSync(join(dir, 'Pagewell.exe'), '')
      expect(installedByInstaller(join(dir, 'Pagewell.exe'))).toBe(false)
      writeFileSync(join(dir, 'Uninstall Pagewell.exe'), '')
      expect(installedByInstaller(join(dir, 'Pagewell.exe'))).toBe(true)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
