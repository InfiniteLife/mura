import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types'
import type { BinaryFiles } from '@excalidraw/excalidraw/types'
import { Icon } from './Icon'

export function ItemDetails({ elements, files, close, copy }: { elements: readonly ExcalidrawElement[]; files: BinaryFiles; close: () => void; copy: () => void }) {
  const item = elements.length === 1 ? elements[0] : null, file = item?.type === 'image' && item.fileId ? files[item.fileId] : undefined
  const format = (n: number) => Number.isInteger(n) ? String(n) : n.toFixed(1)
  return <aside className="item-details" aria-label="Item details">
    <div className="details-heading"><span>Item details</span><button className="icon-button" aria-label="Close details" onClick={close}><Icon name="close" size={16} /></button></div>
    {!item ? <div className="details-empty"><Icon name="details" size={32} /><h2>{elements.length ? `${elements.length} items selected` : 'A closer look'}</h2><p>{elements.length ? 'Select one item to inspect its properties.' : 'Select an image or a note to see its details here.'}</p></div> : <div className="details-body">
      <span className="eyebrow">{item.customData?.muraNote ? 'NOTE CARD' : item.type.toUpperCase()}</span>
      {file && <div className="asset-preview"><img src={file.dataURL} alt={item.customData?.name || 'Selected reference'} /></div>}
      <h2>{item.customData?.name || (item.customData?.muraNote ? 'Note' : item.type === 'text' ? 'Text' : 'Selected item')}</h2>
      {item.type === 'text' && <p className="note-excerpt">{item.text}</p>}
      <dl>
        {file && <><dt>Original size</dt><dd>{item.customData?.sourceWidth && item.customData?.sourceHeight ? `${item.customData.sourceWidth} × ${item.customData.sourceHeight} px` : 'Not recorded'}</dd>
          <dt>Format</dt><dd>{file.mimeType.replace('image/', '').toUpperCase()}</dd><dt>Source quality</dt><dd className="quality">Original bytes retained</dd></>}
        <dt>Displayed size</dt><dd>{format(item.width)} × {format(item.height)} units</dd>
        <dt>Position</dt><dd>{format(item.x)}, {format(item.y)}</dd><dt>Rotation</dt><dd>{format(item.angle * 180 / Math.PI)}°</dd>
        <dt>Opacity</dt><dd>{item.opacity}%</dd>
      </dl>
      {file?.mimeType === 'image/png' && <button className="details-copy" onClick={copy}>Copy original PNG</button>}
      <div className="details-tip">{file ? 'Resizing on the board never reduces the resolution of your original image.' : 'Double-click text to edit. Drag the item to arrange it on the board.'}</div>
      <details className="technical-details"><summary>Item identity</summary><code>{item.id}</code></details>
    </div>}
  </aside>
}
