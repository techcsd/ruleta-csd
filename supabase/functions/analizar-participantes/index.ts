// Edge Function `analizar-participantes` (Deno): revisa con IA listas de participantes y devuelve hallazgos
// estructurados (posibles personas repetidas, errores de escritura, acompañantes, diferencias contra un documento…).
//
// Tres modos:
//  - revision:    lista de la plataforma → busca problemas dentro de la propia lista.
//  - importacion: nombres NUEVOS (a punto de importar) + los que ya hay → repetidos, parecidos y rarezas.
//  - comparar:    nombres de un DOCUMENTO + nombres de la PLATAFORMA → faltan, sobran, mal escritos.
//
// Seguridad (igual que leer-listado): la clave vive SOLO como secreto de Supabase (ANTHROPIC_API_KEY); exige un JWT válido
// de alguien en ruleta.admins; no se registra ni se guarda ningún nombre. La IA SOLO sugiere: nunca modifica datos.
import { createClient } from 'jsr:@supabase/supabase-js@2';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const MODELO = Deno.env.get('ANALISIS_MODEL') ?? 'claude-sonnet-5-5';
const MAX_NOMBRES = 700;
const MAX_HALLAZGOS = 80;
const TIPOS = new Set(['duplicado', 'parecido', 'error_escritura', 'acompanante', 'incompleto', 'falta_en_plataforma', 'sobra_en_plataforma', 'otro']);

const json = (cuerpo: unknown, status = 200) =>
  new Response(JSON.stringify(cuerpo), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

const REGLAS =
  'Contexto: es la lista de participantes de un sorteo de fiesta de empresa en República Dominicana. Cada persona tiene UN número y UNA oportunidad. ' +
  'Un mismo invitado escrito dos veces con distinto nombre (con y sin segundo nombre o apellido, con una letra cambiada, con un apodo) recibiría dos números y dos oportunidades: es el problema principal. ' +
  'IMPORTANTE: "ESPOSA DE X", "ACOMPAÑANTE DE X", "EXTRA X", "HERMANO", "HIJO" y similares son personas DISTINTAS de X (acompañantes): NO son duplicados de X; repórtalos como tipo "acompanante" solo si el nombre no identifica a la persona. ' +
  'No inventes: reporta solo lo que se sostiene con los nombres dados. Si dudas, usa severidad "baja". Responde SIEMPRE en español.';

const FORMATO =
  'Devuelve ÚNICAMENTE un objeto JSON: {"resumen": string (1-2 frases), "hallazgos": [{"tipo": "duplicado"|"parecido"|"error_escritura"|"acompanante"|"incompleto"|"falta_en_plataforma"|"sobra_en_plataforma"|"otro", ' +
  '"severidad": "alta"|"media"|"baja", "numeros": number[] (números de la PLATAFORMA/lista involucrados, [] si no aplica), "nombres": string[] (los nombres exactos involucrados), ' +
  '"motivo": string (por qué, breve), "sugerencia": string (qué haría: p. ej. "Conservar Nº 12 y borrar Nº 80")}]}. Sin texto fuera del JSON.';

function prompt(modo: string, d: Record<string, unknown>): string {
  const lista = (x: unknown) => JSON.stringify(x);
  if (modo === 'revision') {
    return (
      `${REGLAS}\n\nTarea: revisa esta lista de la plataforma (n = número, nombre, cat = categoría) y encuentra posibles personas repetidas con nombre distinto, nombres mal escritos, ` +
      `nombres demasiado incompletos para identificar a alguien y acompañantes sin nombre propio.\n` +
      `Pistas calculadas automáticamente (pares candidatos; confírmalos o descártalos): ${lista(d.pistas ?? [])}\n\nLista:\n${lista(d.participantes)}\n\n${FORMATO}`
    );
  }
  if (modo === 'importacion') {
    return (
      `${REGLAS}\n\nTarea: se va a IMPORTAR una lista nueva. Compárala con la que ya hay en la plataforma. Encuentra: nombres nuevos que probablemente ya existen (duplicado/parecido), ` +
      `repetidos dentro de la lista nueva, errores de escritura evidentes y filas que no parecen nombres de persona. En "numeros" pon los números de los existentes que se parecen.\n` +
      `Nombres NUEVOS: ${lista(d.nuevos)}\nYA EN LA PLATAFORMA (n, nombre): ${lista(d.participantes ?? [])}\n\n${FORMATO}`
    );
  }
  return (
    `${REGLAS}\n\nTarea: verifica que lo cargado en la plataforma coincide con el DOCUMENTO original. Compara ambas listas ignorando mayúsculas, tildes y espacios. ` +
    `Reporta: nombres del documento que NO están en la plataforma (falta_en_plataforma), nombres de la plataforma que NO están en el documento (sobra_en_plataforma), ` +
    `y nombres presentes en ambos pero escritos distinto (error_escritura). Si todo coincide, hallazgos vacío y dilo en el resumen.\n` +
    `DOCUMENTO: ${lista(d.documento)}\nPLATAFORMA (n, nombre): ${lista(d.participantes)}\nDiferencias ya calculadas (pistas): ${lista(d.pistas ?? [])}\n\n${FORMATO}`
  );
}

interface Hallazgo {
  tipo: string;
  severidad: string;
  numeros: number[];
  nombres: string[];
  motivo: string;
  sugerencia: string;
}

// Extrae el objeto JSON aunque el modelo lo rodee de texto o de ```json, y lo sanea.
export function extraerAnalisis(texto: string): { resumen: string; hallazgos: Hallazgo[] } {
  const ini = texto.indexOf('{');
  const fin = texto.lastIndexOf('}');
  if (ini < 0 || fin <= ini) return { resumen: '', hallazgos: [] };
  try {
    const crudo = JSON.parse(texto.slice(ini, fin + 1));
    const resumen = typeof crudo.resumen === 'string' ? crudo.resumen.slice(0, 400) : '';
    const hallazgos: Hallazgo[] = [];
    for (const h of Array.isArray(crudo.hallazgos) ? crudo.hallazgos : []) {
      if (!h || typeof h !== 'object') continue;
      hallazgos.push({
        tipo: TIPOS.has(h.tipo) ? h.tipo : 'otro',
        severidad: ['alta', 'media', 'baja'].includes(h.severidad) ? h.severidad : 'baja',
        numeros: (Array.isArray(h.numeros) ? h.numeros : []).filter((n: unknown) => Number.isInteger(n)).slice(0, 10),
        nombres: (Array.isArray(h.nombres) ? h.nombres : []).filter((n: unknown) => typeof n === 'string').map((n: string) => n.slice(0, 120)).slice(0, 10),
        motivo: typeof h.motivo === 'string' ? h.motivo.slice(0, 400) : '',
        sugerencia: typeof h.sugerencia === 'string' ? h.sugerencia.slice(0, 300) : '',
      });
      if (hallazgos.length >= MAX_HALLAZGOS) break;
    }
    return { resumen, hallazgos };
  } catch {
    return { resumen: '', hallazgos: [] };
  }
}

const textos = (x: unknown, max: number): string[] =>
  (Array.isArray(x) ? x : []).filter((s): s is string => typeof s === 'string').map((s) => s.replace(/\s+/g, ' ').trim().slice(0, 120)).filter(Boolean).slice(0, max);

const personas = (x: unknown): { n: number | null; nombre: string; cat?: string }[] =>
  (Array.isArray(x) ? x : [])
    .filter((p) => p && typeof p === 'object' && typeof (p as { nombre?: unknown }).nombre === 'string')
    .slice(0, MAX_NOMBRES)
    .map((p) => {
      const o = p as { n?: unknown; nombre: string; cat?: unknown };
      return { n: Number.isInteger(o.n) ? (o.n as number) : null, nombre: o.nombre.replace(/\s+/g, ' ').trim().slice(0, 120), ...(typeof o.cat === 'string' ? { cat: o.cat.slice(0, 40) } : {}) };
    });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'METODO_NO_PERMITIDO' }, 405);

  // 1. autenticación: JWT válido + estar en ruleta.admins
  const authHeader = req.headers.get('Authorization');
  if (!authHeader) return json({ error: 'NO_AUTORIZADO' }, 401);
  const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: authHeader } },
    db: { schema: 'ruleta' },
    auth: { persistSession: false },
  });
  const { data: usuario, error: errUsuario } = await supabase.auth.getUser();
  if (errUsuario || !usuario?.user) return json({ error: 'NO_AUTORIZADO' }, 401);
  const { data: admin } = await supabase.from('admins').select('user_id').eq('user_id', usuario.user.id).maybeSingle();
  if (!admin) return json({ error: 'NO_AUTORIZADO' }, 403);

  // 2. entrada
  let cuerpo: Record<string, unknown>;
  try {
    cuerpo = await req.json();
  } catch {
    return json({ error: 'CUERPO_INVALIDO' }, 400);
  }
  const modo = typeof cuerpo.modo === 'string' ? cuerpo.modo : '';
  if (!['revision', 'importacion', 'comparar'].includes(modo)) return json({ error: 'MODO_INVALIDO' }, 400);
  const datos = {
    participantes: personas(cuerpo.participantes),
    nuevos: textos(cuerpo.nuevos, MAX_NOMBRES),
    documento: textos(cuerpo.documento, MAX_NOMBRES),
    pistas: Array.isArray(cuerpo.pistas) ? cuerpo.pistas.slice(0, 80) : [],
  };
  if (modo === 'revision' && !datos.participantes.length) return json({ error: 'SIN_DATOS' }, 400);
  if (modo === 'importacion' && !datos.nuevos.length) return json({ error: 'SIN_DATOS' }, 400);
  if (modo === 'comparar' && !datos.documento.length) return json({ error: 'SIN_DATOS' }, 400);

  // 3. modelo (la clave se lee del secreto; jamás se escribe en logs)
  const clave = Deno.env.get('ANTHROPIC_API_KEY');
  if (!clave) return json({ error: 'SERVICIO_NO_CONFIGURADO' }, 500);
  let respuesta: Response;
  try {
    respuesta = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': clave, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({ model: MODELO, max_tokens: 8000, messages: [{ role: 'user', content: prompt(modo, datos) }] }),
    });
  } catch {
    return json({ error: 'PROVEEDOR_NO_DISPONIBLE' }, 502);
  }
  if (!respuesta.ok) return json({ error: 'PROVEEDOR_ERROR', estado: respuesta.status }, 502);

  const salida = await respuesta.json();
  const texto = (salida?.content ?? [])
    .filter((b: { type: string }) => b.type === 'text')
    .map((b: { text: string }) => b.text)
    .join('\n');
  return json(extraerAnalisis(texto));
});
