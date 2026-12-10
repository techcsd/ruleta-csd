// Utilidades puras para hojas de cálculo / CSV: elegir la columna de nombres y saltar el encabezado.

export type Fila = string[];

// Palabras que delatan una fila de encabezado (sin acentos, minúsculas).
export const PALABRAS_ENCABEZADO = new Set([
  'nombre', 'nombres', 'nombre completo', 'name', 'full name', 'no', 'n', 'num', 'numero', 'item', 'apellido', 'apellidos',
  'empleado', 'empleados', 'colaborador', 'colaboradores', 'cedula', 'id', 'lista', 'listado', 'participante', 'participantes',
  'invitado', 'invitados', 'grupo', 'nº', 'n°', 'departamento', 'area', 'cargo', 'puesto', 'fecha', 'firma', 'total', 'categoria', 'codigo', 'correo', 'email', 'telefono',
]);

export const sinAcentos = (s: string): string => s.normalize('NFD').replace(/\p{Diacritic}/gu, '');

// "No." / " Nombre: " → "no" / "nombre"
export const normalizarEncabezado = (s: string): string =>
  sinAcentos(s).toLowerCase().replace(/[^\p{L}\p{N}# ]+/gu, ' ').replace(/\s+/g, ' ').trim();

export const esPalabraEncabezado = (s: string): boolean => {
  const n = normalizarEncabezado(s);
  return n === '#' || PALABRAS_ENCABEZADO.has(n);
};

// CSV sencillo (RFC 4180): comillas dobles, delimitador detectado entre , ; y tabulador.
export function parseCsv(texto: string): Fila[] {
  const limpio = texto.replace(/^﻿/, '');
  const primera = limpio.split(/\r?\n/, 1)[0] ?? '';
  const cuenta = (c: string) => primera.split(c).length - 1;
  const delim = [';', '\t', ','].sort((a, b) => cuenta(b) - cuenta(a))[0];
  const filas: Fila[] = [];
  let fila: string[] = [];
  let celda = '';
  let comillas = false;
  for (let i = 0; i < limpio.length; i++) {
    const c = limpio[i];
    if (comillas) {
      if (c === '"' && limpio[i + 1] === '"') {
        celda += '"';
        i++;
      } else if (c === '"') comillas = false;
      else celda += c;
    } else if (c === '"') comillas = true;
    else if (c === delim) {
      fila.push(celda);
      celda = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && limpio[i + 1] === '\n') i++;
      fila.push(celda);
      celda = '';
      if (fila.some((x) => x.trim())) filas.push(fila);
      fila = [];
    } else celda += c;
  }
  fila.push(celda);
  if (fila.some((x) => x.trim())) filas.push(fila);
  return filas.map((f) => f.map((x) => x.trim()));
}

export const anchoTabla = (filas: readonly Fila[]): number => filas.reduce((m, f) => Math.max(m, f.length), 0);

// Columnas que tienen algún dato (para el selector).
export function columnasConDatos(filas: readonly Fila[]): number[] {
  const n = anchoTabla(filas);
  return Array.from({ length: n }, (_, c) => c).filter((c) => filas.some((f) => (f[c] ?? '').trim() !== ''));
}

// ¿La primera fila es un encabezado? Sí si alguna celda es una palabra de encabezado conocida.
export function detectarEncabezado(filas: readonly Fila[]): boolean {
  const primera = filas[0];
  return !!primera && primera.some((c) => esPalabraEncabezado(c));
}

const pareceNombre = (s: string): boolean => /\p{L}{2,}/u.test(s) && !/^[\d\s.,\-–]+$/.test(s);

// Columna con más pinta de nombres: prefiere la que se llama "nombre"; si no, la de más celdas con letras.
export function columnaSugerida(filas: readonly Fila[], conEncabezado: boolean): number {
  const cols = columnasConDatos(filas);
  if (!cols.length) return 0;
  if (conEncabezado && filas[0]) {
    const porTitulo = cols.find((c) =>
      /^(nombre|nombres|nombre completo|name|full name|empleado|colaborador|participante|invitado)s?$/.test(normalizarEncabezado(filas[0][c] ?? '')),
    );
    if (porTitulo !== undefined) return porTitulo;
  }
  const datos = conEncabezado ? filas.slice(1) : filas;
  const puntaje = (c: number) => datos.filter((f) => pareceNombre(f[c] ?? '')).length;
  return cols.reduce((mejor, c) => (puntaje(c) > puntaje(mejor) ? c : mejor), cols[0]);
}

export function extraerColumna(filas: readonly Fila[], columna: number, omitirEncabezado: boolean): string[] {
  return (omitirEncabezado ? filas.slice(1) : filas).map((f) => (f[columna] ?? '').trim()).filter((x) => x !== '');
}

export const nombreColumna = (c: number): string => {
  let n = c;
  let s = '';
  do {
    s = String.fromCharCode(65 + (n % 26)) + s;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return s;
};
