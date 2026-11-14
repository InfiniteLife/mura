const { spawn } = require('node:child_process')
const { join } = require('node:path')

async function serve(patched = false) {
  const { createServer } = await import('vite')
  const server = await createServer({ root: __dirname, configFile: join(__dirname, 'vite.config.js'), mode: patched ? 'patched' : 'development' })
  await server.listen()
  return server
}
exports.serve = serve
function startDesktop(patched, userDataDir) {
  const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE
  // This is the user's GUI, not a background helper. SW_HIDE hides its first window.
  return spawn(require('electron'), [__dirname, ...(patched ? ['--renderer-patch'] : []),
    ...(userDataDir ? [`--user-data-dir=${userDataDir}`] : [])], { env, stdio: 'inherit', windowsHide: false })
}
exports.startDesktop = startDesktop
if (require.main === module) {
  const patched = process.argv.includes('--renderer-patch')
  serve(patched).then(server => {
    console.log(`[Mura] Opening the ${patched ? 'patched ' : ''}desktop trial. Close its window or press Ctrl+C to stop.`)
    const child = startDesktop(patched)
    child.on('error', async error => { console.error(error); await server.close(); process.exitCode = 1 })
    child.on('exit', async code => { await server.close(); process.exitCode = code || 0 })
    process.on('SIGINT', () => child.kill())
  }).catch(error => { console.error(error); process.exitCode = 1 })
}
