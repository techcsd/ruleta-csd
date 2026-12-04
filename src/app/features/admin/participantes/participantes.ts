import { Component, computed, effect, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { CategoriasService } from '../../../core/data/categorias.service';
import { ParticipantesService } from '../../../core/data/participantes.service';
import { Participante } from '../../../core/models/participante.model';
import { Boton } from '../../../shared/ui/boton/boton';
import { ConfirmService } from '../../../shared/ui/confirm-modal/confirm.service';
import { Modal } from '../../../shared/ui/modal/modal';
import { Skeleton } from '../../../shared/ui/skeleton/skeleton';
import { ToastService } from '../../../shared/ui/toast/toast.service';
import { AdminContexto } from '../admin-contexto';
import { ImportarLista } from './importar-lista/importar-lista';

type FiltroParticipacion = 'todos' | 'activos' | 'inactivos';

@Component({
  selector: 'app-admin-participantes',
  imports: [FormsModule, Modal, Boton, Skeleton, ImportarLista],
  templateUrl: './participantes.html',
  styleUrl: './participantes.scss',
})
export class AdminParticipantes {
  protected readonly ctx = inject(AdminContexto);
  protected readonly categorias = inject(CategoriasService);
  protected readonly svc = inject(ParticipantesService);
  private readonly toast = inject(ToastService);
  private readonly confirm = inject(ConfirmService);

  protected readonly cargando = signal(false);
  protected readonly nuevoNombre = signal('');
  protected readonly errorNuevo = signal('');
  protected readonly agregando = signal(false);

  // edición
  protected readonly editando = signal<Participante | null>(null);
  protected readonly editNombre = signal('');
  protected readonly editNota = signal('');
  protected readonly guardando = signal(false);

  // importación (modal "Importar lista")
  protected readonly importAbierto = signal(false);
  protected readonly existentes = computed(() => this.svc.participantes().map((p) => p.nombre));

  // participa / no participa
  protected readonly filtro = signal<FiltroParticipacion>('todos');
  protected readonly seleccion = signal<ReadonlySet<string>>(new Set());
  protected readonly masivo = signal(false);
  protected readonly visibles = computed(() => {
    const f = this.filtro();
    const l = this.svc.participantes();
    return f === 'activos' ? l.filter((p) => p.activo) : f === 'inactivos' ? l.filter((p) => !p.activo) : l;
  });
  protected readonly participan = computed(() => this.svc.participantes().filter((p) => p.activo).length);
  protected readonly nSeleccion = computed(() => this.seleccion().size);

  protected readonly elegibles = computed(() => this.svc.participantes().filter((p) => p.activo && !p.ya_gano).length);

  constructor() {
    effect(() => {
      const id = this.ctx.categoriaId();
      if (id) {
        this.seleccion.set(new Set());
        void this.cargar(id);
      }
    });
  }

  private async cargar(id: string): Promise<void> {
    this.cargando.set(true);
    try {
      await this.svc.cargar(id);
    } catch (e) {
      this.toast.error((e as Error).message);
    } finally {
      this.cargando.set(false);
    }
  }

  protected elegirCategoria(ev: Event): void {
    this.ctx.elegirCategoria((ev.target as HTMLSelectElement).value || null);
  }

  protected async agregar(ev: Event): Promise<void> {
    ev.preventDefault();
    const cid = this.ctx.categoriaId();
    const nombre = this.nuevoNombre().trim();
    this.errorNuevo.set('');
    if (!cid) return;
    if (nombre.length < 2) {
      this.errorNuevo.set('Escribe un nombre (mínimo 2 caracteres).');
      return;
    }
    if (this.svc.participantes().some((p) => p.nombre.toLowerCase() === nombre.replace(/\s+/g, ' ').toLowerCase())) {
      this.errorNuevo.set('Ya existe un participante con ese nombre en esta categoría.');
      return;
    }
    this.agregando.set(true);
    try {
      await this.svc.crear(cid, nombre);
      this.nuevoNombre.set('');
    } catch (e) {
      this.errorNuevo.set((e as Error).message);
    } finally {
      this.agregando.set(false);
    }
  }

  protected abrirEdicion(p: Participante): void {
    this.editando.set(p);
    this.editNombre.set(p.nombre);
    this.editNota.set(p.nota ?? '');
  }

  protected async guardarEdicion(ev?: Event): Promise<void> {
    ev?.preventDefault();
    const p = this.editando();
    if (!p || this.editNombre().trim().length < 2) return;
    this.guardando.set(true);
    try {
      await this.svc.actualizar(p.id, { nombre: this.editNombre(), nota: this.editNota().trim() || null });
      this.editando.set(null);
      this.toast.ok('Participante actualizado.');
    } catch (e) {
      this.toast.error((e as Error).message);
    } finally {
      this.guardando.set(false);
    }
  }

  protected async alternarActivo(p: Participante, ev: Event): Promise<void> {
    try {
      await this.svc.alternarActivo(p.id, (ev.target as HTMLInputElement).checked);
    } catch (e) {
      this.toast.error((e as Error).message);
    }
  }

  protected async mover(p: Participante, delta: -1 | 1): Promise<void> {
    const ids = this.svc.participantes().map((x) => x.id);
    const i = ids.indexOf(p.id);
    const j = i + delta;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    try {
      await this.svc.reordenar(ids);
    } catch (e) {
      this.toast.error((e as Error).message);
    }
  }

  protected async eliminar(p: Participante): Promise<void> {
    if (!(await this.confirm.confirmar({ titulo: 'Eliminar participante', mensaje: `Se eliminará a “${p.nombre}” de la lista.` }))) return;
    try {
      await this.svc.eliminar(p.id);
    } catch (e) {
      this.toast.error((e as Error).message);
    }
  }

  protected async reiniciarUno(p: Participante): Promise<void> {
    try {
      await this.svc.reiniciarYaGano({ id: p.id });
      this.toast.ok(`${p.nombre} vuelve a estar disponible.`);
    } catch (e) {
      this.toast.error((e as Error).message);
    }
  }

  protected async reiniciarTodos(): Promise<void> {
    const cid = this.ctx.categoriaId();
    if (!cid) return;
    const ok = await this.confirm.confirmar({
      titulo: 'Reiniciar ganadores',
      mensaje: 'Todos los participantes de esta categoría volverán a estar disponibles para ganar. El historial de resultados no se borra.',
      textoConfirmar: 'Reiniciar',
      peligro: false,
    });
    if (!ok) return;
    try {
      await this.svc.reiniciarYaGano({ categoriaId: cid });
      this.toast.ok('Ganadores reiniciados.');
    } catch (e) {
      this.toast.error((e as Error).message);
    }
  }

  protected abrirImport(): void {
    this.importAbierto.set(true);
  }

  protected nombreCategoria(): string {
    return this.categorias.categorias().find((c) => c.id === this.ctx.categoriaId())?.nombre ?? '';
  }

  // ---- selección y acción masiva ---------------------------------------------------------

  protected alternarSeleccion(id: string): void {
    this.seleccion.update((s) => {
      const n = new Set(s);
      if (!n.delete(id)) n.add(id);
      return n;
    });
  }

  protected seleccionarVisibles(): void {
    this.seleccion.set(new Set(this.visibles().map((p) => p.id)));
  }

  protected limpiarSeleccion(): void {
    this.seleccion.set(new Set());
  }

  protected async cambiarSeleccionados(activo: boolean): Promise<void> {
    const ids = [...this.seleccion()];
    if (!ids.length) return;
    this.masivo.set(true);
    try {
      await this.svc.alternarActivoVarios(ids, activo);
      const n = ids.length;
      this.toast.ok(n + (n === 1 ? ' participante marcado como ' : ' participantes marcados como ') + (activo ? 'que participan.' : 'que no participan.'));
      this.limpiarSeleccion();
    } catch (e) {
      this.toast.error((e as Error).message);
    } finally {
      this.masivo.set(false);
    }
  }
}
