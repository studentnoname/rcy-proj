import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { firebaseCLI } from '../shared/paths.mjs'
import { emulatorRuntime, localBackup, emulatorArgs, localEnvironment } from './environment.mjs'

const args = [
  firebaseCLI,
  'emulators:start',
  ...emulatorArgs,
  '--only',
  'auth,firestore,storage,functions',
  '--export-on-exit',
  localBackup,
]
if (existsSync(resolve(localBackup, 'firebase-export-metadata.json')))
  args.push('--import', localBackup)
const child = spawn(process.execPath, args, {
  cwd: emulatorRuntime,
  env: localEnvironment(),
  stdio: 'inherit',
  windowsHide: true,
})
child.on('exit', (code) => (process.exitCode = code ?? 1))
process.on('SIGINT', () => child.kill('SIGINT'))
process.on('SIGTERM', () => child.kill('SIGTERM'))
