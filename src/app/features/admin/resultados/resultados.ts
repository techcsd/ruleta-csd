import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, effect, inject, signal } from '@angular/core';
import { ResultadosService } from '../../../core/data/resultados.service';
import { ResultadoAdmin } from '../../../core/models/resultado.model';
import { Boton } from '../../../shared/ui/boton/boton';
import { ToastService } from '../../../shared/ui/toast/toast.service';
import { AdminContexto } from '../admin-contexto';

@Component({
  selector: 'app-admin-resultados',
  imports: [DatePipe, DecimalPipe, Boton],
  templateUrl: './resultados.html',
})
export class AdminResultados {
  protected readonly ctx = inject(AdminContexto);
  private readonly svc = inject(ResultadosService);
  private readonly toast = inject(ToastService);

  protected readonly resultados = signal<ResultadoAdmin[]>([]);
  protected readonly cargando = signal(false);

  constructor() {
    effect(() => {
      const id = this.ctx.sorteoId();
      if (id) void this.cargar(id);
    });
  }

  protected async cargar(id = this.ctx.sorteoId()): Promise<void> {
    if (!id) return;
    this.cargando.set(true);
    try {
      this.resultados.set(await this.svc.listarAdmin(id));
    } catch (e) {
      this.toast.error((e as Error).message);
    } finally {
      this.cargando.set(false);
    }
  }
}
