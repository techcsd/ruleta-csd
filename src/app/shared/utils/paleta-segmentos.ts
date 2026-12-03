import { variarTono } from './paleta';

// Colores por segmento a partir del color de la categoría: tonos alternos para que
// los segmentos contiguos se distingan (con n impar, el último usa un tercer tono).
export function coloresSegmentos(base: string, n: number): string[] {
  const tonos = [variarTono(base, -0.12), variarTono(base, 0.22), variarTono(base, 0.42)];
  return Array.from({ length: n }, (_, i) => (n > 1 && n % 2 === 1 && i === n - 1 ? tonos[2] : tonos[i % 2]));
}
