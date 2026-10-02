export const MAX_PROOF_BYTES = 10 * 1024 * 1024
export const MAX_PROOF_PIXELS = 24_000_000
export const MAX_PROOF_SIDE = 8000
export const PROOF_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif']

export function validateProof(file?: File): string | undefined {
  if (!file) return '인증 사진을 첨부해 주세요.'
  if (!PROOF_TYPES.includes(file.type)) return 'JPG, PNG, WEBP, GIF 이미지를 선택해 주세요.'
  if (file.size === 0) return '비어 있는 파일입니다. 다른 사진을 선택해 주세요.'
  if (file.size > MAX_PROOF_BYTES) return '사진은 10MB 이하로 선택해 주세요.'
  return undefined
}

export async function validateProofContent(file: File): Promise<void> {
  const error = validateProof(file)
  if (error) throw new Error(error)
  const bytes = new Uint8Array(await file.slice(0, 16).arrayBuffer())
  const ascii = (start: number, end: number) => String.fromCharCode(...bytes.slice(start, end))
  const type =
    bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255
      ? 'image/jpeg'
      : bytes[0] === 137 && ascii(1, 4) === 'PNG'
        ? 'image/png'
        : ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP'
          ? 'image/webp'
          : ['GIF87a', 'GIF89a'].includes(ascii(0, 6))
            ? 'image/gif'
            : ''
  if (type !== file.type)
    throw new Error('사진 형식과 실제 파일 내용이 다릅니다. 정상 사진을 선택해 주세요.')
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error('사진을 열 수 없어요. 정상적인 이미지 파일을 다시 선택해 주세요.')
  })
  try {
    if (
      !bitmap.width ||
      !bitmap.height ||
      bitmap.width > MAX_PROOF_SIDE ||
      bitmap.height > MAX_PROOF_SIDE ||
      bitmap.width * bitmap.height > MAX_PROOF_PIXELS
    ) {
      throw new Error('사진은 가로·세로 8,000px, 전체 2,400만 화소 이하로 선택해 주세요.')
    }
  } finally {
    bitmap.close()
  }
}
