import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

// Resolve from this module so tools work even when invoked outside the project root.
export const projectRoot = fileURLToPath(new URL('../../', import.meta.url))
export const projectPath = (...segments) => resolve(projectRoot, ...segments)
export const firebaseCLI = projectPath('node_modules/firebase-tools/lib/bin/firebase.js')
