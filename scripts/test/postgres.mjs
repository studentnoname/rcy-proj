import { PGlite } from '@electric-sql/pglite'
import { readFile, readdir } from 'node:fs/promises'
import { projectPath } from '../shared/paths.mjs'

export async function postgres({ initialOnly = false } = {}) {
  const db = new PGlite()
  const original = await readFile(projectPath('scripts/test/supabase.test.mjs'), 'utf8')
  await db.exec(original.match(/await db\.exec\(`([\s\S]*?)`\)/)[1])
  const files = (await readdir(projectPath('supabase/migrations')))
    .filter((n) => n.endsWith('.sql'))
    .sort()
  try {
    for (const name of initialOnly ? files.slice(0, 1) : files)
      await db.exec(await readFile(projectPath('supabase/migrations', name), 'utf8'))
    return db
  } catch (error) {
    await db.close()
    throw error
  }
}
