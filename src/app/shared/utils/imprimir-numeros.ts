import { Participante } from '../../core/models/participante.model';

// Armado de las hojas imprimibles de números (RD-20). Función pura.
// PRIVACIDAD (E24): la tarjeta lleva SOLO número y nombre. Ni la categoría, ni su id, ni su color: el papel que llevan
// encima los empleados delataría el amaño. Por eso la salida es un tipo propio sin ningún campo de categoría.

export interface TarjetaNumero {
  numero: number;
  nombre: string;
}

export interface OpcionesImpresion {
  incluirAusentes: boolean;
  incluirPrueba: boolean;
}

export const COLUMNAS_HOJA = 2;
export const FILAS_HOJA = 5;
export const TARJETAS_POR_HOJA = COLUMNAS_HOJA * FILAS_HOJA;

export const OPCIONES_IMPRESION_INICIALES: OpcionesImpresion = { incluirAusentes: true, incluirPrueba: false };

type Entrada = Pick<Participante, 'numero' | 'nombre' | 'activo'> & { es_prueba?: boolean };

// Ordena por número, descarta lo que las opciones excluyen (y a quien no tiene número) y reparte en hojas de 10.
export function paginarNumeros(lista: readonly Entrada[], opciones: OpcionesImpresion = OPCIONES_IMPRESION_INICIALES): TarjetaNumero[][] {
  const tarjetas: TarjetaNumero[] = lista
    .filter((p) => p.numero !== null)
    .filter((p) => opciones.incluirAusentes || p.activo)
    .filter((p) => opciones.incluirPrueba || !p.es_prueba)
    .map((p) => ({ numero: p.numero as number, nombre: p.nombre }))
    .sort((a, b) => a.numero - b.numero);
  const hojas: TarjetaNumero[][] = [];
  for (let i = 0; i < tarjetas.length; i += TARJETAS_POR_HOJA) hojas.push(tarjetas.slice(i, i + TARJETAS_POR_HOJA));
  return hojas;
}
