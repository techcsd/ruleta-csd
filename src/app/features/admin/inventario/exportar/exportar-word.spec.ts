import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { ResumenStock, StockFila } from '../../../../core/models/stock.model';
import { exportarWord } from './exportar-word';

const fila = (p: Partial<StockFila>): StockFila => ({
  premio_id: 'p', categoria_nombre: 'Electrodomésticos', articulo_nombre: null, descripcion: 'Premio',
  valor: 1000, cantidad: 1, entregados: 0, restantes: 1,
  monto_total: 1000, monto_entregado: 0, monto_restante: 1000, icono: null, ...p,
});

const FILAS: StockFila[] = [
  fila({ premio_id: '1', descripcion: 'Nevera', articulo_nombre: 'Nevera 14p', valor: 25000.5, cantidad: 2, entregados: 1, restantes: 1, monto_total: 50001, monto_entregado: 25000.5, monto_restante: 25000.5 }),
  fila({ premio_id: '2', categoria_nombre: 'Efectivo', descripcion: 'Sobre', valor: 5000, cantidad: 10, entregados: 4, restantes: 6, monto_total: 50000, monto_entregado: 20000, monto_restante: 30000 }),
  fila({ premio_id: '3', descripcion: 'Estufa', valor: null, cantidad: 3, restantes: 3, monto_total: 0, monto_restante: 0, monto_entregado: 0 }),
];

const RESUMEN: ResumenStock = {
  premios: 3, unidades: 15, entregadas: 5, restantes: 10,
  monto_total: 100001, monto_entregado: 45000.5, monto_restante: 55000.5,
  numeros: 40, presentes: 30, en_juego: 25, sin_premio: 0, cobertura: 0,
};

const leer = (blob: Blob): Promise<ArrayBuffer> =>
  new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result as ArrayBuffer);
    r.onerror = () => rej(r.error);
    r.readAsArrayBuffer(blob);
  });

describe('exportarWord', () => {
  it('genera un .docx real (zip) con tabla y encabezado repetido', async () => {
    const blob = await exportarWord(RESUMEN, FILAS, { nombre: 'Cena 2026' }, new Date(2026, 11, 9, 10, 0));
    expect(blob.size).toBeGreaterThan(0);

    const buf = await leer(blob);
    const bytes = new Uint8Array(buf);
    expect(String.fromCharCode(bytes[0], bytes[1])).toBe('PK');

    const zip = await JSZip.loadAsync(buf);
    const xml = await zip.file('word/document.xml')!.async('string');
    expect(xml).toContain('Cena 2026');
    expect(xml).toContain('<w:tbl>');
    expect(xml).toContain('<w:tblHeader');
    expect(xml).toContain('TOTALES');
    expect(xml).toContain('Subtotal Efectivo');
    expect(xml).toContain('RD$ 100,001.00');
  });
});
