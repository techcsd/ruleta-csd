import { Injectable, inject } from '@angular/core';
import { RealtimeChannel } from '@supabase/supabase-js';
import { SupabaseService } from '../supabase/supabase.service';

export interface SuscripcionGiros {
  notificar(): void;
  cerrar(): void;
}

export interface SuscripcionCambios {
  cerrar(): void;
}

export interface AvisosSorteo {
  // un giro terminó en otra pantalla
  alGiro: () => void;
  // un admin cambió quién está presente / qué números hay (marcar ausentes, mover, importar…)
  alCambioNumeros: () => void;
}

// Mecanismos de Realtime, todos con respaldo en el sondeo de RuletaSesion:
//
// 1. Broadcast `giro-terminado`: `resultados` no es legible para anon (RLS), así que el cliente
//    que gira avisa DESPUÉS de terminar la animación y las otras pantallas refrescan.
// 2. Broadcast `numeros-cambiaron`: desde la ronda 3 anon ya no puede leer `participantes`, y Realtime
//    aplica RLS, así que postgres_changes sobre participantes nunca llega a la pantalla pública. El panel
//    de admin avisa por Broadcast tras cambiar presentes/números.
// 3. postgres_changes sobre sorteos / categorias / premios (migración 06) y participantes (solo llega
//    a sesiones de admin, p. ej. la presentación con sesión iniciada).
//
// Si Realtime falla o se corta la red, el sondeo de 5 s de RuletaSesion recupera el estado solo.
@Injectable({ providedIn: 'root' })
export class RealtimeService {
  private readonly sb = inject(SupabaseService).client;

  suscribirGiros(sorteoId: string, avisos: AvisosSorteo): SuscripcionGiros {
    let canal: RealtimeChannel | undefined;
    try {
      canal = this.sb
        .channel(`ruleta-sorteo-${sorteoId}`, { config: { broadcast: { self: false } } })
        .on('broadcast', { event: 'giro-terminado' }, () => avisos.alGiro())
        .on('broadcast', { event: 'numeros-cambiaron' }, () => avisos.alCambioNumeros())
        .subscribe();
    } catch {
      canal = undefined; // el sondeo hace de respaldo
    }
    return {
      notificar: () => {
        void canal?.send({ type: 'broadcast', event: 'giro-terminado', payload: {} }).catch(() => undefined);
      },
      cerrar: () => {
        if (canal) void this.sb.removeChannel(canal);
      },
    };
  }

  // Lo usa el panel de admin tras cambiar presentes / números: abre el canal, envía y lo cierra.
  anunciarCambioNumeros(sorteoId: string): void {
    try {
      const canal = this.sb.channel(`ruleta-sorteo-${sorteoId}`, { config: { broadcast: { self: false } } });
      canal.subscribe((estado) => {
        if (estado === 'SUBSCRIBED') {
          void canal
            .send({ type: 'broadcast', event: 'numeros-cambiaron', payload: {} })
            .catch(() => undefined)
            .finally(() => void this.sb.removeChannel(canal));
        }
      });
    } catch {
      // sin Realtime: el sondeo lo recupera
    }
  }

  // No depende de que exista un sorteo activo: el canal se abre una vez al iniciar la pantalla.
  suscribirCambios(alCambiar: () => void, alNumeros?: () => void): SuscripcionCambios {
    let canal: RealtimeChannel | undefined;
    try {
      canal = this.sb
        .channel('ruleta-cambios')
        .on('postgres_changes', { event: 'INSERT', schema: 'ruleta', table: 'sorteos' }, () => alCambiar())
        .on('postgres_changes', { event: 'UPDATE', schema: 'ruleta', table: 'sorteos' }, () => alCambiar())
        .on('postgres_changes', { event: '*', schema: 'ruleta', table: 'categorias' }, () => alCambiar())
        .on('postgres_changes', { event: '*', schema: 'ruleta', table: 'premios' }, () => alCambiar())
        .on('postgres_changes', { event: '*', schema: 'ruleta', table: 'participantes' }, () => (alNumeros ?? alCambiar)())
        .subscribe();
    } catch {
      canal = undefined;
    }
    return {
      cerrar: () => {
        if (canal) void this.sb.removeChannel(canal);
      },
    };
  }
}
