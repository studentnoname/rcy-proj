import { existsSync, mkdirSync, readdirSync } from 'node:fs'
import { delimiter, resolve } from 'node:path'
import { projectPath } from '../shared/paths.mjs'

export const emulatorRuntime = projectPath('artifacts/emulator-runtime')
export const localBackup = projectPath('artifacts/local-data')
export const emulatorArgs = [
  '--config',
  projectPath('firebase.json'),
  '--project',
  'demo-rcy-local',
]

export function localEnvironment() {
  const env = {
    ...process.env,
    FIREBASE_EMULATORS_PATH: projectPath('artifacts/emulator-cache'),
    XDG_CONFIG_HOME: projectPath('artifacts/firebase-config'),
  }
  delete env.GOOGLE_APPLICATION_CREDENTIALS
  delete env.DEBUG
  const javaFolder = projectPath('artifacts/java')
  if (existsSync(javaFolder)) {
    const executable = process.platform === 'win32' ? 'java.exe' : 'java'
    const runtime = readdirSync(javaFolder).find((name) =>
      existsSync(resolve(javaFolder, name, 'bin', executable)),
    )
    if (runtime) {
      env.JAVA_HOME = resolve(javaFolder, runtime)
      env.PATH = resolve(env.JAVA_HOME, 'bin') + delimiter + (env.PATH || '')
    }
  }
  mkdirSync(emulatorRuntime, { recursive: true })
  return env
}
