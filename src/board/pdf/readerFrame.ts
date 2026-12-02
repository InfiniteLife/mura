import { readerOrigin, readerUrl } from '../../shared/pdfReader'

export interface PdfPreview { png: string; width: number; height: number; pages: number }

export function startReader(host: HTMLElement, name: string, action: 'preview' | 'open', load: () => Promise<Uint8Array>) {
  const frame = document.createElement('iframe'), channel = new MessageChannel()
  frame.title = 'PDF: ' + name
  frame.setAttribute('sandbox', 'allow-scripts allow-same-origin')
  let disposed = false
  const ready = new Promise<PdfPreview | { ready: true }>((resolve, reject) => {
    channel.port1.onmessage = ({ data }) => data.error ? reject(new Error(data.error)) : resolve(data)
    frame.onerror = () => reject(new Error('Could not load the bundled PDF reader.'))
    frame.onload = async () => {
      try {
        const bytes = await load()
        if (!disposed) frame.contentWindow!.postMessage({ action, name, bytes }, readerOrigin, [channel.port2, bytes.buffer as ArrayBuffer])
      } catch (error) { reject(error) }
    }
  })
  frame.src = readerUrl; host.appendChild(frame)
  let timer: ReturnType<typeof setTimeout>
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(action === 'preview'
      ? `The first-page preview for "${name}" timed out. The PDF was not added; you can retry the import.`
      : 'The PDF reader did not respond. Close this tab and try again.')), 90_000)
  })
  return { frame, find: () => channel.port1.postMessage('find'), ready: Promise.race([ready, deadline]).finally(() => clearTimeout(timer)),
    close() { disposed = true; clearTimeout(timer); frame.remove(); channel.port1.close(); channel.port2.close() } }
}

export async function pdfPreview(name: string, bytes: Uint8Array) {
  const host = document.createElement('div')
  host.hidden = true; document.body.appendChild(host)
  const reader = startReader(host, name, 'preview', async () => bytes.slice())
  try {
    const result = await reader.ready
    if (!('png' in result)) throw new Error('The PDF reader did not produce a preview.')
    return result
  } finally { reader.close(); host.remove() }
}
