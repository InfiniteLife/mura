import { useEffect, useRef, useState } from 'react'
import { cacheSettingRanges, defaultCacheSettings, type CacheSettings } from '../shared/cacheSettings'

const fields: { key: keyof CacheSettings; label: string; help: string }[] = [
  { key: 'boardCount', label: 'Cached boards', help: 'Includes the active board. Set to 1 to reload when switching boards.' },
  { key: 'imageMemoryMiB', label: 'Ready-to-display images (MiB)', help: 'Estimated memory for original images and decoded copies. Set to 0 to disable retention between boards.' },
  { key: 'fileMemoryMiB', label: 'Cached file data (MiB)', help: 'Avoids rereading unchanged originals from disk. Set to 0 to disable this cache.' },
  { key: 'fileCount', label: 'Cached image files', help: 'Maximum entries in the file cache. Least-recently-used files are removed first. Set to 0 to disable it.' },
]

export function CacheSettingsDialog({ settings, warning, error, close, submit }: {
  settings: CacheSettings; warning: string; error: string; close: () => void; submit: (value: CacheSettings) => Promise<boolean>
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [value, setValue] = useState(settings), [pending, setPending] = useState(false), [failed, setFailed] = useState(false)
  useEffect(() => { dialog.current?.showModal() }, [])
  return <dialog ref={dialog} className="entry-dialog cache-settings-dialog" aria-label="Cache settings" onCancel={event => { if (pending) event.preventDefault(); else close() }}>
    <form onSubmit={async event => {
      event.preventDefault(); setPending(true); setFailed(false)
      try { if (await submit(value)) close(); else setFailed(true) } finally { setPending(false) }
    }}>
      <span className="eyebrow">THIS COMPUTER</span><h2>Cache settings</h2>
      <p>Keep more images ready for faster tab switching, or lower the limits to use less memory. Original image quality and saved boards are unchanged.</p>
      {warning && <p role="alert" className="entry-error">{warning}</p>}
      {failed && <p role="alert" className="entry-error">{error || 'Could not save cache settings. Your previous limits are unchanged.'}</p>}
      <div className="cache-settings-grid">{fields.map(({ key, label, help }, index) => <label key={key}>{label}
        <input type="number" aria-label={label} autoFocus={index === 0} required step={1} min={cacheSettingRanges[key].min} max={cacheSettingRanges[key].max}
          disabled={pending} value={Number.isNaN(value[key]) ? '' : value[key]} aria-describedby={`cache-help-${key}`} onChange={event => setValue({ ...value, [key]: event.target.valueAsNumber })} />
        <small id={`cache-help-${key}`}>{help}</small>
      </label>)}</div>
      <p className="cache-settings-note">Image limits take effect on the next board switch. Exceeding either image limit resets the inactive cache as a group. The active board can exceed its budget; these are not total app memory caps.</p>
      <div className="dialog-actions"><button type="button" className="restore-defaults" disabled={pending} onClick={() => setValue({ ...defaultCacheSettings })}>Restore defaults</button>
        <button type="button" disabled={pending} onClick={close}>Cancel</button><button className="primary" disabled={pending}>Apply</button></div>
    </form>
  </dialog>
}
