import type { Sharing } from './boardMcp'

// Keep the MCP server's tool schemas and Zod out of the board renderer.
export const sharingLabels: Record<Sharing, string> = {
  off: 'Off', read: 'Read only', append: 'Read and append', 'append-any': 'Read and append to any board',
}
export function isSharing(value: unknown): value is Sharing {
  return typeof value === 'string' && Object.hasOwn(sharingLabels, value)
}
export function permitsAppend(mode: Sharing) {
  return mode === 'append' || mode === 'append-any'
}
