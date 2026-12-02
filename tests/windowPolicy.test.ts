import { describe, expect, it } from 'vitest'
import { isAllowedNavigation } from '../src/main/windowPolicy'

describe('window navigation policy', () => {
  const app = 'http://127.0.0.1:3001/'
  it('allows the application and its hash navigation', () => {
    expect(isAllowedNavigation(app, app)).toBe(true)
    expect(isAllowedNavigation(`${app}#board`, app)).toBe(true)
  })
  it.each(['https://example.com/', 'http://127.0.0.1:3002/', 'javascript:alert(1)', 'not a URL'])('denies %s', target => {
    expect(isAllowedNavigation(target, app)).toBe(false)
  })
  it('allows only the exact local app document', () => {
    const file = 'file:///D:/mura/out/renderer/index.html'
    expect(isAllowedNavigation(file, file)).toBe(true)
    expect(isAllowedNavigation('file:///D:/private.txt', file)).toBe(false)
  })
})
