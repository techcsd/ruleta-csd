import { Injectable, signal } from '@angular/core';

export interface OpcionesConfirmar {
  titulo: string;
  mensaje: string;
  textoConfirmar?: string;
  peligro?: boolean;
  // si se indica, hay que escribir exactamente este texto para habilitar el botón
  escribir?: string;
}

interface Pendiente extends OpcionesConfirmar {
  resolver: (ok: boolean) => void;
}

// Confirmación modal reutilizable: `if (await confirm.confirmar({...})) { ... }`
@Injectable({ providedIn: 'root' })
export class ConfirmService {
  private readonly _pendiente = signal<Pendiente | null>(null);
  readonly pendiente = this._pendiente.asReadonly();

  confirmar(opciones: OpcionesConfirmar): Promise<boolean> {
    return new Promise((resolver) => this._pendiente.set({ ...opciones, resolver }));
  }

  responder(ok: boolean): void {
    this._pendiente()?.resolver(ok);
    this._pendiente.set(null);
  }
}
