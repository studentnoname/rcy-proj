export class InputError extends Error {
  constructor(message, status = 400) {
    super(message)
    this.status = status
  }
}

export async function readJson(request, { timeoutMs = 15_000, maxBytes = 280000 } = {}) {
  if (
    request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json'
  )
    throw new InputError('제출 형식을 확인해 주세요.', 415)
  const declaredLength = request.headers.get('content-length')
  if (declaredLength && (!/^\d+$/.test(declaredLength) || Number(declaredLength) > maxBytes))
    throw new InputError('사진 크기를 줄여 다시 시도해 주세요.', 413)
  const reader = request.body?.getReader()
  if (!reader) throw new InputError('인증 사진이 필요합니다.')
  const chunks = []
  let length = 0
  let timer
  const deadline = new Promise((_, reject) => {
    timer = setTimeout(
      () => reject(new InputError('사진 전송 시간이 초과됐어요. 다시 시도해 주세요.', 408)),
      timeoutMs,
    )
  })
  try {
    while (true) {
      const { value, done } = await Promise.race([reader.read(), deadline])
      if (done) break
      length += value.length
      if (length > maxBytes) throw new InputError('사진 크기를 줄여 다시 시도해 주세요.', 413)
      chunks.push(value)
    }
  } finally {
    clearTimeout(timer)
    // A stalled sender must not extend the deadline by stalling cancellation too.
    void reader.cancel().catch(() => {})
  }
  const bytes = new Uint8Array(length)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.length
  }
  let body
  try {
    body = JSON.parse(new TextDecoder().decode(bytes))
  } catch {
    throw new InputError('제출 형식을 확인해 주세요.')
  }
  return body
}

export async function readInput(request, options) {
  const body = await readJson(request, options)
  const fields = ['teamId', 'missionId', 'requestId', 'note', 'proofBase64']
  if (
    !body ||
    typeof body !== 'object' ||
    Array.isArray(body) ||
    Object.keys(body).some((key) => !fields.includes(key)) ||
    fields.some((key) => typeof body[key] !== 'string')
  )
    throw new InputError('제출 내용을 확인해 주세요.')
  if (
    !/^[A-Za-z0-9_-]{1,80}$/.test(body.teamId) ||
    !/^[A-Za-z0-9_-]{1,80}$/.test(body.missionId) ||
    !/^[A-Za-z0-9_-]{16,80}$/.test(body.requestId) ||
    body.note.length > 1000
  )
    throw new InputError('조와 미션, 설명을 확인해 주세요.')
  if (
    !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(body.proofBase64) ||
    body.proofBase64.length < 8 ||
    body.proofBase64.length > 245760
  )
    throw new InputError('올바른 인증 사진이 필요합니다.')
  return body
}

export function cleanProof(base64, jpeg) {
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))
  if (bytes[0] !== 255 || bytes[1] !== 216 || bytes.at(-2) !== 255 || bytes.at(-1) !== 217)
    throw new InputError('JPEG 사진을 확인해 주세요.')
  // Reject dimensions before allocating pixels. Do not trust MIME or file extensions.
  let position = 2
  let dimensions
  while (position + 4 < bytes.length) {
    if (bytes[position++] !== 255) throw new InputError('손상된 사진입니다.')
    while (bytes[position] === 255) position++
    const marker = bytes[position++]
    if (marker === 218 || marker === 217) break
    const size = (bytes[position] << 8) | bytes[position + 1]
    if (size < 2 || position + size > bytes.length) throw new InputError('손상된 사진입니다.')
    if ([192, 193, 194].includes(marker)) {
      if (size < 8) throw new InputError('손상된 사진입니다.')
      const height = (bytes[position + 3] << 8) | bytes[position + 4]
      const width = (bytes[position + 5] << 8) | bytes[position + 6]
      if (!width || !height || width > 1280 || height > 1280 || width * height > 1638400)
        throw new InputError('사진 크기를 줄여 다시 시도해 주세요.')
      dimensions = { width, height }
    }
    position += size
  }
  if (!dimensions) throw new InputError('사진 크기를 확인하지 못했습니다.')
  try {
    const decoded = jpeg.decode(bytes, {
      useTArray: true,
      tolerantDecoding: false,
      maxResolutionInMP: 2,
      maxMemoryUsageInMB: 64,
    })
    if (decoded.width !== dimensions.width || decoded.height !== dimensions.height)
      throw new Error('dimensions')
    // Pass pixels only: strips EXIF, location, comments and appended payloads.
    const result = jpeg.encode(
      { data: decoded.data, width: decoded.width, height: decoded.height },
      70,
    ).data
    if (result.length > 327680) throw new Error('size')
    return new Uint8Array(result)
  } catch {
    throw new InputError('사진을 처리하지 못했어요. 다른 사진으로 시도해 주세요.')
  }
}

export async function fingerprint(body) {
  return hex(
    await crypto.subtle.digest(
      'SHA-256',
      new TextEncoder().encode(
        JSON.stringify([body.teamId, body.missionId, body.note, body.proofBase64]),
      ),
    ),
  )
}
export function hex(buffer) {
  return Array.from(new Uint8Array(buffer), (b) => b.toString(16).padStart(2, '0')).join('')
}
