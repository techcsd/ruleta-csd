import { describe, expect, it } from 'vitest';
import { ResumenStock, StockFila } from '../../../../core/models/stock.model';
import {
  cifrasResumen,
  construirFilas,
  encabezadoInventario,
  nombreArchivo,
  slugify,
} from './construir-filas';

const fila = (p: Partial<StockFila>): StockFila => ({
  premio_id: 'p',
  icono: null,
  categoria_nombre: 'Electrodomésticos',
  articulo_nombre: null,
  descripcion: 'Premio',
  valor: 1000,
  cantidad: 1,
  entregados: 0,
  restantes: 1,
  monto_total: 1000,
  monto_entregado: 0,
  monto_restante: 1000,
  ...p,
});

const FILAS: StockFila[] = [
  fila({ premio_id: '1', descripcion: 'Nevera', articulo_nombre: 'Nevera 14p', valor: 25000.5, cantidad: 2, entregados: 1, restantes: 1, monto_total: 50001, monto_entregado: 25000.5, monto_restante: 25000.5 }),
  fila({ premio_id: '2', categoria_nombre: 'Efectivo', descripcion: 'Sobre', valor: 5000, cantidad: 10, entregados: 4, restantes: 6, monto_total: 50000, monto_entregado: 20000, monto_restante: 30000 }),
  fila({ premio_id: '3', descripcion: 'Estufa', valor: null, cantidad: 3, entregados: 0, restantes: 3, monto_total: 0, monto_entregado: 0, monto_restante: 0 }),
];

const resumen = (cobertura: number): ResumenStock => ({
  premios: 3, unidades: 15, entregadas: 5, restantes: 10,
  monto_total: 100001, monto_entregado: 45000.5, monto_restante: 55000.5,
  numeros: 40, presentes: 30, en_juego: 25, sin_premio: 0, cobertura,
});

describe('construirFilas', () => {
  it('agrupa por categoría en orden de aparición', () => {
    const { grupos } = construirFilas(FILAS);
    expect(grupos.map((g) => g.categoria)).toEqual(['Electrodomésticos', 'Efectivo']);
    expect(grupos[0].filas.map((f) => f.premio)).toEqual(['Nevera', 'Estufa']);
  });

  it('mapea la fila de despliegue', () => {
    const f = construirFilas(FILAS).grupos[0].filas[0];
    expect(f).toEqual({
      categoria: 'Electrodomésticos', premio: 'Nevera', icono: null, articulo: 'Nevera 14p', valor: 25000.5,
      cantidad: 2, entregados: 1, restantes: 1,
      montoTotal: 50001, montoEntregado: 25000.5, montoRestante: 25000.5,
    });
    expect(construirFilas(FILAS).grupos[0].filas[1].articulo).toBe('');
  });

  it('calcula subtotales y totales', () => {
    const { grupos, totales } = construirFilas(FILAS);
    expect(grupos[0].subtotal).toEqual({
      cantidad: 5, entregados: 1, restantes: 4,
      montoTotal: 50001, montoEntregado: 25000.5, montoRestante: 25000.5,
    });
    expect(grupos[1].subtotal.cantidad).toBe(10);
    expect(totales).toEqual({
      cantidad: 15, entregados: 5, restantes: 10,
      montoTotal: 100001, montoEntregado: 45000.5, montoRestante: 55000.5,
    });
  });

  it('sin filas devuelve totales en cero', () => {
    const { grupos, totales } = construirFilas([]);
    expect(grupos).toEqual([]);
    expect(totales.cantidad).toBe(0);
  });
});

describe('slugify y nombreArchivo', () => {
  it('quita acentos y símbolos', () => {
    expect(slugify('Sorteo Navideño 2026 — Gran Rifa!')).toBe('sorteo-navideno-2026-gran-rifa');
    expect(slugify('  --Ñandú--  ')).toBe('nandu');
  });

  it('vacío cae a "sorteo"', () => {
    expect(slugify('')).toBe('sorteo');
    expect(slugify('***')).toBe('sorteo');
  });

  it('arma el nombre con fecha local', () => {
    const f = new Date(2026, 11, 9, 8, 5);
    expect(nombreArchivo('Cena de Navidad', f, 'xlsx')).toBe('inventario-premios-cena-de-navidad-20261209.xlsx');
    expect(nombreArchivo('X', new Date(2026, 0, 2), 'pdf')).toBe('inventario-premios-x-20260102.pdf');
  });
});

describe('encabezadoInventario', () => {
  it('formato exacto con hora de 24h', () => {
    expect(encabezadoInventario('Cena 2026', new Date(2026, 11, 9, 14, 5))).toBe(
      'Constructora SD · Inventario de premios · Cena 2026 · generado el 09/12/2026 14:05',
    );
    expect(encabezadoInventario('A', new Date(2026, 0, 3, 0, 7))).toContain('03/01/2026 00:07');
  });
});

describe('cifrasResumen', () => {
  const por = (r: ResumenStock) => Object.fromEntries(cifrasResumen(r).map((c) => [c.etiqueta, c.valor]));

  it('incluye las cifras y formatea el dinero', () => {
    const c = por(resumen(0));
    expect(c['Unidades totales']).toBe('15');
    expect(c['Entregadas']).toBe('5');
    expect(c['Restantes']).toBe('10');
    expect(c['Monto total']).toBe('RD$ 100,001.00');
    expect(c['Monto entregado']).toBe('RD$ 45,000.50');
    expect(c['Monto restante']).toBe('RD$ 55,000.50');
    expect(c['Presentes']).toBe('30');
    expect(c['Participantes en juego']).toBe('25');
  });

  it('cobertura según el signo', () => {
    expect(por(resumen(-3))['Cobertura']).toBe('Faltan 3 premios');
    expect(por(resumen(0))['Cobertura']).toBe('Cobertura exacta');
    expect(por(resumen(4))['Cobertura']).toBe('Sobran 4 unidades');
  });
});
