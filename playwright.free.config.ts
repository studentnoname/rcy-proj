import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
  testDir: './tests/free',
  outputDir: 'artifacts/free-browser-results',
  workers: 1,
  use: {
    baseURL: 'http://127.0.0.1:4175',
    ...devices['Desktop Chrome'],
    channel: process.platform === 'win32' ? 'msedge' : undefined,
    trace: 'retain-on-failure',
  },
  webServer: {
    command:
      'node node_modules/vite/bin/vite.js preview --host 127.0.0.1 --port 4175 --strictPort --outDir artifacts/free-check-dist',
    url: 'http://127.0.0.1:4175',
    reuseExistingServer: false,
  },
})
