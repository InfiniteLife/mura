import { net, shell } from 'electron'
import type { TripoConfig } from '../../shared/tripoCatalog'
import { StudioClient } from './studioClient'
import { StudioConnection, type StudioTool } from './studioConnection'
import { record } from './clientHttp'

const modelingTool = (config: TripoConfig) => config.operation === 'studio-image-to-model' ? 'tripo_image_to_model' : 'tripo_text_to_model'

export async function checkStudio(profile: string) {
  const connection = await StudioConnection.open(profile)
  try {
    const { signedIn, tools } = await connection.catalog()
    const canDownload = !!tools.tripo_get_model_task && !!tools.tripo_get_model_asset
    return { signedIn, textToMesh: canDownload && !!tools.tripo_text_to_model,
      imageToMesh: canDownload && !!tools.tripo_image_to_model && !!tools.tripo_create_image_upload_grant }
  } finally { await connection.close() }
}

export async function signInStudio(profile: string, signal: AbortSignal) {
  const connection = await StudioConnection.open(profile)
  try {
    if (!(await connection.catalog()).signedIn) await connection.login(url => shell.openExternal(url), signal)
  }
  finally { await connection.close() }
  return checkStudio(profile)
}

export async function openStudioClient(profile: string, config: TripoConfig, mode: 'start'|'resume'|'recover') {
  const connection = await StudioConnection.open(profile)
  try {
    const { signedIn, tools } = await connection.catalog(true)
    if (!signedIn) throw new Error('Connect your Tripo Studio account in Settings > Tools > Tripo first.')
    const tool = modelingTool(config)
    const needed: StudioTool[] = ['tripo_get_model_task', 'tripo_get_model_asset']
    if (mode === 'start') {
      needed.push(tool)
      if (tool === 'tripo_image_to_model') needed.push('tripo_create_image_upload_grant')
    }
    if (mode === 'recover') needed.push('tripo_get_model_task_by_idempotency_key')
    if (!needed.every(k => Object.hasOwn(tools, k))) throw new Error('Your Studio connection does not offer the required tools for this action.')
    if (mode === 'start') {
      const schema = tools[tool].inputSchema
      const version = record(schema) && record(schema.properties) && schema.properties.model_version
      if (!record(version) || !Array.isArray(version.enum) || !version.enum.includes(config.model)) {
        throw new Error('The connected Studio tool does not advertise this model version. No inputs were sent.')
      }
    }
    return { client: new StudioClient(connection.call.bind(connection), (url, init) => net.fetch(url instanceof URL ? url.href : url, init)), close: () => connection.close() }
  } catch (error) { await connection.close(); throw error }
}
