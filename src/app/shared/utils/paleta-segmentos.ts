// Paleta multi-tono de la ruleta.
//
// Antes cada segmento era un tono de la MISMA categoría (seis rosas). Ahora los segmentos usan
// 12 matices bien separados y el color de la categoría pasa a ser un ACENTO (puntero, aro, chips).
//
// Reglas que se cumplen y se prueban (paleta-segmentos.spec.ts):
//  - segmentos contiguos (incluido el último con el primero): matiz a ≥ 50° y luminancia con
//    razón de contraste ≥ 1.25;
//  - nunca un rojo/naranja junto a un verde (daltonismo);
//  - cada color tiene contraste ≥ 4.5:1 con el texto blanco (se ajusta la luminosidad por color).

export interface ColorSegmento {
  hex: string;
  matiz: number;
  luminancia: number; // luminancia relativa WCAG (0..1)
}

// Orden pensado para que los vecinos del ciclo ya estén lejos entre sí.
export const MATICES: readonly number[] = [215, 28, 275, 145, 330, 180, 45, 245, 85, 300, 5, 60];

export const DIST_MATIZ_MIN = 50;
export const RAZON_LUMINANCIA_MIN = 1.25;
export const CONTRASTE_TEXTO_MIN = 4.5;

// Tres bandas de luminancia relativa; todas dan ≥ 4.5:1 contra blanco (L ≤ 0.183).
const BANDAS: readonly number[] = [0.16, 0.07, 0.115];
const SATURACION = 0.66;

const distMatiz = (a: number, b: number): number => {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
};
const esRojizo = (h: number): boolean => h >= 330 || h <= 40;
const esVerdoso = (h: number): boolean => h >= 70 && h <= 170;

export function maticesCompatibles(a: number, b: number): boolean {
  if (distMatiz(a, b) < DIST_MATIZ_MIN) return false;
  return !((esRojizo(a) && esVerdoso(b)) || (esVerdoso(a) && esRojizo(b)));
}

function hslAHex(h: number, s: number, l: number): string {
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    const c = l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(c * 255).toString(16).padStart(2, '0');
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}

export function luminanciaRelativa(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function razonContraste(l1: number, l2: number): number {
  const [a, b] = l1 >= l2 ? [l1, l2] : [l2, l1];
  return (a + 0.05) / (b + 0.05);
}

export const contrasteConBlanco = (hex: string): number => razonContraste(1, luminanciaRelativa(hex));

// Busca (por bisección) la luminosidad HSL que da la luminancia relativa pedida.
function colorConLuminancia(matiz: number, objetivo: number): ColorSegmento {
  let lo = 0.05;
  let hi = 0.85;
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2;
    if (luminanciaRelativa(hslAHex(matiz, SATURACION, mid)) < objetivo) lo = mid;
    else hi = mid;
  }
  const hex = hslAHex(matiz, SATURACION, (lo + hi) / 2);
  return { hex, matiz, luminancia: luminanciaRelativa(hex) };
}

// `semilla` rota el punto de partida (p. ej. el índice de la categoría) para que cada categoría
// tenga su propia combinación.
export function generarPaleta(n: number, semilla = 0): ColorSegmento[] {
  const salida: ColorSegmento[] = [];
  let puntero = ((semilla % MATICES.length) + MATICES.length) % MATICES.length;

  for (let i = 0; i < n; i++) {
    const previo = salida[i - 1];
    const primero = salida[0];
    const ultimo = i === n - 1 && n > 2;

    // matiz: el siguiente del ciclo que sea compatible con el vecino (y con el primero si es el último)
    let elegido = -1;
    for (let k = 0; k < MATICES.length; k++) {
      const h = MATICES[(puntero + k) % MATICES.length];
      if (previo && !maticesCompatibles(previo.matiz, h)) continue;
      if (ultimo && !maticesCompatibles(primero.matiz, h)) continue;
      elegido = (puntero + k) % MATICES.length;
      break;
    }
    if (elegido < 0) elegido = puntero; // no ocurre con 12 matices; red de seguridad
    puntero = (elegido + 1) % MATICES.length;

    // luminancia: alterna dos bandas; el último de un ciclo impar usa la tercera
    const banda = ultimo && n % 2 === 1 ? 2 : i % 2;
    salida.push(colorConLuminancia(MATICES[elegido], BANDAS[banda]));
  }
  return salida;
}

export function coloresSegmentos(n: number, semilla = 0): string[] {
  return generarPaleta(n, semilla).map((c) => c.hex);
}
