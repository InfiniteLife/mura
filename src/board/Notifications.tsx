import { useEffect, useRef, useState } from 'react'
import './notifications.css'

interface Notice { id: number; details: string; time: string; warning: boolean }
const summary = (details: string) => details.replace(/^Error: (?:Error invoking remote method '[^']+': )?(?:Error: )?/, '')

export function Notifications({ error, errorVersion, warning }: { error: string; errorVersion: number; warning: string }) {
  const [entries, setEntries] = useState<Notice[]>([]), [toast, setToast] = useState<Notice | null>(null)
  const [open, setOpen] = useState(false), [paused, setPaused] = useState(false)
  const sequence = useRef(0), dialog = useRef<HTMLDialogElement>(null)
  const last = useRef({ error: '', errorVersion: 0, warning: '' })
  useEffect(() => {
    for (const [kind, details] of Object.entries({ error, warning })) {
      if (!details || (kind === 'error' ? errorVersion === last.current.errorVersion : details === last.current.warning)) continue
      const notice = { id: ++sequence.current, details, time: new Date().toLocaleTimeString(), warning: kind === 'warning' }
      setEntries(entries => [notice, ...entries].slice(0, 20)); setToast(notice); setPaused(false)
    }
    last.current = { error, errorVersion, warning }
  }, [error, errorVersion, warning])
  useEffect(() => {
    if (!toast || paused) return
    const timer = window.setTimeout(() => setToast(null), 8000)
    return () => window.clearTimeout(timer)
  }, [toast, paused])
  useEffect(() => { if (open) dialog.current?.showModal() }, [open])
  const showLog = () => { setToast(null); setOpen(true) }
  return <>
    <button className="notification-log-button" aria-label="Notification log" title="View recent errors and warnings from this session" onClick={showLog}>
      Log{entries.length > 0 && <span>{entries.length}</span>}
    </button>
    {toast && <div key={toast.id} className="notification-toast" role="alert" onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setPaused(false) }}>
      <button className="notification-summary" aria-label="View notification details" onClick={showLog}>
        <strong>{toast.warning ? 'Warning' : 'Something went wrong'}</strong>
        <span>{summary(toast.details)}</span><small>View details</small>
      </button>
      <button className="notification-dismiss" aria-label="Dismiss notification" title="Dismiss notification" onClick={() => setToast(null)}>&times;</button>
    </div>}
    {open && <dialog ref={dialog} className="entry-dialog notification-dialog" aria-label="Notification log" onCancel={() => setOpen(false)}>
      <div className="notification-heading"><div><span className="eyebrow">THIS SESSION</span><h2>Notification log</h2></div><button autoFocus onClick={() => setOpen(false)}>Close</button></div>
      <p>Recent errors and warnings. Dismissing a notification does not resolve the underlying issue. This log clears when Mura closes.</p>
      {!entries.length && <p>No errors or warnings this session.</p>}
      {entries.map(entry => <section key={entry.id} className="notification-entry"><div><strong>{entry.warning ? 'Warning' : 'Error'}</strong><time>{entry.time}</time></div><pre>{entry.details}</pre></section>)}
    </dialog>}
  </>
}
