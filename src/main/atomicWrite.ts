import { randomUUID } from 'node:crypto'
import { open, rename, rm } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

// Windows refuses to replace a file while anything has it open: another read in Mura, a virus scanner, a backup tool.
const inUse = (error: unknown) => ['EPERM', 'EACCES', 'EBUSY'].includes((error as NodeJS.ErrnoException).code ?? '')

export async function atomicWrite(path: string, data: string | Buffer, beforeReplace?: () => Promise<void>) {
  // Same-directory replacement: incomplete writes never replace the last good file.
  const temp = join(dirname(path), `.mura-${randomUUID()}.tmp`)
  const handle = await open(temp, 'wx')
  try {
    await handle.writeFile(data); await handle.sync(); await handle.close()
    for (let attempt = 0; ; attempt++) {
      // Checked again after every wait, so an outside edit is never overwritten.
      if (beforeReplace) await beforeReplace()
      try { await rename(temp, path); break } catch (error) {
        if (attempt >= 6 || !inUse(error)) throw error
        await delay(20 * 2 ** attempt)
      }
    }
  } finally { await handle.close(); await rm(temp, { force: true }) }
}
