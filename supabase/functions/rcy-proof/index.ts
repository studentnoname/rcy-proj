import { createClient } from 'npm:@supabase/supabase-js@2.116.0'
import { createProofHandler } from './handler.mjs'
const client = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: (input, init) => fetch(input, { ...init, signal: AbortSignal.timeout(15_000) }),
    },
  },
)
Deno.serve(createProofHandler({ client }))
