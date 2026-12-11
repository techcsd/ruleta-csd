import { Component, DestroyRef, computed, inject, OnInit, signal } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { RealtimeChannel } from '@supabase/supabase-js';
import { CategoriasService } from '../../../core/data/categorias.service';
import { ColaService } from '../../../core/data/cola.service';
import { NumerosService } from '../../../core/data/numeros.service';
import { CanalOrdenes, RealtimeService } from '../../../core/data/realtime.service';
import { ResultadosService } from '../../../core/data/resultados.service';
import { SorteosService } from '../../../core/data/sorteos.service';
import { ResultadoAdmin } from '../../../core/models/resultado.model';
import { SupabaseService } from '../../../core/supabase/supabase.service';
import { UnidadCola, conPrioridad, premiosEnOrden, seSaltara, unidadActual, unidadesPendientes, unidadesSaltadas } from '../../../shared/utils/cola';
import { ConfirmService } from '../../../shared/ui/confirm-modal/confirm.service';
import { IconoPremio } from '../../../shared/ui/icono-premio/icono-premio';
import { Skeleton } from '../../../shared/ui/skeleton/skeleton';
import { ToastService } from '../../../shared/ui/toast/toast.service';
import { AdminContexto } from '../admin-contexto';

// Control en vivo (móvil primero): arma la ruleta, ve el premio que se sortea ahora y la cola (RE-06), puede elegir
// qué premio se sortea en ese momento y deshace un giro cuyo ganador no está en la sala ("No estaba presente").
// Aquí SÍ se ve la categoría (es la pantalla del admin, no la pública).
@Component({
  selector: 'app-admin-control',
  imports: [RouterLink, DecimalPipe, Skeleton, IconoPremio],
  templateUrl: './control.html',
  styleUrl: './control.scss',
})
export class AdminControl implements OnInit {
  protected readonly ctx = inject(AdminContexto);
  protected readonly sorteos = inject(SorteosService);
  private readonly numerosSvc = inject(NumerosService);
  private readonly colaSvc = inject(ColaService);
  private readonly categoriasSvc = inject(CategoriasService);
  private readonly resSvc = inject(ResultadosService);
  private readonly realtime = inject(RealtimeService);
  private readonly sb = inject(SupabaseService).client;
  private readonly toast = inject(ToastService);
  private readonly confirm = inject(ConfirmService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly ultimos = signal<ResultadoAdmin[]>([]);
  // modo respaldo: presentes en la rifa. Modo normal: no se usa (manda la cola).
  protected readonly enJuego = signal<number | null>(null);
  // la cola calculada por la base de datos: una fila por unidad de premio
  protected readonly cola = signal<UnidadCola[]>([]);
  protected readonly colaCargada = signal(false);
  protected readonly verTodaLaCola = signal(false);
  protected readonly fijando = signal<string | null>(null);
  protected readonly actual = computed(() => unidadActual(this.cola()));
  protected readonly pendientes = computed(() => unidadesPendientes(this.cola()));
  protected readonly saltadas = computed(() => unidadesSaltadas(this.cola()));
  protected readonly seSaltara = seSaltara;
  // filtros de la cola: texto (premio, monto, categoría) y categoría. Con filtro activo se muestran todas las coincidencias.
  protected readonly busquedaCola = signal('');
  protected readonly categoriaCola = signal('');
  protected readonly categoriasCola = computed(() => {
    const ids = new Set(this.cola().map((u) => u.categoria_id));
    return this.categoriasSvc.categorias().filter((c) => ids.has(c.id));
  });
  protected readonly filtrandoCola = computed(() => !!this.busquedaCola().trim() || !!this.categoriaCola());
  protected readonly colaFiltrada = computed(() => {
    const q = this.busquedaCola().trim().toLowerCase();
    const cat = this.categoriaCola();
    return this.cola().filter((u) => {
      if (cat && u.categoria_id !== cat) return false;
      if (!q) return true;
      const texto = `${u.descripcion} ${u.valor ?? ''} ${u.valor ?? ''} ${this.categoriaDe(u)} ${u.posicion}`.toLowerCase();
      return q.split(/\s+/).every((w) => texto.includes(w.replace(/[,$]/g, '')));
    });
  });
  protected readonly colaVisible = computed(() =>
    this.filtrandoCola() || this.verTodaLaCola() ? this.colaFiltrada() : this.cola().slice(0, 12),
  );
  private readonly nombresCategoria = computed(() => new Map(this.categoriasSvc.categorias().map((c) => [c.id, c.nombre])));
  protected categoriaDe(u: UnidadCola): string {
    return this.nombresCategoria().get(u.categoria_id) ?? '';
  }
  protected readonly cargando = signal(true);
  protected readonly sinConexion = signal(false);
  protected readonly cambiandoHabilitador = signal(false);
  protected readonly ausentando = signal<string | null>(null);

  private canal?: RealtimeChannel;
  private temporizador?: ReturnType<typeof setInterval>;
  private silencioHasta = 0;

  protected readonly activo = this.sorteos.activo;
  protected readonly modoRespaldo = computed(() => !!this.activo()?.respaldo_premio_id);

  constructor() {
    this.destroyRef.onDestroy(() => {
      clearInterval(this.temporizador);
      this.canalOrdenes?.cerrar();
      clearTimeout(this.temporizadorPulsacion);
      clearTimeout(this.temporizadorPeticion);
      if (this.canal) void this.sb.removeChannel(this.canal);
    });
  }

  async ngOnInit(): Promise<void> {
    try {
      await this.ctx.iniciar();
      await this.sondear(true);
    } catch {
      this.sinConexion.set(true);
    }
    this.cargando.set(false);
    this.temporizador = setInterval(() => {
      if (!document.hidden) void this.sondear();
    }, 3000);
    this.canal = this.sb
      .channel('control-resultados')
      .on('postgres_changes', { event: '*', schema: 'ruleta', table: 'resultados' }, () => void this.sondear(true))
      .on('postgres_changes', { event: 'UPDATE', schema: 'ruleta', table: 'sorteos' }, () => void this.sondear(true))
      .subscribe();
  }

  // Habilitador + números en juego + últimos giros vigentes.
  private async sondear(forzar = false): Promise<void> {
    if (!forzar && Date.now() < this.silencioHasta) return;
    try {
      await this.sorteos.refrescarActivo();
      const s = this.sorteos.activo();
      if (!s) {
        this.ultimos.set([]);
        this.enJuego.set(null);
        this.cola.set([]);
      } else {
        const [res, pozo, cola] = await Promise.all([
          this.resSvc.listarAdmin(s.id),
          s.respaldo_premio_id ? this.numerosSvc.respaldo(s.id) : Promise.resolve(null),
          this.colaSvc.cola(s.id),
        ]);
        this.asegurarCanal(s.id);
        this.ultimos.set(res.slice(0, 5));
        this.enJuego.set(pozo ? pozo.length : null);
        this.cola.set(cola);
        this.colaCargada.set(true);
      }
      this.sinConexion.set(false);
    } catch {
      this.sinConexion.set(true);
    }
  }

  // ---- Girar desde el móvil (la presentación ejecuta el giro) ------------------------------------
  protected readonly pidiendo = signal(false);
  protected readonly avisoGiro = signal('');
  private temporizadorPeticion?: ReturnType<typeof setTimeout>;
  private canalOrdenes?: CanalOrdenes;
  private canalSorteo: string | null = null;
  // hay a quién sortear: en respaldo, presentes; en normal, un premio actual en la cola (con elegibles)
  protected readonly hayQueSortear = computed(() => (this.modoRespaldo() ? (this.enJuego() ?? 0) > 0 : !!this.actual()));
  protected readonly puedePedir = computed(() => !!this.activo() && !!this.activo()?.giro_habilitado && this.hayQueSortear() && !this.pidiendo());

  // Protección opcional contra toques accidentales (bolsillo, sala con ruido): mantener pulsado ~0,6 s. Se recuerda en el móvil.
  protected readonly protegido = signal(this.leerProteccion());
  protected readonly sosteniendo = signal(false);
  private temporizadorPulsacion?: ReturnType<typeof setTimeout>;

  private leerProteccion(): boolean {
    try {
      return localStorage.getItem('ruleta-girar-protegido') === '1';
    } catch {
      return false;
    }
  }
  protected alternarProteccion(): void {
    const v = !this.protegido();
    this.protegido.set(v);
    try {
      localStorage.setItem('ruleta-girar-protegido', v ? '1' : '0');
    } catch {
      // sin almacenamiento: queda en memoria
    }
  }
  protected empezarPulsacion(ev: Event): void {
    if (!this.protegido() || !this.puedePedir()) return;
    ev.preventDefault();
    this.sosteniendo.set(true);
    this.temporizadorPulsacion = setTimeout(() => {
      this.sosteniendo.set(false);
      void this.pedirGiro();
    }, 600);
  }
  protected cancelarPulsacion(): void {
    clearTimeout(this.temporizadorPulsacion);
    this.sosteniendo.set(false);
  }
  // Sin protección: un toque (click). Con protección: solo teclado (detail 0); el toque lo gestiona la pulsación larga.
  protected alHacerClic(ev: MouseEvent): void {
    if (!this.puedePedir()) return;
    if (!this.protegido() || ev.detail === 0) void this.pedirGiro();
  }

  // La orden sale por un WebSocket ya conectado (Broadcast directo a la presentación) EN PARALELO con la petición
  // autenticada a la base de datos: la presentación empieza a girar en cuanto llega, sin esperar a la base de datos.
  private asegurarCanal(sorteoId: string | null): void {
    if (sorteoId === this.canalSorteo) return;
    this.canalOrdenes?.cerrar();
    this.canalOrdenes = sorteoId ? this.realtime.abrirCanalOrdenes(sorteoId) : undefined;
    this.canalSorteo = sorteoId;
  }

  protected async pedirGiro(): Promise<void> {
    const s = this.activo();
    if (!s || !this.puedePedir()) return;
    this.pidiendo.set(true);
    this.avisoGiro.set('');
    const antes = this.ultimos()[0]?.id ?? null;
    this.asegurarCanal(s.id);
    try {
      // en paralelo: el servidor valida que quien pide es admin; el Broadcast solo avisa a la presentación
      await Promise.all([this.sorteos.solicitarGiro(s.id), this.canalOrdenes?.enviarGiro()]);
    } catch (e) {
      this.avisoGiro.set((e as Error).message);
      this.pidiendo.set(false);
      return;
    }
    // si en ~10 s no aparece un resultado nuevo, probablemente no hay una presentación abierta
    this.temporizadorPeticion = setTimeout(() => {
      if ((this.ultimos()[0]?.id ?? null) === antes) {
        this.avisoGiro.set('La pantalla de presentación no respondió. ¿Está abierta /presentacion en el portátil?');
      }
      this.pidiendo.set(false);
    }, 10_000);
    // en cuanto llega el resultado (Realtime) se muestra y el botón se libera cuando termina la animación
    const vigilar = setInterval(() => {
      if ((this.ultimos()[0]?.id ?? null) !== antes) {
        clearInterval(vigilar);
        clearTimeout(this.temporizadorPeticion);
        this.avisoGiro.set('');
        setTimeout(() => this.pidiendo.set(false), 7000); // la animación dura 5,5–7,5 s
      }
    }, 150);
    setTimeout(() => clearInterval(vigilar), 11_000);
  }

  // El interruptor que se toca delante de la gente: arma / bloquea la ruleta.
  protected async alternarHabilitador(): Promise<void> {
    const s = this.activo();
    if (!s || this.cambiandoHabilitador()) return;
    this.cambiandoHabilitador.set(true);
    try {
      await this.sorteos.alternar(s.id, 'giro_habilitado', !s.giro_habilitado);
    } catch (e) {
      this.toast.error((e as Error).message);
    } finally {
      this.cambiandoHabilitador.set(false);
      this.silencioHasta = Date.now() + 1500;
    }
  }

  // RC16: el ganador no está en la sala. Se anula su resultado, queda fuera del bote y el premio vuelve al stock.
  protected async noEstabaPresente(r: ResultadoAdmin): Promise<void> {
    if (this.ausentando()) return;
    const quien = r.nombre_participante;
    const ok = await this.confirm.confirmar({
      titulo: 'No estaba presente',
      mensaje: `¿Marcar a ${quien} como no presente? Se anula su resultado y el ${r.premio_descripcion} vuelve al stock.`,
      textoConfirmar: 'Sí, no estaba',
      peligro: true,
    });
    if (!ok) return;
    this.ausentando.set(r.id);
    try {
      const f = await this.resSvc.marcarAusente(r.id);
      this.toast.ok(`Premio devuelto a la cabeza de la cola: ${f.premio_descripcion} · ${f.nombre ?? 'esa persona'} queda fuera.`);
      const s = this.activo();
      if (s) void this.canalOrdenes?.enviarCambio();
      await this.sondear(true);
    } catch (e) {
      this.toast.error((e as Error).message);
    } finally {
      this.ausentando.set(null);
    }
  }

  // «Sortear este ahora»: el premio elegido pasa a la cabeza de la cola (fijar_orden_cola) y la presentación lo anuncia.
  // El orden de los demás se conserva. Solo un premio con elegibles puede ser el actual (si no, se saltaría solo).
  protected async sortearAhora(u: UnidadCola): Promise<void> {
    const s = this.activo();
    if (!s || this.fijando() || u.entregado || this.seSaltara(u) || this.actual()?.premio_id === u.premio_id) return;
    this.fijando.set(u.premio_id);
    try {
      const ids = conPrioridad(premiosEnOrden(this.cola()).map((p) => p.premio_id), u.premio_id);
      await this.colaSvc.fijarOrden(ids);
      void this.canalOrdenes?.enviarCambio(); // la presentación y la pública recargan el premio actual (por el canal ya abierto)
      this.toast.ok(`Ahora se sortea: ${u.descripcion}`);
      await this.sondear(true);
    } catch (e) {
      this.toast.error((e as Error).message);
    } finally {
      this.fijando.set(null);
    }
  }
}
