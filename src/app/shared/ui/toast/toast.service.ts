import { Injectable, signal } from '@angular/core';

export type TipoToast = 'ok' | 'error' | 'info';

export interface Toast {
  id: number;
  tipo: TipoToast;
  mensaje: string;
  accion?: { texto: string; ejecutar: () => void };
}

@Injectable({ providedIn: 'root' })
export class ToastService {
  private seq = 0;
  private readonly _toasts = signal<Toast[]>([]);
  readonly toasts = this._toasts.asReadonly();

  ok(mensaje: string): void {
    this.mostrar('ok', mensaje, 3500);
  }
  error(mensaje: string): void {
    this.mostrar('error', mensaje, 6000);
  }
  info(mensaje: string): void {
    this.mostrar('info', mensaje, 4000);
  }

  // Con acción (p. ej. "Actualizar") se queda hasta que se cierre.
  conAccion(mensaje: string, texto: string, ejecutar: () => void): void {
    this.mostrar('info', mensaje, 0, { texto, ejecutar });
  }

  cerrar(id: number): void {
    this._toasts.update((l) => l.filter((t) => t.id !== id));
  }

  private mostrar(tipo: TipoToast, mensaje: string, ms: number, accion?: Toast['accion']): void {
    const id = ++this.seq;
    this._toasts.update((l) => [...l, { id, tipo, mensaje, accion }]);
    if (ms > 0) setTimeout(() => this.cerrar(id), ms);
  }
}
