import { DICTIONARY_HOSTS } from '../shared/dictionary'

/**
 * Whether a dictionary's download may ask for a URL: https, to exactly one of GitHub's hosts for
 * releases and on its usual port, with no user name or password in it. A test's own server is
 * let through too.
 */
export function mayDownloadFrom(raw: string, testAddress?: string): boolean {
  if (testAddress && raw.startsWith(testAddress)) return true
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return false
  }
  return url.protocol === 'https:' && !url.port && !url.username && !url.password && DICTIONARY_HOSTS.includes(url.hostname)
}
