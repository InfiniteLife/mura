import { useEffect, useRef, useState } from 'react'
import { cacheSettingRanges, defaultCacheSettings, type CacheSettings } from '../shared/cacheSettings'
import { imageGenerationEnabled, tripoEnabled, type ToolSettings } from '../shared/toolSettings'
import type { useBoardMcp } from './mcp/useBoardMcp'
import type { Sharing } from '../shared/boardMcp'
import { sharingLabels } from '../shared/agentAccess'

const sections = ['Tools', 'Cache', 'Agents'] as const

const fields: { key: keyof CacheSettings; label: string; help: string }[] = [
  { key: 'boardCount', label: 'Cached boards', help: 'Includes the active board. Set to 1 to reload when switching boards.' },
  { key: 'imageMemoryMiB', label: 'Ready-to-display images (MiB)', help: 'Keeps recently viewed images ready when you pan back or switch tabs. Set to 0 to stop retaining offscreen originals on image-heavy boards.' },
  { key: 'fileMemoryMiB', label: 'Cached file data (MiB)', help: 'Avoids rereading unchanged originals from disk. Set to 0 to disable this cache.' },
  { key: 'fileCount', label: 'Cached image files', help: 'Maximum entries in the file cache. Least-recently-used files are removed first. Set to 0 to disable it.' },
]

export function WorkbenchSettingsDialog({ settings, warning, error, close, submit, toolSettings, toolWarning, saveTools, connections, mcp, initialSection }: {
  initialSection: 'Tools' | 'Agents'
  mcp: ReturnType<typeof useBoardMcp>
  settings: CacheSettings; warning: string; error: string; close: () => void; submit: (value: CacheSettings) => Promise<boolean>
  toolSettings: ToolSettings | null; toolWarning: string; saveTools: (value: ToolSettings) => Promise<boolean>
  connections: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [section, setSection] = useState<typeof sections[number]>(initialSection)
  const [value, setValue] = useState(settings), [pending, setPending] = useState(false), [failed, setFailed] = useState(false)
  const [toolFailed, setToolFailed] = useState(false)
  useEffect(() => { dialog.current?.showModal() }, [])
  async function changeTools(next: ToolSettings) {
    if (pending) return
    setPending(true); setToolFailed(false)
    try { setToolFailed(!await saveTools(next)) } finally { setPending(false) }
  }
  return <dialog ref={dialog} className="entry-dialog cache-settings-dialog" aria-label="Settings" onCancel={event => { if (pending) event.preventDefault(); else close() }}>
    <span className="eyebrow">THIS COMPUTER</span><h2>Settings</h2>
    <div className="settings-sections" role="tablist" aria-label="Settings sections">
      {sections.map((name, i) => <button type="button" key={name} role="tab" id={'settings-tab-' + name}
        aria-selected={section === name} aria-controls={'settings-panel-' + name} tabIndex={section === name ? 0 : -1} disabled={pending}
        onClick={() => setSection(name)} onKeyDown={event => {
          if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
          event.preventDefault()
          const next = event.key === 'Home' ? sections[0] : event.key === 'End' ? sections[sections.length - 1]
            : sections[(i + (event.key === 'ArrowRight' ? 1 : -1) + sections.length) % sections.length]
          setSection(next); dialog.current?.querySelector<HTMLButtonElement>('#settings-tab-' + next)?.focus()
        }}>{name}</button>)}
    </div>
    <section role="tabpanel" id="settings-panel-Agents" aria-labelledby="settings-tab-Agents" hidden={section !== 'Agents'}>
      <p>Connecting an agent is optional. Saved projects default to <strong>Read and append</strong> for local agents. This permission does not start an agent or send your work to an AI service.</p>
      {mcp.failure && <p className="entry-error" role="alert">{mcp.failure}</p>}
      {mcp.script ? <>
        <label>Agent access<select disabled={pending} value={mcp.mode} onChange={event => {
          setPending(true)
          void mcp.configure(event.target.value as Sharing).finally(() => setPending(false))
        }}>
          {Object.entries(sharingLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select></label>
        <p>Connected agents can read text and previews from every saved board in the open project. Read and append lets them add sections and arrows to the active board.</p>
        <p>Read and append to any board also lets agents save new sections on inactive boards without switching tabs. These do not enter undo history. Select and delete the group on its board to remove it.</p>
        <p>An agent may send board content to its AI provider. Choose <strong>Off</strong> to block access. Mura remembers this choice for this project on this computer.</p>
        <label>One-time Codex setup<input readOnly value={'codex mcp add mura -- node "' + mcp.script + '"'} onFocus={event => event.currentTarget.select()} /></label>
        <small>Run this command in a terminal, then start a new agent session.</small>
      </> : !mcp.failure && <p>Open a saved project to change agent access or see setup instructions.</p>}
      <div className="dialog-actions"><button type="button" className="primary" disabled={pending} onClick={close}>Done</button></div>
    </section>
    <section role="tabpanel" id="settings-panel-Tools" aria-labelledby="settings-tab-Tools" hidden={section !== 'Tools'}>
      <p>AI tools are optional. You can use boards, notes, PDFs and image stacks without an account. These choices apply only on this computer. Manage agent access separately under Agents.</p>
      {toolWarning && <p role="alert" className="entry-error">{toolWarning}</p>}
      {toolFailed && <p role="alert" className="entry-error">{error || 'Could not change tools. Your previous settings are still in use.'}</p>}
      <label className="tool-choice">
        <input type="checkbox" aria-label="Image generation" aria-describedby="generation-tool-help" checked={!!toolSettings && imageGenerationEnabled(toolSettings)}
          disabled={pending || !toolSettings || toolSettings.showAll} onChange={e => toolSettings && void changeTools({ ...toolSettings, imageGeneration: e.target.checked })} />
        <span><strong>Image generation</strong><small id="generation-tool-help">Create and edit images with Codex or ComfyUI. Turning this off keeps existing images, generators, and connections on the board.</small></span>
      </label>
      <label className="tool-choice">
        <input type="checkbox" aria-label="Show all Mura tools" aria-describedby="all-tools-help" checked={toolSettings?.showAll ?? false} disabled={pending || !toolSettings}
          onChange={e => toolSettings && void changeTools({ ...toolSettings, showAll: e.target.checked })} />
        <span><strong>Show all Mura tools</strong><small id="all-tools-help">Show every built-in tool, including future additions. Nothing is installed or run by this switch. Turn it off to return to your individual choices.</small></span>
      </label>
      <label className="tool-choice"><input type="checkbox" aria-label="Tripo" checked={!!toolSettings && tripoEnabled(toolSettings)}
        disabled={pending || !toolSettings || toolSettings.showAll} onChange={e=>toolSettings && void changeTools({...toolSettings,tripo:e.target.checked})}/>
        <span><strong>Tripo</strong><small>Use Studio MCP for image, mesh and animation tasks, or a developer API key for image generation and 3D steps. Board items remain when the tool is off.</small></span></label>
      <div className="dialog-actions">
        {toolSettings && (tripoEnabled(toolSettings) || imageGenerationEnabled(toolSettings)) && <button type="button" className="restore-defaults" disabled={pending} aria-haspopup="dialog" onClick={connections}>AI connections...</button>}
        {toolWarning && toolSettings && <button className="restore-defaults" disabled={pending} onClick={() => void changeTools({ showAll: false, imageGeneration: false })}>Keep tools off</button>}
        <button type="button" className="primary" disabled={pending} onClick={close}>Done</button>
      </div>
    </section>
    <form role="tabpanel" id="settings-panel-Cache" aria-labelledby="settings-tab-Cache" hidden={section !== 'Cache'} onSubmit={async event => {
      event.preventDefault(); setPending(true); setFailed(false)
      try { if (await submit(value)) close(); else setFailed(true) } finally { setPending(false) }
    }}>
      <p>Keep more images ready for faster tab switching, or lower the limits to use less memory. Original image quality and saved boards are unchanged.</p>
      {warning && <p role="alert" className="entry-error">{warning}</p>}
      {failed && <p role="alert" className="entry-error">{error || 'Could not save cache settings. Your previous limits are unchanged.'}</p>}
      <div className="cache-settings-grid">{fields.map(({ key, label, help }, index) => <label key={key}>{label}
        <input type="number" aria-label={label} required step={1} min={cacheSettingRanges[key].min} max={cacheSettingRanges[key].max}
          disabled={pending} value={Number.isNaN(value[key]) ? '' : value[key]} aria-describedby={`cache-help-${key}`} onChange={event => setValue({ ...value, [key]: event.target.valueAsNumber })} />
        <small id={`cache-help-${key}`}>{help}</small>
      </label>)}</div>
      <p className="cache-settings-note">On image-heavy boards the image budget applies immediately. Other board retention limits apply on the next switch. Visible originals keep their full quality even when they exceed the budget; this is not a total app memory limit.</p>
      <div className="dialog-actions"><button type="button" className="restore-defaults" disabled={pending} onClick={() => setValue({ ...defaultCacheSettings })}>Restore defaults</button>
        <button type="button" disabled={pending} onClick={close}>Cancel</button><button className="primary" disabled={pending}>Apply</button></div>
    </form>
  </dialog>
}
