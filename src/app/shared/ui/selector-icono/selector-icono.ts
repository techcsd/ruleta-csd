import { ChangeDetectionStrategy, Component, input, output, signal } from '@angular/core';
import { resolverIcono } from '../../utils/iconos';
import { IconoPremio } from '../icono-premio/icono-premio';
import { ICONOS_PREMIO_LISTA } from '../icono-premio/iconos';

// Selector de ícono de un premio o artículo: un botón con el ícono actual (el fijado o, si no hay, el adivinado por el
// nombre) que abre una rejilla con todo el set y la opción "Automático" (= null: se adivina por el nombre).
@Component({
  selector: 'app-selector-icono',
  imports: [IconoPremio],
  templateUrl: './selector-icono.html',
  styleUrl: './selector-icono.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(document:keydown.escape)': 'abierto.set(false)' },
})
export class SelectorIcono {
  readonly clave = input<string | null>(null);
  readonly nombre = input('');
  readonly cambio = output<string | null>();

  protected readonly abierto = signal(false);
  protected readonly lista = ICONOS_PREMIO_LISTA;
  protected readonly resuelto = (): string => resolverIcono(this.clave(), this.nombre());

  // el panel es fixed (no absolute): dentro de un modal con overflow:auto se recortaba
  protected readonly pos = signal({ top: 0, left: 0 });

  protected alternar(ev: Event): void {
    if (this.abierto()) {
      this.abierto.set(false);
      return;
    }
    const r = (ev.currentTarget as HTMLElement).getBoundingClientRect();
    const ancho = 260;
    const alto = 300;
    const left = Math.max(8, Math.min(r.left, window.innerWidth - ancho - 8));
    const top = window.innerHeight - r.bottom >= alto + 8 ? r.bottom + 4 : Math.max(8, r.top - alto - 4);
    this.pos.set({ top, left });
    this.abierto.set(true);
  }

  protected elegir(k: string | null): void {
    this.cambio.emit(k);
    this.abierto.set(false);
  }
}
