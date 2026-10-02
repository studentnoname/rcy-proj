import { createServer } from 'vite'
import { projectRoot } from '../shared/paths.mjs'
process.env.VITE_REPOSITORY = 'local'
const server = await createServer({
  root: projectRoot,
  server: { host: '127.0.0.1', port: 5173, strictPort: true },
})
await server.listen()
server.printUrls()
