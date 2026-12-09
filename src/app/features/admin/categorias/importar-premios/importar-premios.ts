import { DecimalPipe } from '@angular/common';
import { Component, computed, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ArticulosService } from '../../../../core/data/articulos.service';
import { CategoriasService } from '../../../../core/data/categorias.service';
import { LectorPremiosService } from '../../../../core/data/lector-premios.service';
import { PremiosService } from '../../../../core/data/premios.service';
import { Categoria } from '../../../../core/models/categoria.model';
import { Premio } from '../../../../core/models/premio.model';
import { Boton } from '../../../../shared/ui/boton/boton';
import { Modal } from '../../../../shared/ui/modal/modal';
import { ToastService } from '../../../../shared/ui/toast/toast.service';
import { ErrorImportacion, leerDocx, leerPdf, leerTabla, prepararImagen, tipoDeArchivo } from '../../../../shared/utils/importar/lectores';
import { PremioLeido, desdeTabla, marcarExistentes, parsearDinero, tablaATexto } from '../../../../shared/utils/importar/premios-importar';
import { PALETA_RULETA } from '../../../../shared/utils/paleta';

interface FilaImp {
  id: number;
  incluir: boolean;
  categoria: string;
  premio: string;
  valor: string; // editable como texto
  cantidad: number;
  existe: boolean;
}

// Importar premios desde un documento (Excel/CSV, PDF, Word o foto): crea las categorías que falten y sus premios,
// con una pantalla de revisión (todo editable) antes de guardar nada. Es el camino de vuelta del Inventario exportado.
@Component({
  selector: 'app-importar-premios',
  imports: [FormsModule, DecimalPipe, Modal, Boton],
  templateUrl: './importar-premios.html',
  styleUrl: './importar-premios.scss',
})
export class ImportarPremios {
  readonly abierto = input(false);
  readonly sorteoId = input<string | null>(null);
  readonly categorias = input<Categoria[]>([]);
  readonly premiosActuales = input<Premio[]>([]);
  readonly cerrar = output<void>();
  readonly importado = output<void>();

  private readonly lector = inject(LectorPremiosService);
  private readonly catSvc = inject(CategoriasService);
  private readonly premSvc = inject(PremiosService);
  private readonly artSvc = inject(ArticulosService);
  private readonly toast = inject(ToastService);

  protected readonly paso = signal<'origen' | 'revision'>('origen');
  protected readonly leyendo = signal('');
  protected readonly guardando = signal('');
  protected readonly error = signal('');
  protected readonly filas = signal<FilaImp[]>([]);
  protected readonly guardarCatalogo = signal(true);
  private contador = 0;

  protected readonly ocupado = computed(() => !!this.leyendo() || !!this.guardando());
  protected readonly nombresCategorias = computed(() => this.categorias().map((c) => c.nombre));

  protected readonly resumen = computed(() => {
    const existentes = new Set(this.categorias().map((c) => c.nombre.trim().toLowerCase()));
    const incl = this.filas().filter((f) => f.incluir);
    const nuevas = new Set(incl.map((f) => f.categoria.trim()).filter((c) => c && !existentes.has(c.toLowerCase())).map((c) => c.toLowerCase()));
    const unidades = incl.reduce((s, f) => s + (Number(f.cantidad) || 0), 0);
    const monto = incl.reduce((s, f) => s + (parsearDinero(f.valor) ?? 0) * (Number(f.cantidad) || 0), 0);
    const invalidas = incl.filter((f) => !f.categoria.trim() || f.premio.trim().length < 2 || !(Number(f.cantidad) >= 1)).length;
    return { premios: incl.length, categoriasNuevas: nuevas.size, unidades, monto, invalidas, omitidas: this.filas().length - incl.length };
  });

  protected reiniciar(): void {
    this.paso.set('origen');
    this.filas.set([]);
    this.error.set('');
  }

  // ---- lectura -----------------------------------------------------------------------------------

  protected async alElegirArchivo(ev: Event): Promise<void> {
    const entrada = ev.target as HTMLInputElement;
    const archivo = entrada.files?.[0];
    entrada.value = '';
    if (!archivo) return;
    this.error.set('');
    this.leyendo.set('Leyendo el documento…');
    try {
      const tipo = tipoDeArchivo(archivo);
      let leidos: PremioLeido[] = [];
      if (tipo === 'xlsx' || tipo === 'xls' || tipo === 'csv') {
        const tabla = await leerTabla(archivo);
        if (!tabla.length) throw new ErrorImportacion('El archivo no tiene datos.');
        // con encabezados reconocibles se lee aquí mismo (sin IA); si no, se le pasa el texto a la IA
        const directa = desdeTabla(tabla);
        if (directa && directa.length) leidos = directa;
        else {
          this.leyendo.set('Interpretando el documento…');
          leidos = await this.lector.leerTexto(tablaATexto(tabla));
        }
      } else if (tipo === 'docx') {
        this.leyendo.set('Interpretando el documento…');
        leidos = await this.lector.leerTexto((await leerDocx(archivo)).join('\n'));
      } else if (tipo === 'pdf') {
        const lectura = await leerPdf(archivo);
        this.leyendo.set('Interpretando el documento…');
        if (lectura.lineas.length) leidos = await this.lector.leerTexto(lectura.lineas.join('\n'));
        else if (lectura.imagenes.length) for (const img of lectura.imagenes) leidos.push(...(await this.lector.leerImagen(img)));
        else throw new ErrorImportacion('El PDF no tiene contenido que se pueda leer.');
      } else if (tipo === 'imagen') {
        this.leyendo.set('Interpretando la foto…');
        const img = await prepararImagen(archivo);
        leidos = await this.lector.leerImagen(img.base64, img.mime);
      } else {
        throw new ErrorImportacion('Formato no admitido. Usa Excel (.xlsx), CSV, Word (.docx), PDF o una foto.');
      }
      if (!leidos.length) throw new ErrorImportacion('No se encontraron premios en ese documento. Revisa que tenga categoría, premio, valor y cantidad.');
      this.irARevision(leidos);
    } catch (e) {
      this.error.set(e instanceof Error ? e.message : 'No se pudo leer el documento.');
    } finally {
      this.leyendo.set('');
    }
  }

  private irARevision(leidos: PremioLeido[]): void {
    const nombreCat = new Map(this.categorias().map((c) => [c.id, c.nombre]));
    const existentes = this.premiosActuales().map((p) => ({ categoria: nombreCat.get(p.categoria_id) ?? '', descripcion: p.descripcion, valor: p.valor }));
    const dup = marcarExistentes(leidos, existentes);
    this.filas.set(
      leidos.map((p, i) => ({
        id: this.contador++,
        incluir: !dup[i],
        categoria: p.categoria,
        premio: p.premio,
        valor: p.valor === null ? '' : String(p.valor),
        cantidad: p.cantidad,
        existe: dup[i],
      })),
    );
    this.paso.set('revision');
  }

  // ---- edición de la revisión --------------------------------------------------------------------

  protected cambiar(id: number, cambios: Partial<FilaImp>): void {
    this.filas.update((l) => l.map((f) => (f.id === id ? { ...f, ...cambios } : f)));
  }
  protected quitar(id: number): void {
    this.filas.update((l) => l.filter((f) => f.id !== id));
  }

  // ---- guardar -----------------------------------------------------------------------------------

  protected async confirmar(): Promise<void> {
    const sid = this.sorteoId();
    const r = this.resumen();
    if (!sid || r.premios === 0 || r.invalidas > 0 || this.ocupado()) return;
    this.guardando.set('Creando categorías y premios…');
    try {
      // el catálogo debe estar cargado para enlazar los premios con sus artículos
      await this.artSvc.cargar().catch(() => undefined);
      const mapa = new Map(this.catSvc.categorias().map((c) => [c.nombre.trim().toLowerCase(), c.id]));
      let totalCats = this.catSvc.categorias().length;
      let creadas = 0;
      let premiosCreados = 0;
      const siguienteOrden = new Map<string, number>();
      for (const f of this.filas().filter((x) => x.incluir)) {
        const nombre = f.categoria.trim();
        let cid = mapa.get(nombre.toLowerCase());
        if (!cid) {
          const c = await this.catSvc.crear({ sorteo_id: sid, nombre, color: PALETA_RULETA[totalCats++ % PALETA_RULETA.length].hex });
          cid = c.id;
          mapa.set(nombre.toLowerCase(), cid);
          creadas++;
        }
        if (!siguienteOrden.has(cid)) siguienteOrden.set(cid, this.premiosActuales().filter((p) => p.categoria_id === cid).length);
        const orden = siguienteOrden.get(cid)!;
        siguienteOrden.set(cid, orden + 1);
        const valor = parsearDinero(f.valor);
        // enlace al catálogo (los nuevos se guardan si está marcado); el premio guarda su propia copia de nombre y valor
        let articulo = this.artSvc.buscar(f.premio);
        if (!articulo && this.guardarCatalogo()) {
          try {
            articulo = await this.artSvc.crear(f.premio, valor);
          } catch {
            // p. ej. ya existe con ese nombre: se recarga el catálogo y se enlaza el existente
            await this.artSvc.cargar().catch(() => undefined);
            articulo = this.artSvc.buscar(f.premio);
          }
        }
        await this.premSvc.crear({ categoria_id: cid, descripcion: f.premio.trim(), valor, cantidad: Number(f.cantidad), orden, articulo_id: articulo?.id ?? null });
        premiosCreados++;
      }
      this.toast.ok(`${premiosCreados} ${premiosCreados === 1 ? 'premio importado' : 'premios importados'}${creadas ? ` y ${creadas} ${creadas === 1 ? 'categoría nueva' : 'categorías nuevas'}` : ''}.`);
      this.importado.emit();
      this.reiniciar();
      this.cerrar.emit();
    } catch (e) {
      this.toast.error((e as Error).message);
    } finally {
      this.guardando.set('');
    }
  }
}
