import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { lstat, readFile, readdir } from 'node:fs/promises'
import { dirname, extname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { projectPath } from '../shared/paths.mjs'

export const distRoot = projectPath('dist')
const required = ['index.html', 'favicon.svg', 'licenses/lucide.txt', 'licenses/noto-sans-kr.txt']
const extensions = new Set([
  '.html',
  '.js',
  '.css',
  '.svg',
  '.woff',
  '.woff2',
  '.png',
  '.jpg',
  '.webp',
  '.txt',
])
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex')

export async function inspectDist(root = distRoot) {
  const files = []
  async function visit(directory) {
    for (const name of (await readdir(directory)).sort()) {
      const path = join(directory, name)
      const info = await lstat(path)
      assert(!name.startsWith('.'), `Unexpected hidden build file: ${name}`)
      assert(!info.isSymbolicLink(), `Build must not contain symlinks: ${name}`)
      if (info.isDirectory()) await visit(path)
      else {
        assert(info.isFile() && info.nlink === 1, `Build must contain regular files: ${name}`)
        assert(extensions.has(extname(name)), `Unexpected build file type: ${name}`)
        assert(info.size > 0, `Empty build file: ${name}`)
        const bytes = await readFile(path)
        files.push({
          path: relative(root, path).split(sep).join('/'),
          bytes: bytes.length,
          sha256: digest(bytes),
        })
      }
    }
  }
  await visit(root)
  const names = new Set(files.map((file) => file.path))
  for (const name of required) assert(names.has(name), `Missing deployment file: ${name}`)
  assert(
    files.some((file) => file.path.endsWith('.js')),
    'No built JavaScript',
  )
  assert(
    files.some((file) => file.path.endsWith('.css')),
    'No built styles',
  )
  assert(
    files.some((file) => file.path.endsWith('.woff2')),
    'No self-hosted fonts',
  )

  function checkReference(source, url) {
    if (/^(?:data:|#)/i.test(url)) return
    assert(
      !/^(?:[a-z][a-z\d+.-]*:|\/)/i.test(url),
      `Expected relative asset URL in ${source}: ${url}`,
    )
    const path = resolve(root, dirname(source), decodeURIComponent(url.split(/[?#]/)[0]))
    assert(path.startsWith(resolve(root) + sep), `Asset escapes build directory: ${url}`)
    const name = relative(root, path).split(sep).join('/')
    assert(names.has(name), `Missing asset referenced from ${source}: ${url}`)
  }
  const html = await readFile(join(root, 'index.html'), 'utf8')
  assert(
    !html.includes('/src/') && !html.includes('/@vite/client'),
    'Development HTML cannot be deployed',
  )
  for (const match of html.matchAll(/(?:src|href)=["']([^"']+)["']/g))
    checkReference('index.html', match[1])
  for (const file of files.filter((entry) => entry.path.endsWith('.css'))) {
    const css = await readFile(join(root, file.path), 'utf8')
    for (const match of css.matchAll(/url\(\s*["']?([^\s"')]+)["']?\s*\)/g))
      checkReference(file.path, match[1])
  }
  return files
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const files = await inspectDist()
  console.log(
    `Deployment files verified: ${files.length} files, ${(files.reduce((sum, file) => sum + file.bytes, 0) / 1024 / 1024).toFixed(2)} MiB`,
  )
}
