import type { Row } from 'exceljs';
import { ResumenStock, StockFila } from '../../../../core/models/stock.model';
import { Sorteo } from '../../../../core/models/sorteo.model';
import { cifrasResumen, construirFilas, encabezadoInventario } from './construir-filas';

const FMT_DINERO = '#,##0.00';
const FMT_ENTERO = '#,##0';
const MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export async function exportarExcel(
  resumen: ResumenStock,
  filas: StockFila[],
  sorteo: Pick<Sorteo, 'nombre'>,
  generadoEn: Date = new Date(),
): Promise<Blob> {
  // exceljs es CommonJS: en el bundle de producción el constructor viene en `default` (igual que lectores.ts)
  const mod = await import('exceljs');
  const ExcelJS = (mod as unknown as { default?: typeof mod }).default ?? mod;
  const { grupos, totales } = construirFilas(filas);

  const wb = new ExcelJS.Workbook();
  wb.creator = 'Constructora SD';
  wb.created = generadoEn;
  const ws = wb.addWorksheet('Inventario de premios');

  ws.columns = [
    { key: 'categoria', width: 22 },
    { key: 'premio', width: 34 },
    { key: 'articulo', width: 26 },
    { key: 'valor', width: 20 },
    { key: 'cantidad', width: 12 },
    { key: 'entregados', width: 12 },
    { key: 'restantes', width: 12 },
    { key: 'montoTotal', width: 20 },
    { key: 'montoEntregado', width: 22 },
    { key: 'montoRestante', width: 20 },
  ];
  const NCOLS = 10;

  // bloque de encabezado
  ws.mergeCells(1, 1, 1, NCOLS);
  ws.getCell(1, 1).value = 'Inventario de premios';
  ws.getCell(1, 1).font = { bold: true, size: 16 };
  ws.mergeCells(2, 1, 2, NCOLS);
  ws.getCell(2, 1).value = encabezadoInventario(sorteo.nombre, generadoEn);
  ws.getCell(2, 1).font = { italic: true, color: { argb: 'FF555555' } };

  // cifras del resumen (dinero y conteos como números reales)
  const montos: Record<string, number> = {
    'Monto total': resumen.monto_total,
    'Monto entregado': resumen.monto_entregado,
    'Monto restante': resumen.monto_restante,
  };
  const enteros: Record<string, number> = {
    'Unidades totales': resumen.unidades,
    Entregadas: resumen.entregadas,
    Restantes: resumen.restantes,
    Presentes: resumen.presentes,
    'Números en juego': resumen.en_juego,
  };
  let r = 4;
  for (const c of cifrasResumen(resumen)) {
    ws.getCell(r, 1).value = c.etiqueta;
    ws.getCell(r, 1).font = { bold: true };
    const cel = ws.getCell(r, 2);
    cel.alignment = { horizontal: 'left' };
    if (c.etiqueta in montos) {
      cel.value = montos[c.etiqueta];
      cel.numFmt = FMT_DINERO;
    } else if (c.etiqueta in enteros) {
      cel.value = enteros[c.etiqueta];
      cel.numFmt = FMT_ENTERO;
    } else {
      cel.value = c.valor;
    }
    r++;
  }

  // tabla
  r += 1;
  const filaHead = r;
  const headers = [
    'Categoría', 'Premio', 'Artículo', 'Valor unitario (RD$)', 'Cantidad', 'Entregados',
    'Restantes', 'Monto total (RD$)', 'Monto entregado (RD$)', 'Monto restante (RD$)',
  ];
  const head = ws.getRow(filaHead);
  headers.forEach((h, i) => {
    const c = head.getCell(i + 1);
    c.value = h;
    c.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F3A5F' } };
    c.alignment = { horizontal: i >= 3 ? 'right' : 'left', vertical: 'middle', wrapText: true };
  });
  head.height = 30;
  r++;

  const estilarNumeros = (row: Row) => {
    row.getCell(4).numFmt = FMT_DINERO;
    [5, 6, 7].forEach((i) => (row.getCell(i).numFmt = FMT_ENTERO));
    [8, 9, 10].forEach((i) => (row.getCell(i).numFmt = FMT_DINERO));
  };
  const estilarSubtotal = (row: Row, argb: string) => {
    for (let i = 1; i <= NCOLS; i++) {
      const c = row.getCell(i);
      c.font = { bold: true };
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb } };
      c.border = { top: { style: 'thin' } };
    }
  };

  for (const g of grupos) {
    for (const f of g.filas) {
      const row = ws.getRow(r++);
      row.values = [
        f.categoria, f.premio, f.articulo, f.valor, f.cantidad, f.entregados,
        f.restantes, f.montoTotal, f.montoEntregado, f.montoRestante,
      ];
      estilarNumeros(row);
    }
    const sub = ws.getRow(r++);
    sub.values = [
      `Subtotal ${g.categoria}`, '', '', null, g.subtotal.cantidad, g.subtotal.entregados,
      g.subtotal.restantes, g.subtotal.montoTotal, g.subtotal.montoEntregado, g.subtotal.montoRestante,
    ];
    estilarNumeros(sub);
    estilarSubtotal(sub, 'FFE8EEF6');
  }

  const tot = ws.getRow(r++);
  tot.values = [
    'TOTALES', '', '', null, totales.cantidad, totales.entregados, totales.restantes,
    totales.montoTotal, totales.montoEntregado, totales.montoRestante,
  ];
  estilarNumeros(tot);
  estilarSubtotal(tot, 'FFD0DBEA');
  for (let i = 1; i <= NCOLS; i++) tot.getCell(i).border = { top: { style: 'medium' } };

  // congela hasta la fila de encabezado de la tabla
  ws.views = [{ state: 'frozen', ySplit: filaHead }];

  const buffer = await wb.xlsx.writeBuffer();
  return new Blob([buffer], { type: MIME });
}
