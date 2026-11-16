import type { ComfyInstallation } from './generation'

export interface ComfySetupItem { name: string; bytes: number; action: 'download' | 'reuse' | 'cached'; location?: string }
export interface ComfySetupPlan {
  id: string; destination: string; hardware: string; items: ComfySetupItem[]
  downloadBytes: number; requiredBytes: number; availableBytes: number
  canInstall: boolean; reason: string; sources: { label: string; url: string }[]
}
export interface ComfySetupState {
  phase: 'idle' | 'checking' | 'review' | 'downloading' | 'extracting' | 'registering' | 'completed' | 'cancelled' | 'failed'
  message: string; plan?: ComfySetupPlan; progress?: number; installation?: ComfyInstallation
}
