import { describeTripo, reconcileTripoSettings, type TripoConfig } from '../../shared/tripoCatalog'
import { tripoImageConfig, withTripoImageMode } from '../../shared/tripoGeneration'
import { Control } from './StudioFields'

export function TripoImageSettings({ config: saved, hasImages, disabled, change }: {
  config: TripoConfig; hasImages: boolean; disabled: boolean; change: (config: TripoConfig) => void
}) {
  const config = tripoImageConfig(saved, hasImages)
  const descriptor = describeTripo(config), count = config.count ?? 1
  const update = (next: TripoConfig) => change(reconcileTripoSettings(next))
  return <fieldset className="tripo-panel" disabled={disabled}>
    <label className="tripo-field">Image mode<select aria-label="Tripo image mode" value={config.operation} disabled={hasImages}
      onChange={event => change(withTripoImageMode(config, event.target.value as 'text-to-image' | 'image-to-image'))}>
      <option value="text-to-image">Text to image</option><option value="image-to-image">Edit or fuse images</option></select></label>
    {hasImages && <p className="tripo-hint">Connected images select edit mode automatically. Disconnect all images to use Text to image.
      {saved.model !== config.model && ` Using ${config.model} because ${saved.model} cannot edit images.`}</p>}
    <label className="tripo-field">Model<select aria-label="Model" value={config.model ?? descriptor.models[0]} onChange={event => update({ ...config, model: event.target.value })}>
      {descriptor.models.map(model => <option key={model} value={model}>{model}</option>)}
    </select></label>
    <div className="tripo-field"><span>Output images</span><div role="group" aria-label="Output image count" className="tripo-count">
      {[1, 2, 3, 4].map(n => <button type="button" key={n} aria-pressed={count === n} onClick={() => update({ ...config, count: n })}>{n}</button>)}
    </div></div>
    <details className="tripo-options"><summary>Image settings ({descriptor.fields.length})</summary>
      {descriptor.fields.map(field => <Control key={field.key} field={field} value={config.settings[field.key]} set={value => {
        const settings = { ...config.settings }
        if (value === undefined) delete settings[field.key]; else settings[field.key] = value
        update({ ...config, settings })
      }} />)}
    </details>
    {descriptor.note && <p className="tripo-hint">{descriptor.note}</p>}
    <p className="tripo-charge">{count} API task{count === 1 ? '' : 's'}. Requires a Tripo API key in AI connections, even with Studio connected. Billed separately from Studio. {count > 1 ? 'Successful candidates are kept.' : ''}</p>
  </fieldset>
}
