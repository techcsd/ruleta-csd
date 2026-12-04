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

// Dos mecanismos de Realtime, ambos con respaldo en el sondeo de RuletaSesion:
//
// 1. Broadcast `giro-terminado`: `resultados` no es legible para anon (RLS), así que el cliente
//    que gira avisa DESPUÉS de terminar la animación y las otras pantallas refrescan.
// 2. postgres_changes sobre sorteos / categorias / premios (migración 06): la vista pública se entera
//    de que se activó un sorteo, de que cambió el habilitador o de que se editaron premios.
//    Realtime aplica RLS, así que un borrador se hace visible justo cuando pasa a `activo`.
//
// Si Realtime falla o se corta la red, el sondeo de 5 s de RuletaSesion recupera el estado solo.
@Injectable({ providedIn: 'root' })
export class RealtimeService {
  private readonly sb = inject(SupabaseService).client;

  suscribirGiros(sorteoId: string, alRecibir: () => void): SuscripcionGiros {
    let canal: RealtimeChannel | undefined;
    try {
      canal = this.sb
        .channel(`ruleta-sorteo-${sorteoId}`, { config: { broadcast: { self: false } } })
        .on('broadcast', { event: 'giro-terminado' }, () => alRecibir())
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

  // No depende de que exista un sorteo activo: el canal se abre una vez al iniciar la pantalla.
  suscribirCambios(alCambiar: () => void): SuscripcionCambios {
    let canal: RealtimeChannel | undefined;
    try {
      canal = this.sb
        .channel('ruleta-cambios')
        .on('postgres_changes', { event: 'INSERT', schema: 'ruleta', table: 'sorteos' }, () => alCambiar())
        .on('postgres_changes', { event: 'UPDATE', schema: 'ruleta', table: 'sorteos' }, () => alCambiar())
        .on('postgres_changes', { event: '*', schema: 'ruleta', table: 'categorias' }, () => alCambiar())
        .on('postgres_changes', { event: '*', schema: 'ruleta', table: 'premios' }, () => alCambiar())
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
