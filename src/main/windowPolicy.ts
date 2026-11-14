export function isAllowedNavigation(target: string, appUrl: string): boolean {
  try {
    const requested = new URL(target)
    const allowed = new URL(appUrl)
    requested.hash = ''
    allowed.hash = ''
    return requested.href === allowed.href
  } catch {
    return false
  }
}
