// 8 colores que se leen bien como segmentos sobre el fondo oscuro de presentación.
export const PALETA_RULETA: readonly { nombre: string; hex: string }[] = [
  { nombre: 'Naranja', hex: '#F57C00' },
  { nombre: 'Azul', hex: '#1E88E5' },
  { nombre: 'Verde', hex: '#2E9E5B' },
  { nombre: 'Rojo', hex: '#E53935' },
  { nombre: 'Violeta', hex: '#8E44AD' },
  { nombre: 'Turquesa', hex: '#00A3B4' },
  { nombre: 'Amarillo', hex: '#F2B705' },
  { nombre: 'Rosa', hex: '#E8478B' },
];

export const HEX_RE = /^#[0-9a-fA-F]{6}$/;

// Blanco u oscuro según el contraste con el color de fondo del segmento.
export function colorTexto(hex: string): string {
  const m = HEX_RE.test(hex) ? hex : '#888888';
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(m.slice(i, i + 2), 16) / 255);
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return lum > 0.6 ? '#0A1F35' : '#FFFFFF';
}

// Tono alterno para segmentos contiguos del mismo color (más claro / más oscuro).
export function variarTono(hex: string, factor: number): string {
  const m = HEX_RE.test(hex) ? hex : '#888888';
  const c = [1, 3, 5].map((i) => parseInt(m.slice(i, i + 2), 16));
  const mezcla = factor >= 0 ? 255 : 0;
  const f = Math.abs(factor);
  return '#' + c.map((v) => Math.round(v + (mezcla - v) * f).toString(16).padStart(2, '0')).join('');
}
