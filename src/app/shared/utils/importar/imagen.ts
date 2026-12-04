export const MAX_LADO_PX = 2000;
export const MAX_BYTES_IMAGEN = 8 * 1024 * 1024;

// Factor para que el lado mayor no pase de `max` (nunca agranda).
export function calcularEscala(ancho: number, alto: number, max = MAX_LADO_PX): number {
  const mayor = Math.max(ancho, alto);
  return mayor > max ? max / mayor : 1;
}

export const imagenDemasiadoPesada = (bytes: number): boolean => bytes > MAX_BYTES_IMAGEN;
