import { DatePipe } from '@angular/common';
import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ResultadosService } from '../../../core/data/resultados.service';
import { SorteosService } from '../../../core/data/sorteos.service';
import { CampoInterruptor, Sorteo } from '../../../core/models/sorteo.model';
import { Boton } from '../../../shared/ui/boton/boton';
import { ConfirmService } from '../../../shared/ui/confirm-modal/confirm.service';
import { Modal } from '../../../shared/ui/modal/modal';
import { Skeleton } from '../../../shared/ui/skeleton/skeleton';
import { ToastService } from '../../../shared/ui/toast/toast.service';
import { AdminContexto } from '../admin-contexto';

@Component({
  selector: 'app-admin-sorteos',
  imports: [FormsModule, DatePipe, Modal, Boton, Skeleton],
  templateUrl: './sorteos.html',
})
export class AdminSorteos {
  protected readonly svc = inject(SorteosService);
  private readonly resultadosSvc = inject(ResultadosService);
  private readonly ctx = inject(AdminContexto);
  private readonly toast = inject(ToastService);
  private readonly confirm = inject(ConfirmService);

  protected readonly modalAbierto = signal(false);
  protected readonly editando = signal<Sorteo | null>(null);
  protected readonly nombre = signal('');
  protected readonly descripcion = signal('');
  protected readonly tocado = signal(false);
  protected readonly autoBloquear = signal(false);
  protected readonly guardando = signal(false);
  protected readonly ocupado = signal<string | null>(null);

  protected get nombreInvalido(): boolean {
    return this.nombre().trim().length < 3;
  }

  protected nuevo(): void {
    this.editando.set(null);
    this.nombre.set('');
    this.descripcion.set('');
    this.autoBloquear.set(false); // RC25: por defecto se gira libremente mientras esté habilitada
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
        const creado = await this.svc.crear({ ...datos, auto_bloquear_tras_giro: this.autoBloquear() });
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

  protected async alternar(s: Sorteo, campo: CampoInterruptor, ev: Event): Promise<void> {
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

  // Anula los resultados (no los borra) y deja el sorteo como estaba antes del evento.
  protected async reiniciar(s: Sorteo): Promise<void> {
    this.ocupado.set(s.id);
    let n: number;
    try {
      n = await this.resultadosSvc.contarVigentes(s.id);
    } catch (err) {
      this.ocupado.set(null);
      this.toast.error((err as Error).message);
      return;
    }
    this.ocupado.set(null);
    if (n === 0) {
      this.toast.info('Este sorteo no tiene resultados que reiniciar.');
      return;
    }
    const finalizado = s.estado === 'finalizado';
    const base = `Se anularán ${n} resultado${n === 1 ? '' : 's'}. Los participantes volverán a estar disponibles y las preselecciones volverán a quedar pendientes. Las categorías, premios y participantes no se tocan.`;
    const ok = await this.confirm.confirmar({
      titulo: 'Reiniciar resultados',
      mensaje: finalizado ? `“${s.nombre}” ya terminó: es un evento real, no una prueba. ${base}` : base,
      textoConfirmar: 'Reiniciar resultados',
      escribir: finalizado ? s.nombre : undefined,
    });
    if (!ok) return;
    await this.accion(s.id, async () => {
      const anulados = await this.svc.reiniciar(s.id);
      await this.ctx.cargarCategorias();
      this.toast.ok(`Se anularon ${anulados} resultado${anulados === 1 ? '' : 's'}. La ruleta quedó bloqueada.`);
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
