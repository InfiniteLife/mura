const { app, shell } = require('electron')
const { join } = require('node:path')
const { existsSync } = require('node:fs')
const repo = join(__dirname, '..')
app.setName('Mura shortcut setup')
app.setPath('userData', join(repo, '.cache/shortcut-setup-profile'))
app.whenReady().then(async () => {
  const { windowsLaunch } = await import('./windows-launch.mjs')
  const { shortcut } = windowsLaunch(repo, process.env.SystemRoot)
  for (const path of process.argv.slice(2)) {
    if (!shell.writeShortcutLink(path, existsSync(path) ? 'update' : 'create', shortcut)) throw new Error(`Could not update shortcut: ${path}`)
    console.log(`Updated ${path}`)
  }
  app.exit(0)
}).catch(error => { console.error(error); app.exit(1) })
