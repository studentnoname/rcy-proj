import { validateProofContent } from './proofService'

// Send a small JPEG to the free backend; the server independently decodes and rewrites it.
export async function compactProof(file: File): Promise<Blob> {
  await validateProofContent(file)
  const bitmap = await createImageBitmap(file)
  try {
    const canvas = document.createElement('canvas')
    const context = canvas.getContext('2d')
    if (!context) throw new Error('사진을 처리하지 못했어요. 다른 브라우저에서 시도해 주세요.')
    for (const side of [1280, 960, 720]) {
      const scale = Math.min(1, side / Math.max(bitmap.width, bitmap.height))
      canvas.width = Math.max(1, Math.round(bitmap.width * scale))
      canvas.height = Math.max(1, Math.round(bitmap.height * scale))
      context.fillStyle = '#ffffff'
      context.fillRect(0, 0, canvas.width, canvas.height)
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
      for (const quality of [0.78, 0.62, 0.46]) {
        const result = await new Promise<Blob | null>((resolve) =>
          canvas.toBlob(resolve, 'image/jpeg', quality),
        )
        if (result && result.size <= 180 * 1024) return result
      }
    }
    throw new Error('사진 용량을 줄이지 못했어요. 다른 사진을 선택해 주세요.')
  } finally {
    bitmap.close()
  }
}
