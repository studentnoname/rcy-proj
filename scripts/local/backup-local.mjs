import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, readFileSync, readdirSync, statSync, lstatSync } from 'node:fs'
import { resolve } from 'node:path'
import { setTimeout } from 'node:timers/promises'
import { firebaseCLI } from '../shared/paths.mjs'
import { emulatorRuntime, localBackup, emulatorArgs, localEnvironment } from './environment.mjs'
const destination = localBackup
const env = localEnvironment()
const startedAt = Date.now()
function verifyExport(directory = destination) {
  const metadataPath = resolve(directory, 'firebase-export-metadata.json')
  if (!existsSync(metadataPath) || statSync(metadataPath).mtimeMs < startedAt) return false
  const metadata = JSON.parse(readFileSync(metadataPath, 'utf8'))
  return (
    metadata.auth?.path === 'auth_export' &&
    metadata.firestore?.path === 'firestore_export' &&
    metadata.storage?.path === 'storage_export' &&
    [
      'auth_export/accounts.json',
      'firestore_export/firestore_export.overall_export_metadata',
      'storage_export',
    ].every((path) => existsSync(resolve(directory, path)))
  )
}

for (let attempt = 1; attempt <= 3; attempt++) {
  const before = new Set(readdirSync(emulatorRuntime))
  let cliError
  let recovered = false
  let output = ''
  try {
    output = execFileSync(
      process.execPath,
      [firebaseCLI, 'emulators:export', destination, ...emulatorArgs, '--force'],
      { cwd: emulatorRuntime, env, encoding: 'utf8', windowsHide: true },
    )
  } catch (error) {
    cliError = error
    output = String(error.stdout ?? '')
  }
  // Firebase writes its completion manifest before the final directory rename. On Windows
  // that rename can fail while Java still holds a file handle. Copy only this attempt's
  // completed export into a missing destination; never merge it into an older backup.
  if (cliError && !existsSync(destination)) {
    const created = readdirSync(emulatorRuntime).filter(
      (name) => !before.has(name) && /^firebase-export-\d+[a-zA-Z0-9]+$/.test(name),
    )
    if (created.length === 1) {
      const source = resolve(emulatorRuntime, created[0])
      if (verifyExport(source)) {
        function noLinks(directory) {
          for (const name of readdirSync(directory)) {
            const path = resolve(directory, name),
              info = lstatSync(path)
            if (info.isSymbolicLink()) throw new Error('Unexpected link in local export')
            if (info.isDirectory()) noLinks(path)
          }
        }
        noLinks(source)
        cpSync(source, destination, {
          recursive: true,
          errorOnExist: true,
          force: false,
          preserveTimestamps: true,
        })
        recovered = verifyExport()
        if (recovered)
          console.warn('Recovered completed local export after Windows directory rename failure.')
      }
    }
  }
  // Windows can briefly lock the export folder or crash the CLI after a successful export.
  // Never accept an older backup or a failed export as success based on file existence alone.
  if ((!cliError || output.includes('Export complete') || recovered) && verifyExport()) {
    if (cliError) console.warn('Firebase CLI exit failed after export; fresh backup verified.')
    break
  }
  if (attempt === 3)
    throw cliError ?? new Error('Fresh Auth, Firestore and Storage export missing.')
  console.warn(`Local export attempt ${attempt} failed; retrying in one second.`)
  await setTimeout(1000)
}
console.log(
  'Local data, private proofs and local administrator accounts backed up to artifacts/local-data.',
)
