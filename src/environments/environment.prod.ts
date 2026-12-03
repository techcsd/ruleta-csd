import { GENERATED_ENV } from './environment.generated';

export const environment = {
  production: true,
  supabaseUrl: GENERATED_ENV.supabaseUrl,
  supabaseAnonKey: GENERATED_ENV.supabaseAnonKey,
};
