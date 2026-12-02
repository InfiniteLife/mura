const hiddenFrameArgs = ['--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding',
  '--disable-background-timer-throttling', '--disable-features=CalculateNativeWinOcclusion']

async function enableHiddenFrames(page) {
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true })
  // Chromium otherwise falls back to 1 Hz while hidden. Discard the tiny frames locally.
  cdp.on('Page.screencastFrame', ({ sessionId }) => { void cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {}) })
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 1, maxWidth: 2, maxHeight: 2, everyNthFrame: 1 })
  return cdp
}
module.exports = { hiddenFrameArgs, enableHiddenFrames }
