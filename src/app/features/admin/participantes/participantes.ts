import { Component, computed, effect, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { CategoriasService } from '../../../core/data/categorias.service';
import { ParticipantesService } from '../../../core/data/participantes.service';
import { Participante } from '../../../core/models/participante.model';
import { Boton } from '../../../shared/ui/boton/boton';
import { ConfirmService } from '../../../shared/ui/confirm-modal/confirm.service';
import { Modal } from '../../../shared/ui/modal/modal';
import { ToastService } from '../../../shared/ui/toast/toast.service';
import { parseNombres } from '../../../shared/utils/parse-nombres';
import { AdminContexto } from '../admin-contexto';

@Component({
  selector: 'app-admin-participantes',
  imports: [FormsModule, Modal, Boton],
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

  // importación
  protected readonly importAbierto = signal(false);
  protected readonly textoImport = signal('');
  protected readonly importando = signal(false);
  protected readonly vista = computed(() =>
    parseNombres(this.textoImport(), this.svc.participantes().map((p) => p.nombre)),
  );

  protected readonly elegibles = computed(() => this.svc.participantes().filter((p) => p.activo && !p.ya_gano).length);

  constructor() {
    effect(() => {
      const id = this.ctx.categoriaId();
      if (id) void this.cargar(id);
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
    this.textoImport.set('');
    this.importAbierto.set(true);
  }

  protected async importar(): Promise<void> {
    const cid = this.ctx.categoriaId();
    if (!cid || !this.vista().nuevos.length) return;
    this.importando.set(true);
    try {
      const r = await this.svc.importar(cid, this.textoImport());
      this.toast.ok(`${r.insertados} participantes importados${r.omitidos ? ` (${r.omitidos} duplicados omitidos)` : ''}.`);
      this.importAbierto.set(false);
    } catch (e) {
      this.toast.error((e as Error).message);
    } finally {
      this.importando.set(false);
    }
  }
}
