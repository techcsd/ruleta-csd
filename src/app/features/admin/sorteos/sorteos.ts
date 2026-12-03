import { DatePipe } from '@angular/common';
import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { SorteosService } from '../../../core/data/sorteos.service';
import { Sorteo } from '../../../core/models/sorteo.model';
import { Boton } from '../../../shared/ui/boton/boton';
import { ConfirmService } from '../../../shared/ui/confirm-modal/confirm.service';
import { Modal } from '../../../shared/ui/modal/modal';
import { ToastService } from '../../../shared/ui/toast/toast.service';
import { AdminContexto } from '../admin-contexto';

@Component({
  selector: 'app-admin-sorteos',
  imports: [FormsModule, DatePipe, Modal, Boton],
  templateUrl: './sorteos.html',
})
export class AdminSorteos {
  protected readonly svc = inject(SorteosService);
  private readonly ctx = inject(AdminContexto);
  private readonly toast = inject(ToastService);
  private readonly confirm = inject(ConfirmService);

  protected readonly modalAbierto = signal(false);
  protected readonly editando = signal<Sorteo | null>(null);
  protected readonly nombre = signal('');
  protected readonly descripcion = signal('');
  protected readonly tocado = signal(false);
  protected readonly guardando = signal(false);
  protected readonly ocupado = signal<string | null>(null);

  protected get nombreInvalido(): boolean {
    return this.nombre().trim().length < 3;
  }

  protected nuevo(): void {
    this.editando.set(null);
    this.nombre.set('');
    this.descripcion.set('');
    this.tocado.set(false);
    this.modalAbierto.set(true);
  }

  protected editar(s: Sorteo): void {
    this.editando.set(s);
    this.nombre.set(s.nombre);
    this.descripcion.set(s.descripcion ?? '');
    this.tocado.set(false);
    this.modalAbierto.set(true);
  }

  protected async guardar(ev: Event): Promise<void> {
    ev.preventDefault();
    this.tocado.set(true);
    if (this.nombreInvalido) return;
    this.guardando.set(true);
    try {
      const datos = { nombre: this.nombre().trim(), descripcion: this.descripcion().trim() || null };
      const e = this.editando();
      if (e) {
        await this.svc.actualizar(e.id, datos);
        this.toast.ok('Sorteo actualizado.');
      } else {
        const creado = await this.svc.crear(datos);
        if (!this.ctx.sorteoId()) await this.ctx.elegirSorteo(creado.id);
        this.toast.ok('Sorteo creado.');
      }
      this.modalAbierto.set(false);
    } catch (err) {
      this.toast.error((err as Error).message);
    } finally {
      this.guardando.set(false);
    }
  }

  protected async alternar(s: Sorteo, campo: 'permitir_repetidos' | 'permitir_giro_publico', ev: Event): Promise<void> {
    const valor = (ev.target as HTMLInputElement).checked;
    try {
      await this.svc.alternar(s.id, campo, valor);
    } catch (err) {
      this.toast.error((err as Error).message);
    }
  }

  protected async activar(s: Sorteo): Promise<void> {
    const otro = this.svc.activo();
    const msg = otro && otro.id !== s.id
      ? `“${otro.nombre}” se finalizará y “${s.nombre}” quedará activo. El público verá solo el sorteo activo.`
      : `“${s.nombre}” quedará visible para el público.`;
    if (!(await this.confirm.confirmar({ titulo: 'Activar sorteo', mensaje: msg, textoConfirmar: 'Activar', peligro: false }))) return;
    await this.accion(s.id, async () => {
      await this.svc.activar(s.id);
      await this.ctx.elegirSorteo(s.id);
      this.toast.ok('Sorteo activado.');
    });
  }

  protected async finalizar(s: Sorteo): Promise<void> {
    const ok = await this.confirm.confirmar({
      titulo: 'Finalizar sorteo',
      mensaje: `“${s.nombre}” dejará de estar visible para el público y no se podrá girar.`,
      textoConfirmar: 'Finalizar',
    });
    if (!ok) return;
    await this.accion(s.id, async () => {
      await this.svc.finalizar(s.id);
      this.toast.ok('Sorteo finalizado.');
    });
  }

  protected async eliminar(s: Sorteo): Promise<void> {
    const ok = await this.confirm.confirmar({
      titulo: 'Eliminar sorteo',
      mensaje: `Se eliminará “${s.nombre}” con sus categorías y participantes. Esta acción no se puede deshacer.`,
    });
    if (!ok) return;
    await this.accion(s.id, async () => {
      await this.svc.eliminar(s.id);
      if (this.ctx.sorteoId() === s.id) {
        const sig = this.svc.sorteos()[0];
        if (sig) await this.ctx.elegirSorteo(sig.id);
      }
      this.toast.ok('Sorteo eliminado.');
    });
  }

  private async accion(id: string, fn: () => Promise<void>): Promise<void> {
    this.ocupado.set(id);
    try {
      await fn();
    } catch (err) {
      this.toast.error((err as Error).message);
    } finally {
      this.ocupado.set(null);
    }
  }
}
