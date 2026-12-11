import { ChangeDetectorRef, Component, DestroyRef, ElementRef, afterNextRender, computed, effect, inject, input, model, output, signal, untracked, viewChild } from '@angular/core';
import { SegmentoNumero } from '../../../core/models/participante.model';
import { DURACION_REDUCIDA_MS, EASING_GIRO, cubicBezier, sortearParametros } from '../../utils/ruleta-math';
import {
  completarPozo,
  CONTRA_MS,
  CONTRA_PX,
  COLA_MIN,
  INDICE_GANADOR,
  PREFIJO_MITAD,
  Ficha,
  aFichas,
  anchoFicha,
  centrarX,
  construirCarrete,
  construirReposo,
  desfaseFinal,
  indiceBajoMarcador,
  mismoPozo,
  paso,
  separacion,
} from '../../utils/tira-math';

const ANCHO_POR_DEFECTO = 900; // sin medidas (p. ej. antes del primer render)

// Tira de números: sustituye a la rueda con el MISMO contrato (ver RuletaWheel).
// Un carril horizontal de fichas se desliza de derecha a izquierda tras un marcador fijo central.
// Solo transforms CSS (nada de layout). PRIVACIDAD: recibe a los elegibles con su nombre (público a propósito),
// pero el ganador llega solo como id: su nombre nunca entra en este componente.
@Component({
  selector: 'app-tira-numeros',
  templateUrl: './tira-numeros.html',
  styleUrl: './tira-numeros.scss',
})
export class TiraNumeros {
  readonly numeros = input.required<SegmentoNumero[]>();
  readonly acento = input('#F57C00');
  // Incógnita: con `ocultar` las fichas muestran «?» en reposo y los nombres solo aparecen mientras la tira gira.
  readonly ocultar = input(false);
  // Nombres de relleno: si quedan pocos elegibles (p. ej. 1) la tira se completa con ellos para que el público no vea una sola carta.
  readonly relleno = input<SegmentoNumero[]>([]);
  protected readonly incognita = computed(() => this.ocultar() && !this.girando());
  // true mientras dura la animación (el padre lo usa para deshabilitar el botón)
  readonly girando = model(false);
  readonly giroTerminado = output<SegmentoNumero>();
  readonly segmentoCruzado = output<void>();

  private readonly ventana = viewChild<ElementRef<HTMLElement>>('ventana');
  private readonly carril = viewChild<ElementRef<HTMLElement>>('carril');
  private readonly deriva = viewChild<ElementRef<HTMLElement>>('deriva');
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly destroyRef = inject(DestroyRef);

  // Pozo que se dibuja; se congela durante el giro.
  private readonly lista = signal<SegmentoNumero[]>([]);
  protected readonly carrete = signal<Ficha[]>([]);
  // desplazamiento en reposo (el giro escribe el transform a mano y lo deja aquí al terminar)
  protected readonly xReposo = signal(0);
  private readonly anchoVentana = signal(0);
  protected readonly ancho = computed(() => anchoFicha(this.anchoVentana() || ANCHO_POR_DEFECTO));
  protected readonly gap = computed(() => separacion(this.ancho()));
  protected readonly total = computed(() => this.lista().length);
  protected readonly etiqueta = computed(() =>
    this.numeros().length ? `Tira con ${this.numeros().length} participantes en juego` : 'No queda nadie en juego',
  );

  // ficha que descansa bajo el marcador y medidas con las que se colocó (para recentrar al cambiar el tamaño)
  private indiceCentral = 0;
  private layoutPrevio = '';
  private raf = 0;
  private resolverGiro?: () => void;
  private temporizador?: ReturnType<typeof setTimeout>;
  private observador?: ResizeObserver;

  constructor() {
    effect(() => {
      const nueva = completarPozo(this.numeros(), this.relleno());
      this.ancho(); // si cambia el tamaño de la ficha o de la ventana, se recoloca
      this.anchoVentana();
      // el padre cambia el pozo fuera del giro; durante la animación se ignora
      if (untracked(() => this.girando())) return;
      untracked(() => this.aplicarPozo(nueva));
    });
    afterNextRender(() => {
      const el = this.ventana()?.nativeElement;
      if (!el) return;
      this.anchoVentana.set(el.clientWidth);
      if (typeof ResizeObserver === 'function') {
        this.observador = new ResizeObserver(() => this.anchoVentana.set(el.clientWidth));
        this.observador.observe(el);
      }
    });
    this.destroyRef.onDestroy(() => {
      cancelAnimationFrame(this.raf);
      clearTimeout(this.temporizador);
      this.observador?.disconnect();
      this.resolverGiro?.();
    });
  }

  private medirVentana(): number {
    return this.ventana()?.nativeElement.clientWidth || this.anchoVentana() || ANCHO_POR_DEFECTO;
  }

  // Redibuja el reposo. Si el pozo es el mismo (y ya hay tira) no se toca nada: así un sondeo que
  // devuelve la misma lista no baraja los números en pantalla.
  private aplicarPozo(nueva: SegmentoNumero[]): void {
    const igual = mismoPozo(nueva, this.lista());
    this.lista.set(nueva);
    const ventana = this.medirVentana();
    const layout = `${ventana}|${this.ancho()}`;
    if (igual && this.carrete().length) {
      // mismo pozo: no se baraja, pero si cambió el tamaño (primer render, ventana, pantalla completa) se recentra
      if (layout !== this.layoutPrevio) {
        this.layoutPrevio = layout;
        this.xReposo.set(centrarX(this.indiceCentral, ventana, this.ancho(), this.gap()));
      }
      return;
    }
    const reposo = construirReposo(nueva);
    this.carrete.set(aFichas(reposo));
    this.indiceCentral = Math.floor(reposo.length / 2);
    this.layoutPrevio = layout;
    this.xReposo.set(centrarX(this.indiceCentral, ventana, this.ancho(), this.gap()));
  }

  private pintar(x: number): void {
    const el = this.carril()?.nativeElement;
    if (el) el.style.transform = `translate3d(${x}px, 0, 0)`;
  }

  // Anima el carril hasta que la ficha de `participanteId` queda bajo el marcador.
  // El ganador solo vive en esta variable local: nunca se escribe en DOM ni en consola.
  // Devuelve false si no está en el pozo (no se anima nada).
  async girarHasta(participanteId: string): Promise<boolean> {
    const pozo = this.lista();
    const ganador = pozo.find((s) => s.id === participanteId);
    if (!ganador || this.girando()) return false;

    this.girando.set(true);
    const reducido = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (pozo.length === 1) {
      await this.destacarUnica(reducido);
    } else {
      const ventana = this.medirVentana();
      const ancho = this.ancho();
      const gap = this.gap();
      const actual = this.carrete();
      const x = this.xReposo() + this.detenerDeriva();
      const c = indiceBajoMarcador(x, ventana, ancho, gap, actual.length);

      // ventana de fichas ya visibles (se conservan), reubicada en los índices 0..2*PREFIJO_MITAD
      const prefijo: SegmentoNumero[] = [];
      for (let i = -PREFIJO_MITAD; i <= PREFIJO_MITAD; i++) {
        const f = actual[c + i];
        prefijo.push(f ? { id: f.id, etiqueta: f.etiqueta } : pozo[Math.floor(Math.random() * pozo.length)]);
      }
      const cola = Math.max(COLA_MIN, Math.ceil(ventana / 2 / paso(ancho, gap)) + 2);
      const carrete = construirCarrete(pozo, participanteId, { prefijo, cola })!;
      this.carrete.set(aFichas(carrete));
      this.cdr.detectChanges();

      // misma posición visual: la ficha que estaba bajo el marcador pasa a ser la central
      const inicio = x - centrarX(c, ventana, ancho, gap) + centrarX(PREFIJO_MITAD, ventana, ancho, gap);
      this.pintar(inicio);
      const final = centrarX(INDICE_GANADOR, ventana, ancho, gap) + desfaseFinal(ancho);
      const params = sortearParametros();

      if (reducido) await this.fundir(final);
      else await this.animar(inicio, final, params.duracionMs, { ventana, ancho, gap, total: carrete.length });
      this.xReposo.set(final);
      this.indiceCentral = INDICE_GANADOR;
      this.layoutPrevio = `${ventana}|${ancho}`;
    }

    this.girando.set(false);
    this.reanudarDeriva();
    this.giroTerminado.emit(ganador);
    return true;
  }

  // Misma curva y misma duración (~5,5–7,5 s) que la rueda. Se evalúa en JS para conocer la posición
  // en cada fotograma (tic del sonido).
  private animar(
    inicio: number,
    final: number,
    duracionMs: number,
    m: { ventana: number; ancho: number; gap: number; total: number },
  ): Promise<void> {
    const ease = cubicBezier(...EASING_GIRO);
    // preparación: el carril se escapa ~20 px a la derecha antes de lanzarse (la "contra-rotación" de la rueda)
    const t0 = performance.now() + CONTRA_MS;
    const salida = inicio + CONTRA_PX;
    let ultimo = indiceBajoMarcador(inicio, m.ventana, m.ancho, m.gap, m.total);
    let ultimoTick = 0;
    return new Promise<void>((resolver) => {
      let terminado = false;
      const terminar = () => {
        if (terminado) return;
        terminado = true;
        clearTimeout(seguro);
        cancelAnimationFrame(this.raf);
        this.resolverGiro = undefined;
        this.pintar(final);
        resolver();
      };
      this.resolverGiro = terminar;
      // Red de seguridad: en una ventana oculta/tapada el navegador detiene requestAnimationFrame y la animación no
      // terminaría nunca (la tarjeta del ganador no saldría). El temporizador sí se dispara: el giro acaba a su hora.
      const seguro = setTimeout(terminar, CONTRA_MS + duracionMs + 300);
      const paso = (ahora: number) => {
        if (terminado) return;
        if (ahora < t0) {
          const k = 1 - Math.pow(1 - (ahora - (t0 - CONTRA_MS)) / CONTRA_MS, 3); // ease-out cúbica
          this.pintar(inicio + CONTRA_PX * Math.min(1, Math.max(0, k)));
          this.raf = requestAnimationFrame(paso);
          return;
        }
        const t = Math.min(1, (ahora - t0) / duracionMs);
        const x = salida + (final - salida) * ease(t);
        this.pintar(x);
        const idx = indiceBajoMarcador(x, m.ventana, m.ancho, m.gap, m.total);
        if (idx !== ultimo) {
          ultimo = idx;
          if (ahora - ultimoTick > 45) {
            ultimoTick = ahora;
            this.segmentoCruzado.emit();
          }
        }
        if (t < 1) this.raf = requestAnimationFrame(paso);
        else terminar();
      };
      this.raf = requestAnimationFrame(paso);
    });
  }

  // prefers-reduced-motion: sin deslizamiento; el carril salta al resultado con un fundido de 1,5 s
  // (igual que RuletaWheel.fundir).
  private fundir(final: number): Promise<void> {
    const el = this.carril()?.nativeElement;
    this.pintar(final);
    return new Promise<void>((resolver) => {
      this.resolverGiro = resolver;
      if (el && typeof el.animate === 'function') el.animate([{ opacity: 0.1 }, { opacity: 1 }], { duration: DURACION_REDUCIDA_MS, easing: 'ease-out' });
      this.temporizador = setTimeout(() => {
        this.resolverGiro = undefined;
        resolver();
      }, DURACION_REDUCIDA_MS);
    });
  }

  // Pozo de uno: la única ficha ya está centrada; se destaca un instante y se resuelve.
  private destacarUnica(reducido: boolean): Promise<void> {
    if (reducido) return this.fundir(this.xReposo());
    const ficha = this.carril()?.nativeElement.firstElementChild as HTMLElement | null;
    return new Promise<void>((resolver) => {
      this.resolverGiro = resolver;
      if (ficha && typeof ficha.animate === 'function') {
        ficha.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.12)', offset: 0.4 }, { transform: 'scale(1)' }], { duration: 900, easing: 'ease-in-out' });
      }
      this.temporizador = setTimeout(() => {
        this.resolverGiro = undefined;
        resolver();
      }, 900);
    });
  }

  // Detiene la deriva en reposo SIN salto: devuelve su desplazamiento actual (px) para sumarlo al carril.
  private detenerDeriva(): number {
    const el = this.deriva()?.nativeElement;
    if (!el) return 0;
    let tx = 0;
    if (typeof getComputedStyle === 'function') {
      const m = getComputedStyle(el).transform;
      const v = m && m !== 'none' ? m.match(/matrix\(([^)]+)\)/) : null;
      if (v) tx = Number(v[1].split(',')[4]) || 0;
    }
    el.style.animation = 'none';
    return tx;
  }

  private reanudarDeriva(): void {
    const el = this.deriva()?.nativeElement;
    if (el) el.style.animation = '';
  }
}
