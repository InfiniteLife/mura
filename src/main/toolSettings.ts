import { mkdir, readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { imageGenerationEnabled, tripoEnabled, validateToolSettings, type ToolSettings } from '../shared/toolSettings'
import { atomicWrite, optionalText } from './projectStore'

type Preferences = { settings: ToolSettings; warning?: string }
const serialize = (settings: ToolSettings) => JSON.stringify(settings, null, 2) + '\n'
// Earlier Mura launches created generation-jobs even without a project. Chromium's
// own profile files can appear during this launch, so they are not upgrade evidence.
const previousMuraEntries = new Set(['generation-jobs', 'generation-settings.json', 'last-project.json', 'project-views',
  'cache-settings.json', 'workflow-library.json', 'comfy-installations.json', 'comfy-setup-last.json', 'mesh-previews-v1'])

export class ToolPreferences {
  private saving = false
  private turningOff = false
  private activeCommands = 0
  private stoppingTripo = false
  private tripoCommands = 0
  private constructor(private path: string, private value: Preferences) {}

  static async open(root: string) {
    const path = join(root, 'tool-settings.json')
    try {
      await mkdir(root, { recursive: true })
      let text = await optionalText(path)
      if (text === null) {
        const entries = await readdir(root)
        const settings = { showAll: false, imageGeneration: entries.some(entry => previousMuraEntries.has(entry)) }
        // Resolve this once, before a fresh user creates their first project. An
        // initializer must never replace a settings file that appeared meanwhile.
        try { await writeFile(path, serialize(settings), { flag: 'wx', flush: true }); return new ToolPreferences(path, { settings }) }
        catch (error) {
          if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
          text = await optionalText(path)
          if (text === null) throw new Error('Tool settings changed while opening Mura.')
        }
      }
      return new ToolPreferences(path, { settings: validateToolSettings(JSON.parse(text)) })
    } catch (error) {
      return new ToolPreferences(path, { settings: { showAll: false, imageGeneration: false },
        warning: `Tool settings could not be read or initialized. Image generation is off. Review and save your choices in Tools. ${String(error)}` })
    }
  }

  get current() { return this.value }
  get generationEnabled() { return !this.turningOff && imageGenerationEnabled(this.value.settings) }

  async useGeneration<T>(command: () => T): Promise<Awaited<T>> {
    if (!this.generationEnabled) throw new Error('Image generation is off. Enable it in Tools to use this action.')
    this.activeCommands++
    try { return await command() } finally { this.activeCommands-- }
  }

  async useTripo<T>(command:()=>T):Promise<Awaited<T>> {
    if (this.stoppingTripo || !tripoEnabled(this.value.settings)) throw new Error('Enable Tripo in Settings > Tools first.')
    this.tripoCommands++
    try { return await command() } finally { this.tripoCommands-- }
  }

  async save(value: unknown, assertGenerationIdle: () => void, assertTripoIdle = () => {}): Promise<ToolSettings> {
    const settings = validateToolSettings(value)
    if (this.saving) throw new Error('Tool settings are being saved. Wait before changing them again.')
    const disablingTripo = tripoEnabled(this.value.settings) && !tripoEnabled(settings)
    if (disablingTripo) {
      assertTripoIdle()
      if (this.tripoCommands) throw new Error('Wait for the current Tripo action before turning it off.')
    }
    if (this.generationEnabled && !imageGenerationEnabled(settings)) {
      assertGenerationIdle()
      if (this.activeCommands) throw new Error('Wait for the current image generation or setup action to finish before turning it off.')
      this.turningOff = true
    }
    this.saving = true
    this.stoppingTripo = disablingTripo
    try {
      await atomicWrite(this.path, serialize(settings))
      this.value = { settings }; return settings
    } finally { this.saving = false; this.turningOff = false; this.stoppingTripo = false }
  }
}
