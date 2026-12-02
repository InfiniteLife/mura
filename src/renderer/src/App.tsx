import { useEffect, useState } from 'react'
import { BoardView } from './board/BoardView'

export function App() {
  const [version, setVersion] = useState('Development')
  useEffect(() => {
    window.desktop.getVersion().then(setVersion).catch(() => setVersion('Desktop connection unavailable'))
  }, [])
  return <div className="app">
    <header className="app-header">
      <h1>Mura<span className="version">{version}</span></h1>
      <span className="board-title">Main board</span>
      <span className="storage-note">Development / local app storage, not a backup</span>
    </header>
    <main className="board"><BoardView /></main>
  </div>
}
