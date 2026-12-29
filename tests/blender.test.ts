import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, expect, test, vi } from 'vitest'
import { findBlender } from '../src/main/mesh/blender'

let root = ''
afterEach(async () => { vi.unstubAllEnvs(); await rm(root, { recursive: true, force: true }) })
async function computer() {
  root = await mkdtemp(join(tmpdir(), 'mura-blender-'))
  for (const name of ['ProgramFiles', 'ProgramFiles(x86)']) vi.stubEnv(name, join(root, name))
  for (const name of ['HOME', 'USERPROFILE']) vi.stubEnv(name, root)
}
async function put(program: string, data: string, ...versions: string[]) {
  for (const version of versions) await mkdir(join(data, version), { recursive: true })
  await mkdir(dirname(program), { recursive: true }); await writeFile(program, '')
  return program
}
// The same layout and escaping Steam writes.
const steamLibraries = async (steam: string, ...paths: string[]) => {
  await mkdir(join(steam, 'steamapps'), { recursive: true })
  await writeFile(join(steam, 'steamapps/libraryfolders.vdf'), '"libraryfolders"\n{\n' + paths.map((path, i) =>
    `\t"${i}"\n\t{\n\t\t"path"\t\t"${path.replaceAll('\\', '\\\\')}"\n\t\t"label"\t\t""\n\t}\n`).join('') + '}\n')
}

test('on Windows, the newest Blender counts, whether it comes from blender.org or Steam', async () => {
  await computer()
  await expect(findBlender('win32')).rejects.toThrow('Blender was not found under Program Files/Blender Foundation or in Steam')
  const usual = join(root, 'ProgramFiles', 'Blender Foundation'), steam = join(root, 'ProgramFiles(x86)', 'Steam'), drive = join(root, 'Steam Library')
  // Uninstalling can leave an empty folder behind.
  await mkdir(join(usual, 'Blender 6.0', '6.0'), { recursive: true })
  const older = join(usual, 'Blender 4.2'), old = await put(join(older, 'blender.exe'), older, '4.2')
  expect(await findBlender('win32')).toBe(old)
  const first = join(steam, 'steamapps', 'common', 'Blender'), inSteam = await put(join(first, 'blender.exe'), first, '5.0', '5.2')
  expect(await findBlender('win32')).toBe(inSteam)
  await steamLibraries(steam, steam, drive)
  const second = join(drive, 'steamapps', 'common', 'Blender'), onDrive = await put(join(second, 'blender.exe'), second, '5.10', '5.3')
  expect(await findBlender('win32')).toBe(onDrive)
})

test('on a Mac, Blender from Steam counts too', async () => {
  await computer()
  const steam = join(root, 'Library', 'Application Support', 'Steam'), drive = join(root, 'Steam Library')
  await steamLibraries(steam, steam, drive)
  const app = join(drive, 'steamapps', 'common', 'Blender', 'Blender.app', 'Contents')
  // This computer may have a real Blender in Applications.
  const blender = await put(join(app, 'MacOS', 'Blender'), join(app, 'Resources'), '99.0')
  expect(await findBlender('darwin')).toBe(blender)
})
