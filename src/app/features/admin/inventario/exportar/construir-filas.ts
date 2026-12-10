import { ResumenStock, StockFila } from '../../../../core/models/stock.model';
import { formatoMoneda } from '../../../../shared/utils/moneda';

export interface FilaInventario {
  categoria: string;
  premio: string;
  // clave del set de íconos (solo pantalla; las exportaciones no lo usan)
  icono: string | null;
  articulo: string;
  valor: number | null;
  cantidad: number;
  entregados: number;
  restantes: number;
  montoTotal: number;
  montoEntregado: number;
  montoRestante: number;
}

export interface SubtotalInventario {
  cantidad: number;
  entregados: number;
  restantes: number;
  montoTotal: number;
  montoEntregado: number;
  montoRestante: number;
}

export type TotalesInventario = SubtotalInventario;

export interface GrupoInventario {
  categoria: string;
  filas: FilaInventario[];
  subtotal: SubtotalInventario;
}

const vacio = (): SubtotalInventario => ({
  cantidad: 0,
  entregados: 0,
  restantes: 0,
  montoTotal: 0,
  montoEntregado: 0,
  montoRestante: 0,
});

const sumar = (acc: SubtotalInventario, f: FilaInventario): void => {
  acc.cantidad += f.cantidad;
  acc.entregados += f.entregados;
  acc.restantes += f.restantes;
  acc.montoTotal += f.montoTotal;
  acc.montoEntregado += f.montoEntregado;
  acc.montoRestante += f.montoRestante;
};

export function construirFilas(filas: StockFila[]): {
  grupos: GrupoInventario[];
  totales: TotalesInventario;
} {
  const mapa = new Map<string, GrupoInventario>();
  const totales = vacio();

  for (const s of filas) {
    const fila: FilaInventario = {
      categoria: s.categoria_nombre,
      premio: s.descripcion,
      icono: s.icono ?? null,
      articulo: s.articulo_nombre ?? '',
      valor: s.valor,
      cantidad: s.cantidad,
      entregados: s.entregados,
      restantes: s.restantes,
      montoTotal: s.monto_total,
      montoEntregado: s.monto_entregado,
      montoRestante: s.monto_restante,
    };
    let g = mapa.get(s.categoria_nombre);
    if (!g) {
      g = { categoria: s.categoria_nombre, filas: [], subtotal: vacio() };
      mapa.set(s.categoria_nombre, g);
    }
    g.filas.push(fila);
    sumar(g.subtotal, fila);
    sumar(totales, fila);
  }

  return { grupos: [...mapa.values()], totales };
}

export function slugify(texto: string): string {
  const s = texto
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return s || 'sorteo';
}

const dos = (n: number) => String(n).padStart(2, '0');

export function nombreArchivo(sorteoNombre: string, fecha: Date, ext: 'xlsx' | 'pdf' | 'docx'): string {
  const ymd = `${fecha.getFullYear()}${dos(fecha.getMonth() + 1)}${dos(fecha.getDate())}`;
  return `inventario-premios-${slugify(sorteoNombre)}-${ymd}.${ext}`;
}

export function encabezadoInventario(sorteoNombre: string, fecha: Date): string {
  const f = `${dos(fecha.getDate())}/${dos(fecha.getMonth() + 1)}/${fecha.getFullYear()}`;
  const h = `${dos(fecha.getHours())}:${dos(fecha.getMinutes())}`;
  return `Constructora SD · Inventario de premios · ${sorteoNombre} · generado el ${f} ${h}`;
}

export function cifrasResumen(resumen: ResumenStock): { etiqueta: string; valor: string }[] {
  const c = resumen.cobertura;
  const cobertura =
    c < 0 ? `Faltan ${Math.abs(c)} premios` : c === 0 ? 'Cobertura exacta' : `Sobran ${c} unidades`;
  return [
    { etiqueta: 'Unidades totales', valor: String(resumen.unidades) },
    { etiqueta: 'Entregadas', valor: String(resumen.entregadas) },
    { etiqueta: 'Restantes', valor: String(resumen.restantes) },
    { etiqueta: 'Monto total', valor: formatoMoneda(resumen.monto_total) },
    { etiqueta: 'Monto entregado', valor: formatoMoneda(resumen.monto_entregado) },
    { etiqueta: 'Monto restante', valor: formatoMoneda(resumen.monto_restante) },
    { etiqueta: 'Presentes', valor: String(resumen.presentes) },
    { etiqueta: 'Participantes en juego', valor: String(resumen.en_juego) },
    { etiqueta: 'Cobertura', valor: cobertura },
  ];
}
