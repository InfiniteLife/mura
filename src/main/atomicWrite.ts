import { randomUUID } from 'node:crypto'
import { open, rename, rm } from 'node:fs/promises'
import { dirname, join } from 'node:path'

export async function atomicWrite(path: string, data: string | Buffer, beforeReplace?: () => Promise<void>) {
  // Same-directory replacement: incomplete writes never replace the last good file.
  const temp = join(dirname(path), `.mura-${randomUUID()}.tmp`)
  const handle = await open(temp, 'wx')
  try {
    await handle.writeFile(data); await handle.sync(); await handle.close()
    if (beforeReplace) await beforeReplace()
    await rename(temp, path)
  } finally { await handle.close(); await rm(temp, { force: true }) }
}
