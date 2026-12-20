import { describe, expect, it } from 'vitest'
import { svgAsPage } from '../src/renderer/src/lib/svg-page'

const viewport = (page: string | null): string | undefined => /<meta name="viewport" content="([^"]*)"/.exec(page ?? '')?.[1]
const root = (page: string | null): string | undefined => /<svg\b[^>]*>/.exec(page ?? '')?.[0]

describe('an SVG document as a page', () => {
  it('is a page of XHTML of its viewBox, with the drawing at that size', () => {
    const page = svgAsPage(
      '<?xml version="1.0"?>\n<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "svg11.dtd">\n<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" viewBox="0 0 600 800"><rect width="600" height="800"/></svg>'
    )
    expect(page).toMatch(/^<\?xml[^>]*\?><html xmlns="http:\/\/www\.w3\.org\/1999\/xhtml">/)
    expect(viewport(page)).toBe('width=600, height=800')
    expect(root(page)).toBe('<svg width="600" height="800" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 800">')
    // the drawing whole, after the page's <body>, and nothing of what came before it
    expect(page).toContain('<body style="margin: 0"><svg width="600" height="800" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 800"><rect width="600" height="800"/></svg></body></html>')
    expect(page).not.toContain('DOCTYPE')
  })

  it('takes the size from the width and height without a viewBox, and gives none it cannot tell', () => {
    expect(viewport(svgAsPage("<svg xmlns='http://www.w3.org/2000/svg' width='1200px' height='1600'/>"))).toBe('width=1200, height=1600')
    expect(viewport(svgAsPage('<svg viewBox="0,0,1072.5,1448"></svg>'))).toBe('width=1072.5, height=1448')
    const unsized = svgAsPage('<svg width="100%"><circle r="5"/></svg>')
    expect(viewport(unsized)).toBeUndefined()
    expect(root(unsized)).toBe('<svg width="100%">')
  })

  it('is no page for a file without a drawing', () => {
    expect(svgAsPage('<html><body>Not a drawing</body></html>')).toBeNull()
    expect(svgAsPage('')).toBeNull()
  })
})
