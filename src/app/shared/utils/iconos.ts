import { ICONOS_PREMIO, ICONO_GENERICO } from '../ui/icono-premio/iconos';

// Adivina el ícono de un premio por su nombre (español dominicano). Función pura.
// Nunca devuelve null ni vacío: lo que no coincide es el genérico (E5).

// El ORDEN importa: se prueba de arriba abajo y gana la primera coincidencia. Las frases largas van antes
// que las cortas ("air fryer" antes que "fryer", "smart tv" antes que "tv"). Cada palabra se busca con límites
// de palabra (y un plural -s/-es opcional): "tv" no se come a "smartwatch".
const REGLAS: readonly (readonly [string, readonly string[]])[] = [
  ['airfryer', ['air fryer', 'airfryer', 'freidora']],
  ['microondas', ['micro ondas', 'microondas']],
  ['tostadora', ['tostadora', 'tostador']],
  ['tv', ['smart tv', 'televisor', 'television', 'tv', 'pantalla']],
  ['reloj', ['smart watch', 'smartwatch', 'reloj']],
  ['abanico', ['abanico', 'ventilador']],
  ['nevera', ['nevera', 'refrigerador', 'freezer', 'congelador']],
  ['estufa', ['estufa', 'cocina', 'hornilla']],
  ['licuadora', ['licuadora', 'batidora', 'procesador']],
  ['cafetera', ['cafetera', 'greca', 'cafe']],
  ['plancha', ['plancha']],
  ['olla', ['juego de ollas', 'olla', 'caldero', 'sarten']],
  ['bono', ['premio en efectivo', 'bono', 'efectivo', 'dinero', 'rd']],
  ['regalo-tarjeta', ['tarjeta', 'gift', 'certificado', 'vale']],
  ['celular', ['smartphone', 'celular', 'telefono']],
  ['audifonos', ['audifono', 'headset', 'auricular']],
  ['bocina', ['bocina', 'parlante', 'speaker', 'altavoz']],
  ['laptop', ['laptop', 'portatil', 'computadora', 'tablet']],
  ['bicicleta', ['bicicleta', 'bici']],
  ['hogar', ['juego de cama', 'set de', 'sabana', 'toalla', 'cubierto', 'vajilla']],
];

// minúsculas, sin tildes, sin signos (todo lo que no sea letra o dígito pasa a espacio)
const normalizar = (s: string): string =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

const escapar = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const COMPILADAS = REGLAS.map(
  ([clave, palabras]) => [clave, palabras.map((p) => new RegExp(`(?<![a-z0-9])${escapar(p)}(?:s|es)?(?![a-z0-9])`))] as const,
);

export function adivinarIcono(nombre: string): string {
  const t = normalizar(nombre ?? '');
  if (!t) return ICONO_GENERICO;
  for (const [clave, regs] of COMPILADAS) {
    if (regs.some((r) => r.test(t))) return clave;
  }
  return ICONO_GENERICO;
}

// El ícono fijado a mano manda si existe EN el set; una clave muerta (que ya no está) cae al adivinador.
export function resolverIcono(iconoGuardado: string | null | undefined, nombre: string): string {
  return iconoGuardado && Object.prototype.hasOwnProperty.call(ICONOS_PREMIO, iconoGuardado) ? iconoGuardado : adivinarIcono(nombre);
}
