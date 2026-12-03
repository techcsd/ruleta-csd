import { Injectable, inject } from '@angular/core';
import { RealtimeChannel } from '@supabase/supabase-js';
import { SupabaseService } from '../supabase/supabase.service';

export interface SuscripcionGiros {
  notificar(): void;
  cerrar(): void;
}

// Realtime vía Broadcast. `resultados` no es legible para anon (RLS), así que no se usa
// postgres_changes: el cliente que gira avisa DESPUÉS de terminar la animación y las otras
// pantallas refrescan. Si Realtime falla, el sondeo de 10 s de la vista cubre el hueco.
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
}
