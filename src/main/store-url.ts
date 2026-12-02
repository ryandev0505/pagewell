/** The hosts Free books talks to: the catalogues, and where books, covers and recordings come from. */
export const STORE_API_HOSTS = ['gutendex.com', 'librivox.org']
export const STORE_DOWNLOAD_HOSTS = ['www.gutenberg.org', 'gutenberg.org', 'gutenberg.pglaf.org', 'archive.org', 'www.archive.org']

/** Whether a URL is https, to one of the hosts (or a subdomain), with no user name or password in it. */
export function isStoreUrl(raw: string, hosts: string[]): boolean {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return false
  }
  const host = url.hostname.toLowerCase()
  return url.protocol === 'https:' && !url.username && !url.password && hosts.some((h) => host === h || host.endsWith(`.${h}`))
}

export function checkStoreUrl(raw: string, hosts: string[]): string {
  if (!isStoreUrl(raw, hosts)) throw new Error(`Blocked store URL: ${raw}`)
  return new URL(raw).toString()
}
