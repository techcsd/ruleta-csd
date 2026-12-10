// Revisión de calidad de la lista de participantes (sin IA, instantánea). Encuentra:
//  - posibles PERSONAS REPETIDAS con nombre distinto (una contenida en la otra, o con letras cambiadas),
//  - ACOMPAÑANTES sin nombre propio ("ESPOSA DE X", "EXTRA X"…),
//  - nombres de UNA sola palabra (no identifican a nadie con certeza).
// La IA (Edge Function analizar-participantes) usa estos pares como pistas y añade criterio.
export interface PersonaCalidad {
  id: string;
  numero: number | null;
  nombre: string;
  categoria?: string;
}

export type TipoHallazgo = 'duplicado' | 'parecido' | 'error_escritura' | 'acompanante' | 'incompleto' | 'falta_en_plataforma' | 'sobra_en_plataforma' | 'otro';

export interface HallazgoCalidad {
  clave: string; // estable: sirve para descartarlo y recordarlo
  tipo: TipoHallazgo;
  severidad: 'alta' | 'media' | 'baja';
  numeros: number[];
  nombres: string[];
  motivo: string;
  sugerencia: string;
  origen: 'auto' | 'ia';
}

const PARTICULAS = new Set(['de', 'del', 'la', 'las', 'los', 'el', 'y', 'e']);
const RELACION = /\b(esposa|esposo|acompanante|extra|hermano|hermana|hijo|hija|padre|madre|tio|tia|novia|novio|chofer)\b/;

export const sinTildes = (s: string): string => s.normalize('NFD').replace(/\p{Diacritic}/gu, '');

export function tokens(nombre: string): string[] {
  return sinTildes(nombre)
    .toLowerCase()
    .replace(/\(.*?\)/g, ' ')
    .replace(/[^a-z0-9ñ ]+/g, ' ')
    .split(/\s+/)
    .filter((t) => t && !PARTICULAS.has(t));
}

export function distancia(a: string, b: string): number {
  if (a === b) return 0;
  const m = a.length;
  const n = b.length;
  if (!m || !n) return Math.max(m, n);
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[n];
}

// Distancia máxima para considerar "la misma" palabra: 0 si son iguales, 1-2 si son casi iguales (ENMANUEL/EMMANUEL,
// EDUAR/EDWARD); si no, Infinity. Las palabras cortas (<5 letras) solo valen si son idénticas.
function costePalabra(a: string, b: string): number {
  if (a === b) return 0;
  if (Math.min(a.length, b.length) < 5) return Infinity;
  const d = distancia(a, b);
  return d <= 2 ? d : Infinity;
}

// Todas las palabras de `corto` aparecen (aprox.) en `largo`. Una palabra con 2 letras de diferencia solo se admite si
// las demás coinciden casi exactas (así EDUAR MOTA ~ EDWARD MOTA CADET, pero PEDRO PEREZ no casa con PETRA PEREZ).
function contenido(corto: string[], largo: string[]): boolean {
  const libres = [...largo];
  let flojas = 0;
  for (const t of corto) {
    let mejor = -1;
    let coste = Infinity;
    libres.forEach((x, i) => {
      const c = costePalabra(t, x);
      if (c < coste) {
        coste = c;
        mejor = i;
      }
    });
    if (mejor < 0 || coste === Infinity) return false;
    if (coste === 2) flojas++;
    libres.splice(mejor, 1);
  }
  return flojas === 0 || (flojas === 1 && corto.length >= 2);
}

const esRelacion = (nombre: string): boolean => RELACION.test(sinTildes(nombre).toLowerCase());

export function analizarCalidad(personas: readonly PersonaCalidad[]): HallazgoCalidad[] {
  const lista = personas.map((p) => ({ p, t: tokens(p.nombre), rel: esRelacion(p.nombre) }));
  const salida: HallazgoCalidad[] = [];
  const num = (p: PersonaCalidad) => (p.numero !== null ? [p.numero] : []);
  const rot = (p: PersonaCalidad) => (p.numero !== null ? `Nº ${p.numero} ${p.nombre}` : p.nombre);

  // 1. posibles repetidos
  for (let i = 0; i < lista.length; i++) {
    for (let j = i + 1; j < lista.length; j++) {
      const a = lista[i];
      const b = lista[j];
      // los acompañantes ("ESPOSA DE X") son personas distintas de X: no se comparan con nadie
      if (a.rel || b.rel) continue;
      const [corto, largo] = a.t.length <= b.t.length ? [a, b] : [b, a];
      if (!corto.t.length) continue;
      // una sola palabra solo cuenta si el otro nombre es esa misma palabra (si no, "ELENA" casaría con toda Elena)
      if (corto.t.length < 2 && corto.t.join(' ') !== largo.t.join(' ')) continue;
      if (!contenido(corto.t, largo.t)) continue;
      const mismoLargo = corto.t.length === largo.t.length;
      const exacto = corto.t.join(' ') === largo.t.join(' ');
      salida.push({
        clave: `dup:${[a.p.id, b.p.id].sort().join('|')}`,
        tipo: exacto ? 'duplicado' : mismoLargo ? 'error_escritura' : 'parecido',
        severidad: 'alta',
        numeros: [...num(a.p), ...num(b.p)],
        nombres: [a.p.nombre, b.p.nombre],
        motivo: exacto
          ? 'Mismo nombre escrito dos veces.'
          : mismoLargo
            ? 'Mismas palabras con alguna letra distinta: probablemente la misma persona.'
            : `"${corto.p.nombre}" está contenido en "${largo.p.nombre}": podría ser la misma persona escrita con y sin segundo nombre o apellido.`,
        sugerencia: `Si es la misma persona, conserva ${rot(largo.p)} y borra ${rot(corto.p)}.`,
        origen: 'auto',
      });
    }
  }

  // 2. acompañantes sin nombre propio
  for (const { p, rel } of lista) {
    if (!rel) continue;
    salida.push({
      clave: `acomp:${p.id}`,
      tipo: 'acompanante',
      severidad: 'baja',
      numeros: num(p),
      nombres: [p.nombre],
      motivo: 'Es un acompañante o familiar: tiene su propio número y su propia oportunidad de ganar.',
      sugerencia: 'Comprueba que debe participar; si no, bórralo.',
      origen: 'auto',
    });
  }

  // 3. una sola palabra
  for (const { p, t, rel } of lista) {
    if (rel || t.length !== 1) continue;
    salida.push({
      clave: `inc:${p.id}`,
      tipo: 'incompleto',
      severidad: 'baja',
      numeros: num(p),
      nombres: [p.nombre],
      motivo: 'Solo una palabra: si sale ganador será difícil identificar a la persona.',
      sugerencia: 'Completa el apellido si lo sabes.',
      origen: 'auto',
    });
  }

  const orden = { alta: 0, media: 1, baja: 2 } as const;
  return salida.sort((x, y) => orden[x.severidad] - orden[y.severidad] || (x.numeros[0] ?? 0) - (y.numeros[0] ?? 0));
}

// Diferencias entre un documento y la plataforma (sin IA): nombres que no están en el otro lado, exactos tras normalizar.
export function compararListas(documento: readonly string[], plataforma: readonly PersonaCalidad[]): { faltan: string[]; sobran: PersonaCalidad[] } {
  const clave = (s: string) => tokens(s).join(' ');
  const enPlataforma = new Set(plataforma.map((p) => clave(p.nombre)));
  const enDocumento = new Set(documento.map(clave));
  const faltan = [...new Map(documento.filter((n) => clave(n) && !enPlataforma.has(clave(n))).map((n) => [clave(n), n])).values()];
  const sobran = plataforma.filter((p) => !enDocumento.has(clave(p.nombre)));
  return { faltan, sobran };
}
