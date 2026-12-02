import { describe, expect, it } from 'vitest'
import { checkStoreUrl, isStoreUrl, STORE_API_HOSTS, STORE_DOWNLOAD_HOSTS } from '../src/main/store-url'

describe('URLs Free books may reach', () => {
  it('are https, to the store hosts and their subdomains', () => {
    expect(isStoreUrl('https://gutendex.com/books/?languages=zh', STORE_API_HOSTS)).toBe(true)
    expect(isStoreUrl('https://www.gutenberg.org/ebooks/23962.epub3.images', STORE_DOWNLOAD_HOSTS)).toBe(true)
    expect(isStoreUrl('https://ia800300.us.archive.org/1/x.mp3', STORE_DOWNLOAD_HOSTS)).toBe(true)
  })

  it('never plain http, another host, a look-alike, or a URL carrying a user name', () => {
    expect(isStoreUrl('http://gutendex.com/books/', STORE_API_HOSTS)).toBe(false)
    expect(isStoreUrl('https://evilgutendex.com/', STORE_API_HOSTS)).toBe(false)
    expect(isStoreUrl('https://gutendex.com.example.net/', STORE_API_HOSTS)).toBe(false)
    expect(isStoreUrl('https://user:pw@gutendex.com/books/', STORE_API_HOSTS)).toBe(false)
    expect(isStoreUrl('https://192.168.1.1/', STORE_DOWNLOAD_HOSTS)).toBe(false)
    expect(isStoreUrl('not a url', STORE_API_HOSTS)).toBe(false)
    expect(() => checkStoreUrl('https://example.com/', STORE_API_HOSTS)).toThrow(/Blocked/)
  })
})
