const assert = require('node:assert/strict')
const { join } = require('node:path')
const { tmpdir } = require('node:os')
const { _electron } = require('playwright')

async function launchBoard(profile, extra = [], repo = join(__dirname, '../..')) {
  const args = ['--verify-board', '--user-data-dir=' + profile, ...extra]
  const env = { ...process.env }
  delete env.ELECTRON_RUN_AS_NODE
  delete env.ELECTRON_RENDERER_URL
  delete env.MURA_LEGACY_BOARD
  if (!process.argv.includes('--installed-preview')) {
    return _electron.launch({ executablePath: require('electron'), args: [repo, ...args], env })
  }

  // Limit the app's environment, not the external test runner. This is not a clean VM.
  const mac = process.platform === 'darwin'
  const [program, app] = mac
    ? ['MacOS/Mura Preview', 'Resources/app'].map(path => join('/Applications/Mura Preview.app/Contents', path))
    : ['Mura.exe', 'resources/app'].map(path => join(env.LOCALAPPDATA, 'Programs/Mura Preview', path))
  for (const name of Object.keys(env)) {
    if (/^(path|node_.*|npm_.*|mura_.*|electron_.*)$/i.test(name)) delete env[name]
  }
  env.PATH = mac ? '/usr/bin:/bin:/usr/sbin:/sbin' : join(env.SystemRoot, 'System32') + ';' + env.SystemRoot
  env.ELECTRON_RENDERER_URL = 'about:blank'
  const instance = await _electron.launch({ executablePath: program, args, env, cwd: tmpdir() })
  try {
    const state = await instance.evaluate(({ app }) => [app.isPackaged, app.getAppPath(), app.getPath('userData')])
    assert.deepEqual(state, [true, app, profile])
    return instance
  } catch (error) {
    await instance.close()
    throw error
  }
}

module.exports = { launchBoard }
