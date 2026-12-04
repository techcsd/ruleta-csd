import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, effect, inject, signal } from '@angular/core';
import { CategoriasService } from '../../../core/data/categorias.service';
import { PremiosService } from '../../../core/data/premios.service';
import { ResultadosService } from '../../../core/data/resultados.service';
import { ResultadoAdmin } from '../../../core/models/resultado.model';
import { Boton } from '../../../shared/ui/boton/boton';
import { Skeleton } from '../../../shared/ui/skeleton/skeleton';
import { ToastService } from '../../../shared/ui/toast/toast.service';
import { etiquetaUnidad } from '../../../shared/utils/premios';
import { AdminContexto } from '../admin-contexto';

@Component({
  selector: 'app-admin-resultados',
  imports: [DatePipe, DecimalPipe, Boton, Skeleton],
  templateUrl: './resultados.html',
})
export class AdminResultados {
  protected readonly ctx = inject(AdminContexto);
  private readonly svc = inject(ResultadosService);
  private readonly categoriasSvc = inject(CategoriasService);
  private readonly premiosSvc = inject(PremiosService);
  private readonly toast = inject(ToastService);

  protected readonly resultados = signal<ResultadoAdmin[]>([]);
  protected readonly cargando = signal(false);
  protected readonly cargado = signal(false);
  // por defecto solo los vigentes; los anulados (reinicio de resultados) se pueden consultar
  protected readonly verAnulados = signal(false);
  protected readonly unidad = etiquetaUnidad;
  // cantidad total de cada premio (para mostrar "2 de 2")
  private readonly cantidades = signal(new Map<string, number>());

  protected maxCantidad(r: ResultadoAdmin): number | null {
    return r.premio_id ? (this.cantidades().get(r.premio_id) ?? null) : null;
  }

  constructor() {
    effect(() => {
      const id = this.ctx.sorteoId();
      const anulados = this.verAnulados();
      if (id) void this.cargar(id, anulados);
    });
  }

  protected async cargar(id = this.ctx.sorteoId(), anulados = this.verAnulados()): Promise<void> {
    if (!id) return;
    this.cargando.set(true);
    try {
      const ids = this.categoriasSvc.categorias().map((c) => c.id);
      const [lista, premios] = await Promise.all([this.svc.listarAdmin(id, anulados), ids.length ? this.premiosSvc.listarDeCategorias(ids) : Promise.resolve([])]);
      this.cantidades.set(new Map(premios.map((p) => [p.id, p.cantidad])));
      this.resultados.set(lista);
      this.cargado.set(true);
    } catch (e) {
      this.toast.error((e as Error).message);
    } finally {
      this.cargando.set(false);
    }
  }
}
