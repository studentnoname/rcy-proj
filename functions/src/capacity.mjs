// Shared-IP limits accommodate up to 200 participants on the same venue Wi-Fi.
export const CAPACITY = Object.freeze({
  concurrentViewers: 200,
  attemptsPerIpMinute: 240,
  submissionsPerIpDay: 600,
  bytesPerIpDay: 250 * 1024 * 1024,
  submissionsPerTeamDay: 200,
  bytesPerTeamDay: 200 * 1024 * 1024,
  submissionsPerEvent: 4000,
  bytesPerEvent: 1024 * 1024 * 1024,
})

export function cachedRead(read, ttlMs, now = Date.now) {
  let pending,
    expiresAt = 0
  return () => {
    if (pending && now() < expiresAt) return pending
    expiresAt = now() + ttlMs
    pending = Promise.resolve()
      .then(read)
      .catch((error) => {
        pending = undefined
        expiresAt = 0
        throw error
      })
    return pending
  }
}

export function versionedRead(read) {
  const versions = new Map()
  return (version) => {
    if (versions.has(version)) return versions.get(version)
    const pending = Promise.resolve()
      .then(read)
      .catch((error) => {
        if (versions.get(version) === pending) versions.delete(version)
        throw error
      })
    versions.set(version, pending)
    while (versions.size > 2) versions.delete(versions.keys().next().value)
    return pending
  }
}

// The emulator does not enforce Cloud Run concurrency. Keep the same bounded image workload
// in every environment and let excess requests wait before decoding or starting transactions.
export function limitConcurrent(maximum, task) {
  let active = 0
  const waiting = []
  return async (...args) => {
    if (active >= maximum) await new Promise((resolve) => waiting.push(resolve))
    else active++
    try {
      return await task(...args)
    } finally {
      const next = waiting.shift()
      if (next) next()
      else active--
    }
  }
}
