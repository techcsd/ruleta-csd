import { DecimalPipe } from '@angular/common';
import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { CategoriasService } from '../../../core/data/categorias.service';
import { Categoria } from '../../../core/models/categoria.model';
import { Boton } from '../../../shared/ui/boton/boton';
import { ConfirmService } from '../../../shared/ui/confirm-modal/confirm.service';
import { Modal } from '../../../shared/ui/modal/modal';
import { SelectorColor } from '../../../shared/ui/selector-color/selector-color';
import { ToastService } from '../../../shared/ui/toast/toast.service';
import { HEX_RE, PALETA_RULETA } from '../../../shared/utils/paleta';
import { AdminContexto } from '../admin-contexto';

@Component({
  selector: 'app-admin-categorias',
  imports: [FormsModule, DecimalPipe, Modal, Boton, SelectorColor],
  templateUrl: './categorias.html',
  styleUrl: './categorias.scss',
})
export class AdminCategorias {
  protected readonly ctx = inject(AdminContexto);
  protected readonly svc = inject(CategoriasService);
  private readonly toast = inject(ToastService);
  private readonly confirm = inject(ConfirmService);

  protected readonly modalAbierto = signal(false);
  protected readonly editando = signal<Categoria | null>(null);
  protected readonly nombre = signal('');
  protected readonly premio = signal('');
  protected readonly valor = signal('');
  protected readonly color = signal(PALETA_RULETA[0].hex);
  protected readonly tocado = signal(false);
  protected readonly guardando = signal(false);

  protected get nombreInvalido(): boolean {
    return this.nombre().trim().length < 2;
  }
  protected get premioInvalido(): boolean {
    return this.premio().trim().length < 2;
  }
  protected get valorInvalido(): boolean {
    const v = this.valor().trim();
    return v !== '' && (isNaN(Number(v)) || Number(v) < 0);
  }
  protected get colorInvalido(): boolean {
    return !HEX_RE.test(this.color());
  }

  protected nueva(): void {
    this.editando.set(null);
    this.nombre.set('');
    this.premio.set('');
    this.valor.set('');
    // sugiere el siguiente color de la paleta
    this.color.set(PALETA_RULETA[this.svc.categorias().length % PALETA_RULETA.length].hex);
    this.tocado.set(false);
    this.modalAbierto.set(true);
  }

  protected editar(c: Categoria): void {
    this.editando.set(c);
    this.nombre.set(c.nombre);
    this.premio.set(c.premio_descripcion);
    this.valor.set(c.premio_valor?.toString() ?? '');
    this.color.set(c.color);
    this.tocado.set(false);
    this.modalAbierto.set(true);
  }

  protected async guardar(ev?: Event): Promise<void> {
    ev?.preventDefault();
    this.tocado.set(true);
    const sid = this.ctx.sorteoId();
    if (!sid || this.nombreInvalido || this.premioInvalido || this.valorInvalido || this.colorInvalido) return;
    this.guardando.set(true);
    try {
      const datos = {
        nombre: this.nombre().trim(),
        premio_descripcion: this.premio().trim(),
        premio_valor: this.valor().trim() === '' ? null : Number(this.valor()),
        color: this.color(),
      };
      const e = this.editando();
      if (e) {
        await this.svc.actualizar(e.id, datos);
        this.toast.ok('Categoría actualizada.');
      } else {
        const c = await this.svc.crear({ ...datos, sorteo_id: sid });
        if (!this.ctx.categoriaId()) this.ctx.elegirCategoria(c.id);
        this.toast.ok('Categoría creada.');
      }
      this.modalAbierto.set(false);
    } catch (err) {
      this.toast.error((err as Error).message);
    } finally {
      this.guardando.set(false);
    }
  }

  protected async alternarActiva(c: Categoria, ev: Event): Promise<void> {
    try {
      await this.svc.actualizar(c.id, { activa: (ev.target as HTMLInputElement).checked });
    } catch (err) {
      this.toast.error((err as Error).message);
    }
  }

  protected async mover(c: Categoria, delta: -1 | 1): Promise<void> {
    const ids = this.svc.categorias().map((x) => x.id);
    const i = ids.indexOf(c.id);
    const j = i + delta;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    try {
      await this.svc.reordenar(ids);
    } catch (err) {
      this.toast.error((err as Error).message);
    }
  }

  protected async eliminar(c: Categoria): Promise<void> {
    const ok = await this.confirm.confirmar({
      titulo: 'Eliminar categoría',
      mensaje: `Se eliminará “${c.nombre}” con todos sus participantes y su preselección. Esta acción no se puede deshacer.`,
    });
    if (!ok) return;
    try {
      await this.svc.eliminar(c.id);
      await this.ctx.cargarCategorias();
      this.toast.ok('Categoría eliminada.');
    } catch (err) {
      this.toast.error((err as Error).message);
    }
  }
}
