import { Component, computed, effect, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { LectorListadoService, MENSAJE_SIN_NOMBRES } from '../../../../core/data/lector-listado.service';
import { AnalisisIaService } from '../../../../core/data/analisis-ia.service';
import { ParticipantesService } from '../../../../core/data/participantes.service';
import { HallazgoCalidad, PersonaCalidad, tokens } from '../../../../shared/utils/calidad';
import { Boton } from '../../../../shared/ui/boton/boton';
import { Modal } from '../../../../shared/ui/modal/modal';
import { ToastService } from '../../../../shared/ui/toast/toast.service';
import { ErrorImportacion, MENSAJE_PESADA, leerDocx, leerPdf, leerTabla, leerTablasDocx, prepararImagen, tipoDeArchivo } from '../../../../shared/utils/importar/lectores';
import { imagenDemasiadoPesada } from '../../../../shared/utils/importar/imagen';
import { FilaRevision, construirRevision, nombresAImportar, reclasificar, resumenRevision } from '../../../../shared/utils/importar/revision';
import { Fila, anchoTabla, columnaSugerida, columnasConDatos, detectarEncabezado, extraerColumna, nombreColumna } from '../../../../shared/utils/importar/tabla';

type Origen = 'texto' | 'archivo' | 'foto';
type Paso = 'origen' | 'columna' | 'revision';

// "Importar lista": pegar texto, subir archivo (Excel / CSV / Word / PDF) o subir una foto.
// Sea cual sea el origen, el resultado SIEMPRE pasa por una pantalla de revisión editable antes de tocar la BD.
@Component({
  selector: 'app-importar-lista',
  imports: [FormsModule, Modal, Boton],
  templateUrl: './importar-lista.html',
  styleUrl: './importar-lista.scss',
})
export class ImportarLista {
  readonly abierto = input(false);
  readonly categoriaId = input<string | null>(null);
  readonly categoriaNombre = input('');
  readonly existentes = input<string[]>([]);
  // todos los participantes del sorteo (con número y categoría): para que la IA compare lo nuevo con lo que ya hay
  readonly personas = input<PersonaCalidad[]>([]);
  // siguiente número libre del sorteo: los nombres nuevos se numeran desde aquí
  readonly desdeNumero = input(1);
  readonly cerrar = output<void>();
  readonly importado = output<number>();

  private readonly participantesSvc = inject(ParticipantesService);
  private readonly lector = inject(LectorListadoService);
  private readonly ia = inject(AnalisisIaService);
  private readonly toast = inject(ToastService);

  protected readonly origen = signal<Origen>('texto');
  protected readonly paso = signal<Paso>('origen');
  protected readonly texto = signal('');
  // mensaje mientras algo está en curso ("Leyendo el archivo…"): bloquea el modal
  protected readonly leyendo = signal('');
  protected readonly importando = signal(false);
  protected readonly error = signal('');
  protected readonly ofrecerPegar = signal(false);
  // RD-11: meter nombres de ensayo y borrarlos después de un clic. Por defecto desmarcada.
  protected readonly comoPrueba = signal(false);

  // hoja con varias columnas
  protected readonly tabla = signal<Fila[]>([]);
  protected readonly columna = signal(0);
  protected readonly conEncabezado = signal(false);
  protected readonly columnas = computed(() => columnasConDatos(this.tabla()));
  protected readonly previa = computed(() => this.tabla().slice(0, 5));

  // revisión
  protected readonly filas = signal<FilaRevision[]>([]);
  protected readonly colapsados = signal(0);
  protected readonly resumen = computed(() => resumenRevision(this.filas()));
  protected readonly ocupado = computed(() => !!this.leyendo() || this.importando());

  protected readonly nombreColumna = nombreColumna;

  // revisión con IA (solo sugiere; se puede ignorar)
  protected readonly revisandoIa = signal(false);
  protected readonly resumenIa = signal('');
  protected readonly hallazgosIa = signal<HallazgoCalidad[]>([]);

  protected async revisarConIa(): Promise<void> {
    const nuevos = nombresAImportar(this.filas());
    if (!nuevos.length || this.revisandoIa()) return;
    this.revisandoIa.set(true);
    this.resumenIa.set('');
    this.hallazgosIa.set([]);
    try {
      const r = await this.ia.revisarImportacion(nuevos, this.personas());
      this.resumenIa.set(r.resumen || (r.hallazgos.length ? '' : 'No encontré problemas.'));
      this.hallazgosIa.set(r.hallazgos);
    } catch (e) {
      this.toast.error((e as Error).message);
    } finally {
      this.revisandoIa.set(false);
    }
  }

  // la fila nueva que corresponde a un nombre señalado por la IA (para ofrecer "quitarla")
  protected filaDe(nombre: string | undefined): FilaRevision | undefined {
    if (!nombre) return undefined;
    const k = tokens(nombre).join(' ');
    return this.filas().find((f) => (f.estado === 'ok' || f.estado === 'basura') && tokens(f.nombre).join(' ') === k);
  }

  constructor() {
    // al abrir: todo limpio
    effect(() => {
      if (this.abierto()) this.reiniciar();
    });
  }

  private reiniciar(): void {
    this.origen.set('texto');
    this.paso.set('origen');
    this.texto.set('');
    this.leyendo.set('');
    this.importando.set(false);
    this.error.set('');
    this.ofrecerPegar.set(false);
    this.comoPrueba.set(false);
    this.tabla.set([]);
    this.filas.set([]);
    this.colapsados.set(0);
    this.resumenIa.set('');
    this.hallazgosIa.set([]);
  }

  protected elegirOrigen(o: Origen): void {
    if (this.ocupado()) return;
    this.origen.set(o);
    this.error.set('');
    this.ofrecerPegar.set(false);
  }

  protected irAPegar(): void {
    this.origen.set('texto');
    this.error.set('');
    this.ofrecerPegar.set(false);
  }

  // ---- 1. origen -------------------------------------------------------------------------

  protected revisarTexto(): void {
    const crudos = this.texto().split(/[\r\n,;]+/);
    this.irARevision(crudos);
  }

  protected async alElegirArchivo(ev: Event): Promise<void> {
    const entrada = ev.target as HTMLInputElement;
    const archivo = entrada.files?.[0];
    entrada.value = '';
    if (!archivo) return;
    this.error.set('');
    this.leyendo.set('Leyendo el archivo…');
    try {
      const tipo = tipoDeArchivo(archivo);
      if (tipo === 'xlsx' || tipo === 'xls' || tipo === 'csv') {
        const tabla = await leerTabla(archivo);
        if (!tabla.length) throw new ErrorImportacion('El archivo no tiene datos.');
        if (columnasConDatos(tabla).length > 1) {
          const enc = detectarEncabezado(tabla);
          this.tabla.set(tabla);
          this.conEncabezado.set(enc);
          this.columna.set(columnaSugerida(tabla, enc));
          this.paso.set('columna');
        } else {
          this.irARevision(extraerColumna(tabla, columnasConDatos(tabla)[0] ?? 0, detectarEncabezado(tabla)));
        }
      } else if (tipo === 'docx') {
        const tabla = await leerTablasDocx(archivo);
        if (tabla.length && columnasConDatos(tabla).length > 1) {
          // el Word trae una tabla (checklist de invitados): se elige la columna como en un Excel
          const enc = detectarEncabezado(tabla);
          this.tabla.set(tabla);
          this.conEncabezado.set(enc);
          this.columna.set(columnaSugerida(tabla, enc));
          this.paso.set('columna');
        } else {
          this.irARevision(await leerDocx(archivo));
        }
      } else if (tipo === 'pdf') {
        const lectura = await leerPdf(archivo);
        if (lectura.lineas.length) this.irARevision(lectura.lineas);
        else if (lectura.imagenes.length) {
          this.leyendo.set('Leyendo el PDF escaneado…');
          const nombres: string[] = [];
          for (const img of lectura.imagenes) nombres.push(...(await this.lector.leer(img, 'image/jpeg')));
          this.irARevisionOSinNombres(nombres);
        } else throw new ErrorImportacion('El PDF no tiene contenido que se pueda leer.');
      } else if (tipo === 'imagen') {
        this.origen.set('foto');
        await this.leerFoto(archivo);
      } else {
        throw new ErrorImportacion('Formato no admitido. Usa Excel (.xlsx), CSV, Word (.docx), PDF o una foto.');
      }
    } catch (e) {
      this.error.set((e as Error).message);
    } finally {
      this.leyendo.set('');
    }
  }

  protected async alElegirFoto(ev: Event): Promise<void> {
    const entrada = ev.target as HTMLInputElement;
    const archivo = entrada.files?.[0];
    entrada.value = '';
    if (!archivo) return;
    this.error.set('');
    try {
      await this.leerFoto(archivo);
    } catch (e) {
      this.error.set((e as Error).message);
    } finally {
      this.leyendo.set('');
    }
  }

  private async leerFoto(archivo: File): Promise<void> {
    if (imagenDemasiadoPesada(archivo.size)) throw new ErrorImportacion(MENSAJE_PESADA);
    this.leyendo.set('Leyendo la foto…');
    const { base64, mime } = await prepararImagen(archivo);
    const nombres = await this.lector.leer(base64, mime);
    this.irARevisionOSinNombres(nombres);
  }

  // Si el modelo no devuelve nada utilizable: se dice con honestidad y se ofrece pegar a mano. Nunca se inventa nada.
  private irARevisionOSinNombres(nombres: string[]): void {
    if (!nombres.length) {
      this.error.set(MENSAJE_SIN_NOMBRES);
      this.ofrecerPegar.set(true);
      return;
    }
    this.irARevision(nombres);
  }

  // ---- 2. columna ------------------------------------------------------------------------

  protected alCambiarEncabezado(v: boolean): void {
    this.conEncabezado.set(v);
  }

  protected continuarConColumna(): void {
    this.irARevision(extraerColumna(this.tabla(), this.columna(), this.conEncabezado()));
  }

  protected celda(f: Fila, c: number): string {
    return f[c] ?? '';
  }

  protected ancho(): number {
    return anchoTabla(this.tabla());
  }

  // ---- 3. revisión -----------------------------------------------------------------------

  private irARevision(crudos: string[]): void {
    const r = construirRevision(crudos, this.existentes());
    if (!r.filas.length) {
      this.error.set('No se encontraron nombres en ese contenido.');
      this.paso.set('origen');
      return;
    }
    this.filas.set(r.filas);
    this.colapsados.set(r.colapsados);
    this.error.set('');
    this.paso.set('revision');
  }

  protected editar(id: number, nombre: string): void {
    this.filas.update((l) => l.map((f) => (f.id === id ? { ...f, nombre } : f)));
  }

  // al salir del campo se vuelve a clasificar (puede que ahora duplique a otro)
  protected alTerminarEdicion(): void {
    this.filas.update((l) => reclasificar(l, this.existentes()));
  }

  protected alternar(id: number): void {
    this.filas.update((l) => l.map((f) => (f.id === id && (f.estado === 'ok' || f.estado === 'basura') ? { ...f, incluir: !f.incluir } : f)));
  }

  protected quitar(id: number): void {
    this.filas.update((l) => reclasificar(l.filter((f) => f.id !== id), this.existentes()));
  }

  protected volver(): void {
    if (this.ocupado()) return;
    this.paso.set('origen');
  }

  protected async confirmar(): Promise<void> {
    const cid = this.categoriaId();
    const nombres = nombresAImportar(this.filas());
    if (!cid || !nombres.length || this.importando()) return;
    this.importando.set(true);
    try {
      const r = await this.participantesSvc.importarNombres(cid, nombres, this.desdeNumero(), this.comoPrueba());
      this.toast.ok(`${r.insertados} participantes importados${this.comoPrueba() ? ' como de prueba' : ''}${r.omitidos ? ` (${r.omitidos} omitidos por ya existir)` : ''}.`);
      this.importado.emit(r.insertados);
      this.cerrar.emit();
    } catch (e) {
      this.toast.error((e as Error).message);
    } finally {
      this.importando.set(false);
    }
  }
}
