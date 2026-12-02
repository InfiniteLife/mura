import { net, shell } from 'electron'
import { describeTripo, type TripoConfig } from '../../shared/tripoCatalog'
import { isDeepStrictEqual } from 'node:util'
import { studioContracts } from '../../shared/tripoStudioContracts'
import { StudioClient } from './studioClient'
import { hasStudioProfile, StudioConnection, type StudioTool } from './studioConnection'
import { record } from './clientHttp'

import { isStudioImageTask, studioStage, studioTool } from '../../shared/tripoStudioSteps'

export async function checkStudio(profile: string) {
  if (!await hasStudioProfile(profile)) return { signedIn: false, textToMesh: false, imageToMesh: false }
  const connection = await StudioConnection.open(profile)
  try {
    const { signedIn, tools } = await connection.catalog()
    const canDownload = !!tools.tripo_get_model_task && !!tools.tripo_get_model_asset
    return { signedIn, availableTools:Object.keys(tools).length, fullAccess:!!tools.tripo_export_model && !!tools.tripo_cancel_model_task, textToMesh: canDownload && !!tools.tripo_text_to_model,
      imageToMesh: canDownload && !!tools.tripo_image_to_model && !!tools.tripo_create_image_upload_grant }
  } finally { await connection.close() }
}

export async function signInStudio(profile: string, signal: AbortSignal) {
  const connection = await StudioConnection.open(profile)
  try {
    const {signedIn,tools}=await connection.catalog()
    if (!signedIn || !tools.tripo_export_model || !tools.tripo_cancel_model_task) await connection.login(url => shell.openExternal(url), signal)
  }
  finally { await connection.close() }
  return checkStudio(profile)
}

export async function openStudioClient(profile: string, config: TripoConfig, mode: 'start'|'resume'|'recover') {
  const connection = await StudioConnection.open(profile)
  try {
    const { signedIn, tools } = await connection.catalog(true)
    if (!signedIn) throw new Error('Connect your Tripo Studio account in AI connections > Tripo first.')
    const tool = studioTool(config.operation), image=isStudioImageTask(tool)
    const needed: StudioTool[] = image ? ['tripo_get_image_task','tripo_get_image_asset'] :
      ['tripo_get_model_task',tool==='tripo_text_to_motion'?'tripo_get_motion_asset':tool==='tripo_export_model'?'tripo_get_model_export':'tripo_get_model_asset']
    if (mode === 'start') {
      needed.push(tool)
      for (const slot of studioStage(config).slots) {
        if(slot.source==='file' && slot.kind==='mesh') needed.push('tripo_create_model_upload_grant')
        if(slot.source==='file' && slot.kind==='image') needed.push('tripo_create_image_upload_grant')
      }
    }
    if (mode === 'recover') needed.push(image?'tripo_get_image_task_by_idempotency_key':'tripo_get_model_task_by_idempotency_key')
    if (!needed.every(k => Object.hasOwn(tools, k))) throw new Error('Your Studio connection does not offer the required tools. Check Studio connection in AI connections > Tripo and authorize editing if available.')
    if (mode === 'start' && tool.endsWith('_to_model')) {
      const schema = tools[tool].inputSchema
      const version = record(schema) && record(schema.properties) && schema.properties.model_version
      // Studio now accepts a bounded version string. Keep Mura's reviewed
      // model list and still respect servers that advertise an explicit enum.
      const { description: _, ...constraints } = record(version) ? version : {}
      const supported = Array.isArray(constraints.enum) ? constraints.enum.includes(config.model)
        : isDeepStrictEqual(constraints, studioContracts.tripo_image_to_model.properties.model_version)
      if (!supported || !config.model || !describeTripo(config).models.includes(config.model)) {
        throw new Error('The connected Studio tool does not advertise this model version. No inputs were sent.')
      }
    }
    return { client: new StudioClient(connection.call.bind(connection), (url, init) => net.fetch(url instanceof URL ? url.href : url, init),tool), close: () => connection.close() }
  } catch (error) { await connection.close(); throw error }
}
