import { Component, DestroyRef, ElementRef, computed, effect, inject, input, model, output, signal, untracked, viewChild } from '@angular/core';
import { SegmentoRuleta } from '../../../core/models/participante.model';
import { colorTexto } from '../../utils/paleta';
import {
  DURACION_REDUCIDA_MS,
  EASING_GIRO,
  calcularAnguloFinal,
  cubicBezier,
  indiceBajoPuntero,
  mod360,
  modoEtiquetas,
  sortearParametros,
} from '../../utils/ruleta-math';

interface SegmentoVista {
  id: string;
  d: string;
  color: string;
  textoColor: string;
  etiqueta: string;
  giroEtiqueta: string;
  clavo: { x: number; y: number };
}

const R = 100;
const COLORES_DEFECTO = ['#F57C00', '#1E88E5', '#2E9E5B', '#E53935', '#8E44AD', '#00A3B4', '#F2B705', '#E8478B'];
const punto = (grados: number, radio: number) => {
  const a = (grados * Math.PI) / 180;
  return { x: +(radio * Math.sin(a)).toFixed(3), y: +(-radio * Math.cos(a)).toFixed(3) };
};

@Component({
  selector: 'app-ruleta-wheel',
  templateUrl: './ruleta-wheel.html',
  styleUrl: './ruleta-wheel.scss',
})
export class RuletaWheel {
  readonly participantes = input.required<SegmentoRuleta[]>();
  readonly colores = input<string[]>([]);
  // true mientras dura la animación (el padre lo usa para deshabilitar el botón)
  readonly girando = model(false);
  readonly giroTerminado = output<SegmentoRuleta>();
  readonly segmentoCruzado = output<void>();

  private readonly rueda = viewChild<ElementRef<HTMLElement>>('rueda');
  private readonly puntero = viewChild<ElementRef<SVGElement>>('puntero');
  private readonly destroyRef = inject(DestroyRef);

  // Lista que se dibuja; se congela durante el giro.
  private readonly lista = signal<SegmentoRuleta[]>([]);
  private rotacion = 0;
  private raf = 0;
  private resolverGiro?: () => void;

  protected readonly total = computed(() => this.lista().length);
  protected readonly modo = computed(() => modoEtiquetas(this.total()));

  protected readonly fuente = computed(() => {
    const n = this.total();
    if (!n) return 6;
    return this.modo() === 'completo'
      ? Math.max(3.4, Math.min(7.5, ((2 * Math.PI * 55) / n) * 0.42))
      : Math.min(5.2, ((2 * Math.PI * 62) / n) * 0.42);
  });

  protected readonly segmentos = computed<SegmentoVista[]>(() => {
    const lista = this.lista();
    const n = lista.length;
    if (!n) return [];
    const colores = this.colores().length ? this.colores() : COLORES_DEFECTO;
    const a = 360 / n;
    const modo = this.modo();
    const maxCar = Math.max(6, Math.floor(70 / (this.fuente() * 0.56)));
    return lista.map((p, i) => {
      const ini = i * a;
      const fin = (i + 1) * a;
      const color = colores[i % colores.length];
      const p1 = punto(ini, R);
      const p2 = punto(fin, R);
      const d =
        n === 1
          ? `M 0 ${-R} A ${R} ${R} 0 1 1 0 ${R} A ${R} ${R} 0 1 1 0 ${-R} Z`
          : `M 0 0 L ${p1.x} ${p1.y} A ${R} ${R} 0 ${a > 180 ? 1 : 0} 1 ${p2.x} ${p2.y} Z`;
      const nombre = p.nombre.length > maxCar ? p.nombre.slice(0, maxCar - 1).trimEnd() + '…' : p.nombre;
      return {
        id: p.id,
        d,
        color,
        textoColor: colorTexto(color),
        etiqueta: modo === 'ninguno' ? '' : nombre,
        giroEtiqueta: `rotate(${ini + a / 2 - 90})`,
        clavo: p1,
      };
    });
  });

  constructor() {
    effect(() => {
      const nueva = this.participantes();
      // el padre cambia la lista fuera del giro; durante la animación se ignora
      if (untracked(() => this.girando())) return;
      untracked(() => this.aplicarLista(nueva));
    });
    this.destroyRef.onDestroy(() => {
      cancelAnimationFrame(this.raf);
      this.resolverGiro?.();
    });
  }

  private aplicarLista(nueva: SegmentoRuleta[]): void {
    this.lista.set(nueva);
    this.rotacion = 0;
    this.pintar(0);
  }

  private pintar(grados: number): void {
    const el = this.rueda()?.nativeElement;
    if (el) el.style.transform = `rotate(${grados}deg)`;
  }

  // Anima la rueda hasta que el puntero cae en el segmento de `participanteId`.
  // El ganador solo vive en esta variable local: nunca se escribe en DOM ni en consola.
  // Devuelve false si el participante no está en la rueda (no se anima nada).
  async girarHasta(participanteId: string): Promise<boolean> {
    const lista = this.lista();
    const indice = lista.findIndex((p) => p.id === participanteId);
    if (indice < 0 || this.girando()) return false;

    this.girando.set(true);
    const params = sortearParametros();
    const final = calcularAnguloFinal({
      actual: this.rotacion,
      indice,
      total: lista.length,
      vueltas: params.vueltas,
      desfase: params.desfase,
    });
    const reducido = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (reducido) await this.fundir(final);
    else await this.animar(final, params.duracionMs, lista.length);

    this.rotacion = mod360(final);
    this.pintar(this.rotacion);
    const ganador = lista[indice];
    this.girando.set(false);
    this.giroTerminado.emit(ganador);
    return true;
  }

  // Misma curva para todos los giros: cubic-bezier(.17,.67,.12,1). Se evalúa en JS para
  // conocer el ángulo en cada fotograma (tick del puntero y sonido).
  private animar(final: number, duracionMs: number, total: number): Promise<void> {
    const ease = cubicBezier(...EASING_GIRO);
    const inicio = this.rotacion;
    const t0 = performance.now();
    let ultimo = indiceBajoPuntero(inicio, total);
    let ultimoTick = 0;
    return new Promise<void>((resolver) => {
      this.resolverGiro = resolver;
      const paso = (ahora: number) => {
        const t = Math.min(1, (ahora - t0) / duracionMs);
        const grados = inicio + (final - inicio) * ease(t);
        this.pintar(grados);
        const idx = indiceBajoPuntero(grados, total);
        if (idx !== ultimo) {
          ultimo = idx;
          if (ahora - ultimoTick > 45) {
            ultimoTick = ahora;
            this.empujarPuntero(Math.min(140, Math.max(60, duracionMs / 60)));
            this.segmentoCruzado.emit();
          }
        }
        if (t < 1) this.raf = requestAnimationFrame(paso);
        else {
          this.resolverGiro = undefined;
          resolver();
        }
      };
      this.raf = requestAnimationFrame(paso);
    });
  }

  // prefers-reduced-motion: sin giro; la rueda salta al resultado con un fundido de 1,5 s.
  private fundir(final: number): Promise<void> {
    const el = this.rueda()!.nativeElement;
    this.pintar(mod360(final));
    return new Promise<void>((resolver) => {
      this.resolverGiro = resolver;
      const anim = el.animate([{ opacity: 0.1 }, { opacity: 1 }], { duration: DURACION_REDUCIDA_MS, easing: 'ease-out' });
      anim.onfinish = () => {
        this.resolverGiro = undefined;
        resolver();
      };
    });
  }

  private empujarPuntero(ms: number): void {
    this.puntero()?.nativeElement.animate(
      [{ transform: 'rotate(0deg)' }, { transform: 'rotate(-22deg)', offset: 0.3 }, { transform: 'rotate(0deg)' }],
      { duration: ms, easing: 'ease-out' },
    );
  }
}
