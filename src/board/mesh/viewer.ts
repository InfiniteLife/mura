import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import type { MeshCamera, MeshCard } from '../../shared/mesh'
import { framing, localCamera, worldCamera } from './framing'

function disposeScenes(scenes: T.Object3D[]) {
  const geometries = new Set<T.BufferGeometry>(), materials = new Set<T.Material>(), textures = new Set<T.Texture>(), skeletons = new Set<T.Skeleton>()
  for (const scene of scenes) scene.traverse(node => {
    const mesh = node as T.Mesh
    if (mesh.geometry) geometries.add(mesh.geometry)
    if (mesh.material) for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) materials.add(m)
    if ((mesh as T.SkinnedMesh).isSkinnedMesh) skeletons.add((mesh as T.SkinnedMesh).skeleton)
  })
  for (const m of materials) { for (const value of Object.values(m)) if (value instanceof T.Texture) textures.add(value); m.dispose() }
  for (const t of textures) { if (t.source?.data instanceof ImageBitmap) t.source.data.close(); t.dispose() }
  for (const g of geometries) g.dispose()
  for (const s of skeletons) s.dispose()
}
export type MeshViewer = Awaited<ReturnType<typeof openMeshViewer>>
export async function openMeshViewer(host: HTMLElement, bytes: Uint8Array, view: Pick<MeshCard,'camera'|'shading'>, signal: AbortSignal) {
  signal.throwIfAborted()
  const manager = new T.LoadingManager()
  manager.setURLModifier(url => {
    if (!url.startsWith('blob:') && !url.startsWith('data:')) throw new Error('External model resources are disabled.')
    return url
  })
  const buffer = bytes.buffer instanceof ArrayBuffer && bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength ? bytes.buffer : Uint8Array.from(bytes).buffer
  const gltf = await new GLTFLoader(manager).setMeshoptDecoder(MeshoptDecoder).parseAsync(buffer, '')
  const scene = new T.Scene(), original = new Map<T.Mesh, T.Material | T.Material[]>()
  let renderer: T.WebGLRenderer | undefined, controls: OrbitControls | undefined, observer: ResizeObserver | undefined, environment: T.WebGLRenderTarget | undefined
  const clay = new T.MeshStandardMaterial({ color: 0xb8afa6, roughness: 0.84, side: T.DoubleSide })
  let frameId = 0, dead = false
  function dispose() {
    if (dead) return
    dead = true; cancelAnimationFrame(frameId); observer?.disconnect()
    controls?.dispose(); signal.removeEventListener('abort', dispose)
    for (const [obj, mat] of original) obj.material = mat
    disposeScenes(gltf.scenes); clay.dispose(); environment?.dispose()
    if (renderer) { renderer.domElement.remove(); renderer.dispose(); renderer.forceContextLoss() }
    original.clear(); scene.clear()
  }
  try {
    signal.throwIfAborted(); signal.addEventListener('abort', dispose, { once: true })
    const model = gltf.scene
    model.traverse(node => { if ((node as T.Mesh).isMesh) { const mesh = node as T.Mesh; original.set(mesh, mesh.material) } })
    if (!original.size) throw new Error('The file contains no mesh surfaces.')
    const { center, radius } = framing(new T.Box3().setFromObject(model))
    scene.add(model); scene.background = new T.Color(0x2b2d32)
    renderer = new T.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' })
    const gpu = renderer
    gpu.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2)); gpu.toneMapping = T.ACESFilmicToneMapping
    host.append(gpu.domElement)
    const room = new RoomEnvironment(), pmrem = new T.PMREMGenerator(gpu)
    try { environment = pmrem.fromScene(room, 0.035); scene.environment = environment.texture } finally { room.dispose(); pmrem.dispose() }
    // Let the room fill shadows and reflect in metal without washing out the key light.
    scene.environmentIntensity = 0.25
    const light = new T.DirectionalLight(0xffffff, 1.15)
    light.position.set(-3, 5, 4); scene.add(light)
    const camera = new T.PerspectiveCamera(34, 1, radius / 10000, radius * 150)
    controls = new OrbitControls(camera, gpu.domElement)
    const orbit = controls; orbit.minDistance = radius * 0.0002; orbit.maxDistance = radius * 60
    const draw = () => { if (!dead) gpu.render(scene, camera) }
    function invalidate() { if (!dead && !frameId) frameId = requestAnimationFrame(() => { frameId = 0; draw() }) }
    const resize = () => {
      const w = Math.max(1, host.clientWidth), h = Math.max(1, host.clientHeight)
      gpu.setSize(w,h,false); camera.aspect = w / h; camera.updateProjectionMatrix(); invalidate()
    }
    function frame() {
      const angle = T.MathUtils.degToRad(camera.fov / 2), dist = radius * 1.08 / Math.sin(Math.min(angle, Math.atan(Math.tan(angle) * camera.aspect)))
      orbit.target.copy(center); camera.position.copy(center).addScaledVector(new T.Vector3(0.55,0.24,1).normalize(), dist); orbit.update(); invalidate()
    }
    const setShading = (shading: MeshCard['shading']) => {
      for (const [mesh, mat] of original) mesh.material = shading === 'clay' ? clay : mat
      invalidate()
    }
    function focusPoint(e: MouseEvent) {
      const rect = gpu.domElement.getBoundingClientRect(), ray = new T.Raycaster()
      ray.setFromCamera(new T.Vector2((e.clientX-rect.left)/rect.width*2-1, 1-(e.clientY-rect.top)/rect.height*2), camera)
      const hit = ray.intersectObject(model,true)[0]
      if (hit) { orbit.target.copy(hit.point); orbit.update(); invalidate() }
      e.stopPropagation()
    }
    gpu.domElement.addEventListener('dblclick', focusPoint)
    orbit.addEventListener('change', invalidate); observer = new ResizeObserver(resize); observer.observe(host)
    resize(); frame()
    if (view.camera) { const saved = worldCamera(view.camera,center,radius); camera.position.copy(saved.eye); orbit.target.copy(saved.target); orbit.update() }
    setShading(view.shading); draw()
    function capturePoster() {
      if (dead) throw new Error('The mesh viewer is closed.')
      const aspect = camera.aspect, size = gpu.getSize(new T.Vector2()), ratio = gpu.getPixelRatio()
      try {
        gpu.setPixelRatio(1); gpu.setSize(512,512,false); camera.aspect = 1; camera.updateProjectionMatrix(); draw()
        return gpu.domElement.toDataURL('image/png')
      } finally { gpu.setPixelRatio(ratio); gpu.setSize(size.x,size.y,false); camera.aspect = aspect; camera.updateProjectionMatrix(); invalidate() }
    }
    return { frame, setShading, capturePoster, triangles:gpu.info.render.triangles, getCamera: () => localCamera(camera.position,orbit.target,center,radius), dispose }
  } catch (e) { dispose(); throw e }
}
