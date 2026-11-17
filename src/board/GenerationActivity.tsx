import type { GenerationJob } from '../shared/generation'

export function GenerationActivity({ job, outputCount = job?.outputs.length || 0, boardName, busy, canReturn, visit, back }: {
  job?: GenerationJob; outputCount?: number; boardName?: string; busy: boolean; canReturn: boolean; visit: () => void; back: () => void
}) {
  if (!job && !canReturn) return null
  const running = job?.status === 'running', done = job?.status === 'completed' || job?.status === 'imported'
  const failed = job?.status === 'failed' || job?.status === 'interrupted'
  const percent = running && job.progress !== undefined ? Math.round(job.progress * 100) : undefined
  const label = running ? percent === undefined ? 'Working...' : `Generating ${percent}%` : done ? `${outputCount} ${outputCount === 1 ? 'image' : 'images'} ready` : failed ? 'Needs attention' : 'Cancelled'
  return <div className={`generation-activity ${done ? 'complete' : failed ? 'failed' : ''}`} role="group" aria-label="Generation activity">
    {job && <button aria-label="Go to generation" title={`${boardName || 'Original board'}: ${job.error || job.message}. Alt+J to visit.`} disabled={busy} onClick={visit}>
      <svg className={running && percent === undefined ? 'indeterminate' : ''} viewBox="0 0 24 24" role={running ? 'progressbar' : 'img'} aria-label={running ? 'Generation progress' : label} aria-valuemin={running ? 0 : undefined} aria-valuemax={running ? 100 : undefined} aria-valuenow={percent}>
        <circle className="progress-track" cx="12" cy="12" r="9" /><circle className="progress-value" cx="12" cy="12" r="9" pathLength="100" strokeDasharray={`${done ? 100 : percent ?? 25} 100`} />
        {done && <path className="progress-check" d="m8 12 3 3 5-6" />}
      </svg><span>{label}</span>
    </button>}
    {canReturn && <button aria-label="Return to previous view" title="Return to your previous board and view (Alt+Left)" disabled={busy} onClick={back}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path className="progress-check" d="m10 5-7 7 7 7M3 12h18" /></svg>Back</button>}
  </div>
}
