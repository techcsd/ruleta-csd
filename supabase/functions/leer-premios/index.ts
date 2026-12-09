// Edge Function `leer-premios` (Deno): lee un inventario / lista de PREMIOS (texto de un PDF o Word, o una foto)
// con un modelo de Claude y devuelve un arreglo JSON de { categoria, premio, valor, cantidad }. Nada más.
//
// Seguridad (igual que leer-listado):
//  - La clave vive SOLO como secreto de Supabase (ANTHROPIC_API_KEY): nunca llega al frontend ni se registra.
//  - Cada llamada cuesta dinero: exige un JWT válido de un usuario que esté en ruleta.admins.
//  - No se registra ni se guarda el contenido recibido ni el devuelto.
import { createClient } from 'jsr:@supabase/supabase-js@2';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const MODELO = Deno.env.get('VISION_MODEL') ?? 'claude-haiku-5-5';
const MAX_BASE64 = 11 * 1024 * 1024; // 8 MB de imagen ≈ 11 MB en base64
const MAX_TEXTO = 60_000; // caracteres
const MIMES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
const MAX_FILAS = 500;

const PROMPT =
  'Este contenido es un inventario o lista de PREMIOS de un sorteo (por ejemplo una tabla con categoría, premio, artículo, valor y cantidad). ' +
  'Devuelve ÚNICAMENTE un arreglo JSON de objetos con exactamente estas claves: ' +
  '{"categoria": string, "premio": string, "valor": number|null, "cantidad": number}. ' +
  'Reglas: una fila por premio. "valor" es el valor/monto UNITARIO en pesos como número sin símbolos ni comas (null si no hay o es "—"). ' +
  '"cantidad" es el total de unidades del premio (columna Cant./Cantidad/Unidades); NO uses las columnas Entregados, Restantes ni los montos totales. ' +
  'Ignora títulos, resúmenes, subtotales, totales, números de página y pies de página. ' +
  'Si la categoría no aparece en la fila, usa la última categoría vista; si no hay categorías usa "". ' +
  'No inventes filas. Si no hay premios legibles devuelve [].';

const json = (cuerpo: unknown, status = 200) =>
  new Response(JSON.stringify(cuerpo), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

interface FilaPremio {
  categoria: string;
  premio: string;
  valor: number | null;
  cantidad: number;
}

// Extrae y SANEA el arreglo aunque el modelo lo rodee de texto o de ```json.
export function extraerPremios(texto: string): FilaPremio[] {
  const ini = texto.indexOf('[');
  const fin = texto.lastIndexOf(']');
  if (ini < 0 || fin <= ini) return [];
  try {
    const crudo = JSON.parse(texto.slice(ini, fin + 1));
    if (!Array.isArray(crudo)) return [];
    const salida: FilaPremio[] = [];
    for (const x of crudo) {
      if (!x || typeof x !== 'object') continue;
      const o = x as Record<string, unknown>;
      const premio = String(o['premio'] ?? '').replace(/\s+/g, ' ').trim();
      if (premio.length < 2 || premio.length > 140) continue;
      const categoria = String(o['categoria'] ?? '').replace(/\s+/g, ' ').trim().slice(0, 80);
      const v = typeof o['valor'] === 'number' ? o['valor'] : Number(String(o['valor'] ?? '').replace(/[^\d.]/g, ''));
      const valor = Number.isFinite(v) && v > 0 && v < 1e9 ? Math.round(v * 100) / 100 : null;
      const c = Math.round(Number(o['cantidad']));
      const cantidad = Number.isFinite(c) && c >= 1 && c <= 100000 ? c : 1;
      salida.push({ categoria, premio, valor, cantidad });
      if (salida.length >= MAX_FILAS) break;
    }
    return salida;
  } catch {
    return [];
  }
}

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

  // 2. entrada: texto (PDF/Word/Excel sin encabezados) o una imagen
  let cuerpo: { texto?: unknown; imagen?: unknown; mime?: unknown };
  try {
    cuerpo = await req.json();
  } catch {
    return json({ error: 'CUERPO_INVALIDO' }, 400);
  }
  const texto = typeof cuerpo.texto === 'string' ? cuerpo.texto : '';
  const imagen = typeof cuerpo.imagen === 'string' ? cuerpo.imagen : '';
  const mime = typeof cuerpo.mime === 'string' ? cuerpo.mime : 'image/jpeg';
  if (!texto && !imagen) return json({ error: 'ENTRADA_VACIA' }, 400);
  if (texto.length > MAX_TEXTO) return json({ error: 'TEXTO_DEMASIADO_LARGO' }, 413);
  if (imagen && (!MIMES.has(mime) || imagen.length > MAX_BASE64)) return json({ error: 'IMAGEN_INVALIDA' }, 400);

  // 3. modelo (la clave se lee del secreto; jamás se escribe en logs)
  const clave = Deno.env.get('ANTHROPIC_API_KEY');
  if (!clave) return json({ error: 'SERVICIO_NO_CONFIGURADO' }, 500);
  const contenido = imagen
    ? [
        { type: 'image', source: { type: 'base64', media_type: mime, data: imagen } },
        { type: 'text', text: PROMPT },
      ]
    : [{ type: 'text', text: `${PROMPT}\n\nCONTENIDO:\n${texto}` }];
  let respuesta: Response;
  try {
    respuesta = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': clave, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({ model: MODELO, max_tokens: 8192, messages: [{ role: 'user', content: contenido }] }),
    });
  } catch {
    return json({ error: 'PROVEEDOR_NO_DISPONIBLE' }, 502);
  }
  if (!respuesta.ok) return json({ error: 'PROVEEDOR_ERROR', estado: respuesta.status }, 502);

  const datos = await respuesta.json();
  const salida = (datos?.content ?? [])
    .filter((b: { type: string }) => b.type === 'text')
    .map((b: { text: string }) => b.text)
    .join('\n');

  // 4. SOLO el arreglo saneado (vacío si no hubo nada utilizable: el frontend no inventa nada)
  return json(extraerPremios(salida));
});
