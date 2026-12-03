import { Component, DestroyRef, computed, effect, inject, OnInit, signal } from '@angular/core';
import { RealtimeChannel } from '@supabase/supabase-js';
import { ParticipantesService } from '../../../core/data/participantes.service';
import { PreseleccionService } from '../../../core/data/preseleccion.service';
import { ResultadosService } from '../../../core/data/resultados.service';
import { SorteosService } from '../../../core/data/sorteos.service';
import { CategoriasService } from '../../../core/data/categorias.service';
import { Participante } from '../../../core/models/participante.model';
import { SupabaseService } from '../../../core/supabase/supabase.service';
import { ToastService } from '../../../shared/ui/toast/toast.service';
import { AdminContexto } from '../admin-contexto';

const sinAcentos = (s: string): string => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

// Control en vivo (móvil primero): decide quién gana el PRÓXIMO giro en dos toques.
// Nada de esto se pinta en la pantalla proyectada: vive solo en /admin/control.
@Component({
  selector: 'app-admin-control',
  templateUrl: './control.html',
  styleUrl: './control.scss',
})
export class AdminControl implements OnInit {
  protected readonly ctx = inject(AdminContexto);
  protected readonly sorteos = inject(SorteosService);
  protected readonly categorias = inject(CategoriasService);
  private readonly participantesSvc = inject(ParticipantesService);
  private readonly preSvc = inject(PreseleccionService);
  private readonly resSvc = inject(ResultadosService);
  private readonly sb = inject(SupabaseService).client;
  private readonly toast = inject(ToastService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly participantes = signal<Participante[]>([]);
  protected readonly busqueda = signal('');
  protected readonly cargando = signal(true);
  protected readonly sinConexion = signal(false);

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
      .subscribe();
  }

  private async cargarCategoria(cid: string): Promise<void> {
    this.categoriaCargada = cid;
    this.busqueda.set('');
    try {
      const [lista, pre, ult] = await Promise.all([
        this.participantesSvc.listar(cid),
        this.preSvc.obtener(cid),
        this.resSvc.ultimoDeCategoria(cid),
      ]);
      this.participantes.set(lista);
      this.seleccion.set(pre && !pre.consumido ? pre.participante_id : null);
      this.ultimo.set(ult ? { id: ult.id, nombre: ult.nombre_participante } : null);
      this.baseline.set(ult?.id ?? null);
      this.sinConexion.set(false);
    } catch {
      this.sinConexion.set(true);
    }
  }

  // Reconcilia con el servidor: payload mínimo (1 fila de preselección + 1 último resultado).
  private async sondear(forzar = false): Promise<void> {
    const cid = this.ctx.categoriaId();
    if (!cid || this.escribiendo > 0 || (!forzar && Date.now() < this.silencioHasta)) return;
    try {
      const [pre, ult] = await Promise.all([this.preSvc.obtener(cid), this.resSvc.ultimoDeCategoria(cid)]);
      if (this.escribiendo > 0 || cid !== this.ctx.categoriaId()) return;
      const previo = this.ultimo();
      this.ultimo.set(ult ? { id: ult.id, nombre: ult.nombre_participante } : null);
      this.seleccion.set(pre && !pre.consumido ? pre.participante_id : null);
      if (ult && ult.id !== previo?.id) {
        // hubo un giro: la lista se reinicia para el siguiente
        this.participantes.set(await this.participantesSvc.listar(cid));
      }
      this.sinConexion.set(false);
    } catch {
      this.sinConexion.set(true);
    }
  }

  protected elegirCategoria(ev: Event): void {
    this.ctx.elegirCategoria((ev.target as HTMLSelectElement).value || null);
  }

  // Un toque: fija al ganador del próximo giro. Otro toque sobre el mismo: vuelve a aleatorio.
  protected async tocar(p: Participante): Promise<void> {
    const cid = this.ctx.categoriaId();
    if (!cid) return;
    const previo = this.seleccion();
    const nuevo = previo === p.id ? null : p.id;
    this.seleccion.set(nuevo);
    this.baseline.set(this.ultimo()?.id ?? null);
    await this.escribir(cid, nuevo, previo);
  }

  protected async aleatorio(): Promise<void> {
    const cid = this.ctx.categoriaId();
    if (!cid) return;
    const previo = this.seleccion();
    this.seleccion.set(null);
    this.baseline.set(this.ultimo()?.id ?? null);
    await this.escribir(cid, null, previo);
  }

  private async escribir(cid: string, nuevo: string | null, previo: string | null): Promise<void> {
    this.escribiendo++;
    try {
      if (nuevo) await this.preSvc.fijar(cid, nuevo);
      else await this.preSvc.limpiar(cid);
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
