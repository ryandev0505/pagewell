// Builds the Microsoft Store package (release/Pagewell-<version>.appx). The package
// identity comes from Partner Center > Product management > Product identity:
//   PAGEWELL_STORE_IDENTITY   Package/Identity/Name, e.g. 12345Ryandev0505.Pagewell
//   PAGEWELL_STORE_PUBLISHER  Package/Identity/Publisher, e.g. CN=12345678-...
// The Store signs the package, so it is built unsigned. See docs/store-listing.md.
import { spawnSync } from 'child_process'

const identity = process.env.PAGEWELL_STORE_IDENTITY ?? ''
const publisher = process.env.PAGEWELL_STORE_PUBLISHER ?? ''
if (!/^[A-Za-z0-9.-]{3,50}$/.test(identity) || !/^CN=[^\s"]+$/.test(publisher)) {
  console.error(
    'Set PAGEWELL_STORE_IDENTITY (Package/Identity/Name) and PAGEWELL_STORE_PUBLISHER (Package/Identity/Publisher, "CN=...")\n' +
      'to the values Partner Center shows under Product management > Product identity.'
  )
  process.exit(1)
}

const run = (command, args) => {
  const result = spawnSync(command, args, { stdio: 'inherit', shell: process.platform === 'win32' })
  if (result.status !== 0) process.exit(result.status ?? 1)
}
run('npm', ['run', 'build'])
run('npx', ['electron-builder', '--win', 'appx', '--x64', `-c.appx.identityName=${identity}`, `-c.appx.publisher=${publisher}`])
