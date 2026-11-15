import type { AppDetailsOptions, ShortcutDetails } from 'electron'
export const muraAppId: string
export function windowsLaunch(repo: string, systemRoot: string, profile?: string): { shortcut: ShortcutDetails; appDetails: AppDetailsOptions }
