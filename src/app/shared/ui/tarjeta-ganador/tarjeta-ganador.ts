import { DecimalPipe } from '@angular/common';
import { Component, effect, input, output } from '@angular/core';
import { GanadorGiro } from '../../../core/models/resultado.model';

// Tarjeta de revelación: nombre, categoría y premio. Se cierra con clic/Esc o a los 12 s.
@Component({
  selector: 'app-tarjeta-ganador',
  imports: [DecimalPipe],
  templateUrl: './tarjeta-ganador.html',
  styleUrl: './tarjeta-ganador.scss',
  host: { '(document:keydown.escape)': 'cerrar.emit()' },
})
export class TarjetaGanador {
  readonly ganador = input.required<GanadorGiro>();
  readonly autoCerrarMs = input(12000);
  readonly cerrar = output<void>();

  constructor() {
    effect((onCleanup) => {
      const ms = this.autoCerrarMs();
      if (!ms) return;
      const t = setTimeout(() => this.cerrar.emit(), ms);
      onCleanup(() => clearTimeout(t));
    });
  }
}
