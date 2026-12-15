// Wait for the native save/close handshake before releasing Playwright's debugger.
// Waiting for process exit first can deadlock with Electron waiting for disconnect.
async function closeWindow(app, page) {
  const closed = page.waitForEvent('close')
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close())
  await closed
  await app.close()
}
module.exports = { closeWindow }
