// Lo que la gente pregunta: el hub consulta el autocompletado de buscadores (Google y, si falla, Bing)
// con temas de salud en Perú, México, Argentina, Colombia, Chile y EE. UU. (en español).
// El orden del autocompletado refleja lo que más se busca: pos 1 = lo más buscado.
// Una pregunta que aparece por primera vez después del primer ciclo completo es "emergente".

const now = () => new Date().toISOString();
const clip = (s, n) => (s == null ? null : String(s).slice(0, n));

export const PAISES = {
  pe: { nombre: "Perú", gl: "pe", bing: "es-PE" },
  mx: { nombre: "México", gl: "mx", bing: "es-MX" },
  ar: { nombre: "Argentina", gl: "ar", bing: "es-AR" },
  co: { nombre: "Colombia", gl: "co", bing: "es-CO" },
  cl: { nombre: "Chile", gl: "cl", bing: "es-CL" },
  us: { nombre: "EE. UU. (español)", gl: "us", bing: "es-US" },
};

// Temas que se rastrean: los recurrentes de la línea editorial y los de temporada.
export const SEMILLAS = [
  "dengue", "sarampión", "gripe", "resfriado", "covid", "bronquitis",
  "ozempic", "semaglutida", "tirzepatida", "obesidad", "bajar de peso", "efecto rebote",
  "testosterona", "menopausia", "terapia hormonal", "colesterol", "triglicéridos", "presión alta",
  "diabetes", "resistencia a la insulina", "hígado graso", "ácido úrico",
  "magnesio", "creatina", "vitamina d", "melatonina", "ashwagandha", "colágeno", "probióticos",
  "ayuno intermitente", "insomnio", "ansiedad", "estrés", "caída de cabello",
  "gastritis", "reflujo", "colon irritable", "estreñimiento", "ultraprocesados", "azúcar",
];
const PREFIJOS = ["", "por qué", "qué pasa si", "es malo", "cómo", "se puede"];
const armar = (prefijo, semilla) => (prefijo ? `${prefijo} ${semilla}` : `${semilla} `);

// La tabla se crea sola si la migración 0008 aún no corrió.
let tablaLista = false;
async function asegurarTabla(env) {
  if (tablaLista) return;
  await env.HUB_DB.batch([
    env.HUB_DB.prepare(`CREATE TABLE IF NOT EXISTS preguntas (id INTEGER PRIMARY KEY AUTOINCREMENT, pregunta TEXT NOT NULL, semilla TEXT NOT NULL, pais TEXT NOT NULL, motor TEXT, veces INTEGER NOT NULL DEFAULT 1, pos INTEGER, primera TEXT NOT NULL, ultima TEXT NOT NULL, estado TEXT NOT NULL DEFAULT 'nueva', idea_id INTEGER, UNIQUE (pregunta, pais))`),
    env.HUB_DB.prepare("CREATE INDEX IF NOT EXISTS preguntas_estado ON preguntas (estado, ultima)"),
    env.HUB_DB.prepare("CREATE INDEX IF NOT EXISTS preguntas_semilla ON preguntas (semilla)"),
  ]);
  tablaLista = true;
}
const COMBOS = [];
for (const s of SEMILLAS) for (const p of PREFIJOS) for (const c of Object.keys(PAISES)) COMBOS.push({ semilla: s, prefijo: p, pais: c });

const POR_PASADA = 5; // 288 pasadas al día x 5 = un ciclo completo (~1.440 consultas) por día
const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36";

async function sugerencias(q, pais) {
  const P = PAISES[pais];
  const intentos = [
    ["google", `https://suggestqueries.google.com/complete/search?client=firefox&hl=es&gl=${P.gl}&ie=utf-8&oe=utf-8&q=${encodeURIComponent(q)}`],
    ["bing", `https://api.bing.com/osjson.aspx?query=${encodeURIComponent(q)}&market=${P.bing}`],
  ];
  let ultimo;
  for (const [motor, url] of intentos) {
    try {
      const r = await fetch(url, { headers: { "user-agent": UA, accept: "application/json, text/javascript, */*", "accept-language": "es-419,es;q=0.9" } });
      if (!r.ok) throw new Error(`${motor} HTTP ${r.status}`);
      const buf = await r.arrayBuffer();
      if (!buf.byteLength) throw new Error(`${motor} respuesta vacía`);
      let txt = new TextDecoder("utf-8").decode(buf);
      if (txt.includes("�")) txt = new TextDecoder("iso-8859-1").decode(buf);
      const j = JSON.parse(txt);
      const lista = (Array.isArray(j?.[1]) ? j[1] : []).map((x) => String(typeof x === "string" ? x : x?.[0] || "").trim()).filter(Boolean);
      return { motor, lista };
    } catch (e) {
      ultimo = e;
    }
  }
  throw ultimo || new Error("sin respuesta");
}

const norm = (s) => s.toLowerCase().replace(/\s+/g, " ").trim();

async function consultar(env, c, t) {
  const q = armar(c.prefijo, c.semilla);
  const { motor, lista } = await sugerencias(q, c.pais);
  const qn = norm(q);
  const vistas = lista.map(norm).filter((s) => s !== qn && s.length > qn.length + 2 && s.length < 160);
  const stmts = vistas.map((s, i) =>
    env.HUB_DB.prepare(
      `INSERT INTO preguntas (pregunta, semilla, pais, motor, veces, pos, primera, ultima) VALUES (?, ?, ?, ?, 1, ?, ?, ?)
       ON CONFLICT(pregunta, pais) DO UPDATE SET veces = veces + 1, ultima = excluded.ultima, motor = excluded.motor,
         pos = MIN(COALESCE(pos, 99), excluded.pos)`
    ).bind(s, c.semilla, c.pais, motor, i + 1, t, t)
  );
  if (stmts.length) await env.HUB_DB.batch(stmts);
  return { q, pais: c.pais, motor, n: vistas.length };
}

// Cron: unas pocas consultas por pasada, en rotación.
export async function radarPreguntas(env, a = {}) {
  await asegurarTabla(env);
  const t = now();
  let lista;
  if (a.semilla) {
    const s = norm(a.semilla);
    lista = PREFIJOS.flatMap((p) => (a.pais ? [a.pais] : Object.keys(PAISES)).map((c) => ({ semilla: s, prefijo: p, pais: c })));
    lista = lista.slice(0, Math.min(Number(a.cuantas) || 40, 40));
  } else {
    // Si el buscador nos frenó, se espera antes de volver a intentar.
    const pausa = await env.HUB_KV.get("preguntas:pausa");
    if (pausa && Date.parse(pausa) > Date.now()) return { consultas: 0, errores: 0, pausado_hasta: pausa, resultados: [] };
    const n = Math.min(Number(a.cuantas) || POR_PASADA, 40);
    const cur = Number(await env.HUB_KV.get("preguntas:cursor")) || 0;
    lista = Array.from({ length: n }, (_, i) => COMBOS[(cur + i) % COMBOS.length]);
    await env.HUB_KV.put("preguntas:cursor", String((cur + n) % COMBOS.length));
    if (!(await env.HUB_KV.get("preguntas:inicio"))) await env.HUB_KV.put("preguntas:inicio", t);
  }
  const out = [];
  for (const c of lista) {
    try {
      out.push(await consultar(env, c, t));
    } catch (e) {
      out.push({ q: armar(c.prefijo, c.semilla), pais: c.pais, error: clip(e.message, 200) });
    }
  }
  const errores = out.filter((x) => x.error).length;
  if (!a.semilla && out.length && errores === out.length) {
    const prev = Number(await env.HUB_KV.get("preguntas:fallos")) || 0;
    const min = Math.min(240, 15 * 2 ** prev); // 15 min, 30, 60… hasta 4 h
    await env.HUB_KV.put("preguntas:fallos", String(prev + 1));
    await env.HUB_KV.put("preguntas:pausa", new Date(Date.now() + min * 60e3).toISOString());
    // La rotación vuelve atrás para no saltarse esas consultas.
    const cur = Number(await env.HUB_KV.get("preguntas:cursor")) || 0;
    await env.HUB_KV.put("preguntas:cursor", String((cur - out.length + COMBOS.length) % COMBOS.length));
  } else if (!a.semilla && errores < out.length) await env.HUB_KV.put("preguntas:fallos", "0");
  await env.HUB_KV.put("preguntas:ultimo", JSON.stringify({ at: t, consultas: out.length, errores, ejemplo_error: out.find((x) => x.error)?.error || null })).catch(() => {});
  return { consultas: out.length, errores, resultados: out };
}

// Listado agrupado: una fila por pregunta, con los países donde aparece.
export async function listarPreguntas(env, a = {}) {
  await asegurarTabla(env);
  const inicio = await env.HUB_KV.get("preguntas:inicio");
  // Emergente: apareció por primera vez después del primer ciclo completo (1 día de margen).
  const corte = inicio ? new Date(Date.parse(inicio) + 30 * 3600e3).toISOString() : null;
  const where = [];
  const b = [];
  const estado = a.estado || "nueva";
  if (estado !== "todas") { where.push("estado = ?"); b.push(estado); }
  if (a.pais) { where.push("pais = ?"); b.push(a.pais); }
  if (a.semilla) { where.push("semilla = ?"); b.push(norm(a.semilla)); }
  if (a.buscar) { where.push("pregunta LIKE ?"); b.push(`%${norm(a.buscar)}%`); }
  if (a.desde) { where.push("primera >= ?"); b.push(a.desde); }
  const { results } = await env.HUB_DB.prepare(
    `SELECT pregunta, semilla, GROUP_CONCAT(pais) AS paises, COUNT(*) AS n_paises, MIN(pos) AS mejor_pos, SUM(veces) AS veces,
            MIN(primera) AS primera, MAX(ultima) AS ultima, MAX(estado) AS estado, MAX(idea_id) AS idea_id, GROUP_CONCAT(id) AS ids
     FROM preguntas ${where.length ? "WHERE " + where.join(" AND ") : ""}
     GROUP BY pregunta
     HAVING MAX(ultima) > ?
     ORDER BY ${a.orden === "recientes" ? "MIN(primera) DESC" : "COUNT(*) DESC, MIN(pos) ASC, SUM(veces) DESC"}
     LIMIT ?`
  ).bind(...b, new Date(Date.now() - 10 * 86400e3).toISOString(), Math.min(Math.max(Number(a.limite) || 60, 1), 300)).all();
  const filas = results.map((r) => ({
    pregunta: r.pregunta,
    semilla: r.semilla,
    paises: String(r.paises || "").split(",").filter(Boolean),
    mejor_pos: r.mejor_pos,
    veces: r.veces,
    primera: r.primera,
    ultima: r.ultima,
    emergente: !!(corte && Date.now() > Date.parse(corte) && r.primera > corte),
    estado: r.estado,
    idea_id: r.idea_id,
    ids: String(r.ids || "").split(",").map(Number).filter(Boolean),
  }));
  const ult = await env.HUB_KV.get("preguntas:ultimo");
  const total = await env.HUB_DB.prepare("SELECT COUNT(DISTINCT pregunta) AS n FROM preguntas").first();
  return {
    total_preguntas: total?.n || 0,
    rastreo_desde: inicio,
    ultima_pasada: ult ? JSON.parse(ult) : null,
    emergentes: a.solo_emergentes ? undefined : filas.filter((f) => f.emergente).length,
    preguntas: a.solo_emergentes ? filas.filter((f) => f.emergente) : filas,
    paises: PAISES,
  };
}

export async function marcarPreguntas(env, a = {}) {
  await asegurarTabla(env);
  const ids = (a.ids || []).map(Number).filter(Boolean);
  let filtro = "id IN (" + ids.map(() => "?").join(",") + ")";
  let b = ids;
  if (!ids.length && a.pregunta) { filtro = "pregunta = ?"; b = [norm(a.pregunta)]; }
  if (!b.length) throw new Error("Pasa ids o pregunta.");
  const r = await env.HUB_DB.prepare(`UPDATE preguntas SET estado = ?, idea_id = COALESCE(?, idea_id) WHERE ${filtro}`).bind(a.estado, a.idea_id ?? null, ...b).run();
  return { actualizadas: r.meta?.changes || 0 };
}

export async function limpiarPreguntas(env) {
  await env.HUB_DB.prepare("DELETE FROM preguntas WHERE estado = 'nueva' AND ultima < ?").bind(new Date(Date.now() - 30 * 86400e3).toISOString()).run();
}

export const preguntasTools = [
  {
    name: "contenido_preguntas",
    description:
      "Lo que la gente pregunta en buscadores sobre temas de salud (autocompletado de Google o Bing) en Perú, México, Argentina, Colombia, Chile y EE. UU. en español. Una fila por pregunta con los países donde aparece, mejor posición (1 = lo más buscado) y si es emergente (apareció recién). Ordena por cuántos países la comparten. Úsalo para elegir ganchos y temas que la gente ya está buscando.",
    inputSchema: {
      type: "object",
      properties: {
        pais: { type: "string", enum: Object.keys(PAISES) },
        semilla: { type: "string", description: "tema rastreado (ej. dengue, ozempic)" },
        buscar: { type: "string" },
        estado: { type: "string", enum: ["nueva", "convertida", "descartada", "todas"], description: "nueva por defecto" },
        solo_emergentes: { type: "boolean" },
        orden: { type: "string", enum: ["populares", "recientes"] },
        desde: { type: "string", description: "ISO 8601: vistas por primera vez desde esta fecha" },
        limite: { type: "number", description: "60 por defecto, tope 300" },
      },
    },
    run: (env, a) => listarPreguntas(env, a),
  },
  {
    name: "contenido_marcar_preguntas",
    description: "Marca preguntas como convertida (pasó a idea; pasa idea_id), descartada o nueva. Pasa ids (de contenido_preguntas) o el texto exacto de la pregunta.",
    inputSchema: {
      type: "object",
      properties: {
        ids: { type: "array", items: { type: "number" } },
        pregunta: { type: "string" },
        estado: { type: "string", enum: ["convertida", "descartada", "nueva"] },
        idea_id: { type: "number" },
      },
      required: ["estado"],
    },
    run: (env, a) => marcarPreguntas(env, a),
  },
  {
    name: "contenido_revisar_preguntas",
    description: "Consulta el autocompletado ahora mismo. Con semilla: ese tema en todos los países (o en uno con pais). Sin semilla: sigue la rotación. Hasta 40 consultas.",
    inputSchema: {
      type: "object",
      properties: { semilla: { type: "string" }, pais: { type: "string", enum: Object.keys(PAISES) }, cuantas: { type: "number" } },
    },
    run: (env, a) => radarPreguntas(env, a),
  },
];
