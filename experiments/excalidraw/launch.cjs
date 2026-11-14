const { spawn } = require('node:child_process')
const { join } = require('node:path')

async function serve(patched = false) {
  const { createServer } = await import('vite')
  const server = await createServer({ root: __dirname, configFile: join(__dirname, 'vite.config.js'), mode: patched ? 'patched' : 'development' })
  await server.listen()
  return server
}
exports.serve = serve
if (require.main === module) {
  const patched = process.argv.includes('--renderer-patch')
  serve(patched).then(server => {
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE
    const child = spawn(require('electron'), [__dirname, ...(patched ? ['--renderer-patch'] : [])], { env, stdio: 'inherit', windowsHide: true })
    child.on('error', async error => { console.error(error); await server.close(); process.exitCode = 1 })
    child.on('exit', async code => { await server.close(); process.exitCode = code || 0 })
    process.on('SIGINT', () => child.kill())
  }).catch(error => { console.error(error); process.exitCode = 1 })
}
