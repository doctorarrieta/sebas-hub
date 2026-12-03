// Escucha abierta: lo que la gente busca y pregunta SIN que nosotros elijamos las palabras.
//  1) Tendencias de Google ("Tendencias ahora") por país: lo que más sube en búsquedas, de cualquier tema.
//     Se guarda TODO; la marca "salud" es solo una ayuda para el Centro. El radar (Claude) revisa la lista completa.
//  2) Comentarios de tus propias publicaciones: Instagram por la API oficial (Graph API, cuentas ya conectadas);
//     TikTok los trae el radar con vidIQ y los guarda con contenido_guardar_comentarios.

import { PAISES } from "./preguntas.js";

const V = "v25.0";
const G = `https://graph.facebook.com/${V}`;
const now = () => new Date().toISOString();
const clip = (s, n) => (s == null ? null : String(s).slice(0, n));
const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36";

// Solo para la marca visual del Centro; nunca para descartar.
const SALUD = /salud|m[eé]dic|hospital|cl[ií]nic|enferm|s[ií]ntoma|dengue|sarampi|influenza|gripe|virus|brote|epidemi|vacun|contagi|infecci|neumon|bacteria|minsa|essalud|digemid|ozempic|wegovy|mounjaro|semaglut|tirzepat|f[aá]rmaco|medicament|pastilla|c[aá]ncer|tumor|diabet|obesi|peso|dieta|ayuno|coraz[oó]n|infarto|derrame|acv|presi[oó]n|colesterol|sue[ñn]o|insomnio|ansiedad|depresi|estr[eé]s|nutri|vitamina|suplement|prote[ií]na|creatina|magnesio|alimento|intoxica|alerg|asma|covid|mpox|hepatitis|h[ií]gado|ri[ñn][oó]n|colon|gastri|est[oó]mago|embaraz|menopaus|testosteron|hormona|calor|golpe de calor|fiebre|dolor|muerte s[uú]bita|falleci[oó]|health|disease|cancer|vaccine|outbreak|drug|fda|cdc|who\b|oms|ops/i;

let tablas = false;
async function asegurarTablas(env) {
  if (tablas) return;
  await env.HUB_DB.batch([
    env.HUB_DB.prepare(`CREATE TABLE IF NOT EXISTS tendencias (id INTEGER PRIMARY KEY AUTOINCREMENT, termino TEXT NOT NULL, pais TEXT NOT NULL, trafico TEXT, noticias TEXT, enlace TEXT, salud INTEGER NOT NULL DEFAULT 0, veces INTEGER NOT NULL DEFAULT 1, primera TEXT NOT NULL, ultima TEXT NOT NULL, estado TEXT NOT NULL DEFAULT 'nueva', idea_id INTEGER, UNIQUE (termino, pais))`),
    env.HUB_DB.prepare("CREATE INDEX IF NOT EXISTS tendencias_ultima ON tendencias (ultima)"),
    env.HUB_DB.prepare(`CREATE TABLE IF NOT EXISTS comentarios (id INTEGER PRIMARY KEY AUTOINCREMENT, red TEXT NOT NULL, cuenta TEXT, externo_id TEXT NOT NULL, publicacion TEXT, publicacion_tema TEXT, texto TEXT NOT NULL, likes INTEGER, fecha TEXT, es_pregunta INTEGER NOT NULL DEFAULT 0, guardado TEXT NOT NULL, estado TEXT NOT NULL DEFAULT 'nueva', idea_id INTEGER, UNIQUE (red, externo_id))`),
    env.HUB_DB.prepare("CREATE INDEX IF NOT EXISTS comentarios_fecha ON comentarios (fecha)"),
  ]);
  tablas = true;
}

// ---------- 1) Tendencias de Google por país ----------
const tag = (xml, t) => [...xml.matchAll(new RegExp(`<${t}>([\\s\\S]*?)</${t}>`, "g"))].map((m) => m[1].replace(/<!\[CDATA\[|\]\]>/g, "").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'").trim());

async function leerTendencias(pais) {
  const geo = PAISES[pais].gl.toUpperCase();
  const urls = [`https://trends.google.com/trending/rss?geo=${geo}`, `https://trends.google.com/trends/trendingsearches/daily/rss?geo=${geo}`];
  let err;
  for (const u of urls) {
    try {
      const r = await fetch(u, { headers: { "user-agent": UA, accept: "application/rss+xml, application/xml, text/xml, */*", "accept-language": "es-419,es;q=0.9" } });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const xml = await r.text();
      const items = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map((m) => m[1]);
      if (!items.length) throw new Error("sin items");
      return items.map((it) => ({
        termino: tag(it, "title")[0] || "",
        trafico: tag(it, "ht:approx_traffic")[0] || null,
        noticias: tag(it, "ht:news_item_title").slice(0, 3),
        enlace: tag(it, "ht:news_item_url")[0] || null,
      })).filter((x) => x.termino);
    } catch (e) {
      err = e;
    }
  }
  throw err || new Error("sin respuesta");
}

export async function radarTendencias(env, a = {}) {
  await asegurarTablas(env);
  const t = now();
  const paises = a.pais ? [a.pais] : Object.keys(PAISES);
  const out = [];
  for (const p of paises) {
    try {
      const items = await leerTendencias(p);
      const st = items.map((i) => {
        const salud = SALUD.test(`${i.termino} ${i.noticias.join(" ")}`) ? 1 : 0;
        return env.HUB_DB.prepare(
          `INSERT INTO tendencias (termino, pais, trafico, noticias, enlace, salud, primera, ultima) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(termino, pais) DO UPDATE SET veces = veces + 1, ultima = excluded.ultima, trafico = excluded.trafico, noticias = excluded.noticias, enlace = COALESCE(excluded.enlace, enlace), salud = MAX(salud, excluded.salud)`
        ).bind(clip(i.termino, 200).toLowerCase(), p, i.trafico, JSON.stringify(i.noticias), clip(i.enlace, 1000), salud, t, t);
      });
      if (st.length) await env.HUB_DB.batch(st);
      out.push({ pais: p, items: items.length, salud: items.filter((i) => SALUD.test(`${i.termino} ${i.noticias.join(" ")}`)).length });
    } catch (e) {
      out.push({ pais: p, error: clip(e.message, 200) });
    }
  }
  await env.HUB_KV.put("tendencias:ultimo", JSON.stringify({ at: t, resultados: out })).catch(() => {});
  return { revisados: out.length, resultados: out };
}

export async function listarTendencias(env, a = {}) {
  await asegurarTablas(env);
  const w = ["ultima > ?"];
  const b = [new Date(Date.now() - (Number(a.dias) || 3) * 86400e3).toISOString()];
  if (a.solo_salud) w.push("salud = 1");
  if (a.pais) { w.push("pais = ?"); b.push(a.pais); }
  const estado = a.estado || "nueva";
  if (estado !== "todas") { w.push("estado = ?"); b.push(estado); }
  const { results } = await env.HUB_DB.prepare(
    `SELECT termino, GROUP_CONCAT(pais) AS paises, MAX(salud) AS salud, MAX(trafico) AS trafico, MAX(noticias) AS noticias, MAX(enlace) AS enlace,
            MIN(primera) AS primera, MAX(ultima) AS ultima, GROUP_CONCAT(id) AS ids
     FROM tendencias WHERE ${w.join(" AND ")} GROUP BY termino
     ORDER BY MAX(salud) DESC, COUNT(*) DESC, MAX(ultima) DESC LIMIT ?`
  ).bind(...b, Math.min(Math.max(Number(a.limite) || 80, 1), 400)).all();
  const ult = await env.HUB_KV.get("tendencias:ultimo");
  return {
    ultima_revision: ult ? JSON.parse(ult) : null,
    nota: "Lista abierta: es TODO lo que más sube en búsquedas de Google en cada país. 'salud' es solo una marca automática por palabras: revisa también las que no la tienen.",
    tendencias: results.map((r) => ({
      termino: r.termino,
      paises: String(r.paises || "").split(","),
      salud: !!r.salud,
      trafico: r.trafico,
      noticias: (() => { try { return JSON.parse(r.noticias || "[]"); } catch { return []; } })(),
      enlace: r.enlace,
      primera: r.primera,
      ultima: r.ultima,
      ids: String(r.ids || "").split(",").map(Number).filter(Boolean),
    })),
  };
}

// ---------- 2) Comentarios de tus publicaciones ----------
const PREGUNTA = /\?|^(qu[eé]|c[oó]mo|cu[aá]nto|cu[aá]l|cu[aá]ndo|d[oó]nde|por qu[eé]|puedo|se puede|es bueno|es malo|sirve|funciona|y si|doctor|doc|dr\.?)\b/i;
const esPregunta = (t) => PREGUNTA.test(String(t || "").trim()) && String(t).replace(/[^\p{L}]/gu, "").length >= 12;

async function leerKV(env, k) {
  const s = await env.HUB_KV.get(k);
  return s ? JSON.parse(s) : null;
}

export async function comentariosInstagram(env, a = {}) {
  await asegurarTablas(env);
  const usuarios = a.cuenta ? [String(a.cuenta).replace(/^@/, "")] : JSON.parse((await env.HUB_KV.get("ig:cuentas")) || "[]");
  const t = now();
  const out = [];
  for (const u of usuarios) {
    const c = await leerKV(env, `ig:cuenta:${u}`);
    if (!c?.ig_id) { out.push({ cuenta: u, error: "no conectada" }); continue; }
    const tok = encodeURIComponent(c.access_token);
    try {
      const rm = await fetch(`${G}/${c.ig_id}/media?fields=id,caption,permalink,timestamp,comments_count&limit=${Math.min(Number(a.publicaciones) || 12, 25)}&access_token=${tok}`);
      const jm = await rm.json().catch(() => ({}));
      if (!rm.ok) throw new Error(jm?.error?.message || `HTTP ${rm.status}`);
      let nuevos = 0, preguntas = 0;
      for (const m of jm.data || []) {
        if (!m.comments_count) continue;
        const rc = await fetch(`${G}/${m.id}/comments?fields=id,text,timestamp,like_count&limit=50&access_token=${tok}`);
        const jc = await rc.json().catch(() => ({}));
        if (!rc.ok) throw new Error(jc?.error?.message || `HTTP ${rc.status}`);
        const st = (jc.data || []).filter((x) => x.text).map((x) => {
          const q = esPregunta(x.text) ? 1 : 0;
          preguntas += q;
          return env.HUB_DB.prepare(
            `INSERT INTO comentarios (red, cuenta, externo_id, publicacion, publicacion_tema, texto, likes, fecha, es_pregunta, guardado) VALUES ('instagram', ?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(red, externo_id) DO UPDATE SET likes = excluded.likes`
          ).bind(u, x.id, m.permalink, clip(String(m.caption || "").split("\n")[0], 160), clip(x.text, 2000), x.like_count ?? null, x.timestamp, q, t);
        });
        if (st.length) {
          const r = await env.HUB_DB.batch(st);
          nuevos += r.reduce((s, x) => s + (x.meta?.changes || 0), 0);
        }
      }
      out.push({ cuenta: u, ok: true, nuevos, preguntas });
    } catch (e) {
      out.push({ cuenta: u, error: clip(e.message, 300) });
    }
  }
  await env.HUB_KV.put("comentarios:ultimo", JSON.stringify({ at: t, resultados: out })).catch(() => {});
  return { resultados: out };
}

export async function guardarComentarios(env, a = {}) {
  await asegurarTablas(env);
  const t = now();
  const items = (a.comentarios || []).slice(0, 200).filter((x) => x && x.texto && (x.externo_id || x.texto));
  const st = items.map((x) =>
    env.HUB_DB.prepare(
      `INSERT INTO comentarios (red, cuenta, externo_id, publicacion, publicacion_tema, texto, likes, fecha, es_pregunta, guardado) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(red, externo_id) DO UPDATE SET likes = excluded.likes`
    ).bind(a.red || "tiktok", clip(a.cuenta, 100), clip(x.externo_id || `${a.publicacion}#${x.texto}`, 300), clip(a.publicacion, 1000), clip(a.publicacion_tema, 160), clip(x.texto, 2000), x.likes ?? null, x.fecha || null, esPregunta(x.texto) ? 1 : 0, t)
  );
  if (st.length) await env.HUB_DB.batch(st);
  return { guardados: st.length };
}

export async function listarComentarios(env, a = {}) {
  await asegurarTablas(env);
  const w = [];
  const b = [];
  if (a.solo_preguntas !== false) w.push("es_pregunta = 1");
  if (a.red) { w.push("red = ?"); b.push(a.red); }
  if (a.cuenta) { w.push("cuenta = ?"); b.push(a.cuenta); }
  const estado = a.estado || "nueva";
  if (estado !== "todas") { w.push("estado = ?"); b.push(estado); }
  w.push("COALESCE(fecha, guardado) > ?");
  b.push(a.desde || new Date(Date.now() - (Number(a.dias) || 14) * 86400e3).toISOString());
  const { results } = await env.HUB_DB.prepare(
    `SELECT id, red, cuenta, publicacion, publicacion_tema, texto, likes, fecha, es_pregunta, estado, idea_id FROM comentarios WHERE ${w.join(" AND ")}
     ORDER BY COALESCE(likes, 0) DESC, fecha DESC LIMIT ?`
  ).bind(...b, Math.min(Math.max(Number(a.limite) || 80, 1), 400)).all();
  const ult = await env.HUB_KV.get("comentarios:ultimo");
  return { ultima_revision: ult ? JSON.parse(ult) : null, comentarios: results };
}

export async function marcarEscucha(env, a = {}) {
  await asegurarTablas(env);
  const tabla = a.tipo === "tendencia" ? "tendencias" : "comentarios";
  const ids = (a.ids || []).map(Number).filter(Boolean);
  if (!ids.length) throw new Error("Pasa ids.");
  const r = await env.HUB_DB.prepare(`UPDATE ${tabla} SET estado = ?, idea_id = COALESCE(?, idea_id) WHERE id IN (${ids.map(() => "?").join(",")})`).bind(a.estado, a.idea_id ?? null, ...ids).run();
  return { actualizados: r.meta?.changes || 0 };
}

export async function limpiarEscucha(env) {
  await asegurarTablas(env);
  const viejo = new Date(Date.now() - 45 * 86400e3).toISOString();
  await env.HUB_DB.prepare("DELETE FROM tendencias WHERE estado = 'nueva' AND ultima < ?").bind(viejo).run();
  await env.HUB_DB.prepare("DELETE FROM comentarios WHERE estado = 'nueva' AND guardado < ?").bind(viejo).run();
}

// Cron: tendencias cada hora; comentarios de Instagram cada 3 horas.
export async function escuchaCron(env) {
  const ahora = Date.now();
  const ut = Date.parse((await env.HUB_KV.get("tendencias:cuando")) || 0) || 0;
  if (ahora - ut > 55 * 60e3) {
    await env.HUB_KV.put("tendencias:cuando", new Date().toISOString());
    await radarTendencias(env).catch((e) => console.error("tendencias", e.message));
  }
  const uc = Date.parse((await env.HUB_KV.get("comentarios:cuando")) || 0) || 0;
  if (ahora - uc > 3 * 3600e3) {
    await env.HUB_KV.put("comentarios:cuando", new Date().toISOString());
    await comentariosInstagram(env).catch((e) => console.error("comentarios", e.message));
  }
}

export const escuchaTools = [
  {
    name: "contenido_tendencias",
    description: "Tendencias de Google ('Tendencias ahora'): lo que MÁS SUBE en búsquedas, de cualquier tema, en Perú, México, Argentina, Colombia, Chile y EE. UU. Lista abierta (nadie eligió las palabras). 'salud' es una marca automática de ayuda: revisa también las que no la tienen, porque un tema de salud puede venir con otro nombre (una persona famosa, un producto, un evento).",
    inputSchema: {
      type: "object",
      properties: {
        pais: { type: "string", enum: Object.keys(PAISES) },
        solo_salud: { type: "boolean", description: "false por defecto" },
        dias: { type: "number", description: "3 por defecto" },
        estado: { type: "string", enum: ["nueva", "convertida", "descartada", "todas"] },
        limite: { type: "number" },
      },
    },
    run: (env, a) => listarTendencias(env, a),
  },
  {
    name: "contenido_comentarios",
    description: "Comentarios de las publicaciones de Sebastián (Instagram por la API oficial, cada 3 h; TikTok los guarda el radar con vidIQ). Por defecto solo los que parecen preguntas, ordenados por me gusta. Es lo que SU audiencia le pregunta directamente.",
    inputSchema: {
      type: "object",
      properties: {
        red: { type: "string", enum: ["instagram", "tiktok"] },
        cuenta: { type: "string" },
        solo_preguntas: { type: "boolean", description: "true por defecto" },
        dias: { type: "number", description: "14 por defecto" },
        desde: { type: "string" },
        estado: { type: "string", enum: ["nueva", "convertida", "descartada", "todas"] },
        limite: { type: "number" },
      },
    },
    run: (env, a) => listarComentarios(env, a),
  },
  {
    name: "contenido_guardar_comentarios",
    description: "Guarda comentarios de una publicación (para TikTok, leídos con vidIQ). Pasa red, cuenta, publicacion (URL), publicacion_tema y comentarios [{texto, likes, fecha, externo_id?}]. El hub marca solo cuáles son preguntas.",
    inputSchema: {
      type: "object",
      properties: {
        red: { type: "string", enum: ["tiktok", "instagram"] },
        cuenta: { type: "string" },
        publicacion: { type: "string" },
        publicacion_tema: { type: "string" },
        comentarios: { type: "array", items: { type: "object" } },
      },
      required: ["comentarios"],
    },
    run: (env, a) => guardarComentarios(env, a),
  },
  {
    name: "contenido_marcar_escucha",
    description: "Marca tendencias o comentarios como convertida (con idea_id), descartada o nueva.",
    inputSchema: {
      type: "object",
      properties: {
        tipo: { type: "string", enum: ["tendencia", "comentario"] },
        ids: { type: "array", items: { type: "number" } },
        estado: { type: "string", enum: ["convertida", "descartada", "nueva"] },
        idea_id: { type: "number" },
      },
      required: ["tipo", "ids", "estado"],
    },
    run: (env, a) => marcarEscucha(env, a),
  },
  {
    name: "contenido_revisar_escucha",
    description: "Revisa ahora mismo las tendencias de Google (todos los países o uno) y/o los comentarios de Instagram.",
    inputSchema: {
      type: "object",
      properties: { que: { type: "string", enum: ["tendencias", "comentarios", "ambos"] }, pais: { type: "string", enum: Object.keys(PAISES) } },
    },
    run: async (env, a) => {
      const que = a.que || "ambos";
      const out = {};
      if (que !== "comentarios") out.tendencias = await radarTendencias(env, a);
      if (que !== "tendencias") out.comentarios = await comentariosInstagram(env, a);
      return out;
    },
  },
];
