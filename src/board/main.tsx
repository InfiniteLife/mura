import { Component, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import '@excalidraw/excalidraw/index.css'
import { Board } from './Board'
import './style.css'

class BoardErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null }
  static getDerivedStateFromError(error: Error) { return { error } }
  render() {
    return this.state.error ? <div role="alert" className="error">
      <h1>The board could not be opened safely</h1>
      <p>No saved snapshot has been replaced.</p><pre>{this.state.error.message}</pre>
    </div> : this.props.children
  }
}
createRoot(document.getElementById('root')!).render(<BoardErrorBoundary><Board /></BoardErrorBoundary>)
