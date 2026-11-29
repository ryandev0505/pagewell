// Builds the Microsoft Store package (release/Pagewell-<version>.appx). The package
// identity comes from Partner Center > Product management > Product identity:
//   PAGEWELL_STORE_IDENTITY   Package/Identity/Name, e.g. 12345Ryandev0505.Pagewell
//   PAGEWELL_STORE_PUBLISHER  Package/Identity/Publisher, e.g. CN=12345678-...
//   PAGEWELL_STORE_PUBLISHER_NAME  Package/Properties/PublisherDisplayName, when it isn't
//                             the publisherDisplayName in package.json (ryandev0505)
// The Store signs the package, so it is built unsigned. See docs/store-listing.md.
import { spawnSync } from 'child_process'

const identity = process.env.PAGEWELL_STORE_IDENTITY ?? ''
const publisher = process.env.PAGEWELL_STORE_PUBLISHER ?? ''
const publisherName = process.env.PAGEWELL_STORE_PUBLISHER_NAME ?? ''
if (!/^[A-Za-z0-9.-]{3,50}$/.test(identity) || !/^CN=[^\s"]+$/.test(publisher) || /["%^&|<>]/.test(publisherName)) {
  console.error(
    'Set PAGEWELL_STORE_IDENTITY (Package/Identity/Name) and PAGEWELL_STORE_PUBLISHER (Package/Identity/Publisher, "CN=...")\n' +
      'to the values Partner Center shows under Product management > Product identity, and\n' +
      'PAGEWELL_STORE_PUBLISHER_NAME (Package/Properties/PublisherDisplayName) if it differs from package.json.'
  )
  process.exit(1)
}

const run = (command, args) => {
  const result = spawnSync(command, args, { stdio: 'inherit', shell: process.platform === 'win32' })
  if (result.status !== 0) process.exit(result.status ?? 1)
}
run('npm', ['run', 'build'])
const args = ['electron-builder', '--win', 'appx', '--x64', `-c.appx.identityName=${identity}`, `-c.appx.publisher=${publisher}`]
// quoted: the command runs through the shell, and a display name can have spaces
if (publisherName) args.push(`"-c.appx.publisherDisplayName=${publisherName}"`)
run('npx', args)
