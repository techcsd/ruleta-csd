import { DecimalPipe } from '@angular/common';
import { Component, afterNextRender, effect, input, output } from '@angular/core';
import { GanadorGiro } from '../../../core/models/resultado.model';
import { etiquetaUnidad } from '../../utils/premios';
import { IconoPremio } from '../icono-premio/icono-premio';

// Tarjeta de revelación: número, nombre y premio (nunca la categoría). Se cierra con clic/Esc o a los 12 s.
// `entrada` se emite cuando la tarjeta ya está pintada: el confeti y la fanfarria se atan a ella.
@Component({
  selector: 'app-tarjeta-ganador',
  imports: [DecimalPipe, IconoPremio],
  templateUrl: './tarjeta-ganador.html',
  styleUrl: './tarjeta-ganador.scss',
  host: { '(document:keydown.escape)': 'cerrar.emit()' },
})
export class TarjetaGanador {
  readonly ganador = input.required<GanadorGiro>();
  readonly autoCerrarMs = input(12000);
  readonly cerrar = output<void>();
  readonly entrada = output<void>();

  protected readonly unidad = etiquetaUnidad;

  constructor() {
    afterNextRender(() => this.entrada.emit());
    effect((onCleanup) => {
      const ms = this.autoCerrarMs();
      if (!ms) return;
      const t = setTimeout(() => this.cerrar.emit(), ms);
      onCleanup(() => clearTimeout(t));
    });
  }
}
