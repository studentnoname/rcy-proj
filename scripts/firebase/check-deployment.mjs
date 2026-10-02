import { loadEnv } from 'vite'
import { validateDeploymentEnv } from './deployment-config.mjs'
import { projectRoot } from '../shared/paths.mjs'
try {
  const { projectId } = validateDeploymentEnv(loadEnv('firebase', projectRoot, 'VITE_'))
  console.log(
    `Local configuration verified for ${projectId}. Cloud resources and credentials have not been checked.`,
  )
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
