// SQL tests for the ruleta schema, run against PGlite (in-memory Postgres) with a Supabase-like shim
// (roles anon / authenticated, auth.users, auth.uid(), supabase_realtime publication).
//   node scripts/test-sql.mjs        (también: npm run test:sql)
// Cada prueba levanta una base nueva con TODAS las migraciones (dos veces: idempotencia).
import { PGlite } from '@electric-sql/pglite';
import { readdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const SQL_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'sql');
const todos = readdirSync(SQL_DIR).filter((f) => f.endsWith('.sql')).sort();
// 02 da de alta un admin real por correo en auth.users: aquí el admin se crea a mano
const migraciones = todos.filter((f) => !f.includes('_02_'));
const previas = migraciones.filter((f) => f < '20261209');
const ronda3 = migraciones.filter((f) => f >= '20261209');
// Migraciones que la ronda 4 (17) recrea con drop + create porque añade una columna al final de su `returns table`
// (Postgres no deja cambiarlo con create or replace). Tras la 17 no se pueden volver a ejecutar tal cual: en la
// segunda pasada se saltan (igual que la 01; la 04 también: recrea resultados_publicos(uuid) con la categoría y solo la 10
// la deja deprecada). Cada una sigue siendo repetible en el estado en que se escribió; las nuevas (16-19) se repiten siempre.
const superadas = (f) => f.includes('_01_') || /_(04|10|12|13|15)_/.test(f);

const ADMIN = '11111111-1111-1111-1111-111111111111';

async function base() {
  const db = new PGlite();
  await db.exec(`
    create role anon nologin; create role authenticated nologin;
    create schema auth;
    create table auth.users (id uuid primary key default gen_random_uuid(), email text);
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant usage on schema auth to anon, authenticated;
    create publication supabase_realtime;
    insert into auth.users (id, email) values ('${ADMIN}', 'admin@test.local');
  `);
  return db;
}

const aplicar = async (db, files) => {
  for (const f of files) await db.exec(readFileSync(join(SQL_DIR, f), 'utf8'));
};

async function fresh() {
  const db = await base();
  await aplicar(db, migraciones);
  // idempotencia: segunda pasada sin errores. La 01 no se repite: es la migración inicial (un
  // `create or replace` de resultados_publicos con el tipo de retorno original ya no cabe tras la 04).
  await aplicar(db, migraciones.filter((f) => !superadas(f)));
  await db.exec(`insert into ruleta.admins (user_id, nombre) values ('${ADMIN}', 'Admin Test')`);
  return db;
}

// ejecuta como anon / admin / usuario sin permisos y SIEMPRE vuelve a superusuario
async function como(db, rol, fn) {
  if (rol === 'anon') await db.exec(`set role anon; select set_config('request.jwt.claim.sub', '', false)`);
  else if (rol === 'admin') await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${ADMIN}', false)`);
  else await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '22222222-2222-2222-2222-222222222222', false)`);
  try {
    return await fn();
  } finally {
    await db.exec(`reset role; select set_config('request.jwt.claim.sub', '', false)`);
  }
}
const q = async (db, sql, params) => (await db.query(sql, params)).rows;
const falla = async (p, codigo) => {
  await assert.rejects(p, (e) => {
    assert.match(String(e.message), new RegExp(codigo), `se esperaba ${codigo}, llegó: ${e.message}`);
    return true;
  });
};

// Sorteo activo con 3 categorías y premios distintos por categoría.
//   Oro    (1 número):  TV x1
//   Plata  (3 números): Licuadora x2
//   Bronce (2 números): Termo x3
async function montar(db, { estado = 'activo', habilitado = true, auto = false } = {}) {
  const s = (await q(db, `insert into ruleta.sorteos (nombre, estado, giro_habilitado, auto_bloquear_tras_giro)
                          values ('Evento', $1, $2, $3) returning id`, [estado, habilitado, auto]))[0].id;
  const cat = {};
  for (const [i, n] of ['Oro', 'Plata', 'Bronce'].entries()) {
    cat[n] = (await q(db, `insert into ruleta.categorias (sorteo_id, nombre, orden) values ($1, $2, $3) returning id`, [s, n, i + 1]))[0].id;
  }
  const prem = {};
  for (const [c, d, v, n] of [['Oro', 'TV', 18000, 1], ['Plata', 'Licuadora', 3000, 2], ['Bronce', 'Termo', 500, 3]]) {
    prem[c] = (await q(db, `insert into ruleta.premios (categoria_id, descripcion, valor, cantidad) values ($1, $2, $3, $4) returning id`, [cat[c], d, v, n]))[0].id;
  }
  const gente = { Oro: ['Ana'], Plata: ['Beto', 'Carla', 'Dani'], Bronce: ['Eli', 'Fran'] };
  const part = {};
  for (const [c, ns] of Object.entries(gente)) for (const n of ns) {
    part[n] = (await q(db, `insert into ruleta.participantes (categoria_id, nombre) values ($1, $2) returning id`, [cat[c], n]))[0].id;
  }
  return { s, cat, prem, part };
}

const girar = (db, s) => como(db, 'anon', () => q(db, `select * from ruleta.girar_numero($1)`, [s]));
const pozo = (db, s) => como(db, 'anon', () => q(db, `select numero from ruleta.numeros_en_juego($1) order by numero`, [s])).then((r) => r.map((x) => x.numero));

// ---------------------------------------------------------------------------------------------

test('migraciones: dos pasadas, backfill de números/artículos y que la segunda no renumera', async () => {
  const db = await base();
  await aplicar(db, previas);
  await db.exec(`insert into ruleta.admins (user_id, nombre) values ('${ADMIN}', 'Admin Test')`);
  // datos de la ronda 2 (antes de la migración 08)
  const s = (await q(db, `insert into ruleta.sorteos (nombre, estado) values ('Viejo', 'activo') returning id`))[0].id;
  const c1 = (await q(db, `insert into ruleta.categorias (sorteo_id, nombre, orden) values ($1, 'B-segunda', 2) returning id`, [s]))[0].id;
  const c0 = (await q(db, `insert into ruleta.categorias (sorteo_id, nombre, orden) values ($1, 'A-primera', 1) returning id`, [s]))[0].id;
  const p = async (cat, n, o) => (await q(db, `insert into ruleta.participantes (categoria_id, nombre, orden) values ($1, $2, $3) returning id`, [cat, n, o]))[0].id;
  const zoe = await p(c1, 'Zoe', 0), ana = await p(c0, 'Ana', 1), bea = await p(c0, 'bea', 0);
  const pr = async (cat, d, v) => (await q(db, `insert into ruleta.premios (categoria_id, descripcion, valor) values ($1, $2, $3) returning id`, [cat, d, v]))[0].id;
  const tv1 = await pr(c0, 'Televisor 43', 18000), tv2 = await pr(c1, 'TELEVISOR 43', 18000), tv3 = await pr(c1, 'televisor 43', 20000);
  const termo = await pr(c0, 'Termo', null);
  await db.exec(`insert into ruleta.resultados (sorteo_id, categoria_id, participante_id, nombre_participante, categoria_nombre, premio_descripcion, premio_id)
                 values ('${s}', '${c0}', '${ana}', 'Ana', 'A-primera', 'Televisor 43', '${tv1}')`);

  await aplicar(db, ronda3);
  const nums = Object.fromEntries((await q(db, `select nombre, numero from ruleta.participantes`)).map((r) => [r.nombre, r.numero]));
  // orden: categoría(orden) → participante(orden) → nombre
  assert.deepEqual(nums, { bea: 1, Ana: 2, Zoe: 3 });
  assert.equal((await q(db, `select count(*)::int n from ruleta.participantes where sorteo_id = $1`, [s]))[0].n, 3);
  assert.equal((await q(db, `select numero_participante n from ruleta.resultados`))[0].n, 2, 'el resultado conserva el número');

  const arts = await q(db, `select nombre, valor_sugerido::float v from ruleta.articulos order by lower(nombre)`);
  assert.equal(arts.length, 2, 'un artículo por descripción distinta (sin distinguir mayúsculas)');
  assert.equal(arts.find((a) => /televisor/i.test(a.nombre)).v, 18000, 'valor más común');
  assert.equal((await q(db, `select count(*)::int n from ruleta.premios where articulo_id is null`))[0].n, 0, 'todo premio queda enlazado');

  // segunda pasada: nada se renumera ni se duplica
  await aplicar(db, ronda3.filter((f) => !superadas(f)));
  const nums2 = Object.fromEntries((await q(db, `select nombre, numero from ruleta.participantes`)).map((r) => [r.nombre, r.numero]));
  assert.deepEqual(nums2, nums);
  assert.equal((await q(db, `select count(*)::int n from ruleta.articulos`))[0].n, 2);
  void zoe; void tv2; void tv3; void termo;
});

test('trigger: sorteo_id sale de la categoría y el alta sin número toma el siguiente libre', async () => {
  const db = await fresh();
  const { s, cat } = await montar(db);
  assert.deepEqual(await q(db, `select count(*)::int n from ruleta.participantes where sorteo_id = $1`, [s]), [{ n: 6 }]);
  // varios altas en una sola sentencia: consecutivos, sin chocar
  await db.exec(`insert into ruleta.participantes (categoria_id, nombre) values ('${cat.Oro}', 'X1'), ('${cat.Oro}', 'X2'), ('${cat.Oro}', 'X3')`);
  const nuevos = (await q(db, `select numero from ruleta.participantes where nombre like 'X%' order by numero`)).map((r) => r.numero);
  assert.deepEqual(nuevos, [7, 8, 9]);
  // el cliente no puede mentir sobre el sorteo
  await db.exec(`insert into ruleta.participantes (categoria_id, nombre, sorteo_id) values ('${cat.Oro}', 'Mentiroso', gen_random_uuid())`)
    .catch(() => {});
  const m = await q(db, `select sorteo_id from ruleta.participantes where nombre = 'Mentiroso'`);
  if (m.length) assert.equal(m[0].sorteo_id, s);
});

test('permisos: anon llama numeros_en_juego pero NO lee participantes ni nada con dinero', async () => {
  const db = await fresh();
  const { s } = await montar(db);
  await como(db, 'anon', async () => {
    const filas = await q(db, `select * from ruleta.numeros_en_juego($1)`, [s]);
    assert.equal(filas.length, 6);
    assert.deepEqual(Object.keys(filas[0]).sort(), ['numero', 'participante_id'], 'solo números (y el id opaco)');
    const c = (await q(db, `select * from ruleta.conteos_publicos($1)`, [s]))[0];
    assert.deepEqual({ ...c }, { numeros: 6, unidades: 6 }, 'totales agregados para los contadores públicos');
    await falla(q(db, `select * from ruleta.participantes`), 'permission denied');
    await falla(q(db, `select * from ruleta.articulos`), 'permission denied');
    await falla(q(db, `select * from ruleta.preseleccion`), 'permission denied');
    await falla(q(db, `select * from ruleta.resultados`), 'permission denied');
    await falla(q(db, `select * from ruleta.stock_premios($1)`, [s]), 'permission denied');
    await falla(q(db, `select * from ruleta.resumen_stock($1)`, [s]), 'permission denied');
    await falla(q(db, `select * from ruleta.premios_sobrantes($1)`, [s]), 'permission denied');
    await falla(q(db, `select ruleta.renumerar_sorteo($1)`, [s]), 'permission denied');
    await falla(q(db, `select ruleta.marcar_ausente(gen_random_uuid())`), 'permission denied');
    await falla(q(db, `select ruleta.mover_numeros($1, '{1}', gen_random_uuid())`, [s]), 'permission denied');
  });
  // y la política pública de participantes ya no existe
  assert.equal((await q(db, `select count(*)::int n from pg_policies where tablename = 'participantes' and policyname = 'participantes_publico_select'`))[0].n, 0);
  // un usuario autenticado que NO es admin tampoco ve nada
  await como(db, 'otro', async () => {
    assert.equal((await q(db, `select * from ruleta.participantes`)).length, 0);
    assert.equal((await q(db, `select * from ruleta.articulos`)).length, 0);
    await falla(q(db, `select * from ruleta.stock_premios($1)`, [s]), 'NO_AUTORIZADO');
  });
  await como(db, 'admin', async () => {
    assert.equal((await q(db, `select * from ruleta.participantes`)).length, 6);
  });
});

test('pozo: excluye categorías agotadas, ausentes, categorías inactivas y ganadores previos', async () => {
  const db = await fresh();
  const { s, cat, prem, part } = await montar(db);
  assert.deepEqual(await pozo(db, s), [1, 2, 3, 4, 5, 6]);

  await db.exec(`update ruleta.participantes set activo = false where id = '${part.Beto}'`);
  assert.deepEqual(await pozo(db, s), [1, 3, 4, 5, 6], 'un ausente sale de la tira');

  await db.exec(`update ruleta.participantes set ya_gano = true where id = '${part.Carla}'`);
  assert.deepEqual(await pozo(db, s), [1, 4, 5, 6], 'quien ya ganó sale');
  await db.exec(`update ruleta.sorteos set permitir_repetidos = true where id = '${s}'`);
  assert.deepEqual(await pozo(db, s), [1, 3, 4, 5, 6], 'con repetidos vuelve (el ausente sigue fuera)');
  await db.exec(`update ruleta.sorteos set permitir_repetidos = false where id = '${s}'`);

  // categoría agotada: se entrega la única TV a mano
  await db.exec(`insert into ruleta.resultados (sorteo_id, categoria_id, participante_id, nombre_participante, categoria_nombre, premio_descripcion, premio_id)
                 values ('${s}', '${cat.Oro}', '${part.Ana}', 'Ana', 'Oro', 'TV', '${prem.Oro}')`);
  assert.ok(!(await pozo(db, s)).includes(1), 'Oro agotada: su número deja la tira');
  // y si el resultado se anula, la unidad (y el número) vuelven
  await db.exec(`update ruleta.resultados set anulado = true where premio_id = '${prem.Oro}'`);
  assert.ok((await pozo(db, s)).includes(1));

  await db.exec(`update ruleta.categorias set activa = false where id = '${cat.Bronce}'`);
  assert.deepEqual(await pozo(db, s), [1, 4], 'categoría inactiva fuera');

  // borrador: el público no ve nada, el admin sí (vista previa)
  await db.exec(`update ruleta.sorteos set estado = 'borrador' where id = '${s}'`);
  assert.deepEqual(await pozo(db, s), []);
  await como(db, 'admin', async () => {
    assert.deepEqual((await q(db, `select numero from ruleta.numeros_en_juego($1) order by numero`, [s])).map((r) => r.numero), [1, 4]);
  });
});

test('girar_numero: premio de la categoría del ganador, restantes, snapshots y guardas', async () => {
  const db = await fresh();
  const { s, prem, part } = await montar(db);

  // exactamente un ganador posible: solo Eli (Bronce) está presente
  await db.exec(`update ruleta.participantes set activo = false where nombre <> 'Eli'`);
  const g = (await girar(db, s))[0];
  assert.equal(g.nombre, 'Eli');
  assert.equal(g.numero, 5);
  assert.equal(g.premio_id, prem.Bronce, 'el premio sale de la categoría del ganador');
  assert.equal(g.premio_descripcion, 'Termo');
  assert.equal(g.premio_cantidad_indice, 1);
  assert.equal(g.restantes, 2);
  assert.equal(g.numeros_restantes, 0, 'Eli ya ganó: no quedan números en juego');
  assert.ok(!('fue_preseleccionado' in g));
  const r = (await q(db, `select * from ruleta.resultados`))[0];
  assert.equal(r.numero_participante, 5);
  assert.equal(r.categoria_nombre, 'Bronce');
  assert.equal(r.fue_preseleccionado, false);
  assert.equal((await q(db, `select ya_gano from ruleta.participantes where id = $1`, [part.Eli]))[0].ya_gano, true);

  await falla(girar(db, s), 'SIN_NUMEROS_EN_JUEGO');

  // propiedad: con TODOS presentes cada giro entrega un premio de la categoría de su ganador
  await db.exec(`update ruleta.participantes set activo = true, ya_gano = false; delete from ruleta.resultados`);
  const catDe = Object.fromEntries((await q(db, `select p.id, c.nombre cat from ruleta.participantes p join ruleta.categorias c on c.id = p.categoria_id`)).map((x) => [x.id, x.cat]));
  const premioCat = { [prem.Oro]: 'Oro', [prem.Plata]: 'Plata', [prem.Bronce]: 'Bronce' };
  const vistos = new Set();
  // Plata tiene 3 personas y 2 unidades: el tercero sale solo de la tira al agotarse (RC13) ⇒ 5 giros posibles
  for (let i = 0; i < 5; i++) {
    const x = (await girar(db, s))[0];
    assert.equal(premioCat[x.premio_id], catDe[x.participante_id]);
    assert.ok(!vistos.has(x.participante_id), 'nadie gana dos veces');
    vistos.add(x.participante_id);
  }
  await falla(girar(db, s), 'SIN_NUMEROS_EN_JUEGO');
  assert.deepEqual(await pozo(db, s), []);
});

test('girar_numero: habilitador, auto-bloqueo, sorteo inactivo y modo respaldo', async () => {
  const db = await fresh();
  const { s, prem } = await montar(db, { habilitado: false, auto: true });
  await falla(girar(db, s), 'GIRO_BLOQUEADO');
  await db.exec(`update ruleta.sorteos set giro_habilitado = true where id = '${s}'`);
  await girar(db, s);
  assert.equal((await q(db, `select giro_habilitado from ruleta.sorteos`))[0].giro_habilitado, false, 'auto_bloquear_tras_giro');
  await falla(girar(db, s), 'GIRO_BLOQUEADO');

  await db.exec(`update ruleta.sorteos set giro_habilitado = true, respaldo_premio_id = '${prem.Plata}'`);
  await falla(girar(db, s), 'MODO_RESPALDO_ACTIVO');
  await db.exec(`update ruleta.sorteos set respaldo_premio_id = null, estado = 'finalizado'`);
  await falla(girar(db, s), 'SORTEO_NO_ACTIVO');
});

test('marcar_ausente: anula, saca al participante, devuelve el premio al stock', async () => {
  const db = await fresh();
  const { s, prem } = await montar(db);
  await db.exec(`update ruleta.participantes set activo = false where nombre <> 'Ana'`); // solo Ana (Oro, Nº1)
  const g = (await girar(db, s))[0];
  assert.equal(g.numero, 1);
  const rid = (await q(db, `select id from ruleta.resultados`))[0].id;
  const stock = (rol) => como(db, rol, () => q(db, `select * from ruleta.stock_premios($1) where premio_id = $2`, [s, prem.Oro]));

  assert.equal((await stock('admin'))[0].restantes, 0);
  await falla(como(db, 'otro', () => q(db, `select * from ruleta.marcar_ausente($1)`, [rid])), 'NO_AUTORIZADO');

  const out = (await como(db, 'admin', () => q(db, `select * from ruleta.marcar_ausente($1)`, [rid])))[0];
  assert.deepEqual({ ...out }, { premio_descripcion: 'TV', numero: 1, nombre: 'Ana' });

  const res = (await q(db, `select anulado, anulado_motivo, anulado_por from ruleta.resultados`))[0];
  assert.equal(res.anulado, true);
  assert.equal(res.anulado_motivo, 'ausente');
  assert.equal(res.anulado_por, ADMIN);
  const p = (await q(db, `select activo, ya_gano from ruleta.participantes where nombre = 'Ana'`))[0];
  assert.deepEqual({ ...p }, { activo: false, ya_gano: false });
  assert.equal((await stock('admin'))[0].restantes, 1, 'la unidad vuelve al stock sola');

  await falla(como(db, 'admin', () => q(db, `select * from ruleta.marcar_ausente($1)`, [rid])), 'RESULTADO_YA_ANULADO');
  await falla(como(db, 'admin', () => q(db, `select * from ruleta.marcar_ausente(gen_random_uuid())`)), 'RESULTADO_NO_ENCONTRADO');
  // Ana está ausente: no vuelve a la tira
  assert.ok(!(await pozo(db, s)).includes(1));
});

test('reiniciar_sorteo sella el motivo y desarma el modo respaldo', async () => {
  const db = await fresh();
  const { s, prem } = await montar(db);
  await girar(db, s);
  await db.exec(`update ruleta.sorteos set respaldo_premio_id = '${prem.Plata}'`);
  const n = (await como(db, 'admin', () => q(db, `select ruleta.reiniciar_sorteo($1) as n`, [s])))[0].n;
  assert.equal(n, 1);
  const r = (await q(db, `select anulado, anulado_motivo from ruleta.resultados`))[0];
  assert.deepEqual({ ...r }, { anulado: true, anulado_motivo: 'reinicio' });
  const so = (await q(db, `select giro_habilitado, respaldo_premio_id from ruleta.sorteos`))[0];
  assert.deepEqual({ ...so }, { giro_habilitado: false, respaldo_premio_id: null });
});

test('respaldo: el pozo ignora ya_gano y categoría, excluye ausentes y ganadores de respaldo; rifa_respaldo no toca ya_gano', async () => {
  const db = await fresh();
  const { s, prem, part } = await montar(db, { habilitado: true });
  await db.exec(`update ruleta.participantes set ya_gano = true where nombre in ('Ana', 'Beto')`);
  await db.exec(`update ruleta.participantes set activo = false where nombre = 'Fran'`);
  const resp = () => como(db, 'anon', () => q(db, `select numero from ruleta.numeros_respaldo($1) order by numero`, [s])).then((r) => r.map((x) => x.numero));
  assert.deepEqual(await resp(), [1, 2, 3, 4, 5], 'ya_gano ignorado; Fran (ausente) fuera');

  // sin armar el premio, la rifa se niega
  await falla(como(db, 'anon', () => q(db, `select * from ruleta.rifa_respaldo($1, $2)`, [s, prem.Plata])), 'RESPALDO_NO_ARMADO');
  await db.exec(`update ruleta.sorteos set respaldo_premio_id = '${prem.Plata}'`);

  const r1 = (await como(db, 'anon', () => q(db, `select * from ruleta.rifa_respaldo($1, $2)`, [s, prem.Plata])))[0];
  assert.equal(r1.premio_id, prem.Plata);
  assert.equal(r1.premio_cantidad_indice, 1);
  assert.equal(r1.restantes, 1);
  const fila = (await q(db, `select es_respaldo, categoria_nombre from ruleta.resultados`))[0];
  assert.equal(fila.es_respaldo, true);
  // ya_gano no se toca: Carla/Dani/Eli seguían en false
  const gano = (await q(db, `select count(*)::int n from ruleta.participantes where ya_gano`))[0].n;
  assert.equal(gano, 2, 'solo Ana y Beto (marcados a mano)');
  assert.ok(!(await resp()).includes(r1.numero), 'el ganador de respaldo no repite en respaldo');
  assert.equal((await resp()).length, 4);

  // última unidad: el sorteo vuelve solo al modo normal; un premio agotado ya no se rifa
  await db.exec(`update ruleta.sorteos set giro_habilitado = true`);
  const r2 = (await como(db, 'anon', () => q(db, `select * from ruleta.rifa_respaldo($1, $2)`, [s, prem.Plata])))[0];
  assert.equal(r2.restantes, 0);
  assert.equal((await q(db, `select respaldo_premio_id from ruleta.sorteos`))[0].respaldo_premio_id, null, 'se limpia solo');
  await db.exec(`update ruleta.sorteos set giro_habilitado = true, respaldo_premio_id = '${prem.Plata}'`);
  await falla(como(db, 'anon', () => q(db, `select * from ruleta.rifa_respaldo($1, $2)`, [s, prem.Plata])), 'PREMIO_AGOTADO');

  // premio de otro sorteo
  const otro = (await q(db, `insert into ruleta.sorteos (nombre) values ('Otro') returning id`))[0].id;
  const oc = (await q(db, `insert into ruleta.categorias (sorteo_id, nombre) values ($1, 'X') returning id`, [otro]))[0].id;
  const op = (await q(db, `insert into ruleta.premios (categoria_id, descripcion) values ($1, 'Z') returning id`, [oc]))[0].id;
  await db.exec(`update ruleta.sorteos set respaldo_premio_id = '${op}' where id = '${s}'`);
  await falla(como(db, 'anon', () => q(db, `select * from ruleta.rifa_respaldo($1, $2)`, [s, op])), 'PREMIO_INVALIDO');
  void part;
});

test('respaldo: pozo vacío y premios sobrantes (admin)', async () => {
  const db = await fresh();
  const { s, prem } = await montar(db);
  const sob = await como(db, 'admin', () => q(db, `select descripcion, restantes, valor::float v from ruleta.premios_sobrantes($1)`, [s]));
  assert.deepEqual(sob.map((x) => x.descripcion), ['TV', 'Licuadora', 'Termo'], 'orden por valor desc');
  await db.exec(`update ruleta.participantes set activo = false; update ruleta.sorteos set respaldo_premio_id = '${prem.Plata}'`);
  await falla(como(db, 'anon', () => q(db, `select * from ruleta.rifa_respaldo($1, $2)`, [s, prem.Plata])), 'SIN_NUMEROS_EN_JUEGO');
});

test('números: renumerar (rechaza con resultados), mover, asignar', async () => {
  const db = await fresh();
  const { s, cat, part } = await montar(db);
  const adm = (sql, p) => como(db, 'admin', () => q(db, sql, p));

  await adm(`select ruleta.asignar_numero($1, 50)`, [part.Ana]);
  await falla(adm(`select ruleta.asignar_numero($1, 50)`, [part.Beto]), 'NUMERO_DUPLICADO');
  await falla(adm(`select ruleta.asignar_numero($1, 0)`, [part.Beto]), 'NUMERO_INVALIDO');
  await falla(adm(`select ruleta.asignar_numero(gen_random_uuid(), 1)`), 'PARTICIPANTE_INVALIDO');
  await adm(`select ruleta.asignar_numero($1, null)`, [part.Eli]);
  assert.equal((await q(db, `select numero from ruleta.participantes where id = $1`, [part.Eli]))[0].numero, null);

  const n = (await adm(`select ruleta.renumerar_sorteo($1, 100) n`, [s]))[0].n;
  assert.equal(n, 6);
  const orden = (await q(db, `select p.nombre, p.numero from ruleta.participantes p order by p.numero`)).map((r) => `${r.numero}:${r.nombre}`);
  assert.deepEqual(orden, ['100:Ana', '101:Beto', '102:Carla', '103:Dani', '104:Eli', '105:Fran']);
  await falla(adm(`select ruleta.renumerar_sorteo($1, 0)`, [s]), 'NUMERO_INVALIDO');

  // mover: 103 y 999 (no existe) → mueve 1; mismo sorteo obligatorio
  const mv = (await adm(`select ruleta.mover_numeros($1, '{103, 999}', $2) n`, [s, cat.Oro]))[0].n;
  assert.equal(mv, 1);
  assert.equal((await q(db, `select c.nombre from ruleta.participantes p join ruleta.categorias c on c.id = p.categoria_id where p.numero = 103`))[0].nombre, 'Oro');
  await falla(adm(`select ruleta.mover_numeros($1, '{100}', gen_random_uuid())`, [s]), 'CATEGORIA_INVALIDA');

  // con resultados vigentes no se renumera
  await db.exec(`update ruleta.participantes set activo = (nombre = 'Ana')`);
  await girar(db, s);
  await falla(adm(`select ruleta.renumerar_sorteo($1)`, [s]), 'SORTEO_CON_RESULTADOS');
  // pero tras anular (reinicio) sí
  await adm(`select ruleta.reiniciar_sorteo($1)`, [s]);
  assert.equal((await adm(`select ruleta.renumerar_sorteo($1) n`, [s]))[0].n, 6);
});

test('resultados_publicos: sin categoría, con retraso de 8 s, límite y envoltorio de 1 argumento', async () => {
  const db = await fresh();
  const { s } = await montar(db);
  await db.exec(`update ruleta.participantes set activo = (nombre = 'Ana')`);
  await girar(db, s);
  const pub = (sql, p) => como(db, 'anon', () => q(db, sql, p));

  assert.equal((await pub(`select * from ruleta.resultados_publicos($1, 100)`, [s])).length, 0, 'giro de hace <8 s: oculto');
  await db.exec(`update ruleta.resultados set girado_en = now() - interval '10 seconds'`);
  const f = (await pub(`select * from ruleta.resultados_publicos($1, 100)`, [s]));
  assert.equal(f.length, 1);
  assert.deepEqual(Object.keys(f[0]).sort(), ['es_respaldo', 'girado_en', 'icono', 'nombre_participante', 'numero_participante', 'premio_cantidad', 'premio_cantidad_indice', 'premio_descripcion', 'premio_id', 'premio_valor']);
  assert.equal(f[0].numero_participante, 1);
  assert.equal(f[0].es_respaldo, false);
  // el envoltorio de 1 arg no es ambiguo y no filtra la categoría
  const w = await pub(`select * from ruleta.resultados_publicos($1)`, [s]);
  assert.equal(w.length, 1);
  assert.equal(w[0].categoria_nombre, null);
  // anulados no salen; el límite recorta
  await db.exec(`update ruleta.resultados set anulado = true`);
  assert.equal((await pub(`select * from ruleta.resultados_publicos($1, 100)`, [s])).length, 0);
});

test('stock y cobertura', async () => {
  const db = await fresh();
  const { s, prem } = await montar(db);
  const adm = (sql, p) => como(db, 'admin', () => q(db, sql, p));

  const a = (await q(db, `insert into ruleta.articulos (nombre, valor_sugerido) values ('Televisor 43', 18000) returning id`))[0].id;
  await db.exec(`update ruleta.premios set articulo_id = '${a}' where id = '${prem.Oro}'`);
  let r = (await adm(`select * from ruleta.resumen_stock($1)`, [s]))[0];
  // 3 premios; unidades 1+2+3 = 6; 6 presentes sin premio ⇒ cobertura 0
  assert.deepEqual(
    { premios: r.premios, unidades: r.unidades, entregadas: r.entregadas, restantes: r.restantes, numeros: r.numeros, presentes: r.presentes, en_juego: r.en_juego, sin_premio: r.sin_premio, cobertura: r.cobertura },
    { premios: 3, unidades: 6, entregadas: 0, restantes: 6, numeros: 6, presentes: 6, en_juego: 6, sin_premio: 6, cobertura: 0 },
  );
  assert.equal(Number(r.monto_total), 18000 + 2 * 3000 + 3 * 500);
  assert.equal(Number(r.monto_entregado), 0);

  // entregar la TV a Ana
  await db.exec(`update ruleta.participantes set activo = (nombre = 'Ana')`);
  await girar(db, s);
  r = (await adm(`select * from ruleta.resumen_stock($1)`, [s]))[0];
  assert.equal(r.entregadas, 1);
  assert.equal(Number(r.monto_entregado), 18000);
  assert.equal(Number(r.monto_restante), 2 * 3000 + 3 * 500);
  // 5 premios restantes, 0 presentes sin premio (solo Ana está presente y ya ganó) ⇒ sobran 5
  assert.equal(r.cobertura, 5);

  // todos presentes: 5 personas sin premio y 5 unidades ⇒ 0; quitar un premio ⇒ negativo
  await db.exec(`update ruleta.participantes set activo = true`);
  assert.equal((await adm(`select cobertura from ruleta.resumen_stock($1)`, [s]))[0].cobertura, 0);
  await db.exec(`update ruleta.premios set activo = false where id = '${prem.Bronce}'`);
  assert.equal((await adm(`select cobertura from ruleta.resumen_stock($1)`, [s]))[0].cobertura, -3);

  const st = await adm(`select * from ruleta.stock_premios($1) order by categoria_nombre`, [s]);
  assert.equal(st.length, 2, 'solo premios activos');
  assert.equal(st.find((x) => x.descripcion === 'TV').entregados, 1);
  assert.equal(st.find((x) => x.descripcion === 'TV').articulo_nombre, 'Televisor 43');
  assert.equal(st.find((x) => x.descripcion === 'Licuadora').articulo_nombre, null, 'sin artículo enlazado');
});

test('artículos: catálogo solo admin; el snapshot no se reescribe al editar el catálogo', async () => {
  const db = await fresh();
  const { s, prem } = await montar(db);
  const art = (await q(db, `insert into ruleta.articulos (nombre, valor_sugerido) values ('TV', 18000) returning id, nombre`))[0];
  await db.exec(`update ruleta.premios set articulo_id = '${art.id}' where id = '${prem.Oro}'`);
  await como(db, 'admin', () => q(db, `update ruleta.articulos set nombre = 'Televisor Samsung', valor_sugerido = 1 where id = $1`, [art.id]));
  assert.equal((await q(db, `select descripcion, valor::float v from ruleta.premios where id = $1`, [prem.Oro]))[0].descripcion, 'TV');
  await como(db, 'otro', async () => {
    await falla(q(db, `insert into ruleta.articulos (nombre) values ('Hack')`), 'row-level security');
  });
  void s;
});

test('giro remoto: solo un admin pide, una sola presentación reclama, caduca y habilita', async () => {
  const db = await fresh();
  const { s } = await montar(db, { habilitado: false });
  await falla(como(db, 'anon', () => q(db, `select ruleta.solicitar_giro($1)`, [s])), 'permission denied');
  await falla(como(db, 'otro', () => q(db, `select ruleta.solicitar_giro($1)`, [s])), 'NO_AUTORIZADO');
  assert.equal((await como(db, 'anon', () => q(db, `select ruleta.reclamar_giro($1) r`, [s])))[0].r, false, 'sin petición no hay nada que reclamar');

  const n1 = (await como(db, 'admin', () => q(db, `select ruleta.solicitar_giro($1) n`, [s])))[0].n;
  assert.equal(n1, 1);
  assert.equal((await q(db, `select giro_habilitado from ruleta.sorteos`))[0].giro_habilitado, true, 'la orden del admin habilita la ruleta');
  // doble toque: no genera otra petición
  assert.equal((await como(db, 'admin', () => q(db, `select ruleta.solicitar_giro($1) n`, [s])))[0].n, 1);

  // dos presentaciones abiertas: solo una reclama
  const a = (await como(db, 'anon', () => q(db, `select ruleta.reclamar_giro($1) r`, [s])))[0].r;
  const b = (await como(db, 'anon', () => q(db, `select ruleta.reclamar_giro($1) r`, [s])))[0].r;
  assert.deepEqual([a, b], [true, false]);

  // una petición vieja (>20 s) no se puede reclamar
  await db.exec(`update ruleta.sorteos set giro_solicitud = 2, giro_solicitado_en = now() - interval '30 seconds'`);
  assert.equal((await como(db, 'anon', () => q(db, `select ruleta.reclamar_giro($1) r`, [s])))[0].r, false);
  // y tras 4 s se puede volver a pedir
  const n3 = (await como(db, 'admin', () => q(db, `select ruleta.solicitar_giro($1) n`, [s])))[0].n;
  assert.equal(n3, 3);
  // sorteo no activo
  await db.exec(`update ruleta.sorteos set estado = 'finalizado'`);
  await falla(como(db, 'admin', () => q(db, `select ruleta.solicitar_giro($1)`, [s])), 'SORTEO_NO_ACTIVO');
});

test('girar_remoto: sin petición no gira; con petición reclama y gira en un viaje; una sola vez; respaldo', async () => {
  const db = await fresh();
  const { s, prem } = await montar(db, { habilitado: false, auto: false });
  const remoto = () => como(db, 'anon', () => q(db, `select * from ruleta.girar_remoto($1)`, [s]));

  assert.equal((await remoto()).length, 0, 'sin petición de un admin no gira (un Broadcast falso no sirve)');
  assert.equal((await q(db, `select count(*)::int n from ruleta.resultados`))[0].n, 0);

  await como(db, 'admin', () => q(db, `select ruleta.solicitar_giro($1)`, [s]));
  const g = await remoto();
  assert.equal(g.length, 1, 'con petición vigente gira');
  assert.ok(g[0].numero >= 1 && g[0].premio_descripcion);
  assert.equal((await q(db, `select count(*)::int n from ruleta.resultados where not anulado`))[0].n, 1);
  assert.equal((await remoto()).length, 0, 'la misma petición no gira dos veces (dos presentaciones abiertas)');

  // modo respaldo: usa rifa_respaldo con el premio armado
  await db.exec(`update ruleta.sorteos set giro_solicitado_en = now() - interval '10 seconds', respaldo_premio_id = '${prem.Plata}'`);
  await como(db, 'admin', () => q(db, `select ruleta.solicitar_giro($1)`, [s]));
  const r = await remoto();
  assert.equal(r.length, 1);
  assert.equal(r[0].premio_id, prem.Plata);
  assert.equal((await q(db, `select es_respaldo from ruleta.resultados order by girado_en desc limit 1`))[0].es_respaldo, true);

  // petición válida pero sin números en juego: el error se propaga y la petición no se pierde (rollback)
  await db.exec(`update ruleta.participantes set activo = false; update ruleta.sorteos set respaldo_premio_id = null, giro_solicitado_en = now() - interval '10 seconds'`);
  await como(db, 'admin', () => q(db, `select ruleta.solicitar_giro($1)`, [s]));
  await falla(remoto(), 'SIN_NUMEROS_EN_JUEGO');
  const p = (await q(db, `select giro_solicitud, giro_atendido from ruleta.sorteos`))[0];
  assert.ok(p.giro_solicitud > p.giro_atendido, 'tras el error la petición sigue pendiente');
});

// ================================= RONDA 4 =================================================

test('RD-11: es_prueba sale del pozo, del respaldo, de los conteos y de la cobertura (cuatro por separado)', async () => {
  const db = await fresh();
  const { s, part } = await montar(db);
  const adm = (sql, p) => como(db, 'admin', () => q(db, sql, p));
  const pub = (sql, p) => como(db, 'anon', () => q(db, sql, p));
  await db.exec(`update ruleta.participantes set es_prueba = true where id in ('${part.Beto}', '${part.Eli}')`); // números 2 y 5

  assert.deepEqual(await pozo(db, s), [1, 3, 4, 6], 'numeros_en_juego');
  assert.deepEqual((await pub(`select numero from ruleta.numeros_respaldo($1) order by numero`, [s])).map((r) => r.numero), [1, 3, 4, 6], 'numeros_respaldo');
  assert.equal((await pub(`select * from ruleta.conteos_publicos($1)`, [s]))[0].numeros, 4, 'conteos_publicos');
  const r = (await adm(`select * from ruleta.resumen_stock($1)`, [s]))[0];
  assert.equal(r.numeros, 4, 'resumen_stock: números');
  assert.equal(r.presentes, 4);
  assert.equal(r.sin_premio, 4);
  assert.equal(r.cobertura, 6 - 4, 'resumen_stock: cobertura (6 unidades − 4 sin premio)');

  // un número de prueba tampoco puede ganar el giro
  for (let i = 0; i < 4; i++) {
    const g = (await girar(db, s))[0];
    assert.ok([1, 3, 4, 6].includes(g.numero), `el giro nunca saca un número de prueba (salió ${g.numero})`);
  }
});

test('RD-11: marcar_prueba cambia solo es_prueba; borrar_participantes respeta a los ganadores', async () => {
  const db = await fresh();
  const { part } = await montar(db);
  const adm = (sql, p) => como(db, 'admin', () => q(db, sql, p));
  const ids = [part.Beto, part.Carla, part.Dani];
  await db.exec(`update ruleta.participantes set ya_gano = true where id = '${part.Dani}'`);

  assert.equal((await adm(`select ruleta.marcar_prueba($1::uuid[], true) n`, [ids]))[0].n, 3);
  const f = await q(db, `select nombre, es_prueba, activo, ya_gano from ruleta.participantes where id = any($1::uuid[]) order by nombre`, [ids]);
  assert.ok(f.every((x) => x.es_prueba && x.activo), 'marca y no toca activo');
  assert.equal(f.find((x) => x.nombre === 'Dani').ya_gano, true, 'ni ya_gano');
  assert.equal((await adm(`select ruleta.marcar_prueba($1::uuid[], true) n`, [ids]))[0].n, 0, 'idempotente: ya marcados');
  assert.equal((await adm(`select ruleta.marcar_prueba($1::uuid[], false) n`, [ids]))[0].n, 3);
  assert.equal((await adm(`select ruleta.marcar_prueba(null, true) n`))[0].n, 0);
  await como(db, 'anon', async () => falla(q(db, `select ruleta.marcar_prueba($1::uuid[], true)`, [ids]), 'permission denied'));
  await como(db, 'otro', async () => falla(q(db, `select ruleta.marcar_prueba($1::uuid[], true)`, [ids]), 'NO_AUTORIZADO'));

  // Carla gana un premio vigente: no se puede borrar; Beto y Dani sí
  await db.exec(`insert into ruleta.resultados (sorteo_id, categoria_id, participante_id, numero_participante, nombre_participante, categoria_nombre, premio_descripcion)
                 select sorteo_id, categoria_id, id, numero, nombre, 'Plata', 'Licuadora' from ruleta.participantes where id = '${part.Carla}'`);
  const b = (await adm(`select * from ruleta.borrar_participantes($1::uuid[])`, [ids]))[0];
  assert.equal(b.borrados, 2);
  assert.equal(b.omitidos, 1);
  assert.deepEqual(b.omitidos_numeros, [3], 'el número de Carla (3) queda dentro');
  assert.deepEqual((await q(db, `select nombre from ruleta.participantes where id = any($1::uuid[])`, [ids])).map((x) => x.nombre), ['Carla']);
  // vacío o nulo: (0, 0, {}) sin error
  for (const arg of [`'{}'::uuid[]`, `null::uuid[]`]) {
    const v = (await adm(`select * from ruleta.borrar_participantes(${arg})`))[0];
    assert.deepEqual({ ...v }, { borrados: 0, omitidos: 0, omitidos_numeros: [] });
  }
  // con el resultado anulado, ya se puede borrar
  await db.exec(`update ruleta.resultados set anulado = true`);
  assert.equal((await adm(`select * from ruleta.borrar_participantes($1::uuid[])`, [[part.Carla]]))[0].borrados, 1);
});

test('RD-14: girar_numero / rifa_respaldo / girar_remoto / resultados_publicos devuelven el icono del PREMIO', async () => {
  const db = await fresh();
  const { s, prem } = await montar(db);
  await db.exec(`update ruleta.premios set icono = 'tv' where id = '${prem.Oro}'`);
  // el catálogo NO manda: aunque el artículo diga otra cosa, el giro devuelve la copia del premio
  const a = (await q(db, `insert into ruleta.articulos (nombre, icono) values ('TV', 'nevera') returning id`))[0].id;
  await db.exec(`update ruleta.premios set articulo_id = '${a}' where id = '${prem.Oro}'`);

  await db.exec(`update ruleta.participantes set activo = (nombre = 'Ana')`);
  const g = (await girar(db, s))[0];
  assert.equal(g.premio_id, prem.Oro);
  assert.equal(g.icono, 'tv', 'coincide con premios.icono, no con articulos.icono');

  await db.exec(`update ruleta.resultados set girado_en = now() - interval '10 seconds'`);
  const pub = await como(db, 'anon', () => q(db, `select * from ruleta.resultados_publicos($1, 100)`, [s]));
  assert.equal(pub[0].icono, 'tv');
  // la de 1 argumento (deprecada) sigue existiendo y sin cambios
  const w = await como(db, 'anon', () => q(db, `select * from ruleta.resultados_publicos($1)`, [s]));
  assert.deepEqual(Object.keys(w[0]).sort(), ['categoria_nombre', 'girado_en', 'nombre_participante', 'premio_cantidad', 'premio_cantidad_indice', 'premio_descripcion', 'premio_id', 'premio_valor']);

  // icono null ⇒ null (ni vacío ni error)
  await db.exec(`update ruleta.participantes set activo = (nombre = 'Beto'); update ruleta.sorteos set giro_habilitado = true`);
  const g2 = (await girar(db, s))[0];
  assert.equal(g2.premio_id, prem.Plata);
  assert.equal(g2.icono, null);

  // respaldo y remoto
  await db.exec(`update ruleta.premios set icono = 'olla' where id = '${prem.Bronce}';
                 update ruleta.participantes set activo = true;
                 update ruleta.sorteos set giro_habilitado = true, respaldo_premio_id = '${prem.Bronce}'`);
  const r = (await como(db, 'anon', () => q(db, `select * from ruleta.rifa_respaldo($1, $2)`, [s, prem.Bronce])))[0];
  assert.equal(r.icono, 'olla');
  await db.exec(`update ruleta.sorteos set giro_habilitado = true, giro_solicitado_en = now() - interval '10 seconds'`);
  await como(db, 'admin', () => q(db, `select ruleta.solicitar_giro($1)`, [s]));
  const rm = (await como(db, 'anon', () => q(db, `select * from ruleta.girar_remoto($1)`, [s])))[0];
  assert.equal(rm.icono, 'olla');

  // admin: stock_premios y premios_sobrantes llevan icono
  const st = await como(db, 'admin', () => q(db, `select descripcion, icono from ruleta.stock_premios($1)`, [s]));
  assert.equal(st.find((x) => x.descripcion === 'TV').icono, 'tv');
  const so = await como(db, 'admin', () => q(db, `select * from ruleta.premios_sobrantes($1)`, [s]));
  assert.ok(so.length > 0 && 'icono' in so[0]);
});

test('RD-17/18/19: mover_premio, borrar_premio(s) y borrar_articulo respetan los resultados vigentes', async () => {
  const db = await fresh();
  const { s, cat, prem, part } = await montar(db);
  const adm = (sql, p) => como(db, 'admin', () => q(db, sql, p));
  const ordenDe = async (id) => (await q(db, `select orden, categoria_id from ruleta.premios where id = $1`, [id]))[0];

  // premio limpio: se mueve y queda al final de la destino
  await db.exec(`update ruleta.premios set orden = 7 where id = '${prem.Plata}'`);
  await adm(`select ruleta.mover_premio($1, $2)`, [prem.Oro, cat.Plata]);
  const m = await ordenDe(prem.Oro);
  assert.equal(m.categoria_id, cat.Plata);
  assert.equal(m.orden, 8, 'al final de la categoría destino (max + 1)');

  // errores
  await falla(adm(`select ruleta.mover_premio($1, $2)`, [prem.Oro, cat.Plata]), 'CATEGORIA_IGUAL');
  const otro = (await q(db, `insert into ruleta.sorteos (nombre) values ('Otro') returning id`))[0].id;
  const catOtro = (await q(db, `insert into ruleta.categorias (sorteo_id, nombre) values ($1, 'X') returning id`, [otro]))[0].id;
  await falla(adm(`select ruleta.mover_premio($1, $2)`, [prem.Oro, catOtro]), 'CATEGORIA_OTRO_SORTEO');
  await como(db, 'anon', async () => falla(q(db, `select ruleta.mover_premio($1, $2)`, [prem.Oro, cat.Bronce]), 'permission denied'));
  await como(db, 'otro', async () => falla(q(db, `select ruleta.mover_premio($1, $2)`, [prem.Oro, cat.Bronce]), 'NO_AUTORIZADO'));

  // con 1 entregado: se niega y NO se movió
  await db.exec(`insert into ruleta.resultados (sorteo_id, categoria_id, participante_id, nombre_participante, categoria_nombre, premio_descripcion, premio_id)
                 values ('${s}', '${cat.Bronce}', '${part.Eli}', 'Eli', 'Bronce', 'Termo', '${prem.Bronce}')`);
  await falla(adm(`select ruleta.mover_premio($1, $2)`, [prem.Bronce, cat.Oro]), 'PREMIO_CON_RESULTADOS');
  assert.equal((await ordenDe(prem.Bronce)).categoria_id, cat.Bronce, 'el premio no se movió');

  // borrar_premio: con entregado, lanza y el premio sigue
  await falla(adm(`select ruleta.borrar_premio($1)`, [prem.Bronce]), 'PREMIO_CON_RESULTADOS');
  assert.equal((await q(db, `select count(*)::int n from ruleta.premios where id = $1`, [prem.Bronce]))[0].n, 1);
  // borrar_premios mixto
  const b = (await adm(`select * from ruleta.borrar_premios($1::uuid[])`, [[prem.Bronce, prem.Plata]]))[0];
  assert.equal(b.borrados, 1);
  assert.equal(b.omitidos, 1);
  assert.deepEqual(b.omitidos_nombres, ['Termo']);
  assert.equal((await q(db, `select count(*)::int n from ruleta.premios where id = $1`, [prem.Plata]))[0].n, 0);
  assert.deepEqual({ ...(await adm(`select * from ruleta.borrar_premios(null::uuid[])`))[0] }, { borrados: 0, omitidos: 0, omitidos_nombres: [] });
  // anulado ⇒ ya se puede borrar, y el histórico queda (premio_id → null)
  await db.exec(`update ruleta.resultados set anulado = true`);
  await adm(`select ruleta.borrar_premio($1)`, [prem.Bronce]);
  assert.equal((await q(db, `select count(*)::int n from ruleta.resultados`))[0].n, 1, 'el resultado anulado no se borra');

  // catálogo: en uso ⇒ se desactiva; sin uso ⇒ se borra
  const usado = (await q(db, `insert into ruleta.articulos (nombre) values ('Usado') returning id`))[0].id;
  const libre = (await q(db, `insert into ruleta.articulos (nombre) values ('Libre') returning id`))[0].id;
  await db.exec(`update ruleta.premios set articulo_id = '${usado}' where id = '${prem.Oro}'`);
  await adm(`select ruleta.borrar_articulo($1)`, [usado]);
  await adm(`select ruleta.borrar_articulo($1)`, [libre]);
  assert.equal((await q(db, `select activo from ruleta.articulos where id = $1`, [usado]))[0].activo, false);
  assert.equal((await q(db, `select count(*)::int n from ruleta.articulos where id = $1`, [libre]))[0].n, 0);
  await como(db, 'otro', async () => falla(q(db, `select ruleta.borrar_articulo($1)`, [usado]), 'NO_AUTORIZADO'));
  void s;
});

test('RD-04: estado_publico = lo que devuelven hoy las tres llamadas, campo por campo, sin filtrar nada de más', async () => {
  const db = await fresh();
  const { s, prem, part } = await montar(db);
  const pub = (sql, p) => como(db, 'anon', () => q(db, sql, p));
  const ep = async (arg = []) => (await pub(`select ruleta.estado_publico(${arg.length ? '$1' : ''}) e`, arg))[0].e;

  // datos: un ausente, un de prueba y un ganador ya visible
  await db.exec(`update ruleta.participantes set activo = false where id = '${part.Beto}';
                 update ruleta.participantes set es_prueba = true where id = '${part.Fran}'`);
  await db.exec(`update ruleta.premios set icono = 'tv' where id = '${prem.Oro}'`);
  await db.exec(`insert into ruleta.resultados (sorteo_id, categoria_id, participante_id, numero_participante, nombre_participante, categoria_nombre, premio_descripcion, premio_id, premio_cantidad_indice, girado_en)
                 select sorteo_id, categoria_id, id, numero, nombre, 'Oro', 'TV', '${prem.Oro}', 1, now() - interval '20 seconds' from ruleta.participantes where id = '${part.Ana}'`);

  const e = await ep(); // sin argumento: el sorteo activo
  assert.deepEqual(Object.keys(e).sort(), ['conteos', 'ganadores', 'numeros', 'premio_respaldo', 'servidor_en', 'sorteo']);
  assert.equal(e.sorteo.id, s);
  const fila = (await pub(`select * from ruleta.sorteos where id = $1`, [s]))[0];
  assert.deepEqual(Object.keys(e.sorteo).sort(), Object.keys(fila).sort(), 'el sorteo trae los mismos campos que el select de hoy');

  const num = await pub(`select participante_id, numero from ruleta.numeros_en_juego($1)`, [s]);
  assert.deepEqual(e.numeros, num.map((x) => ({ ...x })), 'numeros idénticos a numeros_en_juego (mismos ids y orden)');
  assert.ok(num.length > 0 && !e.numeros.some((n) => n.numero === 2 || n.numero === 6), 'ni el ausente ni el de prueba');
  const con = (await pub(`select * from ruleta.conteos_publicos($1)`, [s]))[0];
  assert.deepEqual(e.conteos, { numeros: con.numeros, unidades: con.unidades });
  const gan = await pub(`select * from ruleta.resultados_publicos($1, 100)`, [s]);
  assert.equal(gan.length, 1);
  assert.deepEqual(e.ganadores.map((g) => g.premio_id), gan.map((g) => g.premio_id));
  assert.deepEqual(Object.keys(e.ganadores[0]).sort(), Object.keys(gan[0]).sort(), 'ganadores: ni un campo más');
  assert.equal(e.ganadores[0].icono, 'tv');
  assert.equal(e.premio_respaldo, null);
  assert.ok(Date.parse(e.servidor_en) > 0);
  // con el id explícito da lo mismo
  assert.deepEqual((await ep([s])).numeros, e.numeros);

  // privacidad: la salida no contiene ningún nombre en juego ni categoría
  const texto = JSON.stringify(e.numeros) + JSON.stringify(e.conteos) + JSON.stringify(e.sorteo);
  for (const nombre of ['Beto', 'Carla', 'Dani', 'Eli', 'Fran', 'Plata', 'Bronce']) assert.ok(!texto.includes(nombre), `no debe aparecer ${nombre}`);
  assert.ok(!JSON.stringify(e).includes('categoria_nombre') && !JSON.stringify(e).includes('categoria_id'));

  // el retraso de 8 s: un giro de hace <8 s no sale en ganadores
  await db.exec(`update ruleta.resultados set girado_en = now()`);
  assert.equal((await ep()).ganadores.length, 0);
  await db.exec(`update ruleta.resultados set girado_en = now() - interval '20 seconds'`);

  // modo respaldo: numeros = numeros_respaldo y premio_respaldo relleno
  await db.exec(`update ruleta.sorteos set respaldo_premio_id = '${prem.Plata}'`);
  const er = await ep();
  const resp = await pub(`select participante_id, numero from ruleta.numeros_respaldo($1)`, [s]);
  assert.deepEqual(er.numeros, resp.map((x) => ({ ...x })));
  assert.equal(er.premio_respaldo.premio_id, prem.Plata);
  assert.deepEqual(Object.keys(er.premio_respaldo).sort(), ['cantidad', 'descripcion', 'entregados', 'icono', 'premio_id', 'restantes', 'valor']);
  assert.equal(er.premio_respaldo.restantes, 2);

  // sin sorteo activo: {"sorteo": null} sin lanzar; un borrador no lo ve el público
  await db.exec(`update ruleta.sorteos set estado = 'borrador'`);
  assert.deepEqual(await ep(), { sorteo: null });
  assert.deepEqual(await ep([s]), { sorteo: null });
});
