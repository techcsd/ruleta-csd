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

  protected elegir(k: string | null): void {
    this.cambio.emit(k);
    this.abierto.set(false);
  }
}
