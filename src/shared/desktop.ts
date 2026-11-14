export interface DesktopApi {
  getVersion(): Promise<string>
}

declare global {
  interface Window {
    desktop: DesktopApi
  }
}
