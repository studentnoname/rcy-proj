import { createClient } from 'npm:@supabase/supabase-js@2.116.0'
import jpeg from 'npm:jpeg-js@0.4.4'
import { createSubmitHandler } from './handler.mjs'

const client = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: (input, init) => fetch(input, { ...init, signal: AbortSignal.timeout(30_000) }),
    },
  },
)
Deno.serve(await createSubmitHandler({ client, jpeg, salt: Deno.env.get('RCY_RATE_SALT') }))
