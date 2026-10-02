import { execFileSync } from 'node:child_process'
import { projectRoot, projectPath } from '../shared/paths.mjs'
for (const file of [
  'scripts/local/seed-local.mjs',
  'functions/test/emulators.integration.mjs',
  'functions/test/capacity.integration.mjs',
]) {
  execFileSync(process.execPath, [projectPath(file)], {
    cwd: projectRoot,
    stdio: 'inherit',
    windowsHide: true,
  })
}
