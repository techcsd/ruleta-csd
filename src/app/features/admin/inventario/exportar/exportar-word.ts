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

export async function exportarWord(
  resumen: ResumenStock,
  filas: StockFila[],
  sorteo: Pick<Sorteo, 'nombre'>,
  generadoEn: Date = new Date(),
): Promise<Blob> {
  const {
    AlignmentType, Document, Packer, PageOrientation, Paragraph, ShadingType,
    Table, TableCell, TableRow, TextRun, WidthType,
  } = await import('docx');
  const { grupos, totales } = construirFilas(filas);

  const celda = (
    texto: string,
    o: { bold?: boolean; right?: boolean; fill?: string; color?: string; span?: number } = {},
  ) =>
    new TableCell({
      columnSpan: o.span,
      shading: o.fill ? { type: ShadingType.CLEAR, fill: o.fill, color: 'auto' } : undefined,
      margins: { top: 40, bottom: 40, left: 60, right: 60 },
      children: [
        new Paragraph({
          alignment: o.right ? AlignmentType.RIGHT : AlignmentType.LEFT,
          children: [new TextRun({ text: texto, bold: o.bold, color: o.color, size: 15 })],
        }),
      ],
    });

  const encabezados = [
    'Categoría', 'Premio', 'Artículo', 'Valor', 'Cant.', 'Entreg.', 'Rest.',
    'Monto total', 'Monto entregado', 'Monto restante',
  ];
  const filaHead = new TableRow({
    tableHeader: true,
    children: encabezados.map((h, i) =>
      celda(h, { bold: true, right: i >= 3, fill: '1F3A5F', color: 'FFFFFF' }),
    ),
  });

  const filaSub = (etiqueta: string, s: SubtotalInventario, fill: string) =>
    new TableRow({
      cantSplit: true,
      children: [
        celda(etiqueta, { bold: true, fill, span: 4 }),
        celda(entero(s.cantidad), { bold: true, right: true, fill }),
        celda(entero(s.entregados), { bold: true, right: true, fill }),
        celda(entero(s.restantes), { bold: true, right: true, fill }),
        celda(formatoMoneda(s.montoTotal), { bold: true, right: true, fill }),
        celda(formatoMoneda(s.montoEntregado), { bold: true, right: true, fill }),
        celda(formatoMoneda(s.montoRestante), { bold: true, right: true, fill }),
      ],
    });

  const rows: InstanceType<typeof TableRow>[] = [filaHead];
  for (const g of grupos) {
    for (const f of g.filas) {
      rows.push(
        new TableRow({
          cantSplit: true,
          children: [
            celda(f.categoria),
            celda(f.premio),
            celda(f.articulo),
            celda(formatoMoneda(f.valor), { right: true }),
            celda(entero(f.cantidad), { right: true }),
            celda(entero(f.entregados), { right: true }),
            celda(entero(f.restantes), { right: true }),
            celda(formatoMoneda(f.montoTotal), { right: true }),
            celda(formatoMoneda(f.montoEntregado), { right: true }),
            celda(formatoMoneda(f.montoRestante), { right: true }),
          ],
        }),
      );
    }
    rows.push(filaSub(`Subtotal ${g.categoria}`, g.subtotal, 'E8EEF6'));
  }
  rows.push(filaSub('TOTALES', totales, 'D0DBEA'));

  const cifras = cifrasResumen(resumen).map(
    (c) =>
      new Paragraph({
        spacing: { after: 40 },
        children: [new TextRun({ text: `${c.etiqueta}: `, bold: true }), new TextRun(c.valor)],
      }),
  );

  const doc = new Document({
    creator: 'Constructora SD',
    title: `Inventario de premios · ${sorteo.nombre}`,
    sections: [
      {
        properties: {
          page: {
            size: { orientation: PageOrientation.LANDSCAPE },
            margin: { top: 720, bottom: 720, left: 720, right: 720 },
          },
        },
        children: [
          new Paragraph({
            spacing: { after: 60 },
            children: [new TextRun({ text: 'Inventario de premios', bold: true, size: 32 })],
          }),
          new Paragraph({
            spacing: { after: 200 },
            children: [
              new TextRun({
                text: encabezadoInventario(sorteo.nombre, generadoEn),
                italics: true,
                color: '555555',
                size: 18,
              }),
            ],
          }),
          ...cifras,
          new Paragraph({ spacing: { after: 120 }, children: [] }),
          new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, rows }),
        ],
      },
    ],
  });

  return Packer.toBlob(doc);
}
