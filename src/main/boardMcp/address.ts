// Also loaded directly by the Node 24 stdio server. Keep runtime dependencies portable.
import { homedir } from 'node:os'
import { join } from 'node:path'

/** The folder that holds Mura's profiles, the same one Electron calls appData. */
export const profiles = () => process.platform === 'darwin' ? join(homedir(), 'Library/Application Support')
  : process.env.APPDATA || join(homedir(), 'AppData', 'Roaming')

/** A named pipe on Windows. On a Mac, a socket in the profile, which other accounts cannot open. */
export const boardAddress = (profile: string, pipe: string) =>
  process.platform === 'win32' ? '\\\\.\\pipe\\mura-' + pipe : join(profile, 'board-mcp.sock')
