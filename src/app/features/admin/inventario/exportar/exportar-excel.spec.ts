import { describe, expect, it } from 'vitest';
import { ResumenStock, StockFila } from '../../../../core/models/stock.model';
import { exportarExcel } from './exportar-excel';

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
  numeros: 40, presentes: 30, en_juego: 25, sin_premio: 0, cobertura: 2,
};

const leer = (blob: Blob): Promise<ArrayBuffer> =>
  new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result as ArrayBuffer);
    r.onerror = () => rej(r.error);
    r.readAsArrayBuffer(blob);
  });

describe('exportarExcel', () => {
  it('genera un xlsx con números reales y fila TOTALES', async () => {
    const blob = await exportarExcel(RESUMEN, FILAS, { nombre: 'Cena 2026' }, new Date(2026, 11, 9, 10, 0));
    expect(blob.size).toBeGreaterThan(0);
    expect(blob.type).toBe('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');

    const ExcelJS = await import('exceljs');
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await leer(blob));
    const ws = wb.worksheets[0];

    let totales: import('exceljs').Row | undefined;
    let nevera: import('exceljs').Row | undefined;
    ws.eachRow((row) => {
      if (row.getCell(1).value === 'TOTALES') totales = row;
      if (row.getCell(2).value === 'Nevera') nevera = row;
    });

    expect(totales).toBeDefined();
    expect(totales!.getCell(8).value).toBe(100001);
    expect(typeof totales!.getCell(8).value).toBe('number');
    expect(totales!.getCell(8).numFmt).toBe('#,##0.00');
    expect(totales!.getCell(5).value).toBe(15);
    expect(totales!.getCell(5).numFmt).toBe('#,##0');
    expect(totales!.getCell(1).font?.bold).toBe(true);

    expect(nevera).toBeDefined();
    expect(typeof nevera!.getCell(4).value).toBe('number');
    expect(nevera!.getCell(4).value).toBe(25000.5);
    expect(nevera!.getCell(8).value).toBe(50001);
    expect(nevera!.getCell(9).value).toBe(25000.5);

    expect(ws.views[0]).toMatchObject({ state: 'frozen' });
    expect(String(ws.getCell(2, 1).value)).toContain('Cena 2026');
  });
});
