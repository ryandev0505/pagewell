import { existsSync } from 'fs'
import { dirname, join } from 'path'

/** Pagewell's application in its Store package (package.json build.appx.applicationId). */
export const STORE_APP_ID = 'Pagewell'
/** The name the GitHub installer registers Pagewell under with Default apps (build/installer.nsh). */
export const REGISTERED_NAME = 'Pagewell'

/**
 * The package family name of a packaged app, from the folder Windows installed it in:
 * ...\WindowsApps\<Name>_<Version>_<Arch>_<ResourceId>_<PublisherId>\... is the package
 * <Name>_<PublisherId>. Null for an app that isn't installed from a package.
 */
export function packageFamilyFromPath(exePath: string): string | null {
  const m = /[\\/]WindowsApps[\\/]([A-Za-z0-9.-]+)_[0-9.]+_[A-Za-z0-9]+_[^\\/_]*_([a-z0-9]{13})[\\/]/i.exec(exePath)
  return m ? `${m[1]}_${m[2]}` : null
}

/**
 * The page of Windows Settings where Pagewell is made the default for its file types: its own
 * page under Default apps when Windows knows it by name (the Store package by its app id, the
 * GitHub installer by the name it registers), else the Default apps page itself. Built here,
 * whole, from what the app knows: nothing from a page goes into it.
 */
export function defaultAppsUri(app: { packageFamily?: string | null; registeredForUser?: boolean }): string {
  if (app.packageFamily) return `ms-settings:defaultapps?registeredAUMID=${encodeURIComponent(`${app.packageFamily}!${STORE_APP_ID}`)}`
  if (app.registeredForUser) return `ms-settings:defaultapps?registeredAppUser=${encodeURIComponent(REGISTERED_NAME)}`
  return 'ms-settings:defaultapps'
}

/**
 * Whether the GitHub installer put this copy in place, and with it registered Pagewell with
 * Default apps: its uninstaller stands next to Pagewell.exe (the portable copy and a run from
 * source have none). Read from the disk, not the registry: no program is started for it.
 */
export function installedByInstaller(exePath: string): boolean {
  return existsSync(join(dirname(exePath), 'Uninstall Pagewell.exe'))
}
