// Matemática pura de la cola de premios (ronda 5), sin DOM ni red, para poder probarla.
// La cola la CALCULA la base de datos (ruleta.cola_premios): una fila por UNIDAD de premio, con `entregado` y
// `elegibles`. Aquí solo se lee, se agrupa y se reordena.

// Fila de ruleta.cola_premios (SOLO admin: lleva categoria_id).
export interface UnidadCola {
  posicion: number;
  premio_id: string;
  categoria_id: string;
  descripcion: string;
  valor: number | null;
  icono: string | null;
  cantidad: number;
  unidad_indice: number;
  entregado: boolean;
  elegibles: number;
}

// Un premio de la cola (sus unidades agrupadas), en el orden en que aparece su primera unidad.
export interface PremioCola {
  premio_id: string;
  categoria_id: string;
  descripcion: string;
  valor: number | null;
  icono: string | null;
  cantidad: number;
  entregadas: number;
  pendientes: number;
  elegibles: number;
}

// La unidad que se sortea ahora: la primera pendiente CON elegibles (misma regla que ruleta.premio_actual).
export const unidadActual = (cola: readonly UnidadCola[]): UnidadCola | null => cola.find((u) => !u.entregado && u.elegibles > 0) ?? null;

// ¿Esta unidad se saltará? Pendiente y sin nadie que pueda ganarla.
export const seSaltara = (u: UnidadCola): boolean => !u.entregado && u.elegibles === 0;

// Cuántas unidades pendientes se saltarán por falta de elegibles.
export const unidadesSaltadas = (cola: readonly UnidadCola[]): number => cola.filter(seSaltara).length;

export const unidadesPendientes = (cola: readonly UnidadCola[]): number => cola.filter((u) => !u.entregado).length;

// Premios (no unidades) en el orden de la cola.
export function premiosEnOrden(cola: readonly UnidadCola[]): PremioCola[] {
  const mapa = new Map<string, PremioCola>();
  for (const u of cola) {
    let p = mapa.get(u.premio_id);
    if (!p) {
      p = { premio_id: u.premio_id, categoria_id: u.categoria_id, descripcion: u.descripcion, valor: u.valor, icono: u.icono, cantidad: u.cantidad, entregadas: 0, pendientes: 0, elegibles: u.elegibles };
      mapa.set(u.premio_id, p);
    }
    if (u.entregado) p.entregadas++;
    else p.pendientes++;
  }
  return [...mapa.values()];
}

// Ids de premio con `premioId` a la cabeza y los demás en su orden (para "Sortear este ahora").
export function conPrioridad(ids: readonly string[], premioId: string): string[] {
  return ids.includes(premioId) ? [premioId, ...ids.filter((x) => x !== premioId)] : [...ids];
}

// Mueve el elemento `i` una posición (-1 sube, +1 baja). Fuera de rango o sin cambio: devuelve una copia igual.
export function moverUno<T>(lista: readonly T[], i: number, delta: -1 | 1): T[] {
  const j = i + delta;
  const copia = [...lista];
  if (i < 0 || i >= copia.length || j < 0 || j >= copia.length) return copia;
  [copia[i], copia[j]] = [copia[j], copia[i]];
  return copia;
}

// Mueve el elemento de `desde` a `hasta` (arrastrar y soltar).
export function moverA<T>(lista: readonly T[], desde: number, hasta: number): T[] {
  const copia = [...lista];
  if (desde < 0 || desde >= copia.length || hasta < 0 || hasta >= copia.length || desde === hasta) return copia;
  const [x] = copia.splice(desde, 1);
  copia.splice(hasta, 0, x);
  return copia;
}

// Orden aleatorio (Fisher-Yates) para "Mezclar al azar". `rnd` inyectable para probarlo.
export function mezclar<T>(lista: readonly T[], rnd: () => number = Math.random): T[] {
  const a = [...lista];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export const mismoOrden = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((x, i) => x === b[i]);
