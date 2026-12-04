import { normalizarNombre } from '../parse-nombres';
import { esPalabraEncabezado } from './tabla';

// Pantalla de revisión: NADA se inserta sin pasar por aquí.
export type EstadoFila = 'ok' | 'existe' | 'repetido' | 'basura';

export interface FilaRevision {
  id: number;
  nombre: string;
  estado: EstadoFila;
  motivo: string;
  incluir: boolean;
}

export interface Revision {
  filas: FilaRevision[];
  colapsados: number; // repetidos exactos dentro de la propia lista que se fusionaron en uno
}

export interface ResumenRevision {
  aImportar: number;
  existentes: number;
  repetidos: number;
  sospechosas: number;
}

const clave = (n: string): string => normalizarNombre(n).toLowerCase();

// "1. María Pérez", "12) Ana", "- Juan", "• Pedro" → el nombre sin el número ni la viñeta.
export function limpiarPrefijo(crudo: string): string {
  return normalizarNombre(crudo.replace(/^\s*(?:\d{1,4}\s*[.)\-–:]\s*|[•·▪●■\-*]\s+)/u, ''));
}

// Motivo por el que una línea no parece un nombre (null si lo parece).
export function motivoBasura(nombre: string): string | null {
  const n = normalizarNombre(nombre);
  if (!n) return 'vacío';
  if (/^[\d\s.,;:\-–—()#/\\]+$/.test(n)) return 'solo números';
  if (esPalabraEncabezado(n)) return 'parece un encabezado';
  if (!/\p{L}/u.test(n)) return 'sin letras';
  if (n.length < 2) return 'muy corto';
  if (n.length > 80) return 'demasiado largo';
  return null;
}

function evaluar(nombre: string, existentes: ReadonlySet<string>, vistos: Set<string>): { estado: EstadoFila; motivo: string } {
  const motivo = motivoBasura(nombre);
  if (motivo) return { estado: 'basura', motivo };
  const k = clave(nombre);
  if (existentes.has(k)) return { estado: 'existe', motivo: 'ya existe' };
  if (vistos.has(k)) return { estado: 'repetido', motivo: 'repetido en la lista' };
  vistos.add(k);
  return { estado: 'ok', motivo: '' };
}

const incluirPorDefecto = (estado: EstadoFila): boolean => estado === 'ok';

// Lista cruda → filas para revisar. Los repetidos exactos de la lista se colapsan; los que ya
// existen en la categoría y la basura evidente se muestran, pero excluidos por defecto.
export function construirRevision(crudos: readonly string[], existentes: readonly string[]): Revision {
  const exist = new Set(existentes.map(clave));
  const vistos = new Set<string>();
  const filas: FilaRevision[] = [];
  let colapsados = 0;
  let id = 1;
  for (const crudo of crudos) {
    const nombre = limpiarPrefijo(crudo);
    if (!nombre) continue; // las líneas vacías ni se muestran
    const k = clave(nombre);
    if (!motivoBasura(nombre) && !exist.has(k) && vistos.has(k)) {
      colapsados++;
      continue;
    }
    const { estado, motivo } = evaluar(nombre, exist, vistos);
    filas.push({ id: id++, nombre, estado, motivo, incluir: incluirPorDefecto(estado) });
  }
  return { filas, colapsados };
}

// Tras editar / borrar filas: se vuelve a clasificar todo. Si el estado de una fila cambia se
// reinicia su casilla; si no, se respeta lo que decidió el usuario.
export function reclasificar(filas: readonly FilaRevision[], existentes: readonly string[]): FilaRevision[] {
  const exist = new Set(existentes.map(clave));
  const vistos = new Set<string>();
  return filas.map((f) => {
    const { estado, motivo } = evaluar(normalizarNombre(f.nombre), exist, vistos);
    const puedeIncluir = estado === 'ok' || estado === 'basura';
    const incluir = estado === f.estado ? f.incluir && puedeIncluir : incluirPorDefecto(estado);
    return { ...f, estado, motivo, incluir };
  });
}

export function resumenRevision(filas: readonly FilaRevision[]): ResumenRevision {
  return {
    aImportar: filas.filter((f) => f.incluir).length,
    existentes: filas.filter((f) => f.estado === 'existe').length,
    repetidos: filas.filter((f) => f.estado === 'repetido').length,
    sospechosas: filas.filter((f) => f.estado === 'basura').length,
  };
}

// Nombres finales a insertar (normalizados, sin repetir).
export function nombresAImportar(filas: readonly FilaRevision[]): string[] {
  const vistos = new Set<string>();
  const salida: string[] = [];
  for (const f of filas) {
    if (!f.incluir) continue;
    const n = normalizarNombre(f.nombre);
    if (n.length < 2 || vistos.has(clave(n))) continue;
    vistos.add(clave(n));
    salida.push(n);
  }
  return salida;
}
