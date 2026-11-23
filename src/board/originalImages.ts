type Original = { mimeType: string; dataURL: string }

export const isProjectOriginal = (url: string) => url.startsWith('mura-asset://')

export async function originalBlob(file: Original): Promise<Blob> {
  const response = await fetch(file.dataURL)
  if (!response.ok) throw new Error('Could not read the original image. Reopen the board and check its project assets.')
  const blob = await response.blob()
  if (!blob.size || blob.type !== file.mimeType) throw new Error('The original image is missing or has an unexpected format.')
  return blob
}

// Clipboard documents and provider requests must outlive the project's local image handles.
export async function portableOriginal<T extends Original>(file: T, source?: Promise<Blob>): Promise<T> {
  if (!isProjectOriginal(file.dataURL)) return file
  const blob = await (source ?? originalBlob(file))
  const dataURL = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as string)
    reader.onerror = () => reject(new Error('Could not read the original image bytes.'))
    reader.readAsDataURL(blob)
  })
  return { ...file, dataURL }
}
