// Cobertura por categoría (ronda 5): cada participante de una categoría debería poder llevarse un premio de ella.
// Si hay más gente que unidades de premio, quedan personas sin premio posible y hay que agregar premios.
// Los participantes de prueba no cuentan (no entran al sorteo). Los ausentes sí: pueden llegar.

export interface CoberturaCategoria {
  categoria_id: string;
  nombre: string;
  personas: number;
  unidades: number;
  // premios que faltan para igualar a la gente (0 si alcanza)
  faltan: number;
  // unidades de más (0 si no sobra ninguna)
  sobran: number;
}

export function coberturaPorCategoria(
  categorias: readonly { id: string; nombre: string; activa?: boolean }[],
  participantes: readonly { categoria_id: string; es_prueba?: boolean }[],
  premios: readonly { categoria_id: string; cantidad: number; activo: boolean }[],
): CoberturaCategoria[] {
  return categorias.map((c) => {
    const personas = participantes.filter((p) => p.categoria_id === c.id && !p.es_prueba).length;
    const unidades = premios.filter((p) => p.categoria_id === c.id && p.activo).reduce((s, p) => s + p.cantidad, 0);
    return { categoria_id: c.id, nombre: c.nombre, personas, unidades, faltan: Math.max(personas - unidades, 0), sobran: Math.max(unidades - personas, 0) };
  });
}

// Frase para el aviso: «Categoria D: 49 participantes y 10 premios — agrega 39 premios más.»
export function avisoFaltan(c: CoberturaCategoria): string {
  const pers = `${c.personas} ${c.personas === 1 ? 'participante' : 'participantes'}`;
  const prem = `${c.unidades} ${c.unidades === 1 ? 'premio' : 'premios'}`;
  return `${c.nombre}: ${pers} y ${prem} — ${c.faltan === 1 ? 'queda 1 persona sin premio posible: agrega 1 premio más' : `quedan ${c.faltan} personas sin premio posible: agrega ${c.faltan} premios más`}.`;
}
