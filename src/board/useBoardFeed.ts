import { useEffect, useRef } from 'react'
import { CaptureUpdateAction, convertToExcalidrawElements } from '@excalidraw/excalidraw'
import type { BinaryFileData, ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'
import type { BoardBatch } from '../shared/boardFeed'

async function prepare(batch: BoardBatch) {
  const shapes: Parameters<typeof convertToExcalidrawElements>[0] = [], files: BinaryFileData[] = []
  for (const item of batch.items) {
    const position = { x: item.x, y: item.y }, customData = { muraFeedBatch: batch.id }
    if ('text' in item) {
      shapes.push({ type: 'text', ...position, customData, text: item.text, fontFamily: 2,
        fontSize: item.size, strokeColor: item.color })
    } else {
      const image = new Image(), id = crypto.randomUUID() as BinaryFileData['id']
      const dataURL = ('data:image/png;base64,' + item.png) as BinaryFileData['dataURL']
      image.src = dataURL
      await image.decode()
      const sourceWidth = image.naturalWidth, sourceHeight = image.naturalHeight
      files.push({ id, dataURL, mimeType: 'image/png', created: Date.now() })
      shapes.push({ type: 'image', ...position, fileId: id, status: 'saved', scale: [1, 1],
        width: item.width, height: item.width * sourceHeight / sourceWidth,
        customData: { ...customData, sourceWidth, sourceHeight, name: item.name } })
    }
  }
  return { elements: convertToExcalidrawElements(shapes), files }
}

export function useBoardFeed(api: ExcalidrawImperativeAPI | null, token: string | undefined,
  ready: () => boolean, error: (message: string) => void) {
  const idle = useRef(ready)
  idle.current = ready
  useEffect(() => {
    if (!api || !token) return
    let disposed = false, stamp = '', failure = ''
    let timer: ReturnType<typeof setTimeout>
    const current = () => !disposed && ready() && idle.current() && !api.getAppState().editingTextElement
    const poll = async () => {
      try {
        if (current()) {
          const result = await window.desktop.pollBoardFeed(token, stamp)
          if (!result || disposed) return
          const batch = result.batch
          const seen = () => api.getSceneElementsIncludingDeleted().some(e => e.customData?.muraFeedBatch === batch?.id)
          if (batch && current() && !seen()) {
            const { elements, files } = await prepare(batch)
            if (current() && !seen()) {
              api.addFiles(files)
              api.updateScene({ elements: [...api.getSceneElementsIncludingDeleted(), ...elements],
                captureUpdate: CaptureUpdateAction.IMMEDIATELY })
              if (batch.fit) api.scrollToContent(api.getSceneElements(), { fitToContent: true })
            }
          }
          if (current()) stamp = result.stamp
          failure = ''
        }
      } catch (e) {
        if (current() && failure !== String(e)) { failure = String(e); error('Board feed: ' + failure) }
      }
      if (!disposed) timer = setTimeout(poll, failure ? 10000 : 2000)
    }
    timer = setTimeout(poll, 500)
    return () => { disposed = true; clearTimeout(timer) }
  }, [api, token, error])
}
