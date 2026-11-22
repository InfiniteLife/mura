const { mkdir, writeFile } = require('node:fs/promises')
const { join } = require('node:path')

// Existing interaction checks exercise enabled tools. Never probe the user's
// usual ComfyUI port during fixture startup; live checks choose their own URL.
module.exports = async function generationProfile(profile) {
  await mkdir(profile, { recursive: true })
  await writeFile(join(profile, 'tool-settings.json'), JSON.stringify({ showAll: false, imageGeneration: true }), { flag: 'wx' })
  await writeFile(join(profile, 'generation-settings.json'), JSON.stringify({
    comfyUrl: 'http://127.0.0.1:1', comfyInstallationId: '', comfyAutoStart: false, codexPath: '',
  }), { flag: 'wx' })
}
