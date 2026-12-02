export type FeedItem = { x: number; y: number } & (
  { text: string; size: number; color: string } |
  { png: string; width: number; name: string }
)
export interface BoardBatch { id: string; items: FeedItem[]; fit: boolean }
export type FeedResult = { stamp: string; batch?: BoardBatch } | null
