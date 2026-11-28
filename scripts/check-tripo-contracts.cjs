const assert = require('node:assert/strict')
const { mkdtemp, rm, rmdir } = require('node:fs/promises')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { buildSync } = require('esbuild')

// Explicit, read-only check using the existing Mura login. Never calls a Studio tool.
async function check() {
  const root=join(__dirname,'..'),temp=await mkdtemp(join(tmpdir(),'mura-studio-schema-'))
  const bundle=join(temp,'probe.cjs')
  let connection
  try {
    buildSync({stdin:{contents:"export {StudioConnection} from './src/main/tripo/studioConnection'; export {studioContracts} from './src/shared/tripoStudioContracts'",resolveDir:root},
      bundle:true,platform:'node',format:'cjs',outfile:bundle})
    const {StudioConnection,studioContracts}=require(bundle)
    connection=await StudioConnection.open(join(process.env.APPDATA,'Mura-Excalidraw-Development'))
    const {signedIn,tools}=await connection.catalog(true)
    assert(signedIn,'Sign in through Mura before checking contracts.')
    const expected=Object.keys(studioContracts)
    for(const k of expected) {
      assert(tools[k],k+' not available: check permissions in Settings > Tools.')
      const live=JSON.parse(JSON.stringify(tools[k].inputSchema,(k,v)=>k==='description'||k==='additionalProperties'&&v===false?undefined:v))
      assert.deepEqual(live,studioContracts[k],k+' inputs changed; review the provider contract.')
    }
    console.log('PASS: '+expected.length+' reviewed input contracts match authenticated Studio discovery; no asset or task calls.')
  } finally { if(connection)await connection.close();await rm(bundle,{force:true});await rmdir(temp) }
}
check().catch(e=>{console.error(e.message);process.exitCode=1})
