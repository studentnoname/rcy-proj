import { spawn } from 'node:child_process'
import { firebaseCLI } from '../shared/paths.mjs'
import { emulatorRuntime, emulatorArgs, localEnvironment } from './environment.mjs'
const child = spawn(
  process.execPath,
  [
    firebaseCLI,
    'emulators:exec',
    ...emulatorArgs,
    '--only',
    'auth,firestore,storage,functions',
    'node ../../scripts/local/verify-local.mjs',
  ],
  { cwd: emulatorRuntime, env: localEnvironment(), stdio: 'inherit', windowsHide: true },
)
child.on('exit', (code) => (process.exitCode = code ?? 1))
