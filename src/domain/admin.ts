export interface AdminSession {
  id: string
  username: string
}

// Public, disposable credentials for the isolated demo only; never provisioned in production.
export const DEMO_ADMIN = { username: 'admin', password: 'RcyDemo!2026' } as const
