import { Component, computed, input } from '@angular/core';

// Marcador de posición mientras carga algo: mismas medidas que lo real para que nada salte.
//  fila   → fila de lista de administración (alto de .fila)
//  linea  → una línea de texto
//  chip   → pastilla (categoría / premio)
//  rueda  → disco de la ruleta
@Component({
  selector: 'app-skeleton',
  templateUrl: './skeleton.html',
  styleUrl: './skeleton.scss',
  host: { role: 'status', 'aria-busy': 'true', 'aria-label': 'Cargando' },
})
export class Skeleton {
  readonly forma = input<'fila' | 'linea' | 'chip' | 'rueda'>('fila');
  readonly cantidad = input(1);
  protected readonly items = computed(() => Array.from({ length: this.cantidad() }, (_, i) => i));
}
