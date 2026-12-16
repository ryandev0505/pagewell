import { describe, expect, it } from 'vitest'
import { mayDownloadFrom } from '../src/main/dictionary-url'
import { DICTIONARY_FILES, DICTIONARY_RELEASE } from '../src/shared/dictionary'

describe('where a dictionary may be downloaded from', () => {
  it('is the release, and the hosts GitHub sends its downloads on to', () => {
    for (const { file } of DICTIONARY_FILES) expect(mayDownloadFrom(DICTIONARY_RELEASE + file)).toBe(true)
    expect(mayDownloadFrom('https://release-assets.githubusercontent.com/github-production-release-asset/1/2?sig=a%2Bb')).toBe(true)
    expect(mayDownloadFrom('https://objects.githubusercontent.com/github-production-release-asset-2e65be/1/2')).toBe(true)
    // the same address, written otherwise
    expect(mayDownloadFrom('https://GitHub.com:443/ryandev0505/pagewell')).toBe(true)
  })

  it.each([
    ['not encrypted', 'http://github.com/ryandev0505/pagewell'],
    ['another host', 'https://evil.com/github.com/'],
    ['a host that begins like it', 'https://github.com.evil.com/'],
    ['a host that ends like it', 'https://evilgithub.com/'],
    ['a subdomain of it', 'https://gist.github.com/'],
    ['another of its hosts for files', 'https://raw.githubusercontent.com/a/b/main/c'],
    ['a user name', 'https://someone@github.com/'],
    ['a password', 'https://someone:secret@github.com/'],
    ['a host hidden behind a user name', 'https://github.com@evil.com/'],
    ['an odd port', 'https://github.com:8443/'],
    ['the port of http', 'https://github.com:80/'],
    ['this PC', 'http://127.0.0.1:8080/test-zh.db.br'],
    ['a file', 'file:///C:/Windows/win.ini'],
    ['data', 'data:text/plain,hello'],
    ['no URL at all', 'github.com'],
    ['nothing', '']
  ])('is not %s', (_what, url) => {
    expect(mayDownloadFrom(url)).toBe(false)
  })

  it('is a test\'s own server too, and no other on the same PC', () => {
    const address = 'http://127.0.0.1:50123/'
    expect(mayDownloadFrom(`${address}test-zh.db.br`, address)).toBe(true)
    expect(mayDownloadFrom('http://127.0.0.1:50124/test-zh.db.br', address)).toBe(false)
    expect(mayDownloadFrom('http://127.0.0.1:501234/test-zh.db.br', address)).toBe(false)
    expect(mayDownloadFrom(DICTIONARY_RELEASE, address)).toBe(true)
  })
})
