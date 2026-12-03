import { Injectable, computed, inject, signal } from '@angular/core';
import type { Session, User } from '@supabase/supabase-js';
import { SupabaseService } from '../supabase/supabase.service';

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly sb = inject(SupabaseService).client;

  private readonly _session = signal<Session | null>(null);
  private readonly _esAdmin = signal(false);
  private readonly _listo = signal(false);

  readonly session = this._session.asReadonly();
  readonly user = computed<User | null>(() => this._session()?.user ?? null);
  readonly esAdmin = this._esAdmin.asReadonly();
  readonly listo = this._listo.asReadonly();

  private inicio?: Promise<void>;

  // Idempotente: carga la sesión persistida y se suscribe a cambios.
  inicializar(): Promise<void> {
    this.inicio ??= this.arrancar();
    return this.inicio;
  }

  private async arrancar(): Promise<void> {
    try {
      const { data } = await this.sb.auth.getSession();
      this._session.set(data.session);
      this._esAdmin.set(await this.consultarAdmin(data.session?.user.id));
    } catch (e) {
      console.warn('[auth] no se pudo restaurar la sesión', e);
    } finally {
      this._listo.set(true);
    }
    this.sb.auth.onAuthStateChange((evento, session) => {
      if (evento === 'INITIAL_SESSION') return;
      this._session.set(session);
      // diferido: no se debe llamar a supabase dentro del callback de auth
      setTimeout(async () => this._esAdmin.set(await this.consultarAdmin(session?.user.id)), 0);
    });
  }

  private async consultarAdmin(uid?: string): Promise<boolean> {
    if (!uid) return false;
    const { data, error } = await this.sb.from('admins').select('user_id').eq('user_id', uid).maybeSingle();
    return !error && !!data;
  }

  async iniciarSesion(email: string, password: string): Promise<{ ok: boolean; error?: string }> {
    const { data, error } = await this.sb.auth.signInWithPassword({ email: email.trim(), password });
    if (error) {
      const credenciales = /invalid login credentials/i.test(error.message);
      return {
        ok: false,
        error: credenciales ? 'Correo o contraseña incorrectos.' : 'No se pudo iniciar sesión. Intenta de nuevo.',
      };
    }
    this._session.set(data.session);
    const admin = await this.consultarAdmin(data.user.id);
    this._esAdmin.set(admin);
    if (!admin) {
      await this.sb.auth.signOut();
      this._session.set(null);
      return { ok: false, error: 'Esta cuenta no tiene acceso de administrador a la Ruleta.' };
    }
    return { ok: true };
  }

  async cerrarSesion(): Promise<void> {
    await this.sb.auth.signOut();
    this._session.set(null);
    this._esAdmin.set(false);
  }
}
