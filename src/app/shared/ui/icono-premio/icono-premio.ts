import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';
import { resolverIcono } from '../../utils/iconos';
import { ICONOS_PREMIO } from './iconos';

// Ícono de premio en SVG inline: hereda `currentColor` (sirve en la tarjeta oscura y en una tabla blanca).
// El tamaño se pone por CSS desde fuera (width/height del :host). Decorativo: el nombre del premio ya va en texto.
// Los trazos son constantes del repo (iconos.ts), no entrada de usuario: se marcan como confiables para que
// el sanitizador de Angular no elimine los elementos SVG.
const CACHE = new Map<string, SafeHtml>();

@Component({
  selector: 'app-icono-premio',
  templateUrl: './icono-premio.html',
  styleUrl: './icono-premio.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class IconoPremio {
  private readonly san = inject(DomSanitizer);

  // clave guardada (puede ser null o una clave que ya no exista) y nombre del premio para adivinar
  readonly clave = input<string | null>(null);
  readonly nombre = input('');

  protected readonly trazos = computed<SafeHtml>(() => {
    const k = resolverIcono(this.clave(), this.nombre());
    let h = CACHE.get(k);
    if (!h) {
      h = this.san.bypassSecurityTrustHtml(ICONOS_PREMIO[k]);
      CACHE.set(k, h);
    }
    return h;
  });
}
