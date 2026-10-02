import { defineConfig } from 'vitest/config'
import vue from '@vitejs/plugin-vue'
import { loadEnv } from 'vite'
import { fileURLToPath } from 'node:url'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, fileURLToPath(new URL('.', import.meta.url)), 'VITE_')
  const repository = env.VITE_REPOSITORY || 'mock'
  if (!['mock', 'local', 'firebase', 'supabase'].includes(repository))
    throw new Error('Unknown repository mode')
  return {
    plugins: [vue()],
    resolve: {
      alias: {
        '#repository': fileURLToPath(
          new URL(
            repository === 'mock'
              ? './src/repositories/mockEntry.ts'
              : repository === 'supabase'
                ? './src/repositories/supabaseEntry.ts'
                : './src/repositories/firebaseEntry.ts',
            import.meta.url,
          ),
        ),
      },
    },
    base: './',
    server: {
      headers: {
        'X-Content-Type-Options': 'nosniff',
        'X-Frame-Options': 'DENY',
        'Referrer-Policy': 'no-referrer',
        'Content-Security-Policy':
          "default-src 'self'; script-src 'self' https://www.google.com https://www.gstatic.com; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; font-src 'self'; connect-src 'self' ws://127.0.0.1:* ws://localhost:* http://127.0.0.1:5001 http://127.0.0.1:9099 https://*.googleapis.com https://*.cloudfunctions.net https://*.run.app https://ycvjhfmoqmxutjnwazgu.supabase.co; frame-src https://www.google.com; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
      },
    },
    preview: {
      headers: {
        'X-Content-Type-Options': 'nosniff',
        'X-Frame-Options': 'DENY',
        'Referrer-Policy': 'no-referrer',
        'Content-Security-Policy':
          "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; font-src 'self'; connect-src 'self' https://ycvjhfmoqmxutjnwazgu.supabase.co; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
      },
    },
    test: { include: ['src/**/*.test.ts'] },
  }
})
