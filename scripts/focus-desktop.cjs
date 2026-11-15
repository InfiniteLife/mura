const { app } = require('electron')
const { join } = require('node:path')
app.setName('Mura')
app.setPath('userData', app.commandLine.getSwitchValue('user-data-dir') || join(app.getPath('appData'), 'Mura-Excalidraw-Development'))
// The existing app receives second-instance and focuses itself. A different
// profile (including the legacy app) must not intercept the desktop shortcut.
app.exit(app.requestSingleInstanceLock() ? 10 : 0)
