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
  // un admin (el móvil) ordenó girar: la presentación lo ejecuta al instante (Broadcast directo, sin pasar por la base de datos)
  alOrdenGiro: () => void;
}

// Canal que mantiene abierto el panel de admin para enviar órdenes sin esperar a abrir una conexión.
export interface CanalOrdenes {
  enviarGiro(): Promise<void>;
  // aviso de «cambió el premio actual / quién puede ganar» por el MISMO canal ya conectado (otro canal con el mismo tema choca con este)
  enviarCambio(): Promise<void>;
  cerrar(): void;
}

// Mecanismos de Realtime, todos con respaldo en el sondeo de RuletaSesion:
//
// 1. Broadcast `giro-terminado`: `resultados` no es legible para anon (RLS), así que el cliente
//    que gira avisa DESPUÉS de terminar la animación y las otras pantallas refrescan.
// 2. Broadcast `numeros-cambiaron`: desde la ronda 3 anon ya no puede leer `participantes`, y Realtime
//    aplica RLS, así que postgres_changes sobre participantes nunca llega a la pantalla pública. El panel
//    de admin avisa por Broadcast tras cambiar presentes/números.
// 3. postgres_changes sobre sorteos / categorias / premios (migración 06). OJO: NO añadir aquí tablas que no estén
//    en la publicación supabase_realtime (p. ej. participantes): Realtime rechaza el canal ENTERO y se pierden todos
//    los avisos (solo quedaría el sondeo de 5 s).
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
        .on('broadcast', { event: 'girar-ahora' }, () => avisos.alOrdenGiro())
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

  // El panel de admin lo abre UNA vez (al entrar en Control en vivo): así la orden de girar sale por un WebSocket
  // ya conectado (~50 ms) en lugar de abrir una conexión nueva en cada pulsación.
  abrirCanalOrdenes(sorteoId: string): CanalOrdenes {
    let canal: RealtimeChannel | undefined;
    let listo = false;
    try {
      canal = this.sb.channel(`ruleta-sorteo-${sorteoId}`, { config: { broadcast: { self: false } } });
      canal.subscribe((estado) => {
        listo = estado === 'SUBSCRIBED';
      });
    } catch {
      canal = undefined;
    }
    return {
      enviarGiro: async () => {
        if (!canal) return;
        // si aún no conectó (primer segundo en pantalla) se espera como mucho 1,5 s
        for (let i = 0; i < 30 && !listo; i++) await new Promise((r) => setTimeout(r, 50));
        await canal.send({ type: 'broadcast', event: 'girar-ahora', payload: {} }).catch(() => undefined);
      },
      enviarCambio: async () => {
        if (!canal) return;
        for (let i = 0; i < 30 && !listo; i++) await new Promise((r) => setTimeout(r, 50));
        await canal.send({ type: 'broadcast', event: 'numeros-cambiaron', payload: {} }).catch(() => undefined);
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
  // `alCambiarPremios`: un admin editó premios (orden de la cola, activar, cantidad…). Un giro NUNCA toca `premios`, así que
  // este aviso es seguro para recargar el premio actual sin adelantar nada de un giro en curso.
  suscribirCambios(alCambiar: () => void, alCambiarPremios?: () => void): SuscripcionCambios {
    let canal: RealtimeChannel | undefined;
    try {
      canal = this.sb
        .channel('ruleta-cambios')
        .on('postgres_changes', { event: 'INSERT', schema: 'ruleta', table: 'sorteos' }, () => alCambiar())
        .on('postgres_changes', { event: 'UPDATE', schema: 'ruleta', table: 'sorteos' }, () => alCambiar())
        .on('postgres_changes', { event: '*', schema: 'ruleta', table: 'categorias' }, () => alCambiar())
        .on('postgres_changes', { event: '*', schema: 'ruleta', table: 'premios' }, () => {
          alCambiar();
          alCambiarPremios?.();
        })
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
