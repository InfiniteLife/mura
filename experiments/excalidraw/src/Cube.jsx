import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'

export function Cube() {
  const host = useRef(null), sceneRef = useRef(null)
  const [turns, setTurns] = useState(0)
  const [error, setError] = useState('')
  useEffect(() => {
    let renderer
    try { renderer = new THREE.WebGLRenderer({ antialias: true }) }
    catch (e) { setError(String(e)); return }
    const scene = new THREE.Scene(); scene.background = new THREE.Color('#172333')
    const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 100); camera.position.z = 4
    const geometry = new THREE.BoxGeometry(), material = new THREE.MeshNormalMaterial()
    const cube = new THREE.Mesh(geometry, material); cube.rotation.set(0.4, 0.5, 0); scene.add(cube)
    host.current.append(renderer.domElement)
    const draw = () => { const { width, height } = host.current.getBoundingClientRect();
      if (!width || !height) return
      renderer.setSize(width, height, false); camera.aspect = width / height; camera.updateProjectionMatrix(); renderer.render(scene, camera) }
    sceneRef.current = { cube, draw }
    const observer = new ResizeObserver(draw); observer.observe(host.current); draw()
    return () => { observer.disconnect(); sceneRef.current = null; renderer.dispose(); geometry.dispose(); material.dispose(); renderer.domElement.remove() }
  }, [])
  return <div className="cube">
    <div ref={host} className="cube-view" />
    {error ? <span role="alert">{error}</span> : <button onClick={event => {
      event.stopPropagation(); sceneRef.current.cube.rotation.y += 0.5; sceneRef.current.draw(); setTurns(n => n + 1)
    }}>Rotate cube ({turns})</button>}
  </div>
}
