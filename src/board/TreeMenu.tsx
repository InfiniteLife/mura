import { Fragment, useLayoutEffect, useRef } from 'react'
import { createPortal } from 'react-dom'

export type TreeMenuAction = { label: string; group?: string; run: () => void }
export function TreeMenu({ x, y, label, actions, close, anchor }: {
  x: number; y: number; label: string; actions: TreeMenuAction[]
  close: () => void; anchor: HTMLElement
}) {
  const menu = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const element = menu.current!, rect = element.getBoundingClientRect()
    element.style.left = `${Math.max(8, Math.min(x, window.innerWidth - rect.width - 8))}px`
    element.style.top = `${Math.max(8, Math.min(y, window.innerHeight - rect.height - 8))}px`
    element.querySelector('button')?.focus()
    const outside = (event: PointerEvent) => { if (!element.contains(event.target as Node)) close() }
    const dismiss = () => close()
    window.addEventListener('pointerdown', outside, true)
    window.addEventListener('resize', dismiss)
    window.addEventListener('blur', dismiss)
    return () => {
      window.removeEventListener('pointerdown', outside, true)
      window.removeEventListener('resize', dismiss)
      window.removeEventListener('blur', dismiss)
    }
  }, [x, y, close])
  return createPortal(<div ref={menu} className="tree-menu" role="menu" aria-label={label}
    style={{ left: x, top: y }} onContextMenu={event => event.preventDefault()} onKeyDown={event => {
      event.stopPropagation()
      if (event.key === 'Escape' || event.key === 'Tab') {
        event.preventDefault(); close(); anchor.focus(); return
      }
      const items = Array.from(menu.current!.querySelectorAll('button'))
      const index = items.indexOf(window.document.activeElement as HTMLButtonElement)
      const next = event.key === 'ArrowDown' ? (index + 1) % items.length
        : event.key === 'ArrowUp' ? (index + items.length - 1) % items.length
        : event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : null
      if (next !== null) { event.preventDefault(); items[next].focus() }
    }}>
    <div className="tree-menu-title">{label}</div>
    {actions.map((action, index) => <Fragment key={action.label}>
      {action.group && action.group !== actions[index - 1]?.group && <div className="tree-menu-group">{action.group}</div>}
      <button role="menuitem" aria-description={action.group} onClick={() => {
        close(); anchor.focus(); action.run()
      }}>{action.label}</button>
    </Fragment>)}
  </div>, window.document.body)
}
