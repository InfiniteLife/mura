import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { createInterface } from 'node:readline'

export class CodexRpc {
  private child: ChildProcessWithoutNullStreams
  private nextId = 0
  private failure: Error | null = null
  private pending = new Map<number, { resolve(value: any): void; reject(error: Error): void; timer: NodeJS.Timeout }>()
  private listeners = new Set<(method: string, params: any) => void>()
  private stopped: Promise<void>

  constructor(executable: string, args: string[], cwd: string, env = process.env) {
    this.child = spawn(executable, args, { cwd, env, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] })
    this.stopped = new Promise(resolve => this.child.once('close', () => resolve()))
    this.child.on('error', error => this.fail(error))
    this.child.stdin.on('error', error => this.fail(error))
    this.child.on('exit', code => this.fail(new Error(`Codex exited (${code ?? 'interrupted'}).`)))
    // Drain diagnostics without leaking credentials or filling the child pipe.
    this.child.stderr.resume()
    createInterface({ input: this.child.stdout }).on('line', line => {
      let message: any
      try { message = JSON.parse(line) } catch { this.fail(new Error('Codex returned an invalid protocol message.')); return }
      const request = this.pending.get(message.id)
      if (request) {
        clearTimeout(request.timer); this.pending.delete(message.id)
        if (message.error) request.reject(new Error(message.error.message || JSON.stringify(message.error)))
        else request.resolve(message.result)
      } else if (message.id !== undefined && message.method) {
        this.child.stdin.write(JSON.stringify({ id: message.id, error: { code: -32601, message: 'Mura image generation does not permit interactive tool approvals.' } }) + '\n')
      } else if (message.method) for (const listener of this.listeners) listener(message.method, message.params)
    })
  }
  private fail(error: Error) {
    if (this.failure) return
    this.failure = error
    for (const request of this.pending.values()) { clearTimeout(request.timer); request.reject(error) }
    this.pending.clear()
    for (const listener of this.listeners) listener('transport/error', { message: error.message })
  }
  request(method: string, params: unknown): Promise<any> {
    if (this.failure) return Promise.reject(this.failure)
    return new Promise((resolve, reject) => {
      const id = ++this.nextId
      const timer = setTimeout(() => { this.pending.delete(id); reject(new Error(`Codex did not respond to ${method}.`)) }, 30000)
      this.pending.set(id, { resolve, reject, timer })
      this.child.stdin.write(JSON.stringify({ id, method, params }) + '\n')
    })
  }
  notify(method: string, params?: unknown) { if (!this.failure) this.child.stdin.write(JSON.stringify({ method, params }) + '\n') }
  onNotification(callback: (method: string, params: any) => void): () => void {
    this.listeners.add(callback); return () => this.listeners.delete(callback)
  }
  async close(): Promise<void> {
    this.child.stdin.end()
    const timer = setTimeout(() => this.child.kill(), 1000)
    await this.stopped
    clearTimeout(timer)
  }
}
