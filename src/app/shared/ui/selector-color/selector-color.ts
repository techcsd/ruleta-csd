import { Component, computed, input, output } from '@angular/core';
import { HEX_RE, PALETA_RULETA } from '../../utils/paleta';

@Component({
  selector: 'app-selector-color',
  templateUrl: './selector-color.html',
  styleUrl: './selector-color.scss',
})
export class SelectorColor {
  readonly valor = input('#F57C00');
  readonly cambio = output<string>();

  protected readonly paleta = PALETA_RULETA;
  protected readonly hexValido = computed(() => HEX_RE.test(this.valor()));

  protected escribir(ev: Event): void {
    let v = (ev.target as HTMLInputElement).value.trim();
    if (v && !v.startsWith('#')) v = '#' + v;
    this.cambio.emit(v.toUpperCase());
  }
}
