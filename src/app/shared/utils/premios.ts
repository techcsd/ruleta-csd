import { PremioDisponible } from '../../core/models/premio.model';
import { ResultadoPublico } from '../../core/models/resultado.model';

// Unidades que quedan de un premio (nunca negativo).
export const restantes = (cantidad: number, entregados: number): number => Math.max(0, cantidad - entregados);

// Primer premio (por orden) al que aún le quedan unidades; null si todos se agotaron.
export function primerDisponible(premios: readonly PremioDisponible[]): PremioDisponible | null {
  return [...premios].sort((a, b) => a.orden - b.orden).find((p) => p.restantes > 0) ?? null;
}

export const todosAgotados = (premios: readonly PremioDisponible[]): boolean =>
  premios.length > 0 && premios.every((p) => p.restantes <= 0);

// "(2 de 2)": solo cuando el premio se entrega más de una vez.
export function etiquetaUnidad(indice: number | null | undefined, cantidad: number | null | undefined): string {
  return indice && cantidad && cantidad > 1 ? `(${indice} de ${cantidad})` : '';
}

export const formatoMonto = (valor: number): string => 'RD$' + valor.toLocaleString('en-US', { maximumFractionDigits: 2 });

// Texto corto del premio para botones y chips: el monto si lo hay, si no la descripción.
export const nombreCortoPremio = (p: { descripcion: string; valor: number | null }): string =>
  p.valor !== null && p.valor !== undefined ? formatoMonto(Number(p.valor)) : p.descripcion;

export interface GrupoGanadores {
  clave: string;
  descripcion: string;
  valor: number | null;
  ganadores: ResultadoPublico[];
}

// Agrupa los ganadores por premio, conservando el orden de aparición (el más reciente primero).
export function agruparGanadoresPorPremio(ganadores: readonly ResultadoPublico[]): GrupoGanadores[] {
  const grupos = new Map<string, GrupoGanadores>();
  for (const g of ganadores) {
    const clave = g.premio_id ?? `${g.categoria_nombre}|${g.premio_descripcion}|${g.premio_valor}`;
    let grupo = grupos.get(clave);
    if (!grupo) {
      grupo = { clave, descripcion: g.premio_descripcion, valor: g.premio_valor, ganadores: [] };
      grupos.set(clave, grupo);
    }
    grupo.ganadores.push(g);
  }
  return [...grupos.values()];
}
