// Lectura de un inventario / lista de PREMIOS desde un documento (función pura, sin DOM, para poder probarla).
// Excel/CSV con encabezados se interpreta aquí mismo (sin IA). PDF, Word y fotos pasan por la Edge Function `leer-premios`.
import { Fila, normalizarEncabezado } from './tabla';

export interface PremioLeido {
  categoria: string;
  premio: string;
  valor: number | null;
  cantidad: number;
}

// "RD$ 3,000.00" · "3.000,50" · "2500" · "—" → número o null
export function parsearDinero(texto: string | null | undefined): number | null {
  let s = (texto ?? '').toString().replace(/rd\$|\$|dop|pesos/gi, '').replace(/\s/g, '');
  if (!s || /^[—–-]+$/.test(s)) return null;
  if (/^\d{1,3}(,\d{3})*(\.\d+)?$/.test(s)) s = s.replace(/,/g, '');
  else if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');
  else s = s.replace(',', '.');
  const n = Number(s);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
}

export function parsearCantidad(texto: string | null | undefined): number | null {
  const s = (texto ?? '').toString().replace(/[^\d]/g, '');
  const n = s ? Number(s) : NaN;
  return Number.isInteger(n) && n >= 1 && n <= 100000 ? n : null;
}

interface Columnas {
  categoria: number;
  premio: number;
  valor: number;
  cantidad: number;
}

const esTotal = (celda: string): boolean => /^(sub)?total(es)?\b/.test(normalizarEncabezado(celda));

// Busca la fila de encabezados (en las primeras 40) y asigna cada columna por su nombre.
export function detectarColumnas(filas: readonly Fila[]): { fila: number; columnas: Columnas } | null {
  for (let i = 0; i < Math.min(filas.length, 40); i++) {
    const h = filas[i].map((c) => normalizarEncabezado(c ?? ''));
    const premio = h.findIndex((x) => /^premio\b/.test(x));
    const descripcion = h.findIndex((x) => /^(descripcion|detalle|nombre del premio)/.test(x));
    const articulo = h.findIndex((x) => /^articulo\b/.test(x));
    const p = premio >= 0 ? premio : descripcion >= 0 ? descripcion : articulo;
    if (p < 0) continue;
    const categoria = h.findIndex((x) => /^(categoria|grupo)\b/.test(x));
    const valor = h.findIndex((x) => /^(valor|precio)/.test(x) || /^monto( unit\w*)?( \(|$)/.test(x));
    const cantidad = h.findIndex((x) => /^(cant\b|cant\.|cantidad|unidades)/.test(x));
    if (cantidad < 0 && valor < 0) continue; // no parece una tabla de premios
    return { fila: i, columnas: { categoria, premio: p, valor, cantidad } };
  }
  return null;
}

// Tabla (Excel/CSV) → premios. Omite subtotales y totales; si la categoría falta usa la última vista.
// Devuelve null si no encuentra encabezados reconocibles (el llamador puede entonces recurrir a la IA).
export function desdeTabla(filas: readonly Fila[]): PremioLeido[] | null {
  const det = detectarColumnas(filas);
  if (!det) return null;
  const { fila, columnas: c } = det;
  const salida: PremioLeido[] = [];
  let ultimaCategoria = '';
  for (const f of filas.slice(fila + 1)) {
    const celda = (i: number) => (i >= 0 ? (f[i] ?? '').toString().trim() : '');
    const primera = f.find((x) => (x ?? '').toString().trim() !== '') ?? '';
    if (!primera || esTotal(primera)) continue;
    const premio = celda(c.premio);
    // fila de grupo: solo trae el nombre de la categoría
    if (!premio && celda(c.categoria)) {
      ultimaCategoria = celda(c.categoria);
      continue;
    }
    if (premio.length < 2) continue;
    const categoria = celda(c.categoria) || ultimaCategoria;
    if (celda(c.categoria)) ultimaCategoria = celda(c.categoria);
    salida.push({ categoria, premio, valor: parsearDinero(celda(c.valor)), cantidad: parsearCantidad(celda(c.cantidad)) ?? 1 });
  }
  return salida;
}

// Texto de una tabla sin encabezados reconocibles, para pasarlo a la IA.
export const tablaATexto = (filas: readonly Fila[]): string => filas.map((f) => f.join(' | ')).join('\n');

// Valida/limpia lo que devuelve la IA (el servidor ya sanea, pero el cliente no confía a ciegas).
export function sanearPremios(crudo: unknown): PremioLeido[] {
  if (!Array.isArray(crudo)) return [];
  const salida: PremioLeido[] = [];
  for (const x of crudo) {
    if (!x || typeof x !== 'object') continue;
    const o = x as Record<string, unknown>;
    const premio = String(o['premio'] ?? '').replace(/\s+/g, ' ').trim();
    if (premio.length < 2) continue;
    salida.push({
      categoria: String(o['categoria'] ?? '').replace(/\s+/g, ' ').trim(),
      premio,
      valor: typeof o['valor'] === 'number' && o['valor'] > 0 ? o['valor'] : parsearDinero(String(o['valor'] ?? '')),
      cantidad: parsearCantidad(String(o['cantidad'] ?? '')) ?? 1,
    });
  }
  return salida;
}

export interface PremioExistente {
  categoria: string;
  descripcion: string;
  valor: number | null;
}

const clave = (c: string, d: string, v: number | null): string => `${c.trim().toLowerCase()}|${d.trim().toLowerCase()}|${v ?? ''}`;

// ¿Ya hay un premio igual (misma categoría, descripción y valor)? Esos no se vuelven a crear por defecto.
export function marcarExistentes(leidos: readonly PremioLeido[], existentes: readonly PremioExistente[]): boolean[] {
  const set = new Set(existentes.map((e) => clave(e.categoria, e.descripcion, e.valor)));
  const vistos = new Set<string>();
  return leidos.map((p) => {
    const k = clave(p.categoria, p.premio, p.valor);
    const dup = set.has(k) || vistos.has(k);
    vistos.add(k);
    return dup;
  });
}
