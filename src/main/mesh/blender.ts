import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { access, readdir, readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'

const execute = promisify(execFile)
const locations = (platform: NodeJS.Platform) => platform === 'darwin'
  ? { folders: ['/Applications', join(homedir(), 'Applications')], name: /^Blender[ -]?[0-9.]*\.app$/, program: 'Contents/MacOS/Blender', data: 'Contents/Resources',
    steam: join(homedir(), 'Library/Application Support/Steam'), library: 'steamapps/common/Blender', where: 'in Applications' }
  : { folders: [join(process.env.ProgramFiles || 'C:/Program Files', 'Blender Foundation')], name: /^Blender( [0-9.]+)?$/, program: 'blender.exe', data: '.',
    steam: join(process.env['ProgramFiles(x86)'] || 'C:/Program Files (x86)', 'Steam'), library: 'steamapps/common', where: 'under Program Files/Blender Foundation' }
const list = (folder: string) => readdir(folder).catch(() => [] as string[])
const byVersion = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true })

/** The newest Blender in the usual folder or in Steam. */
export async function findBlender(platform = process.platform) {
  const { folders, name, program, data, steam, library, where } = locations(platform)
  // Steam can install to several drives and lists them here.
  const drives = Array.from((await readFile(join(steam, 'steamapps/libraryfolders.vdf'), 'utf8').catch(() => ''))
    .matchAll(/"path"\s+"((?:[^"\\]|\\.)+)"/g), match => match[1].replace(/\\(.)/g, '$1'))
  const found: { exe: string; version: string }[] = []
  for (const folder of [...folders, ...[steam, ...drives].map(drive => join(drive, library))]) {
    for (const item of (await list(folder)).filter(item => name.test(item))) {
      const exe = join(folder, item, program)
      if (!await access(exe).then(() => true, () => false)) continue
      // Blender keeps its own files in a folder named after the version. Older ones can stay behind after an update.
      const versions = (await list(join(folder, item, data))).filter(entry => /^\d+\.\d+$/.test(entry)).sort(byVersion)
      found.push({ exe, version: versions.at(-1) || '' })
    }
  }
  if (!found.length) throw new Error(`Blender was not found ${where} or in Steam. Install it there or import a self-contained GLB.`)
  return found.sort((a, b) => byVersion(b.version, a.version))[0].exe
}
export async function convertBlend(script: string, source: string, dest: string, signal?: AbortSignal) {
  const exe = await findBlender()
  try {
    await execute(exe, ['--background', '--factory-startup', '--disable-autoexec', '--offline-mode', '--python-exit-code', '1', '--python', script, '--', source, dest],
      { windowsHide: true, signal, timeout: 240_000, maxBuffer: 4 * 1024 * 1024 })
  } catch (error) {
    const e = error as Error & { stdout?: string; stderr?: string }
    // Blender ends with "Error: script failed". The reason is the error before that.
    const detail = [e.stderr, e.stdout].join('\n').split(/\r?\n/).reverse()
      .find(s => /(?:RuntimeError|Error:|FileNotFoundError):? /.test(s) && !s.includes('script failed'))?.replace(/^RuntimeError: /, '')
    throw new Error('Blender preview failed: ' + (detail || e.message).slice(0, 1000))
  }
}
