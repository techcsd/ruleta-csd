import { createClient } from '@supabase/supabase-js';
import { environment } from '../../../environments/environment';

// Única instancia del cliente. El schema por defecto es `ruleta`, así que todas las
// consultas (from / rpc) van a ese schema sin repetir .schema('ruleta').
export const supabase = createClient(environment.supabaseUrl, environment.supabaseAnonKey, {
  db: { schema: 'ruleta' },
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: false,
    storageKey: 'ruleta-csd-auth',
  },
  // Ninguna consulta se queda colgada para siempre con la red caída (la lectura de fotos puede tardar ~30 s)
  global: {
    fetch: (entrada, init) => {
      const limite = AbortSignal.timeout(60_000);
      const signal = init?.signal ? AbortSignal.any([init.signal, limite]) : limite;
      return fetch(entrada, { ...init, signal });
    },
  },
  realtime: { params: { eventsPerSecond: 5 } },
});
