import { Component, computed, effect, inject, signal } from '@angular/core';
import { CategoriasService } from '../../../core/data/categorias.service';
import { ParticipantesService } from '../../../core/data/participantes.service';
import { PreseleccionService } from '../../../core/data/preseleccion.service';
import { Participante } from '../../../core/models/participante.model';
import { Preseleccion } from '../../../core/models/resultado.model';
import { Boton } from '../../../shared/ui/boton/boton';
import { ToastService } from '../../../shared/ui/toast/toast.service';
import { AdminContexto } from '../admin-contexto';

// "Control del giro": quién gana el PRÓXIMO giro de la categoría (se consume con ese giro).
@Component({
  selector: 'app-admin-preseleccion',
  imports: [Boton],
  templateUrl: './preseleccion.html',
  styleUrl: './preseleccion.scss',
})
export class AdminPreseleccion {
  protected readonly ctx = inject(AdminContexto);
  protected readonly categorias = inject(CategoriasService);
  private readonly partSvc = inject(ParticipantesService);
  private readonly preSvc = inject(PreseleccionService);
  private readonly toast = inject(ToastService);

  protected readonly participantes = signal<Participante[]>([]);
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
      const [lista, pre] = await Promise.all([this.partSvc.listar(id), this.preSvc.obtener(id)]);
      this.participantes.set(lista);
      this.pre.set(pre);
    } catch (e) {
      this.toast.error((e as Error).message);
    } finally {
      this.cargando.set(false);
    }
  }

  protected elegirCategoria(ev: Event): void {
    this.ctx.elegirCategoria((ev.target as HTMLSelectElement).value || null);
  }

  protected async fijar(p: Participante): Promise<void> {
    const cid = this.ctx.categoriaId();
    if (!cid) return;
    this.guardando.set(true);
    try {
      await this.preSvc.fijar(cid, p.id);
      this.pre.set(await this.preSvc.obtener(cid));
      this.toast.ok(`Próximo giro: ${p.nombre}.`);
    } catch (e) {
      this.toast.error((e as Error).message);
    } finally {
      this.guardando.set(false);
    }
  }

  protected async limpiar(): Promise<void> {
    const cid = this.ctx.categoriaId();
    if (!cid) return;
    this.guardando.set(true);
    try {
      await this.preSvc.limpiar(cid);
      this.pre.set(null);
      this.toast.ok('El próximo giro será aleatorio.');
    } catch (e) {
      this.toast.error((e as Error).message);
    } finally {
      this.guardando.set(false);
    }
  }
}
