import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { AnalisisIaService } from '../../../core/data/analisis-ia.service';
import { CategoriasService } from '../../../core/data/categorias.service';
import { ParticipantesService } from '../../../core/data/participantes.service';
import { Boton } from '../../../shared/ui/boton/boton';
import { ConfirmService } from '../../../shared/ui/confirm-modal/confirm.service';
import { Skeleton } from '../../../shared/ui/skeleton/skeleton';
import { ToastService } from '../../../shared/ui/toast/toast.service';
import { HallazgoCalidad, PersonaCalidad, TipoHallazgo, analizarCalidad, compararListas } from '../../../shared/utils/calidad';
import { ErrorImportacion, leerDocx, leerPdf, leerTabla, leerTablasDocx, tipoDeArchivo } from '../../../shared/utils/importar/lectores';
import { columnaSugerida, columnasConDatos, detectarEncabezado, extraerColumna } from '../../../shared/utils/importar/tabla';
import { construirRevision, nombresAImportar } from '../../../shared/utils/importar/revision';
import { AdminContexto } from '../admin-contexto';

const ETIQUETA: Record<TipoHallazgo, string> = {
  duplicado: 'Repetido',
  parecido: 'Posible misma persona',
  error_escritura: 'Posible error de escritura',
  acompanante: 'Acompañante',
  incompleto: 'Nombre incompleto',
  falta_en_plataforma: 'Falta en la plataforma',
  sobra_en_plataforma: 'Sobra en la plataforma',
  otro: 'Otro',
};
const CLAVE_DESCARTADOS = 'ruleta-revision-descartados';

// Revisión de calidad de los participantes: posibles personas repetidas, errores de escritura, acompañantes y nombres
// incompletos. Hay una revisión automática instantánea y, bajo demanda, un análisis con IA y una verificación contra
// el documento original. NADA se borra solo: cada hallazgo se confirma a mano.
@Component({
  selector: 'app-admin-revision',
  imports: [Boton, Skeleton, NgTemplateOutlet],
  templateUrl: './revision.html',
  styleUrl: './revision.scss',
})
export class AdminRevision {
  protected readonly ctx = inject(AdminContexto);
  private readonly categorias = inject(CategoriasService);
  private readonly svc = inject(ParticipantesService);
  private readonly ia = inject(AnalisisIaService);
  private readonly toast = inject(ToastService);
  private readonly confirm = inject(ConfirmService);

  protected readonly etiqueta = ETIQUETA;
  protected readonly cargando = signal(false);
  protected readonly personas = signal<PersonaCalidad[]>([]);
  protected readonly descartados = signal<ReadonlySet<string>>(this.leerDescartados());

  // IA
  protected readonly analizando = signal(false);
  protected readonly resumenIa = signal('');
  protected readonly hallazgosIa = signal<HallazgoCalidad[]>([]);
  protected readonly analizado = signal(false);

  // verificación contra el documento
  protected readonly verificando = signal('');
  protected readonly informeDoc = signal<{ archivo: string; total: number; faltan: string[]; sobran: PersonaCalidad[]; resumen: string; hallazgos: HallazgoCalidad[]; ia: boolean } | null>(null);

  protected readonly automaticos = computed(() => analizarCalidad(this.personas()));
  protected readonly visibles = computed(() => {
    const ocultos = this.descartados();
    const ia = this.hallazgosIa().filter((h) => h.numeros.length || h.nombres.length);
    // lo que la IA repite de la revisión automática (mismos números) no se muestra dos veces
    const vistos = new Set(this.automaticos().map((h) => [...h.numeros].sort((a, b) => a - b).join(',')));
    const nuevos = ia.filter((h) => !(h.numeros.length > 1 && vistos.has([...h.numeros].sort((a, b) => a - b).join(','))));
    const orden = { alta: 0, media: 1, baja: 2 } as const;
    return [...this.automaticos(), ...nuevos].filter((h) => !ocultos.has(h.clave)).sort((x, y) => orden[x.severidad] - orden[y.severidad]);
  });
  protected readonly principales = computed(() => this.visibles().filter((h) => h.severidad !== 'baja'));
  protected readonly menores = computed(() => this.visibles().filter((h) => h.severidad === 'baja'));
  protected readonly ocupado = computed(() => this.analizando() || !!this.verificando());

  constructor() {
    effect(() => {
      const sid = this.ctx.sorteoId();
      if (sid && this.ctx.listo()) untracked(() => void this.cargar(sid));
    });
  }

  private async cargar(sorteoId: string): Promise<void> {
    this.cargando.set(true);
    try {
      const lista = await this.svc.listarSorteo(sorteoId);
      const cats = new Map(this.categorias.categorias().map((c) => [c.id, c.nombre]));
      this.personas.set(lista.map((p) => ({ id: p.id, numero: p.numero, nombre: p.nombre, categoria: cats.get(p.categoria_id) })));
      this.hallazgosIa.set([]);
      this.resumenIa.set('');
      this.analizado.set(false);
      this.informeDoc.set(null);
    } catch (e) {
      this.toast.error((e as Error).message);
    } finally {
      this.cargando.set(false);
    }
  }

  // ---- IA ------------------------------------------------------------------------------

  protected async analizar(): Promise<void> {
    if (this.ocupado() || !this.personas().length) return;
    this.analizando.set(true);
    try {
      const r = await this.ia.revisar(this.personas(), this.automaticos());
      this.hallazgosIa.set(r.hallazgos);
      this.resumenIa.set(r.resumen);
      this.analizado.set(true);
    } catch (e) {
      this.toast.error((e as Error).message);
    } finally {
      this.analizando.set(false);
    }
  }

  // ---- verificación contra el documento original ---------------------------------------

  protected async alElegirDocumento(ev: Event): Promise<void> {
    const entrada = ev.target as HTMLInputElement;
    const archivo = entrada.files?.[0];
    entrada.value = '';
    if (!archivo || this.ocupado()) return;
    this.informeDoc.set(null);
    this.verificando.set('Leyendo el documento…');
    try {
      const nombres = await this.nombresDelDocumento(archivo);
      if (!nombres.length) throw new ErrorImportacion('No se encontraron nombres en ese documento.');
      const dif = compararListas(nombres, this.personas());
      const base = { archivo: archivo.name, total: nombres.length, faltan: dif.faltan, sobran: dif.sobran };
      this.informeDoc.set({ ...base, resumen: '', hallazgos: [], ia: false });
      this.verificando.set('La IA está comparando…');
      try {
        const r = await this.ia.compararConDocumento(nombres, this.personas(), { faltan: dif.faltan, sobran: dif.sobran.map((p) => p.nombre) });
        this.informeDoc.set({ ...base, resumen: r.resumen, hallazgos: r.hallazgos, ia: true });
      } catch (e) {
        this.toast.info(`${(e as Error).message} Se muestra solo la comparación automática.`);
      }
    } catch (e) {
      this.toast.error((e as Error).message);
    } finally {
      this.verificando.set('');
    }
  }

  // Misma lógica que el importador: tabla → columna sugerida; si no, líneas de texto.
  private async nombresDelDocumento(archivo: File): Promise<string[]> {
    const tipo = tipoDeArchivo(archivo);
    let crudos: string[] = [];
    const deTabla = (t: string[][]) => {
      const enc = detectarEncabezado(t);
      return extraerColumna(t, columnaSugerida(t, enc), enc);
    };
    if (tipo === 'xlsx' || tipo === 'xls' || tipo === 'csv') {
      const t = await leerTabla(archivo);
      crudos = columnasConDatos(t).length > 1 ? deTabla(t) : t.map((f) => f.find((c) => c) ?? '');
    } else if (tipo === 'docx') {
      const t = await leerTablasDocx(archivo);
      crudos = t.length && columnasConDatos(t).length > 1 ? deTabla(t) : await leerDocx(archivo);
    } else if (tipo === 'pdf') {
      crudos = (await leerPdf(archivo)).lineas;
    } else {
      throw new ErrorImportacion('Usa un Excel, CSV, Word o PDF (las fotos se importan desde Participantes).');
    }
    // misma limpieza que al importar: sin encabezados, números ni repetidos exactos
    return nombresAImportar(construirRevision(crudos, []).filas);
  }

  // ---- acciones ------------------------------------------------------------------------

  protected nombreTipo(t: TipoHallazgo): string {
    return ETIQUETA[t] ?? 'Otro';
  }

  protected personaDeNumero(n: number): PersonaCalidad | undefined {
    return this.personas().find((p) => p.numero === n);
  }

  protected async borrar(n: number): Promise<void> {
    const p = this.personaDeNumero(n);
    if (!p) return;
    const ok = await this.confirm.confirmar({
      titulo: 'Eliminar número',
      mensaje: `Se eliminará el Nº ${n} (${p.nombre}) de la hoja. Si esa persona sigue en la lista con otro número, conserva su oportunidad en el otro.`,
      textoConfirmar: 'Eliminar',
      peligro: true,
    });
    if (!ok) return;
    try {
      const r = await this.svc.eliminarVarios([p.id]);
      if (r.omitidos) this.toast.info(`El Nº ${n} no se eliminó porque ya ganó un premio.`);
      else this.toast.ok(`Nº ${n} eliminado.`);
      this.personas.update((l) => l.filter((x) => x.id !== p.id || r.omitidos > 0));
    } catch (e) {
      this.toast.error((e as Error).message);
    }
  }

  protected descartar(h: HallazgoCalidad): void {
    const n = new Set(this.descartados());
    n.add(h.clave);
    this.descartados.set(n);
    try {
      localStorage.setItem(CLAVE_DESCARTADOS, JSON.stringify([...n]));
    } catch {
      /* sin almacenamiento: se descarta solo en esta sesión */
    }
  }

  protected restaurar(): void {
    this.descartados.set(new Set());
    try {
      localStorage.removeItem(CLAVE_DESCARTADOS);
    } catch {
      /* nada */
    }
  }

  private leerDescartados(): ReadonlySet<string> {
    try {
      return new Set<string>(JSON.parse(localStorage.getItem(CLAVE_DESCARTADOS) ?? '[]'));
    } catch {
      return new Set();
    }
  }
}
