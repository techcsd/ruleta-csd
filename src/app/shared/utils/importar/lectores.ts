// Lectores de archivos del navegador. Todo ocurre en el equipo del usuario (sin backend ni claves),
// salvo las fotos / PDF escaneados, que van a la Edge Function `leer-listado`.
// Las librerías pesadas se cargan bajo demanda (import dinámico): no engordan la carga inicial.
import { Fila, parseCsv } from './tabla';
import { lineasDeItems, ItemTexto } from './texto-pdf';
import { MAX_BYTES_IMAGEN, MAX_LADO_PX, calcularEscala } from './imagen';

export type TipoArchivo = 'xlsx' | 'xls' | 'csv' | 'docx' | 'pdf' | 'imagen' | 'desconocido';

export function tipoDeArchivo(archivo: { name: string; type?: string }): TipoArchivo {
  const ext = archivo.name.toLowerCase().split('.').pop() ?? '';
  if (ext === 'xlsx') return 'xlsx';
  if (ext === 'xls') return 'xls';
  if (ext === 'csv' || ext === 'tsv' || archivo.type === 'text/csv') return 'csv';
  if (ext === 'docx') return 'docx';
  if (ext === 'pdf' || archivo.type === 'application/pdf') return 'pdf';
  if (archivo.type?.startsWith('image/') || ['jpg', 'jpeg', 'png', 'webp', 'heic', 'heif'].includes(ext)) return 'imagen';
  return 'desconocido';
}

export class ErrorImportacion extends Error {
  constructor(mensaje: string) {
    super(mensaje);
    this.name = 'ErrorImportacion';
  }
}

export const MENSAJE_XLS =
  'Los archivos .xls antiguos no se pueden leer aquí. Ábrelo en Excel, guárdalo como .xlsx (o .csv) y vuelve a subirlo.';
export const MENSAJE_PESADA = 'La imagen pesa más de 8 MB. Toma la foto con menos resolución o recórtala e inténtalo de nuevo.';

// ---- Excel (.xlsx) y CSV → tabla --------------------------------------------------

export async function leerTabla(archivo: File): Promise<Fila[]> {
  const tipo = tipoDeArchivo(archivo);
  if (tipo === 'xls') throw new ErrorImportacion(MENSAJE_XLS);
  if (tipo === 'csv') return parseCsv(await archivo.text());
  return leerXlsx(await archivo.arrayBuffer());
}

export async function leerXlsx(datos: ArrayBuffer): Promise<Fila[]> {
  const mod = await import('exceljs');
  const ExcelJS = (mod as unknown as { default?: typeof mod }).default ?? mod;
  const libro = new ExcelJS.Workbook();
  try {
    await libro.xlsx.load(datos);
  } catch {
    throw new ErrorImportacion('No se pudo abrir el archivo de Excel. Comprueba que sea un .xlsx válido.');
  }
  // primera hoja que tenga datos
  for (const hoja of libro.worksheets) {
    const filas: Fila[] = [];
    hoja.eachRow({ includeEmpty: false }, (fila) => {
      const celdas: string[] = [];
      fila.eachCell({ includeEmpty: true }, (celda, col) => {
        celdas[col - 1] = (celda.text ?? '').toString().trim();
      });
      for (let i = 0; i < celdas.length; i++) celdas[i] ??= '';
      if (celdas.some((c) => c !== '')) filas.push(celdas);
    });
    if (filas.length) return filas;
  }
  return [];
}

// ---- Word (.docx) → líneas -----------------------------------------------------------

export async function leerDocx(archivo: File): Promise<string[]> {
  const mammoth = await import('mammoth');
  const lector = (mammoth as unknown as { default?: typeof mammoth }).default ?? mammoth;
  try {
    // el texto crudo trae cada párrafo, viñeta y celda de tabla como una línea
    const buf = await archivo.arrayBuffer();
    // en el navegador mammoth lee `arrayBuffer`; en Node (pruebas) lee `buffer`
    const nodeBuffer = (globalThis as { Buffer?: { from(b: ArrayBuffer): unknown } }).Buffer;
    const opciones = nodeBuffer ? { arrayBuffer: buf, buffer: nodeBuffer.from(buf) } : { arrayBuffer: buf };
    const { value } = await lector.extractRawText(opciones as Parameters<typeof lector.extractRawText>[0]);
    return value.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  } catch {
    throw new ErrorImportacion('No se pudo leer el documento de Word. Comprueba que sea un .docx válido.');
  }
}

// Tablas de un .docx (una checklist de invitados, p. ej.) como filas de celdas, igual que un Excel: así se puede elegir
// la columna del nombre. Une todas las tablas, quita los encabezados repetidos y las filas de subtítulos (Sí / No).
// Devuelve [] si el documento no tiene tablas.
export async function leerTablasDocx(archivo: File): Promise<Fila[]> {
  if (typeof DOMParser === 'undefined') return [];
  const mammoth = await import('mammoth');
  const lector = (mammoth as unknown as { default?: typeof mammoth }).default ?? mammoth;
  try {
    const buf = await archivo.arrayBuffer();
    const nodeBuffer = (globalThis as { Buffer?: { from(b: ArrayBuffer): unknown } }).Buffer;
    const opciones = nodeBuffer ? { arrayBuffer: buf, buffer: nodeBuffer.from(buf) } : { arrayBuffer: buf };
    const { value } = await lector.convertToHtml(opciones as Parameters<typeof lector.convertToHtml>[0]);
    const doc = new DOMParser().parseFromString(value, 'text/html');
    const filas: Fila[] = [];
    let primera = '';
    doc.querySelectorAll('table').forEach((t) => {
      t.querySelectorAll('tr').forEach((tr) => {
        const celdas = Array.from(tr.querySelectorAll('td,th')).map((c) => (c.textContent ?? '').replace(/\s+/g, ' ').trim());
        if (!celdas.some((c) => c !== '')) return;
        const clave = celdas.join('|');
        if (!primera) primera = clave;
        else if (clave === primera) return; // encabezado repetido en cada tabla
        if (celdas.every((c) => c === '' || /^(s[ií]|no)$/i.test(c))) return; // subtítulo "Sí / No"
        filas.push(celdas);
      });
    });
    const ancho = Math.max(0, ...filas.map((f) => f.length));
    return filas.map((f) => Array.from({ length: ancho }, (_, i) => f[i] ?? ''));
  } catch {
    return [];
  }
}

// ---- PDF → líneas (con capa de texto) o imágenes (escaneado) ------------------------------

export interface LecturaPdf {
  lineas: string[];
  // si el PDF no tiene texto (escaneado): páginas renderizadas como JPEG en base64 para el modelo de visión
  imagenes: string[];
}

const MAX_PAGINAS_ESCANEADAS = 5;

export async function leerPdf(archivo: File): Promise<LecturaPdf> {
  const pdfjs = await import('pdfjs-dist');
  // el worker se copia a la raíz del sitio (angular.json → assets)
  pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdf.worker.min.mjs', document.baseURI).toString();
  let doc;
  try {
    doc = await pdfjs.getDocument({ data: new Uint8Array(await archivo.arrayBuffer()) }).promise;
  } catch {
    throw new ErrorImportacion('No se pudo abrir el PDF. Comprueba que no esté dañado ni protegido con contraseña.');
  }
  const lineas: string[] = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const pagina = await doc.getPage(n);
    const contenido = await pagina.getTextContent();
    const items = contenido.items.filter((i): i is typeof i & ItemTexto => 'str' in i) as unknown as ItemTexto[];
    lineas.push(...lineasDeItems(items));
  }
  if (lineas.join('').replace(/\s/g, '').length >= 20) return { lineas, imagenes: [] };

  // sin capa de texto: se renderizan las primeras páginas para leerlas con visión
  const imagenes: string[] = [];
  for (let n = 1; n <= Math.min(doc.numPages, MAX_PAGINAS_ESCANEADAS); n++) {
    const pagina = await doc.getPage(n);
    const base = pagina.getViewport({ scale: 1 });
    const viewport = pagina.getViewport({ scale: 1.5 * calcularEscala(base.width * 1.5, base.height * 1.5, MAX_LADO_PX) });
    const lienzo = document.createElement('canvas');
    lienzo.width = Math.ceil(viewport.width);
    lienzo.height = Math.ceil(viewport.height);
    await pagina.render({ canvas: lienzo, viewport }).promise;
    imagenes.push(lienzo.toDataURL('image/jpeg', 0.85).split(',')[1]);
  }
  return { lineas: [], imagenes };
}

// ---- Foto → JPEG reducido (máx. 2000 px) en base64 -------------------------------------

export async function prepararImagen(archivo: Blob): Promise<{ base64: string; mime: 'image/jpeg' }> {
  if (archivo.size > MAX_BYTES_IMAGEN) throw new ErrorImportacion(MENSAJE_PESADA);
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(archivo);
  } catch {
    throw new ErrorImportacion('No se pudo abrir la imagen. Usa una foto JPG, PNG o WebP.');
  }
  const k = calcularEscala(bitmap.width, bitmap.height);
  const lienzo = document.createElement('canvas');
  lienzo.width = Math.round(bitmap.width * k);
  lienzo.height = Math.round(bitmap.height * k);
  lienzo.getContext('2d')!.drawImage(bitmap, 0, 0, lienzo.width, lienzo.height);
  bitmap.close();
  return { base64: lienzo.toDataURL('image/jpeg', 0.85).split(',')[1], mime: 'image/jpeg' };
}
