export class SaveCoordinator<T> {
  private revision = 0
  private saved = 0
  private timer?: ReturnType<typeof setTimeout>
  private active?: Promise<void>
  private disposed = false
  constructor(private read: () => T, private write: (value: T) => Promise<void>,
    private status: (message: string, error?: string) => void) {}
  get dirty() { return this.revision !== this.saved }
  changed() {
    this.disposed = false
    this.revision++
    this.status('Unsaved changes')
    clearTimeout(this.timer)
    this.timer = setTimeout(() => { void this.saveOnce().catch(() => {}) }, 800)
  }
  private async saveOnce() {
    if (this.active) return this.active
    if (!this.dirty) return
    const revision = this.revision
    let succeeded = false
    this.status('Saving...')
    this.active = Promise.resolve().then(() => this.write(this.read())).then(() => {
      succeeded = true
      this.saved = revision
      this.status(this.dirty ? 'Unsaved changes' : 'Saved')
    }).catch(error => {
      clearTimeout(this.timer)
      this.status('Save failed', String(error)); throw error
    }).finally(() => {
      this.active = undefined
      if (succeeded && this.dirty && !this.disposed) {
        clearTimeout(this.timer)
        this.timer = setTimeout(() => { void this.saveOnce().catch(() => {}) }, 800)
      }
    })
    return this.active
  }
  async flush() {
    clearTimeout(this.timer)
    if (this.active) await this.active
    while (this.dirty) await this.saveOnce()
    clearTimeout(this.timer)
  }
  async settle() { await this.active?.catch(() => {}) }
  dispose() { this.disposed = true; clearTimeout(this.timer) }
}
