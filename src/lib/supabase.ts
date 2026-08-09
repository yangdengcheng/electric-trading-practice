import { createClient, type SupabaseClient } from '@supabase/supabase-js'

let client: SupabaseClient | undefined

export class SupabaseConfigError extends Error {
  constructor(missingNames: string[]) {
    super(`Missing required public Supabase configuration: ${missingNames.join(', ')}`)
    this.name = 'SupabaseConfigError'
  }
}

export function getSupabaseClient(): SupabaseClient {
  if (client !== undefined) {
    return client
  }

  const url = import.meta.env.VITE_SUPABASE_URL
  const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY
  if (!url || !anonKey) {
    const missingNames = [
      url ? null : 'VITE_SUPABASE_URL',
      anonKey ? null : 'VITE_SUPABASE_ANON_KEY',
    ].filter((name): name is string => name !== null)
    throw new SupabaseConfigError(missingNames)
  }

  client = createClient(url, anonKey)
  return client
}
