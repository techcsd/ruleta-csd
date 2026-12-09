// Parser de rangos de números para la asignación masiva ("1-20, 45, 47-50").
// Función pura (sin DOM) para poder probarla.

export const MAX_NUMEROS_RANGO = 1000;

export interface ResultadoRangos {
  // ordenados, sin repetidos
  numeros: number[];
  // mensaje en español si el texto no es válido (en ese caso `numeros` va vacío)
  error: string | null;
}

const fallo = (error: string): ResultadoRangos => ({ numeros: [], error });

// Acepta espacios, `,` y `;` como separadores; `-` y `–` (también —) como marca de rango.
// Ignora vacíos, quita repetidos, ordena, limita a 1000 números y rechaza rangos al revés (20-1).
export function parsearRangos(texto: string): ResultadoRangos {
  const limpio = (texto ?? '')
    .replace(/\s*[-–—]\s*/g, '-') // "1 - 20" → "1-20"
    .trim();
  if (!limpio) return fallo('Escribe al menos un número o un rango, por ejemplo 1-20, 45, 47-50.');

  const vistos = new Set<number>();
  for (const ficha of limpio.split(/[\s,;]+/)) {
    if (!ficha) continue;
    const solo = /^(\d+)$/.exec(ficha);
    const rango = /^(\d+)-(\d+)$/.exec(ficha);
    if (!solo && !rango) return fallo(`No entiendo “${ficha}”. Usa números y rangos como 1-20, 45, 47-50.`);

    const desde = Number((solo ?? rango)![1]);
    const hasta = Number(solo ? solo[1] : rango![2]);
    if (desde < 1 || hasta < 1) return fallo('Los números empiezan en 1.');
    if (hasta < desde) return fallo(`El rango ${desde}-${hasta} está al revés: escríbelo como ${hasta}-${desde}.`);
    if (hasta - desde + 1 > MAX_NUMEROS_RANGO) return fallo(`Demasiados números: el máximo es ${MAX_NUMEROS_RANGO} por operación.`);
    for (let n = desde; n <= hasta; n++) {
      vistos.add(n);
      if (vistos.size > MAX_NUMEROS_RANGO) return fallo(`Demasiados números: el máximo es ${MAX_NUMEROS_RANGO} por operación.`);
    }
  }
  if (!vistos.size) return fallo('Escribe al menos un número o un rango, por ejemplo 1-20, 45, 47-50.');
  return { numeros: [...vistos].sort((a, b) => a - b), error: null };
}

// "102, 103, 104" para el mensaje de vista previa (con tope para no desbordar la pantalla).
export function listarNumeros(numeros: readonly number[], max = 12): string {
  if (numeros.length <= max) return numeros.join(', ');
  return `${numeros.slice(0, max).join(', ')} y ${numeros.length - max} más`;
}
