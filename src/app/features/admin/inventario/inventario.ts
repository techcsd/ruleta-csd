import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { CategoriasService } from '../../../core/data/categorias.service';
import { NumerosService } from '../../../core/data/numeros.service';
import { ParticipantesService } from '../../../core/data/participantes.service';
import { StockService } from '../../../core/data/stock.service';
import { ResumenStock, StockFila } from '../../../core/models/stock.model';
import { Boton } from '../../../shared/ui/boton/boton';
import { IconoPremio } from '../../../shared/ui/icono-premio/icono-premio';
import { Skeleton } from '../../../shared/ui/skeleton/skeleton';
import { ToastService } from '../../../shared/ui/toast/toast.service';
import { formatoMoneda } from '../../../shared/utils/moneda';
import { estadoNumero } from '../../../shared/utils/numeros';
import { AdminContexto } from '../admin-contexto';
import { FilaInventario, GrupoInventario, construirFilas, nombreArchivo } from './exportar/construir-filas';
import { descargarBlob } from './exportar/descargar';

type Columna = keyof FilaInventario;
type Formato = 'xlsx' | 'pdf' | 'docx';

export type NivelCobertura = 'falta' | 'exacta' | 'sobra';

// Cobertura (RC24): unidades restantes − presentes sin premio. Negativo = gente que se queda sin nada.
export function textoCobertura(c: number): { nivel: NivelCobertura; texto: string } {
  if (c < 0) {
    const n = -c;
    return { nivel: 'falta', texto: `Faltan ${n} ${n === 1 ? 'premio' : 'premios'}: ${n} ${n === 1 ? 'persona se quedaría' : 'personas se quedarían'} sin nada.` };
  }
  if (c === 0) return { nivel: 'exacta', texto: 'Cobertura exacta: alcanza para todos.' };
  return { nivel: 'sobra', texto: `Sobran ${c} ${c === 1 ? 'unidad' : 'unidades'} de premio para la rifa de respaldo.` };
}

@Component({
  selector: 'app-admin-inventario',
  imports: [RouterLink, Boton, Skeleton, IconoPremio],
  templateUrl: './inventario.html',
  styleUrl: './inventario.scss',
})
export class AdminInventario {
  protected readonly ctx = inject(AdminContexto);
  private readonly stockSvc = inject(StockService);
  private readonly numerosSvc = inject(NumerosService);
  private readonly participantesSvc = inject(ParticipantesService);
  private readonly categoriasSvc = inject(CategoriasService);
  private readonly toast = inject(ToastService);

  protected readonly cargando = signal(false);
  protected readonly resumen = signal<ResumenStock | null>(null);
  protected readonly filas = signal<StockFila[]>([]);
  protected readonly sinPremios = signal(0);
  protected readonly exportando = signal<Formato | null>(null);
  protected readonly orden = signal<{ col: Columna; dir: 1 | -1 } | null>(null);
  protected readonly dinero = formatoMoneda;

  protected readonly cobertura = computed(() => (this.resumen() ? textoCobertura(this.resumen()!.cobertura) : null));

  // grupos por categoría; el orden por columna actúa DENTRO de cada grupo (los subtotales no cambian).
  // Las exportaciones usan siempre el orden canónico (`filas`), no este.
  protected readonly vista = computed(() => {
    const { grupos, totales } = construirFilas(this.filas());
    const o = this.orden();
    const ordenados: GrupoInventario[] = o
      ? grupos.map((g) => ({
          ...g,
          filas: [...g.filas].sort((a, b) => {
            const x = a[o.col] ?? '';
            const y = b[o.col] ?? '';
            return (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'es')) * o.dir;
          }),
        }))
      : grupos;
    return { grupos: ordenados, totales };
  });

  constructor() {
    effect(() => {
      const sid = this.ctx.sorteoId();
      if (!sid) return;
      untracked(() => void this.cargar(sid));
    });
  }

  protected async cargar(sorteoId = this.ctx.sorteoId()): Promise<void> {
    if (!sorteoId) return;
    this.cargando.set(true);
    try {
      await this.ctx.iniciar(); // categorías cargadas antes de calcular "categoría sin premios"
      // números en categorías sin premios disponibles (no entrarán al sorteo): las categorías ya están, todo en paralelo
      const [resumen, filas, participantes, conPremios] = await Promise.all([
        this.stockSvc.resumen(sorteoId),
        this.stockSvc.stockPremios(sorteoId),
        this.participantesSvc.cargarSorteo(sorteoId),
        this.numerosSvc.categoriasConPremios(sorteoId, this.categoriasSvc.categorias()),
      ]);
      this.resumen.set(resumen);
      this.filas.set(filas);
      const rep = this.ctx.sorteo()?.permitir_repetidos ?? false;
      this.sinPremios.set(participantes.filter((p) => estadoNumero(p, rep, conPremios) === 'sin-premios').length);
    } catch (e) {
      this.toast.error((e as Error).message);
    } finally {
      this.cargando.set(false);
    }
  }

  protected ordenar(col: Columna): void {
    const o = this.orden();
    this.orden.set(!o || o.col !== col ? { col, dir: 1 } : o.dir === 1 ? { col, dir: -1 } : null);
  }
  protected flecha(col: Columna): string {
    const o = this.orden();
    return o?.col === col ? (o.dir === 1 ? '▲' : '▼') : '';
  }

  // Las tres exportaciones se generan en el navegador y se cargan bajo demanda (nunca llegan al bundle público).
  protected async exportar(formato: Formato): Promise<void> {
    const resumen = this.resumen();
    const sorteo = this.ctx.sorteo();
    if (!resumen || !sorteo || this.exportando()) return;
    this.exportando.set(formato);
    try {
      const ahora = new Date();
      const blob =
        formato === 'xlsx'
          ? await (await import('./exportar/exportar-excel')).exportarExcel(resumen, this.filas(), sorteo, ahora)
          : formato === 'pdf'
            ? await (await import('./exportar/exportar-pdf')).exportarPdf(resumen, this.filas(), sorteo, ahora)
            : await (await import('./exportar/exportar-word')).exportarWord(resumen, this.filas(), sorteo, ahora);
      descargarBlob(blob, nombreArchivo(sorteo.nombre, ahora, formato));
    } catch (e) {
      this.toast.error('No se pudo generar el archivo: ' + (e as Error).message);
    } finally {
      this.exportando.set(null);
    }
  }
}
