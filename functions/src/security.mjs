import { createHash } from 'node:crypto'
import sharp from 'sharp'
import { HttpsError } from 'firebase-functions/v2/https'

export const MAX_BYTES = 10 * 1024 * 1024
export const MAX_PIXELS = 24_000_000
export const hash = (value) => createHash('sha256').update(value).digest('hex')
export function requireKeys(data, allowed) {
  if (
    !data ||
    typeof data !== 'object' ||
    Array.isArray(data) ||
    Object.keys(data).some((key) => !allowed.includes(key))
  ) {
    throw new HttpsError('invalid-argument', '허용되지 않은 요청입니다.')
  }
}
export function identifier(value) {
  if (typeof value !== 'string' || !/^[a-zA-Z0-9_-]{1,80}$/.test(value))
    throw new HttpsError('invalid-argument', '요청 정보가 올바르지 않습니다.')
  return value
}
export function publicRecord(item) {
  const { id, teamId, missionId, status, submittedAt, reviewedAt, awardedPoint } = item
  return {
    id,
    teamId,
    missionId,
    status,
    submittedAt,
    ...(reviewedAt ? { reviewedAt } : {}),
    ...(status === 'approved' ? { awardedPoint } : {}),
  }
}
export function nextPoint(mission, alreadyApproved) {
  if (![1, 2, 3, 4, 5].includes(mission.basePoint))
    throw new HttpsError('failed-precondition', '미션 점수를 확인해 주세요.')
  return alreadyApproved ? 1 : mission.basePoint
}
export async function cleanImage(base64, mime) {
  if (
    typeof base64 !== 'string' ||
    !base64.length ||
    base64.length > Math.ceil(MAX_BYTES / 3) * 4 ||
    !/^[A-Za-z0-9+/]*={0,2}$/.test(base64)
  )
    throw new HttpsError('invalid-argument', '10MB 이하의 인증 사진을 첨부해 주세요.')
  const bytes = Buffer.from(base64, 'base64')
  if (!bytes.length || bytes.length > MAX_BYTES || bytes.toString('base64') !== base64)
    throw new HttpsError('invalid-argument', '사진 데이터가 올바르지 않습니다.')
  const signatures = {
    'image/jpeg': bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255,
    'image/png': bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
    'image/webp':
      bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP',
    'image/gif': ['GIF87a', 'GIF89a'].includes(bytes.toString('ascii', 0, 6)),
  }
  if (!signatures[mime])
    throw new HttpsError('invalid-argument', '사진 형식과 실제 내용이 다릅니다.')
  try {
    const image = sharp(bytes, { limitInputPixels: MAX_PIXELS, failOn: 'warning', animated: false })
    const meta = await image.metadata()
    if (
      !['jpeg', 'png', 'webp', 'gif'].includes(meta.format) ||
      !meta.width ||
      !meta.height ||
      meta.width > 8000 ||
      meta.height > 8000 ||
      meta.width * meta.height > MAX_PIXELS ||
      (meta.pages ?? 1) > 1
    )
      throw new Error('dimensions or animation')
    // Decode all pixels, normalize orientation, discard metadata, and store only the new JPEG.
    const result = await image
      .rotate()
      .resize({ width: 2400, height: 2400, fit: 'inside', withoutEnlargement: true })
      .flatten({ background: '#ffffff' })
      .jpeg({ quality: 85 })
      .toBuffer()
    return { bytes: result, originalHash: hash(bytes) }
  } catch {
    throw new HttpsError(
      'invalid-argument',
      '손상·움직이는 이미지이거나 사진 크기 제한(8,000px/2,400만 화소)을 초과했습니다.',
    )
  }
}
