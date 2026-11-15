const paths = {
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
