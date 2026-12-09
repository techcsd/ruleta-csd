import { ResumenStock, StockFila } from '../../../../core/models/stock.model';
import { Sorteo } from '../../../../core/models/sorteo.model';
import { formatoMoneda } from '../../../../shared/utils/moneda';
import {
  SubtotalInventario,
  cifrasResumen,
  construirFilas,
  encabezadoInventario,
} from './construir-filas';

const entero = (n: number) => new Intl.NumberFormat('es-DO').format(n);

type CeldaPdf = string | { content: string; colSpan: number };
type FilaPdf = CeldaPdf[] & { _tipo?: 'subtotal' | 'total' };

function filaSubtotal(etiqueta: string, s: SubtotalInventario, tipo: 'subtotal' | 'total'): FilaPdf {
  const fila: FilaPdf = [
    { content: etiqueta, colSpan: 4 },
    entero(s.cantidad),
    entero(s.entregados),
    entero(s.restantes),
    formatoMoneda(s.montoTotal),
    formatoMoneda(s.montoEntregado),
    formatoMoneda(s.montoRestante),
  ];
  fila._tipo = tipo;
  return fila;
}

export async function exportarPdf(
  resumen: ResumenStock,
  filas: StockFila[],
  sorteo: Pick<Sorteo, 'nombre'>,
  generadoEn: Date = new Date(),
): Promise<Blob> {
  const { jsPDF } = await import('jspdf');
  const { autoTable } = await import('jspdf-autotable');
  const { grupos, totales } = construirFilas(filas);

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const margen = 10;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.text('Inventario de premios', margen, 14);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(90);
  doc.text(encabezadoInventario(sorteo.nombre, generadoEn), margen, 19, {
    maxWidth: 210 - margen * 2,
  });
  doc.setTextColor(0);

  // cifras del resumen: 3 pares etiqueta/valor por fila
  const cifras = cifrasResumen(resumen);
  const resumenBody: string[][] = [];
  for (let i = 0; i < cifras.length; i += 3) {
    const fila: string[] = [];
    for (let j = i; j < i + 3; j++) {
      fila.push(cifras[j]?.etiqueta ?? '', cifras[j]?.valor ?? '');
    }
    resumenBody.push(fila);
  }
  let finalY = 24;
  autoTable(doc, {
    startY: 24,
    body: resumenBody,
    theme: 'plain',
    styles: { fontSize: 8, cellPadding: 1 },
    columnStyles: {
      0: { fontStyle: 'bold' },
      2: { fontStyle: 'bold' },
      4: { fontStyle: 'bold' },
    },
    margin: { left: margen, right: margen },
    didDrawPage: (d) => {
      finalY = d.cursor?.y ?? finalY;
    },
  });

  const body: FilaPdf[] = [];
  for (const g of grupos) {
    for (const f of g.filas) {
      body.push([
        f.categoria,
        f.premio,
        f.articulo,
        formatoMoneda(f.valor),
        entero(f.cantidad),
        entero(f.entregados),
        entero(f.restantes),
        formatoMoneda(f.montoTotal),
        formatoMoneda(f.montoEntregado),
        formatoMoneda(f.montoRestante),
      ]);
    }
    body.push(filaSubtotal(`Subtotal ${g.categoria}`, g.subtotal, 'subtotal'));
  }
  body.push(filaSubtotal('TOTALES', totales, 'total'));

  const der = { halign: 'right' as const };
  autoTable(doc, {
    startY: finalY + 6,
    head: [
      ['Categoría', 'Premio', 'Artículo', 'Valor', 'Cant.', 'Entreg.', 'Rest.', 'Monto total', 'Monto entregado', 'Monto restante'],
    ],
    body,
    showHead: 'everyPage',
    theme: 'grid',
    margin: { left: margen, right: margen, bottom: 14 },
    styles: { fontSize: 6.5, cellPadding: 1.2, overflow: 'linebreak' },
    headStyles: { fillColor: [31, 58, 95], textColor: 255, fontStyle: 'bold' },
    columnStyles: { 3: der, 4: der, 5: der, 6: der, 7: der, 8: der, 9: der },
    didParseCell: (data) => {
      if (data.section !== 'body') return;
      const tipo = (data.row.raw as FilaPdf)._tipo;
      if (tipo === 'subtotal') {
        data.cell.styles.fontStyle = 'bold';
        data.cell.styles.fillColor = [232, 238, 246];
      } else if (tipo === 'total') {
        data.cell.styles.fontStyle = 'bold';
        data.cell.styles.fillColor = [208, 219, 234];
      }
    },
  });

  // pie con numeración en todas las páginas
  const total = doc.getNumberOfPages();
  doc.setFontSize(8);
  doc.setTextColor(90);
  for (let i = 1; i <= total; i++) {
    doc.setPage(i);
    doc.text(`Página ${i} de ${total}`, 105, 290, { align: 'center' });
  }

  return doc.output('blob');
}
