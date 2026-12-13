/**
 * Which file: URLs Pagewell's windows may load: the app's own files, nothing else.
 *
 * A book is untrusted HTML shown in the app's pages, which are served from file://, so
 * without this a book's <img src="file:///C:/…"> would load any file on the PC, and
 * <img src="file://host/share/x"> would make Windows open a network share, which answers
 * with the user's login hash. Books, covers and audio reach the windows through folio://,
 * never through file:.
 */

/** A path as compared here: forward slashes, no drive-letter slash, lower case, no trailing slash. */
function comparable(path: string): string {
  return path
    .replace(/\\/g, '/')
    .replace(/^\/+(?=[a-z]:)/i, '')
    .replace(/\/+$/, '')
    .toLowerCase()
}

/** Whether a URL may load: anything that isn't file:, and file: URLs under one of the folders given. */
export function allowedFileUrl(url: string, folders: string[]): boolean {
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return false
  }
  if (parsed.protocol !== 'file:') return true
  // file://host/… is a network share
  if (parsed.host !== '') return false
  let path: string
  try {
    path = decodeURIComponent(parsed.pathname)
  } catch {
    return false
  }
  // ..%2F.. survives URL parsing and becomes a way up once decoded
  if (path.split(/[\\/]/).some((part) => part === '..')) return false
  const target = comparable(path)
  return folders.some((folder) => {
    const root = comparable(folder)
    return !!root && (target === root || target.startsWith(`${root}/`))
  })
}
