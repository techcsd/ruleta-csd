// Respuesta de ruleta.stock_premios() (solo admin).
export interface StockFila {
  premio_id: string;
  categoria_nombre: string;
  articulo_nombre: string | null;
  descripcion: string;
  valor: number | null;
  cantidad: number;
  entregados: number;
  restantes: number;
  monto_total: number;
  monto_entregado: number;
  monto_restante: number;
  icono: string | null;
}

// Respuesta de ruleta.resumen_stock() (solo admin).
export interface ResumenStock {
  premios: number;
  unidades: number;
  entregadas: number;
  restantes: number;
  monto_total: number;
  monto_entregado: number;
  monto_restante: number;
  numeros: number;
  presentes: number;
  en_juego: number;
  sin_premio: number;
  // unidades restantes - presentes sin premio. < 0: personas que se quedarían con las manos vacías.
  cobertura: number;
}

// Respuesta de ruleta.premios_sobrantes() (solo admin).
export interface PremioSobrante {
  premio_id: string;
  categoria_id: string;
  categoria_nombre: string;
  descripcion: string;
  valor: number | null;
  cantidad: number;
  entregados: number;
  restantes: number;
  icono: string | null;
}

// Catálogo global de artículos (ruleta.articulos, solo admin).
export interface Articulo {
  id: string;
  nombre: string;
  valor_sugerido: number | null;
  nota: string | null;
  activo: boolean;
  creado_en: string;
  icono: string | null;
}
