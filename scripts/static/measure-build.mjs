import { readFile, readdir, mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { gzipSync } from 'node:zlib'
import { fileURLToPath } from 'node:url'

export async function measureBuild(directory) {
  const html = await readFile(resolve(directory, 'index.html'), 'utf8')
  const initial = [...html.matchAll(/(?:src|href)="([^"?]+\.js)"/g)].map((match) => match[1])
  const initialFiles = await Promise.all(initial.map((path) => readFile(resolve(directory, path))))
  const names = (await readdir(resolve(directory, 'assets'))).filter((name) => name.endsWith('.js'))
  const scripts = await Promise.all(
    names.map((name) => readFile(resolve(directory, 'assets', name))),
  )
  return {
    initialJavaScriptBytes: initialFiles.reduce((sum, bytes) => sum + bytes.length, 0),
    initialJavaScriptGzipBytes: initialFiles.reduce(
      (sum, bytes) => sum + gzipSync(bytes).length,
      0,
    ),
    allJavaScriptBytes: scripts.reduce((sum, bytes) => sum + bytes.length, 0),
    javaScriptFiles: scripts.length,
  }
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url) &&
  process.argv[2]
) {
  const metrics = await measureBuild(resolve(process.argv[2]))
  console.log(JSON.stringify(metrics, null, 2))
  if (process.argv[3]) {
    await mkdir('artifacts/optimization', { recursive: true })
    await writeFile(resolve(process.argv[3]), JSON.stringify(metrics, null, 2))
  }
}
