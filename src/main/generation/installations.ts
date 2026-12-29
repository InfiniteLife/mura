import { createHash } from 'node:crypto'
import { readFile, stat } from 'node:fs/promises'
import { basename, dirname, join, resolve } from 'node:path'
import { atomicWrite, optionalText } from '../projectStore'
import type { ComfyInstallation } from '../../shared/generation'

export interface NativeComfyInstallation extends ComfyInstallation { python: string }
export interface ComfyLocations { appRoot: string; appData: string; userData: string }
async function isFile(path: string) { try { return (await stat(path)).isFile() } catch { return false } }

export async function detectComfyFolder(folder: string): Promise<NativeComfyInstallation> {
  const root = resolve(folder)
  const directory = await isFile(join(root, 'main.py')) ? root
    : await isFile(join(root, 'ComfyUI/main.py')) ? join(root, 'ComfyUI')
    : await isFile(join(root, 'ComfyUI_windows_portable/ComfyUI/main.py')) ? join(root, 'ComfyUI_windows_portable/ComfyUI') : ''
  if (!directory) throw new Error('This folder does not contain ComfyUI. Choose the folder containing main.py, or its portable installation folder.')
  const parent = dirname(directory)
  const candidates = [join(directory, '.venv/Scripts/python.exe'), join(parent, '.venv/Scripts/python.exe'),
    join(parent, 'python_embeded/python.exe'), join(parent, 'comfy-venv/Scripts/python.exe'),
    ...[directory, parent].flatMap(folder => ['.venv/bin/python', 'venv/bin/python'].map(python => join(folder, python)))]
  let python = ''
  for (const path of candidates) if (await isFile(path)) { python = path; break }
  if (!python) throw new Error('ComfyUI was found, but its Python environment was not. Use a venv or portable installation, or connect to its running server instead.')
  const studio = basename(parent).toLowerCase() === '3dgenstudio' && python === join(parent, 'comfy-venv/Scripts/python.exe')
  const mura = basename(parent).toLowerCase() === 'muracomfyui' || basename(parent) === 'ComfyUI_windows_portable' && basename(dirname(parent)).toLowerCase() === 'muracomfyui'
  return { id: `local-${createHash('sha256').update(directory.toLowerCase()).digest('hex').slice(0, 20)}`,
    name: studio ? '3D Gen Studio' : mura ? 'Mura ComfyUI' : basename(root), directory, python, suggestedUrl: `http://127.0.0.1:${mura ? 8190 : 8188}`,
    modelDirectory: studio ? join(parent, 'comfy-data/models') : join(directory, 'models') }
}

async function chosenFolders(userData: string): Promise<string[]> {
  const text = await optionalText(join(userData, 'comfy-installations.json'))
  if (text === null) return []
  const value: unknown = JSON.parse(text)
  if (!Array.isArray(value) || value.length > 20 || value.some(v => typeof v !== 'string' || v.length > 4096)) throw new Error('Saved ComfyUI installations are unreadable. Check comfy-installations.json in Mura preferences.')
  return value
}

export async function discoverComfyInstallations(locations: ComfyLocations): Promise<NativeComfyInstallation[]> {
  const folders = [join(locations.appData, '3DGenStudio/comfyui'), join(locations.appRoot, '.cache/comfyui'), ...await chosenFolders(locations.userData)]
  const found = new Map<string, NativeComfyInstallation>()
  for (const folder of folders) {
    // Only known locations and explicitly selected folders, never a disk scan.
    if (!await isFile(join(folder, 'main.py')) && !await isFile(join(folder, 'ComfyUI/main.py'))) continue
    try {
      const entry = await detectComfyFolder(folder)
      if (entry.directory === join(locations.appRoot, '.cache/comfyui')) { entry.name = 'Mura local ComfyUI'; entry.suggestedUrl = 'http://127.0.0.1:8190' }
      found.set(entry.id, entry)
    } catch { /* Incomplete layouts are not offered as startable installations. */ }
  }
  return [...found.values()]
}

export async function rememberComfyFolder(locations: ComfyLocations, folder: string) {
  const entry = await detectComfyFolder(folder), previous = await chosenFolders(locations.userData)
  const folders = [...new Set([...previous, entry.directory])]
  if (folders.length > 20) throw new Error('At most 20 ComfyUI installations can be registered.')
  await atomicWrite(join(locations.userData, 'comfy-installations.json'), JSON.stringify(folders, null, 2) + '\n')
  return entry
}

export async function resolveComfyInstallation(locations: ComfyLocations, id: string) {
  const entry = (await discoverComfyInstallations(locations)).find(value => value.id === id)
  if (!entry) throw new Error('The selected ComfyUI installation is no longer available. Open AI connections and choose an installation again.')
  return entry
}

export async function comfyLaunchArguments(installation: NativeComfyInstallation, url: string, data: string): Promise<string[]> {
  const cli = await readFile(join(installation.directory, 'comfy/cli_args.py'), 'utf8')
  if (!cli.includes('--models-directory')) throw new Error('This ComfyUI version cannot select its model folder safely. Start it externally and choose Running server, or update it through its owning application.')
  return [join(installation.directory, 'main.py'), '--listen', '127.0.0.1', '--port', new URL(url).port || '80',
    '--disable-auto-launch', '--offline', '--models-directory', installation.modelDirectory,
    '--input-directory', join(data, 'input'), '--output-directory', join(data, 'output'),
    '--user-directory', join(data, 'user'), '--temp-directory', join(data, 'temp')]
}
