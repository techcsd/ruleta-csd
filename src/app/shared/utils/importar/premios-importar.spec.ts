import { describe, expect, it } from 'vitest';
import { ResumenStock, StockFila } from '../../../core/models/stock.model';
import { exportarExcel } from '../../../features/admin/inventario/exportar/exportar-excel';
import { leerXlsx } from './lectores';
import { desdeTabla, marcarExistentes, parsearCantidad, parsearDinero, sanearPremios } from './premios-importar';

const fila = (categoria: string, descripcion: string, valor: number | null, cantidad: number): StockFila => ({
  premio_id: crypto.randomUUID(),
  icono: null,
  categoria_nombre: categoria,
  articulo_nombre: descripcion,
  descripcion,
  valor,
  cantidad,
  entregados: 0,
  restantes: cantidad,
  monto_total: (valor ?? 0) * cantidad,
  monto_entregado: 0,
  monto_restante: (valor ?? 0) * cantidad,
});

const resumen: ResumenStock = {
  premios: 4, unidades: 12, entregadas: 0, restantes: 12, monto_total: 30000, monto_entregado: 0, monto_restante: 30000,
  numeros: 20, presentes: 20, en_juego: 20, sin_premio: 20, cobertura: -8,
};

const leerBlob = (b: Blob) =>
  new Promise<ArrayBuffer>((ok, mal) => {
    const fr = new FileReader();
    fr.onload = () => ok(fr.result as ArrayBuffer);
    fr.onerror = () => mal(fr.error);
    fr.readAsArrayBuffer(b);
  });

describe('parsearDinero / parsearCantidad', () => {
  it('entiende los formatos habituales', () => {
    expect(parsearDinero('RD$ 3,000.00')).toBe(3000);
    expect(parsearDinero('RD$3,000')).toBe(3000);
    expect(parsearDinero('3.000,50')).toBe(3000.5);
    expect(parsearDinero('2500')).toBe(2500);
    expect(parsearDinero('1,5')).toBe(1.5);
    expect(parsearDinero('—')).toBeNull();
    expect(parsearDinero('')).toBeNull();
    expect(parsearDinero('RD$ 0.00')).toBeNull();
  });
  it('cantidad: entero >= 1', () => {
    expect(parsearCantidad('5')).toBe(5);
    expect(parsearCantidad(' 10 unidades')).toBe(10);
    expect(parsearCantidad('0')).toBeNull();
    expect(parsearCantidad('')).toBeNull();
  });
});

describe('desdeTabla', () => {
  it('lee una tabla con encabezados, omite subtotales/totales y arrastra la categoría', () => {
    const filas = [
      ['Inventario de premios'],
      ['Categoría', 'Premio', 'Valor', 'Cantidad'],
      ['Oro', 'Televisor 43"', 'RD$ 18,000.00', '1'],
      ['', 'Bono', '2,000', '5'],
      ['Subtotal Oro', '', '', '6'],
      ['Plata', 'Licuadora', '—', '2'],
      ['TOTALES', '', '', '8'],
    ];
    expect(desdeTabla(filas)).toEqual([
      { categoria: 'Oro', premio: 'Televisor 43"', valor: 18000, cantidad: 1 },
      { categoria: 'Oro', premio: 'Bono', valor: 2000, cantidad: 5 },
      { categoria: 'Plata', premio: 'Licuadora', valor: null, cantidad: 2 },
    ]);
  });

  it('acepta sinónimos de columnas y grupos en filas aparte', () => {
    const filas = [
      ['Descripción', 'Precio', 'Unidades'],
      ['Termo', '500', '3'],
    ];
    expect(desdeTabla(filas)).toEqual([{ categoria: '', premio: 'Termo', valor: 500, cantidad: 3 }]);
    const grupos = [
      ['Categoría', 'Premio', 'Cantidad'],
      ['Bronce', '', ''],
      ['', 'Gorra', '10'],
    ];
    expect(desdeTabla(grupos)).toEqual([{ categoria: 'Bronce', premio: 'Gorra', valor: null, cantidad: 10 }]);
  });

  it('sin encabezados reconocibles devuelve null (para recurrir a la IA)', () => {
    expect(desdeTabla([['Juan Pérez'], ['Ana Gómez']])).toBeNull();
  });

  it('ida y vuelta: lo que exporta el Inventario (Excel) se vuelve a leer igual', async () => {
    const stock = [fila('Oro', 'Televisor 43"', 18000, 1), fila('Oro', 'Bono', 2000, 5), fila('Plata', 'Licuadora', null, 2), fila('Plata', 'Termo', 500, 4)];
    const blob = await exportarExcel(resumen, stock, { nombre: 'Evento' }, new Date(2026, 11, 9, 10, 0));
    const tabla = await leerXlsx(await leerBlob(blob));
    expect(desdeTabla(tabla)).toEqual([
      { categoria: 'Oro', premio: 'Televisor 43"', valor: 18000, cantidad: 1 },
      { categoria: 'Oro', premio: 'Bono', valor: 2000, cantidad: 5 },
      { categoria: 'Plata', premio: 'Licuadora', valor: null, cantidad: 2 },
      { categoria: 'Plata', premio: 'Termo', valor: 500, cantidad: 4 },
    ]);
  });
});

describe('sanearPremios / marcarExistentes', () => {
  it('descarta basura y normaliza lo que devuelve la IA', () => {
    expect(sanearPremios('no es un arreglo')).toEqual([]);
    expect(sanearPremios([{ premio: 'x' }, { premio: '  Bono  ', categoria: ' Oro ', valor: 'RD$ 1,000', cantidad: '3' }, null, 5])).toEqual([
      { categoria: 'Oro', premio: 'Bono', valor: 1000, cantidad: 3 },
    ]);
  });

  it('marca como existentes los premios que ya están (misma categoría, descripción y valor) y los repetidos del archivo', () => {
    const leidos = [
      { categoria: 'Oro', premio: 'Bono', valor: 2000, cantidad: 5 },
      { categoria: 'oro', premio: 'BONO', valor: 2000, cantidad: 5 },
      { categoria: 'Oro', premio: 'Bono', valor: 3000, cantidad: 5 },
      { categoria: 'Plata', premio: 'Termo', valor: null, cantidad: 1 },
    ];
    expect(marcarExistentes(leidos, [{ categoria: 'Plata', descripcion: 'Termo', valor: null }])).toEqual([false, true, false, true]);
  });
});
