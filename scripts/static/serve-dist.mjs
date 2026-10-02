// A local static-host fixture: no SPA fallback, no writes, loopback only.
import { createServer } from 'node:http'
import { readFile, stat } from 'node:fs/promises'
import { extname, resolve, sep } from 'node:path'
import { projectPath } from '../shared/paths.mjs'

const args = process.argv.slice(2)
const option = (name, fallback) => args[args.indexOf(name) + 1] ?? fallback
const port = Number(args.includes('--port') ? option('--port') : 4174)
const base = args.includes('--base') ? option('--base') : '/'
const root = projectPath('dist')
if (!Number.isInteger(port) || port < 1 || port > 65535 || !/^\/(?:[\w-]+\/)*$/.test(base)) {
  throw new Error('Use --port 4174 --base /rcy-demo/ (a slash at both ends).')
}
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.txt': 'text/plain; charset=utf-8',
}
const server = createServer(async (req, res) => {
  const fail = (code) => {
    res.writeHead(code, { 'Content-Type': 'text/plain; charset=utf-8' })
    res.end(req.method === 'HEAD' ? undefined : String(code))
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') return fail(405)
  try {
    const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname)
    if (base !== '/' && pathname === base.slice(0, -1)) {
      res.writeHead(301, { Location: base })
      return res.end()
    }
    if (!pathname.startsWith(base)) return fail(404)
    const file = resolve(root, pathname.slice(base.length) || 'index.html')
    if (!file.startsWith(resolve(root) + sep)) return fail(404)
    if (!(await stat(file)).isFile()) return fail(404)
    const body = await readFile(file)
    res.writeHead(200, {
      'Content-Type': types[extname(file)] ?? 'application/octet-stream',
      'Content-Length': body.length,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    })
    res.end(req.method === 'HEAD' ? undefined : body)
  } catch (error) {
    fail(error instanceof URIError ? 400 : 404)
  }
})
server.on('error', (error) => {
  console.error(error.message)
  process.exitCode = 1
})
server.listen(port, '127.0.0.1', () =>
  console.log(`Static preview: http://127.0.0.1:${port}${base}`),
)
