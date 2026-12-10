import { describe, expect, it } from 'vitest';
import { PremioDisponible } from '../../core/models/premio.model';
import { ResultadoPublico } from '../../core/models/resultado.model';
import { agruparGanadoresPorPremio, etiquetaUnidad, formatoMonto, nombreCortoPremio, primerDisponible, restantes, todosAgotados } from './premios';

const premio = (id: string, orden: number, cantidad: number, entregados: number): PremioDisponible => ({
  premio_id: id,
  descripcion: id,
  valor: null,
  cantidad,
  entregados,
  restantes: restantes(cantidad, entregados),
  orden,
});

describe('cantidades restantes', () => {
  it('restantes = cantidad - entregados, nunca negativo', () => {
    expect(restantes(2, 0)).toBe(2);
    expect(restantes(2, 1)).toBe(1);
    expect(restantes(2, 2)).toBe(0);
    expect(restantes(2, 5)).toBe(0);
  });

  it('el primer premio disponible respeta el orden y salta los agotados', () => {
    const lista = [premio('c', 2, 1, 0), premio('a', 0, 1, 1), premio('b', 1, 3, 1)];
    expect(primerDisponible(lista)?.premio_id).toBe('b');
  });

  it('sin premios disponibles devuelve null', () => {
    expect(primerDisponible([])).toBeNull();
    expect(primerDisponible([premio('a', 0, 2, 2)])).toBeNull();
  });

  it('detecta cuando todos los premios de una categoría se agotaron', () => {
    expect(todosAgotados([premio('a', 0, 1, 1), premio('b', 1, 2, 2)])).toBe(true);
    expect(todosAgotados([premio('a', 0, 1, 1), premio('b', 1, 2, 1)])).toBe(false);
    expect(todosAgotados([])).toBe(false); // sin premios no es "todos entregados"
  });

  it('un premio de cantidad 2 produce dos ganadores con su unidad (1 de 2, 2 de 2)', () => {
    expect(etiquetaUnidad(1, 2)).toBe('(1 de 2)');
    expect(etiquetaUnidad(2, 2)).toBe('(2 de 2)');
    expect(etiquetaUnidad(1, 1)).toBe('');
    expect(etiquetaUnidad(null, 3)).toBe('');
  });
});

describe('textos de premio', () => {
  it('formatea el monto en RD$', () => {
    expect(formatoMonto(5000)).toBe('RD$5,000');
    expect(formatoMonto(1250.5)).toBe('RD$1,250.5');
  });

  it('el texto corto usa el monto si existe y si no la descripción', () => {
    expect(nombreCortoPremio({ descripcion: 'Televisor', valor: 5000 })).toBe('RD$5,000');
    expect(nombreCortoPremio({ descripcion: 'Televisor', valor: null })).toBe('Televisor');
  });
});

describe('ganadores agrupados por premio', () => {
  const g = (nombre: string, premio_id: string | null, desc: string, idx: number | null = null): ResultadoPublico => ({
    numero_participante: 1,
    nombre_participante: nombre,
    premio_descripcion: desc,
    premio_valor: null,
    girado_en: '2026-12-04T00:00:00Z',
    premio_id,
    premio_cantidad_indice: idx,
    premio_cantidad: idx ? 2 : null,
    es_respaldo: false,
    icono: null,
  });

  it('agrupa por premio y conserva el orden de aparición', () => {
    const grupos = agruparGanadoresPorPremio([g('Ana', 'p1', 'TV', 2), g('Luis', 'p2', 'Bono'), g('Eva', 'p1', 'TV', 1)]);
    expect(grupos.map((x) => x.descripcion)).toEqual(['TV', 'Bono']);
    expect(grupos[0].ganadores.map((x) => x.nombre_participante)).toEqual(['Ana', 'Eva']);
  });

  it('los resultados antiguos sin premio_id se agrupan por descripción', () => {
    const grupos = agruparGanadoresPorPremio([g('Ana', null, 'TV'), g('Eva', null, 'TV')]);
    expect(grupos).toHaveLength(1);
  });
});
