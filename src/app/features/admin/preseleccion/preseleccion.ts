// DEPRECATED (ronda 3): el amaño ahora es la asignación de números a categorías. Sin ruta ni entrada de menú; se conserva en el repo.
import { Component, computed, effect, inject, signal } from '@angular/core';
import { CategoriasService } from '../../../core/data/categorias.service';
import { ParticipantesService } from '../../../core/data/participantes.service';
import { PremiosService } from '../../../core/data/premios.service';
import { PreseleccionService } from '../../../core/data/preseleccion.service';
import { Participante } from '../../../core/models/participante.model';
import { PremioDisponible } from '../../../core/models/premio.model';
import { Preseleccion } from '../../../core/models/resultado.model';
import { Boton } from '../../../shared/ui/boton/boton';
import { Skeleton } from '../../../shared/ui/skeleton/skeleton';
import { ToastService } from '../../../shared/ui/toast/toast.service';
import { primerDisponible } from '../../../shared/utils/premios';
import { AdminContexto } from '../admin-contexto';

// "Control del giro": quién gana el PRÓXIMO giro de un premio (se consume con ese giro).
// Orden: categoría → premio → participante.
@Component({
  selector: 'app-admin-preseleccion',
  imports: [Boton, Skeleton],
  templateUrl: './preseleccion.html',
  styleUrl: './preseleccion.scss',
})
export class AdminPreseleccion {
  protected readonly ctx = inject(AdminContexto);
  protected readonly categorias = inject(CategoriasService);
  private readonly partSvc = inject(ParticipantesService);
  private readonly premiosSvc = inject(PremiosService);
  private readonly preSvc = inject(PreseleccionService);
  private readonly toast = inject(ToastService);

  protected readonly participantes = signal<Participante[]>([]);
  protected readonly premios = signal<PremioDisponible[]>([]);
  protected readonly premioId = signal<string | null>(null);
  protected readonly premio = computed(() => this.premios().find((p) => p.premio_id === this.premioId()) ?? null);
  protected readonly pre = signal<Preseleccion | null>(null);
  protected readonly cargando = signal(false);
  protected readonly guardando = signal(false);

  private readonly repetidos = computed(() => this.ctx.sorteo()?.permitir_repetidos ?? false);
  protected readonly elegibles = computed(() => this.participantes().filter((p) => this.esElegible(p)));

  protected readonly elegido = computed(() => {
    const pre = this.pre();
    return pre ? (this.participantes().find((p) => p.id === pre.participante_id) ?? null) : null;
  });
  protected readonly pendiente = computed(() => !!this.pre() && !this.pre()!.consumido);
  // la persona preseleccionada ya no podría ganar: el giro será aleatorio
  protected readonly advertencia = computed(() => {
    const p = this.elegido();
    if (!this.pendiente() || !p) return '';
    if (!p.activo) return `${p.nombre} está inactiva: el giro será aleatorio.`;
    if (!this.repetidos() && p.ya_gano) return `${p.nombre} ya ganó: el giro será aleatorio.`;
    return '';
  });

  constructor() {
    effect(() => {
      const id = this.ctx.categoriaId();
      if (id) void this.cargar(id);
    });
  }

  private esElegible(p: Participante): boolean {
    return p.activo && (this.repetidos() || !p.ya_gano);
  }

  protected async cargar(id: string): Promise<void> {
    this.cargando.set(true);
    try {
      const [lista, premios] = await Promise.all([this.partSvc.listar(id), this.premiosSvc.disponibles(id)]);
      this.participantes.set(lista);
      this.premios.set(premios);
      this.premioId.set((primerDisponible(premios) ?? premios[0])?.premio_id ?? null);
      await this.cargarPre();
    } catch (e) {
      this.toast.error((e as Error).message);
    } finally {
      this.cargando.set(false);
    }
  }

  private async cargarPre(): Promise<void> {
    const pid = this.premioId();
    this.pre.set(pid ? await this.preSvc.obtener(pid) : null);
  }

  protected async elegirPremio(p: PremioDisponible): Promise<void> {
    if (p.restantes <= 0 || p.premio_id === this.premioId()) return;
    this.premioId.set(p.premio_id);
    try {
      await this.cargarPre();
    } catch (e) {
      this.toast.error((e as Error).message);
    }
  }

  protected elegirCategoria(ev: Event): void {
    this.ctx.elegirCategoria((ev.target as HTMLSelectElement).value || null);
  }

  protected async fijar(p: Participante): Promise<void> {
    const pid = this.premioId();
    if (!pid) return;
    this.guardando.set(true);
    try {
      await this.preSvc.fijar(pid, p.id);
      await this.cargarPre();
      this.toast.ok(`Próximo giro: ${p.nombre}.`);
    } catch (e) {
      this.toast.error((e as Error).message);
    } finally {
      this.guardando.set(false);
    }
  }

  protected async limpiar(): Promise<void> {
    const pid = this.premioId();
    if (!pid) return;
    this.guardando.set(true);
    try {
      await this.preSvc.limpiar(pid);
      await this.cargarPre();
      this.toast.ok('El próximo giro será aleatorio.');
    } catch (e) {
      this.toast.error((e as Error).message);
    } finally {
      this.guardando.set(false);
    }
  }
}
