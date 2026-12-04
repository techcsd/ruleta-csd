import { Component, input, output } from '@angular/core';

export type VarianteBoton = 'primario' | 'acento' | 'secundario' | 'peligro' | 'peligro-suave' | 'fantasma';

@Component({
  selector: 'app-boton',
  templateUrl: './boton.html',
  styleUrl: './boton.scss',
  host: { '[class.bloque]': 'bloque()' },
})
export class Boton {
  readonly variante = input<VarianteBoton>('primario');
  readonly tamano = input<'sm' | 'md' | 'lg'>('md');
  readonly tipo = input<'button' | 'submit'>('button');
  readonly deshabilitado = input(false);
  readonly cargando = input(false);
  readonly bloque = input(false);
  readonly etiqueta = input<string | undefined>(undefined);
  readonly pulsado = output<MouseEvent>();

  protected alPulsar(ev: MouseEvent): void {
    if (this.deshabilitado() || this.cargando()) return;
    this.pulsado.emit(ev);
  }
}
