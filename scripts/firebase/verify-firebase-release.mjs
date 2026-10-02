import { verifyFirebaseRelease } from './firebase-release.mjs'
import { projectRoot } from '../shared/paths.mjs'
try {
  const index = process.argv.indexOf('--project')
  const projectId = index >= 0 ? process.argv[index + 1] : process.env.GCLOUD_PROJECT
  await verifyFirebaseRelease(projectRoot, projectId)
  console.log(`Firebase release content and target verified: ${projectId}`)
} catch (error) {
  console.error(`Deployment stopped: ${error.message}`)
  process.exitCode = 1
}
