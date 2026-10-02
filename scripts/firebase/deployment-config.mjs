export function validateDeploymentEnv(env) {
  const errors = []
  const required = [
    'VITE_FIREBASE_PROJECT_ID',
    'VITE_FIREBASE_API_KEY',
    'VITE_FIREBASE_APP_ID',
    'VITE_FIREBASE_AUTH_DOMAIN',
    'VITE_FIREBASE_STORAGE_BUCKET',
    'VITE_RECAPTCHA_SITE_KEY',
  ]
  if (env.VITE_REPOSITORY !== 'firebase') errors.push('VITE_REPOSITORY must be firebase')
  for (const key of required) {
    if (!env[key]?.trim() || /YOUR_|REPLACE_|CHANGE_ME|^example$/i.test(env[key]))
      errors.push(`Set ${key}`)
  }
  const projectId = env.VITE_FIREBASE_PROJECT_ID || ''
  if (!/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(projectId) || projectId.startsWith('demo-'))
    errors.push('Use a real Firebase project ID, not a local demo project')
  if (env.VITE_FIREBASE_AUTH_DOMAIN !== `${projectId}.firebaseapp.com`)
    errors.push('Use the project firebaseapp.com Auth domain')
  if (
    ![`${projectId}.appspot.com`, `${projectId}.firebasestorage.app`].includes(
      env.VITE_FIREBASE_STORAGE_BUCKET,
    )
  )
    errors.push('Use the default Storage bucket belonging to this project')
  if (!/^AIza[\w-]{35}$/.test(env.VITE_FIREBASE_API_KEY || ''))
    errors.push('Invalid Firebase web API key format')
  if (!/^1:\d+:web:[a-z\d]+$/i.test(env.VITE_FIREBASE_APP_ID || ''))
    errors.push('Invalid Firebase web App ID format')
  if (!/^[\w-]{20,}$/.test(env.VITE_RECAPTCHA_SITE_KEY || ''))
    errors.push('Set the reCAPTCHA Enterprise site key')
  if (errors.length) throw new Error(`Deployment settings incomplete:\n- ${errors.join('\n- ')}`)
  return { projectId }
}
