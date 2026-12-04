import { Component, DestroyRef, computed, effect, inject, OnInit, signal } from '@angular/core';
import { RealtimeChannel } from '@supabase/supabase-js';
import { CategoriasService } from '../../../core/data/categorias.service';
import { ParticipantesService } from '../../../core/data/participantes.service';
import { PremiosService } from '../../../core/data/premios.service';
import { PreseleccionService } from '../../../core/data/preseleccion.service';
import { ResultadosService } from '../../../core/data/resultados.service';
import { SorteosService } from '../../../core/data/sorteos.service';
import { Participante } from '../../../core/models/participante.model';
import { PremioDisponible } from '../../../core/models/premio.model';
import { SupabaseService } from '../../../core/supabase/supabase.service';
import { Skeleton } from '../../../shared/ui/skeleton/skeleton';
import { ToastService } from '../../../shared/ui/toast/toast.service';
import { nombreCortoPremio, primerDisponible } from '../../../shared/utils/premios';
import { AdminContexto } from '../admin-contexto';

const sinAcentos = (s: string): string => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

// Control en vivo (móvil primero): arma la ruleta y decide quién gana el PRÓXIMO giro de un premio.
// Orden: categoría → premio → participante. Nada de esto se pinta en la pantalla proyectada.
@Component({
  selector: 'app-admin-control',
  imports: [Skeleton],
  templateUrl: './control.html',
  styleUrl: './control.scss',
})
export class AdminControl implements OnInit {
  protected readonly ctx = inject(AdminContexto);
  protected readonly sorteos = inject(SorteosService);
  protected readonly categorias = inject(CategoriasService);
  private readonly participantesSvc = inject(ParticipantesService);
  private readonly premiosSvc = inject(PremiosService);
  private readonly preSvc = inject(PreseleccionService);
  private readonly resSvc = inject(ResultadosService);
  private readonly sb = inject(SupabaseService).client;
  private readonly toast = inject(ToastService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly participantes = signal<Participante[]>([]);
  protected readonly premios = signal<PremioDisponible[]>([]);
  protected readonly premioId = signal<string | null>(null);
  protected readonly busqueda = signal('');
  protected readonly cargando = signal(true);
  protected readonly sinConexion = signal(false);
  protected readonly cambiandoHabilitador = signal(false);

  // seleccion optimista (id del participante preseleccionado y pendiente)
  protected readonly seleccion = signal<string | null>(null);
  private readonly ultimo = signal<{ id: string; nombre: string } | null>(null);
  private readonly baseline = signal<string | null>(null);

  private escribiendo = 0;
  private silencioHasta = 0;
  private canal?: RealtimeChannel;
  private temporizador?: ReturnType<typeof setInterval>;
  private categoriaCargada: string | null = null;

  protected readonly activo = this.sorteos.activo;
  protected readonly nombrePremio = nombreCortoPremio;

  protected readonly premio = computed(() => this.premios().find((p) => p.premio_id === this.premioId()) ?? null);
  protected readonly premioAgotado = computed(() => !!this.premio() && this.premio()!.restantes <= 0);

  protected readonly elegibles = computed(() => {
    const rep = this.activo()?.permitir_repetidos ?? false;
    return this.participantes().filter((p) => p.activo && (rep || !p.ya_gano));
  });

  protected readonly filtrados = computed(() => {
    const q = sinAcentos(this.busqueda().trim());
    const lista = this.elegibles();
    return q ? lista.filter((p) => sinAcentos(p.nombre).includes(q)) : lista;
  });

  protected readonly nombreSeleccionado = computed(() => {
    const id = this.seleccion();
    return id ? (this.participantes().find((p) => p.id === id)?.nombre ?? null) : null;
  });

  protected readonly consumido = computed(() => {
    const u = this.ultimo();
    return !this.seleccion() && !!u && u.id !== this.baseline() ? u : null;
  });

  constructor() {
    // al cambiar de categoría se recarga todo
    effect(() => {
      const cid = this.ctx.categoriaId();
      if (cid && cid !== this.categoriaCargada) void this.cargarCategoria(cid);
    });
    this.destroyRef.onDestroy(() => {
      clearInterval(this.temporizador);
      if (this.canal) void this.sb.removeChannel(this.canal);
    });
  }

  async ngOnInit(): Promise<void> {
    try {
      await this.ctx.iniciar();
      const a = this.sorteos.activo();
      if (a && this.ctx.sorteoId() !== a.id) await this.ctx.elegirSorteo(a.id);
    } catch {
      this.sinConexion.set(true);
    }
    this.cargando.set(false);
    this.temporizador = setInterval(() => {
      if (!document.hidden) void this.sondear();
    }, 3000);
    this.canal = this.sb
      .channel('control-resultados')
      .on('postgres_changes', { event: 'INSERT', schema: 'ruleta', table: 'resultados' }, () => void this.sondear(true))
      .on('postgres_changes', { event: 'UPDATE', schema: 'ruleta', table: 'sorteos' }, () => void this.sondear(true))
      .subscribe();
  }

  private async cargarCategoria(cid: string): Promise<void> {
    this.categoriaCargada = cid;
    this.busqueda.set('');
    this.premioId.set(null);
    try {
      const [lista, premios] = await Promise.all([this.participantesSvc.listar(cid), this.premiosSvc.disponibles(cid)]);
      this.participantes.set(lista);
      this.premios.set(premios);
      this.premioId.set((primerDisponible(premios) ?? premios[0])?.premio_id ?? null);
      await this.cargarPremio();
      this.sinConexion.set(false);
    } catch {
      this.sinConexion.set(true);
    }
  }

  // Preselección pendiente y último giro del premio elegido.
  private async cargarPremio(): Promise<void> {
    const pid = this.premioId();
    if (!pid) {
      this.seleccion.set(null);
      this.ultimo.set(null);
      this.baseline.set(null);
      return;
    }
    const [pre, ult] = await Promise.all([this.preSvc.obtener(pid), this.resSvc.ultimoDePremio(pid)]);
    if (pid !== this.premioId()) return;
    this.seleccion.set(pre && !pre.consumido ? pre.participante_id : null);
    this.ultimo.set(ult ? { id: ult.id, nombre: ult.nombre_participante } : null);
    this.baseline.set(ult?.id ?? null);
  }

  // Reconcilia con el servidor: payload mínimo (habilitador + premios + 1 preselección + 1 último resultado).
  private async sondear(forzar = false): Promise<void> {
    const cid = this.ctx.categoriaId();
    if (!cid || this.escribiendo > 0 || (!forzar && Date.now() < this.silencioHasta)) return;
    try {
      const pid = this.premioId();
      const [premios] = await Promise.all([this.premiosSvc.disponibles(cid), this.sorteos.refrescarActivo()]);
      if (this.escribiendo > 0 || cid !== this.ctx.categoriaId()) return;
      this.premios.set(premios);
      if (pid && !premios.some((p) => p.premio_id === pid)) this.premioId.set((primerDisponible(premios) ?? premios[0])?.premio_id ?? null);
      const actual = this.premioId();
      if (actual) {
        const [pre, ult] = await Promise.all([this.preSvc.obtener(actual), this.resSvc.ultimoDePremio(actual)]);
        if (this.escribiendo > 0 || cid !== this.ctx.categoriaId() || actual !== this.premioId()) return;
        const previo = this.ultimo();
        this.ultimo.set(ult ? { id: ult.id, nombre: ult.nombre_participante } : null);
        this.seleccion.set(pre && !pre.consumido ? pre.participante_id : null);
        if (ult?.id !== previo?.id) {
          // hubo un giro (o un reinicio): la lista se reinicia para el siguiente
          this.participantes.set(await this.participantesSvc.listar(cid));
        }
      }
      this.sinConexion.set(false);
    } catch {
      this.sinConexion.set(true);
    }
  }

  protected elegirCategoria(ev: Event): void {
    this.ctx.elegirCategoria((ev.target as HTMLSelectElement).value || null);
  }

  protected async elegirPremio(p: PremioDisponible): Promise<void> {
    if (p.restantes <= 0 || p.premio_id === this.premioId()) return;
    this.premioId.set(p.premio_id);
    try {
      await this.cargarPremio();
    } catch {
      this.sinConexion.set(true);
    }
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

  // Un toque: fija al ganador del próximo giro. Otro toque sobre el mismo: vuelve a aleatorio.
  protected async tocar(p: Participante): Promise<void> {
    const pid = this.premioId();
    if (!pid || this.premioAgotado()) return;
    const previo = this.seleccion();
    const nuevo = previo === p.id ? null : p.id;
    this.seleccion.set(nuevo);
    this.baseline.set(this.ultimo()?.id ?? null);
    await this.escribir(pid, nuevo, previo);
  }

  protected async aleatorio(): Promise<void> {
    const pid = this.premioId();
    if (!pid) return;
    const previo = this.seleccion();
    this.seleccion.set(null);
    this.baseline.set(this.ultimo()?.id ?? null);
    await this.escribir(pid, null, previo);
  }

  private async escribir(pid: string, nuevo: string | null, previo: string | null): Promise<void> {
    this.escribiendo++;
    try {
      if (nuevo) await this.preSvc.fijar(pid, nuevo);
      else await this.preSvc.limpiar(pid);
      this.sinConexion.set(false);
    } catch (e) {
      this.seleccion.set(previo); // revierte
      this.toast.error((e as Error).message);
    } finally {
      this.escribiendo--;
      this.silencioHasta = Date.now() + 1500;
    }
  }
}
