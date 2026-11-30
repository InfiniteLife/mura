const paths = {
  settings: 'm10 3-.6 2.1-2 .9-2-.6-2 3.3 1.5 1.6v2.5L3.4 15l2 3.3 2-.6 2 .9.6 2.4h4l.6-2.4 2-.9 2 .6 2-3.3-1.5-2.2v-2.5l1.5-1.6-2-3.3-2 .6-2-.9L14 3z M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
  sparkle: 'm11 4 2.2 5.8L19 12l-5.8 2.2L11 20l-2.2-5.8L3 12l5.8-2.2z M19 2v5 M16.5 4.5h5',
  external: 'M13 4h7v7 M20 4l-9 9 M9 6H5v13h13v-4',
  useSelected: 'M19 12H6m6-6-6 6 6 6',
  layers: 'm3 8 9-5 9 5-9 5z M3 12l9 5 9-5 M3 16l9 5 9-5',
  undo: 'm8 5-5 5 5 5 M4 10h10a6 6 0 0 1 0 12',
  redo: 'm16 5 5 5-5 5 M20 10H10a6 6 0 0 0 0 12',
  eye: 'M2 12s4-6 10-6 10 6 10 6-4 6-10 6S2 12 2 12z M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
  eyeOff: 'M3 3l18 18 M9 6c6-2 11 3 13 6l-3 4 M5 8l-3 4c2 3 7 8 14 5',
  lock: 'M5 10h14v11H5z M8 10V7a4 4 0 0 1 8 0v3',
  unlock: 'M5 10h14v11H5z M8 10V7a4 4 0 0 1 8 0',
  board: 'M4 4h16v16H4z M4 9h16 M9 9v11',
  folder: 'M3 7V5h6l2 2h10v13H3z',
  plus: 'M12 5v14 M5 12h14',
  chevron: 'm9 5 7 7-7 7',
  more: 'M5 12h.01 M12 12h.01 M19 12h.01',
  note: 'M5 3h14v13l-5 5H5z M14 21v-6h5 M8 8h8 M8 11h6',
  image: 'M3 4h18v16H3z m0 12 5-5 5 5 3-3 5 5 M15 8h.01',
  details: 'M3 4h18v16H3z M14 4v16 M17 8h1 M17 12h1',
  fit: 'M9 3H3v6 M15 3h6v6 M3 15v6h6 M21 15v6h-6',
  save: 'M5 3h12l4 4v14H3V3z M7 3v6h10V3 M7 21v-8h10v8',
  check: 'm5 12 4 4L19 6',
  edit: 'm15 4 5 5 M4 20l5-1L21 7a2 2 0 0 0-5-5L4 14z',
  close: 'm6 6 12 12 M6 18 18 6',
} as const
export function Icon({ name, size = 18 }: { name: keyof typeof paths; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]} /></svg>
}
