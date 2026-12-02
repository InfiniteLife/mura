import { createHash } from 'node:crypto'
import { execFile } from 'node:child_process'
import { mkdir, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { CodexRpc } from '../generation/codexProtocol'
import { findCodex } from '../generation/codexExecutable'
import { readGenerationSettings } from '../generation/settings'
import { studioTools, type StudioTool } from '../../shared/tripoStudioSchema'
export { studioTools, type StudioTool } from '../../shared/tripoStudioSchema'

const endpoint = 'https://msapi.tripo3d.ai/mcp'
const scopes = ['openid', 'offline_access', 'asset:read', 'asset:download', 'asset:upload', 'asset:create', 'asset:edit', 'task:read', 'task:cancel']

const studioHome = (profile: string) => join(profile, 'tripo-studio-codex')

export async function hasStudioProfile(profile: string) {
  try { return (await stat(studioHome(profile))).isDirectory() }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false
    throw error
  }
}

async function studioLaunch(profile: string) {
  const home = studioHome(profile)
  const name = 'mura-tripo-' + createHash('sha256').update(home).digest('hex').slice(0, 16)
  const { settings } = await readGenerationSettings(profile)
  const executable = await findCodex(settings.codexPath)
  await mkdir(home, { recursive: true })
  const config = ['features.apps=false', 'features.plugins=false', 'mcp_oauth_credentials_store="keyring"',
    `mcp_servers.${name}.url="${endpoint}"`, `mcp_servers.${name}.oauth.client_id="studio-codex"`,
    `mcp_servers.${name}.enabled_tools=${JSON.stringify(studioTools)}`]
  const env: NodeJS.ProcessEnv = { ...process.env, CODEX_HOME: home }
  delete env.TRIPO_API_KEY
  delete env.OPENAI_API_KEY
  return { home, name, executable, args: config.flatMap(c => ['-c', c]), env }
}

export async function disconnectStudio(profile: string) {
  const { home, name, executable, args, env } = await studioLaunch(profile)
  try { await promisify(execFile)(executable, ['mcp', 'logout', name, ...args], { cwd: home, env, windowsHide: true, timeout: 30_000 }) }
  catch { throw new Error('Could not disconnect the Mura Studio account. Check your Codex installation.') }
}

// Codex owns PKCE and the OS keyring. No chat turn is started and no global MCP config is changed.
export class StudioConnection {
  private threadId?: string
  private constructor(private rpc: CodexRpc, private name: string, private home: string) {}

  static async open(profile: string) {
    const { home, name, executable, args, env } = await studioLaunch(profile)
    const rpc = new CodexRpc(executable, ['app-server', '--listen', 'stdio://', ...args], home, env)
    try {
      await rpc.request('initialize', { clientInfo: { name: 'mura', title: 'Mura', version: '0.1.0' }, capabilities: { experimentalApi: true } })
      rpc.notify('initialized')
      return new StudioConnection(rpc, name, home)
    } catch { await rpc.close(); throw new Error('Could not start the Codex MCP client. Update Codex and check its path in AI connections.') }
  }

  async catalog(withThread = false) {
    try {
      if (withThread && !this.threadId) {
        const session = await this.rpc.request('thread/start', { cwd: this.home, ephemeral: true, sandbox: 'read-only', approvalPolicy: 'never' })
        this.threadId = session.thread.id
      }
      const list = await this.rpc.request('mcpServerStatus/list', { serverName: this.name, threadId: this.threadId, detail: 'toolsAndAuthOnly' })
      const server = list.data.find((s: {name:string}) => s.name === this.name)
      if (!server || server.toolsError && server.authStatus !== 'notLoggedIn') throw new Error()
      return { signedIn: server.authStatus === 'oAuth', tools: server.tools as Record<string, {inputSchema: unknown; outputSchema?: unknown}> }
    } catch { throw new Error('Could not discover Tripo Studio tools. Check the network and update Codex before retrying.') }
  }

  async login(openBrowser: (url: string) => Promise<void>, signal: AbortSignal) {
    let done!: (ok: boolean) => void
    const completed = new Promise<boolean>(r => { done = r })
    const off = this.rpc.onNotification((method, p) => {
      if (method === 'mcpServer/oauthLogin/completed' && p.name === this.name) done(p.success === true)
      if (method === 'transport/error') done(false)
    })
    const abort = () => done(false)
    const timer = setTimeout(abort, 300_000)
    signal.addEventListener('abort', abort, { once: true })
    try {
      signal.throwIfAborted()
      const result = await this.rpc.request('mcpServer/oauth/login', { name: this.name, scopes, timeoutSecs: 300 })
      const url = new URL(result.authorizationUrl)
      if (url.origin !== 'https://oauth.tripo3d.ai' || url.pathname !== '/oauth2/auth' || url.username || url.password ||
          url.searchParams.get('client_id') !== 'studio-codex' || url.searchParams.get('code_challenge_method') !== 'S256') throw new Error()
      signal.throwIfAborted()
      await openBrowser(url.href)
      if (!await completed) throw new Error()
    } catch { throw new Error('Tripo Studio sign-in did not complete. Retry Connect and approve access in your browser.') }
    finally { clearTimeout(timer); off(); signal.removeEventListener('abort', abort) }
  }

  async call(tool: StudioTool, args: Record<string, unknown>, signal?: AbortSignal) {
    signal?.throwIfAborted()
    if (!this.threadId || !studioTools.includes(tool)) throw new Error('Tripo Studio tool is not available.')
    try { return await this.rpc.request('mcpServer/tool/call', { threadId: this.threadId, server: this.name, tool, arguments: args }) }
    catch { throw new Error('Tripo Studio did not return a confirmed response to ' + tool + '.') }
  }

  close() { return this.rpc.close() }
}
