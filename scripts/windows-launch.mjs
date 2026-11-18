import { win32 } from 'node:path'

export const muraAppId = 'InfiniteLife.Mura'
const quote = value => `"${value.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/, '$1$1')}"`
export function windowsLaunch(repo, systemRoot, profile) {
  const target = win32.join(systemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe')
  const args = `-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File ${quote(win32.join(repo, 'scripts/launch-desktop.ps1'))}` +
    (profile ? ` -UserDataDir ${quote(profile)}` : '')
  const icon = win32.join(repo, 'resources/brand/mura.ico')
  return {
    shortcut: { target, args, cwd: repo, icon, iconIndex: 0, appUserModelId: muraAppId, description: 'Mura - your current local game-development workspace' },
    appDetails: { appId: muraAppId, appIconPath: icon, appIconIndex: 0, relaunchCommand: `${quote(target)} ${args}`, relaunchDisplayName: 'Mura' },
  }
}
