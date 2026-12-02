import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react'
import type { PdfCard } from '../../shared/pdf'
import { startReader } from './readerFrame'

export function PdfTab({ card, token, active }: { card: PdfCard; token: string | null; active: boolean }) {
  const host = useRef<HTMLDivElement>(null), reader = useRef<ReturnType<typeof startReader> | null>(null)
  const [problem, setProblem] = useState(''), [attempt, retry] = useState(0)
  const load = useEffectEvent(() => window.desktop.pdf.read(token, card.hash))
  const focus = useEffectEvent(() => { if (active) reader.current?.frame.focus() })
  useEffect(() => {
    let alive = true
    setProblem('')
    const opened = startReader(host.current!, card.name, 'open', load)
    reader.current = opened
    void opened.ready.then(() => { if (alive) focus() }).catch(e => { if (alive) setProblem(String(e)) })
    return () => { alive = false; opened.close(); reader.current = null }
  }, [card.hash, attempt])
  useLayoutEffect(() => {
    if (!active) return
    reader.current?.frame.focus()
    const key = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.code === 'KeyF' && !document.querySelector('dialog[open]')) {
        e.preventDefault(); e.stopImmediatePropagation(); reader.current?.find()
      }
    }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  }, [active])
  return <section className="pdf-tab-surface" hidden={!active} aria-label={card.name}>
    <div className="pdf-frame-host" ref={host} hidden={!!problem}/>
    {problem && <div className="pdf-failure" role="alert"><p>{problem}</p><button onClick={() => retry(n => n + 1)}>Retry opening PDF</button></div>}
  </section>
}
