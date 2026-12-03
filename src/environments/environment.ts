import { GENERATED_ENV } from './environment.generated';

// Valores inyectados en build por scripts/set-env.mjs (desde variables de entorno o .env).
export const environment = {
  production: false,
  supabaseUrl: GENERATED_ENV.supabaseUrl,
  supabaseAnonKey: GENERATED_ENV.supabaseAnonKey,
};
