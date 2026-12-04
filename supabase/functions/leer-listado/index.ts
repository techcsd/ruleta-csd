// Edge Function `leer-listado` (Deno): lee una foto de un listado de personas con un modelo de visión
// y devuelve un arreglo JSON de nombres. Nada más.
//
// Seguridad:
//  - La clave del proveedor vive SOLO como secreto de Supabase (ANTHROPIC_API_KEY): nunca llega al
//    frontend, nunca se registra y nunca se versiona.
//  - Cada llamada cuesta dinero, así que exige un JWT válido de un usuario que esté en ruleta.admins.
//  - No se registra ni se guarda la imagen ni los nombres devueltos.
//
// Despliegue: ver docs/SUPABASE.md.
import { createClient } from 'jsr:@supabase/supabase-js@2';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const MODELO = Deno.env.get('VISION_MODEL') ?? 'claude-haiku-5-5';
// 8 MB de imagen ≈ 11 MB en base64
const MAX_BASE64 = 11 * 1024 * 1024;
const MIMES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
const MAX_NOMBRES = 600;

const PROMPT =
  'Esta imagen es una lista de personas (por ejemplo una hoja impresa de empleados). ' +
  'Devuelve ÚNICAMENTE un arreglo JSON de cadenas con el nombre completo de cada persona, en el orden en que aparecen. ' +
  'No incluyas números de fila, encabezados, cargos, teléfonos, fechas ni comentarios. ' +
  'Corrige solo errores evidentes de mayúsculas; no inventes ni completes nombres que no se lean. ' +
  'Si no hay nombres legibles devuelve [].';

const json = (cuerpo: unknown, status = 200) =>
  new Response(JSON.stringify(cuerpo), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

// Extrae el arreglo JSON aunque el modelo lo rodee de texto o de ```json.
export function extraerNombres(texto: string): string[] {
  const ini = texto.indexOf('[');
  const fin = texto.lastIndexOf(']');
  if (ini < 0 || fin <= ini) return [];
  try {
    const crudo = JSON.parse(texto.slice(ini, fin + 1));
    if (!Array.isArray(crudo)) return [];
    const vistos = new Set<string>();
    const salida: string[] = [];
    for (const x of crudo) {
      if (typeof x !== 'string') continue;
      const n = x.replace(/\s+/g, ' ').trim();
      if (n.length < 2 || n.length > 120 || vistos.has(n.toLowerCase())) continue;
      vistos.add(n.toLowerCase());
      salida.push(n);
      if (salida.length >= MAX_NOMBRES) break;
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

  // 2. entrada
  let cuerpo: { imagen?: unknown; mime?: unknown };
  try {
    cuerpo = await req.json();
  } catch {
    return json({ error: 'CUERPO_INVALIDO' }, 400);
  }
  const imagen = typeof cuerpo.imagen === 'string' ? cuerpo.imagen : '';
  const mime = typeof cuerpo.mime === 'string' ? cuerpo.mime : 'image/jpeg';
  if (!imagen || !MIMES.has(mime)) return json({ error: 'IMAGEN_INVALIDA' }, 400);
  if (imagen.length > MAX_BASE64) return json({ error: 'IMAGEN_DEMASIADO_GRANDE' }, 413);

  // 3. modelo de visión (la clave se lee del secreto; jamás se escribe en logs)
  const clave = Deno.env.get('ANTHROPIC_API_KEY');
  if (!clave) return json({ error: 'SERVICIO_NO_CONFIGURADO' }, 500);
  let respuesta: Response;
  try {
    respuesta = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': clave, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({
        model: MODELO,
        max_tokens: 4096,
        messages: [
          {
            role: 'user',
            content: [
              { type: 'image', source: { type: 'base64', media_type: mime, data: imagen } },
              { type: 'text', text: PROMPT },
            ],
          },
        ],
      }),
    });
  } catch {
    return json({ error: 'PROVEEDOR_NO_DISPONIBLE' }, 502);
  }
  if (!respuesta.ok) return json({ error: 'PROVEEDOR_ERROR', estado: respuesta.status }, 502);

  const datos = await respuesta.json();
  const texto = (datos?.content ?? [])
    .filter((b: { type: string }) => b.type === 'text')
    .map((b: { text: string }) => b.text)
    .join('\n');

  // 4. SOLO el arreglo de nombres (vacío si no hubo nada utilizable: el frontend no inventa nada)
  return json(extraerNombres(texto));
});
