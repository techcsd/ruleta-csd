import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, computed, effect, inject, signal } from '@angular/core';
import { CategoriasService } from '../../../core/data/categorias.service';
import { PremiosService } from '../../../core/data/premios.service';
import { RealtimeService } from '../../../core/data/realtime.service';
import { ConfirmService } from '../../../shared/ui/confirm-modal/confirm.service';
import { ResultadosService } from '../../../core/data/resultados.service';
import { ResultadoAdmin } from '../../../core/models/resultado.model';
import { Boton } from '../../../shared/ui/boton/boton';
import { IconoPremio } from '../../../shared/ui/icono-premio/icono-premio';
import { Skeleton } from '../../../shared/ui/skeleton/skeleton';
import { ToastService } from '../../../shared/ui/toast/toast.service';
import { etiquetaUnidad } from '../../../shared/utils/premios';
import { AdminContexto } from '../admin-contexto';

@Component({
  selector: 'app-admin-resultados',
  imports: [DatePipe, DecimalPipe, Boton, Skeleton, IconoPremio],
  templateUrl: './resultados.html',
  styleUrl: './resultados.scss',
})
export class AdminResultados {
  protected readonly ctx = inject(AdminContexto);
  private readonly svc = inject(ResultadosService);
  private readonly categoriasSvc = inject(CategoriasService);
  private readonly premiosSvc = inject(PremiosService);
  private readonly toast = inject(ToastService);
  private readonly confirm = inject(ConfirmService);
  private readonly realtime = inject(RealtimeService);
  protected readonly ausentando = signal<string | null>(null);

  protected readonly resultados = signal<ResultadoAdmin[]>([]);
  protected readonly cargando = signal(false);
  protected readonly cargado = signal(false);
  // por defecto solo los vigentes; los anulados (reinicio de resultados) se pueden consultar
  protected readonly verAnulados = signal(false);
  protected readonly unidad = etiquetaUnidad;
  // búsqueda por nombre y filtro por premio recibido (p. ej. «Bono RD$ 5,000»)
  protected readonly busqueda = signal('');
  protected readonly filtroPremio = signal('');
  private static clavePremio(r: ResultadoAdmin): string {
    return `${r.premio_descripcion}|${r.premio_valor ?? ''}`;
  }
  protected etiquetaPremio(r: ResultadoAdmin): string {
    return r.premio_valor !== null ? `${r.premio_descripcion} RD$ ${Math.round(Number(r.premio_valor)).toLocaleString('en-US')}` : r.premio_descripcion;
  }
  protected readonly opcionesPremio = computed(() => {
    const m = new Map<string, { clave: string; etiqueta: string; valor: number; n: number }>();
    for (const r of this.resultados()) {
      const c = AdminResultados.clavePremio(r);
      const e = m.get(c) ?? { clave: c, etiqueta: this.etiquetaPremio(r), valor: Number(r.premio_valor ?? 0), n: 0 };
      e.n++;
      m.set(c, e);
    }
    return [...m.values()].sort((a, b) => a.etiqueta.split(' ')[0].localeCompare(b.etiqueta.split(' ')[0]) || b.valor - a.valor);
  });
  private static norm(t: string): string {
    return t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  }
  protected readonly visibles = computed(() => {
    const q = AdminResultados.norm(this.busqueda().trim());
    const f = this.filtroPremio();
    return this.resultados().filter((r) => (!f || AdminResultados.clavePremio(r) === f) && (!q || AdminResultados.norm(r.nombre_participante ?? '').includes(q)));
  });
  protected readonly filtrando = computed(() => !!this.busqueda().trim() || !!this.filtroPremio());
  protected readonly montoVisible = computed(() => this.visibles().filter((r) => !r.anulado).reduce((a, r) => a + Number(r.premio_valor ?? 0), 0));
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

  // Misma acción y confirmación que en Control en vivo.
  protected async noEstabaPresente(r: ResultadoAdmin): Promise<void> {
    if (this.ausentando()) return;
    const quien = r.nombre_participante;
    const ok = await this.confirm.confirmar({
      titulo: 'No estaba presente',
      mensaje: `¿Marcar a ${quien} como no presente? Se anula su resultado y el ${r.premio_descripcion} vuelve al stock.`,
      textoConfirmar: 'Sí, no estaba',
      peligro: true,
    });
    if (!ok) return;
    this.ausentando.set(r.id);
    try {
      const f = await this.svc.marcarAusente(r.id);
      this.toast.ok(`Premio devuelto a la cabeza de la cola: ${f.premio_descripcion} · ${f.nombre ?? 'esa persona'} queda fuera.`);
      const s = this.ctx.sorteoId();
      if (s) this.realtime.anunciarCambioNumeros(s);
      await this.cargar();
    } catch (e) {
      this.toast.error((e as Error).message);
    } finally {
      this.ausentando.set(null);
    }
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
