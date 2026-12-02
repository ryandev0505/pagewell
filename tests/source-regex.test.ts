import { readdirSync, readFileSync, statSync } from 'fs'
import { join } from 'path'
import { describe, expect, it } from 'vitest'

/** Every .ts and .tsx file under a folder. */
function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return sources(path)
    return /\.tsx?$/.test(name) ? [path] : []
  })
}

describe('regular expressions in the source', () => {
  // A script that writes code through a shell or a template string can drop the backslash
  // of \s, \d or \w (lessons 16 and 56). The result still compiles: /s+/ matches the letter s.
  it('keep the backslash of \\s, \\d and \\w', () => {
    const suspicious = /[(=,:]\s*\/[sdw][+*]/
    const found = sources(join(__dirname, '..', 'src')).flatMap((file) =>
      readFileSync(file, 'utf8')
        .split('\n')
        .map((line, i) => ({ file, line: i + 1, text: line.trim() }))
        .filter(({ text }) => suspicious.test(text))
    )
    expect(found).toEqual([])
  })
})
