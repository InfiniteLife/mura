import type { SetupArtifact } from './setupFiles'

export interface ModelArtifact extends SetupArtifact { relativePath: string }
export const portable: SetupArtifact = {
  name: 'ComfyUI 0.45.0 for NVIDIA RTX (Windows x64)',
  url: 'https://github.com/Comfy-Org/ComfyUI/releases/download/v0.45.0/ComfyUI_windows_portable_nvidia.7z',
  bytes: 2071479423, sha256: '60c12e8c7af778047ad0413722dd3dc0f6ca773a41cbf5cb229ee9bc92c44a6f',
}
const revision = '6fc90a3b1b653e935a0d175e260736de25b84df5'
export const starterModels: ModelArtifact[] = [
  { name: 'Z-Image Turbo INT8', relativePath: 'diffusion_models/z_image_turbo_int8_convrot.safetensors', bytes: 6201001296, sha256: 'be517ebd47c912a5626a588e1aeea43e6be4a43c0cdcd2b48a2a780d9f358635' },
  { name: 'Qwen 3 text encoder', relativePath: 'text_encoders/qwen_3_4b_fp8_mixed.safetensors', bytes: 5631994051, sha256: '72450b19758172c5a7273cf7de729d1c17e7f434a104a00167624cba94f68f15' },
  { name: 'Image decoder (VAE)', relativePath: 'vae/ae.safetensors', bytes: 335304388, sha256: 'afc8e28272cd15db3919bacdb6918ce9c1ed22e96cb12c4d5ed0fba823529e38' },
].map(model => ({ ...model, url: `https://huggingface.co/Comfy-Org/Z-Image-Turbo/resolve/${revision}/split_files/${model.relativePath}` }))

export const setupSources = [
  { label: 'ComfyUI source and GPL-3.0 license', url: 'https://github.com/Comfy-Org/ComfyUI/tree/v0.45.0' },
  { label: 'Z-Image Turbo models and license', url: `https://huggingface.co/Comfy-Org/Z-Image-Turbo/tree/${revision}` },
  { label: 'CUDA driver compatibility', url: 'https://docs.nvidia.com/deploy/cuda-compatibility/minor-version-compatibility.html' },
]
