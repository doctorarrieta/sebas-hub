// Monitor de fuentes: el hub revisa fuentes oficiales, regionales y científicas cada ~2 horas
// y guarda lo nuevo como "detección" (sin verificar). El Creador lo verifica en la fuente primaria
// y recién ahí lo convierte en idea. Los periódicos solo sirven para detectar, nunca como fuente final.
//
// Tipos:  rss    -> feed RSS/Atom directo
//         gnews  -> búsqueda de Google Noticias (para sitios oficiales sin RSS, p. ej. gob.pe)
//         pubmed -> búsqueda de PubMed (E-utilities), artículos indexados en los últimos días
//         html   -> página de noticias; se extraen los enlaces que cumplen un patrón

const now = () => new Date().toISOString();
const clip = (s, n) => (s == null ? null : String(s).slice(0, n));
// Búsquedas de noticias: primero Bing Noticias (RSS), y si falla, Google Noticias.
// (Google suele bloquear a los servidores de Cloudflare con un 503.)
const gn = (q, region = "PE") => ({ q, region, lang: "es" });
const gnEn = (q) => ({ q, region: "US", lang: "en" });
const DIAS_Q = (q) => { const m = q.match(/when:(\d+)d/); return m ? Number(m[1]) : 2; };
const limpiaQ = (q) => q.replace(/\s*when:\d+d/g, "").trim();
function urlsNoticias(b) {
  const q = limpiaQ(b.q);
  const mkt = b.lang === "en" ? "en-US" : `es-${b.region === "US" ? "US" : b.region}`;
  const bing = `https://www.bing.com/news/search?q=${encodeURIComponent(q)}&format=RSS&setlang=${b.lang}&mkt=${mkt}&qft=${encodeURIComponent('sortbydate="1"')}`;
  const google = b.lang === "en"
    ? `https://news.google.com/rss/search?q=${encodeURIComponent(b.q)}&hl=en-US&gl=US&ceid=US:en`
    : `https://news.google.com/rss/search?q=${encodeURIComponent(b.q)}&hl=es-419&gl=${b.region}&ceid=${b.region}:es-419`;
  return [bing, google];
}

export const FUENTES_RADAR = [
  // ---------- Perú: oficiales ----------
  { clave: "pe_minsa_web", nivel: "peru_oficial", nombre: "Minsa (gob.pe, notas de prensa)", tipo: "html", url: "https://www.gob.pe/institucion/minsa/noticias", patron: /href="(\/institucion\/minsa\/noticias\/\d+[^"]*)"[^>]*>([^<]{15,300})</g, base: "https://www.gob.pe" },
  { clave: "pe_ins_web", nivel: "peru_oficial", nombre: "Instituto Nacional de Salud (gob.pe)", tipo: "html", url: "https://www.gob.pe/institucion/ins/noticias", patron: /href="(\/institucion\/ins\/noticias\/\d+[^"]*)"[^>]*>([^<]{15,300})</g, base: "https://www.gob.pe" },
  { clave: "pe_minsa_normas", nivel: "peru_oficial", nombre: "Minsa, normas legales (gob.pe)", tipo: "html", url: "https://www.gob.pe/institucion/minsa/normas-legales", patron: /href="(\/institucion\/minsa\/normas-legales\/\d+[^"]*)"[^>]*>([^<]{10,300})</g, base: "https://www.gob.pe" },
  { clave: "pe_senamhi_web", nivel: "peru_oficial", nombre: "Senamhi (gob.pe, noticias)", tipo: "html", url: "https://www.gob.pe/institucion/senamhi/noticias", patron: /href="(\/institucion\/senamhi\/noticias\/\d+[^"]*)"[^>]*>([^<]{15,300})</g, base: "https://www.gob.pe" },
  { clave: "pe_minsa_cdc", nivel: "peru_oficial", nombre: "Minsa y CDC Perú (alertas)", tipo: "gnews", busca: gn('("Minsa" OR "CDC Perú" OR "CDC-Minsa" OR "Ministerio de Salud") (alerta OR emergencia OR brote OR casos) when:1d') },
  { clave: "pe_digemid_digesa", nivel: "peru_oficial", nombre: "Digemid y Digesa (medicamentos, alimentos, agua)", tipo: "gnews", busca: gn('("Digemid" OR "Digesa") when:2d') },
  { clave: "pe_senamhi", nivel: "peru_oficial", nombre: "Senamhi (calor, frío, lluvias)", tipo: "gnews", busca: gn('"Senamhi" (aviso OR alerta OR calor OR lluvias) when:1d') },
  { clave: "pe_ins_essalud", nivel: "peru_oficial", nombre: "INS y EsSalud", tipo: "gnews", busca: gn('("Instituto Nacional de Salud" OR "EsSalud") when:1d') },
  { clave: "pe_normas", nivel: "peru_oficial", nombre: "Normas de salud (El Peruano)", tipo: "gnews", busca: gn('("emergencia sanitaria" OR "decreto supremo" OR "resolución ministerial") salud Perú when:2d') },
  { clave: "pe_epidemias", nivel: "peru_oficial", nombre: "Epidemias en el Perú", tipo: "gnews", busca: gn('(dengue OR sarampión OR influenza OR leptospirosis OR "tos ferina" OR "infecciones respiratorias" OR neumonía) Perú when:1d') },
  { clave: "pe_andina_salud", nivel: "peru_oficial", nombre: "Andina (agencia del Estado), salud", tipo: "gnews", busca: gn('site:andina.pe salud when:1d') },
  // ---------- Región ----------
  { clave: "ops", nivel: "region", nombre: "OPS/OMS (alertas para las Américas)", tipo: "gnews", busca: gn('("OPS" OR "Organización Panamericana de la Salud") (alerta OR brote OR epidemiológica) when:2d') },
  { clave: "latam_reguladores", nivel: "region", nombre: "Reguladores de medicamentos de Latinoamérica", tipo: "gnews", busca: gn('("Cofepris" OR "ANMAT" OR "Invima" OR "ARCSA" OR "ISP Chile" OR "Agemed") (alerta OR retiro OR falsificado OR prohíbe) when:3d') },
  { clave: "latam_epidemias", nivel: "region", nombre: "Brotes en Latinoamérica", tipo: "gnews", busca: gn('("alerta epidemiológica" OR brote) (Ecuador OR Colombia OR Bolivia OR Chile OR México OR Argentina OR Brasil) when:1d') },
  { clave: "mx_salud", nivel: "region", nombre: "México: Secretaría de Salud", tipo: "gnews", busca: gn('("Secretaría de Salud" OR "Cofepris") alerta when:2d', "MX") },
  { clave: "ar_salud", nivel: "region", nombre: "Argentina: Ministerio de Salud y ANMAT", tipo: "gnews", busca: gn('("Ministerio de Salud de la Nación" OR "ANMAT") when:2d', "AR") },
  { clave: "co_salud", nivel: "region", nombre: "Colombia: MinSalud e Invima", tipo: "gnews", busca: gn('("Ministerio de Salud" OR "Invima" OR "INS Colombia") alerta when:2d', "CO") },
  // ---------- Mundo: autoridades ----------
  { clave: "oms_noticias", nivel: "mundo", nombre: "OMS, noticias", tipo: "rss", url: "https://www.who.int/rss-feeds/news-english.xml" },
  { clave: "oms_brotes", nivel: "mundo", nombre: "OMS, brotes (Disease Outbreak News)", tipo: "gnews", busca: gnEn('"Disease Outbreak News" OR "WHO warns" OR "WHO declares" when:2d') },
  { clave: "fda_prensa", nivel: "mundo", nombre: "FDA, comunicados", tipo: "gnews", busca: gnEn('FDA warns OR FDA approves OR FDA recall when:2d') },
  { clave: "fda_medwatch", nivel: "mundo", nombre: "FDA MedWatch (seguridad de medicamentos)", tipo: "rss", url: "https://www.fda.gov/about-fda/contact-fda/stay-informed/rss-feeds/medwatch/rss.xml" },
  { clave: "cdc_eeuu", nivel: "mundo", nombre: "CDC de EE. UU. (alertas y MMWR)", tipo: "gnews", busca: gnEn('(CDC "health advisory" OR MMWR OR "CDC warns") when:2d') },
  { clave: "ema", nivel: "mundo", nombre: "Agencia Europea de Medicamentos", tipo: "rss", url: "https://www.ema.europa.eu/en/news.xml" },
  { clave: "aemps", nivel: "mundo", nombre: "AEMPS (España)", tipo: "gnews", busca: gn('"AEMPS" (alerta OR retira OR advierte) when:3d', "ES") },
  { clave: "nih", nivel: "mundo", nombre: "NIH, comunicados", tipo: "rss", url: "https://www.nih.gov/news-releases/feed.xml" },
  // ---------- Ciencia ----------
  { clave: "pubmed_top", nivel: "ciencia", nombre: "PubMed: grandes revistas en tus temas", tipo: "pubmed",
    term: '("N Engl J Med"[ta] OR "Lancet"[ta] OR "JAMA"[ta] OR "BMJ"[ta] OR "Nat Med"[ta] OR "JAMA Intern Med"[ta] OR "Lancet Diabetes Endocrinol"[ta] OR "Diabetes Care"[ta] OR "Circulation"[ta] OR "Eur Heart J"[ta] OR "Ann Intern Med"[ta]) AND (obesity OR diabetes OR "GLP-1" OR semaglutide OR tirzepatide OR testosterone OR menopause OR sleep OR diet OR nutrition OR exercise OR "ultra-processed" OR longevity OR aging OR microbiome OR dementia OR hypertension OR statin)', dias: 2 },
  { clave: "pubmed_ensayos", nivel: "ciencia", nombre: "PubMed: ensayos y metaanálisis clave", tipo: "pubmed",
    term: '(semaglutide OR tirzepatide OR retatrutide OR orforglipron OR "weight loss" OR "intermittent fasting" OR "resistance training" OR creatine OR "vitamin D" OR magnesium OR melatonin OR ashwagandha OR probiotic) AND (randomized controlled trial[pt] OR meta-analysis[pt])', dias: 3 },
  { clave: "eurekalert", nivel: "ciencia", nombre: "EurekAlert (comunicados de universidades)", tipo: "gnews", busca: gnEn('EurekAlert news release study health when:2d') },
  { clave: "sciencedaily", nivel: "ciencia", nombre: "ScienceDaily, salud", tipo: "rss", url: "https://www.sciencedaily.com/rss/health_medicine.xml" },
  { clave: "smc", nivel: "ciencia", nombre: "Science Media Centre (reacciones de expertos)", tipo: "rss", url: "https://www.sciencemediacentre.org/feed/" },
  { clave: "nejm", nivel: "ciencia", nombre: "NEJM", tipo: "rss", url: "https://www.nejm.org/action/showFeed?jc=nejm&type=etoc&feed=rss" },
  { clave: "lancet", nivel: "ciencia", nombre: "The Lancet", tipo: "gnews", busca: gnEn('site:thelancet.com when:3d') },
  { clave: "jama", nivel: "ciencia", nombre: "JAMA", tipo: "rss", url: "https://jamanetwork.com/rss/site_3/67.xml" },
  { clave: "bmj", nivel: "ciencia", nombre: "BMJ", tipo: "gnews", busca: gnEn('site:bmj.com when:3d') },
  { clave: "nature_med", nivel: "ciencia", nombre: "Nature Medicine", tipo: "rss", url: "https://www.nature.com/nm.rss" },
  { clave: "harvard", nivel: "ciencia", nombre: "Harvard Gazette, salud", tipo: "rss", url: "https://news.harvard.edu/gazette/section/health/feed/" },
  { clave: "harvard_health", nivel: "ciencia", nombre: "Harvard Health Publishing (Escuela de Medicina de Harvard)", tipo: "rss", url: "https://www.health.harvard.edu/authors/harvard-health-publishing-staff/feed/rss" },
  { clave: "medicalxpress", nivel: "ciencia", nombre: "Medical Xpress (comunicados de universidades)", tipo: "rss", url: "https://medicalxpress.com/rss-feed/" },
  { clave: "newswise", nivel: "ciencia", nombre: "Newswise MedNews (comunicados de universidades)", tipo: "rss", url: "https://feeds.feedburner.com/NewswiseMednews" },
  { clave: "aha", nivel: "ciencia", nombre: "American Heart Association, estudios", tipo: "gnews", busca: gnEn('"American Heart Association" study when:3d') },
  { clave: "mnt", nivel: "ciencia", nombre: "Medical News Today (solo detección)", tipo: "gnews", busca: gnEn('site:medicalnewstoday.com when:1d') },
  { clave: "stat", nivel: "ciencia", nombre: "STAT News", tipo: "rss", url: "https://www.statnews.com/feed/" },
  { clave: "cidrap", nivel: "ciencia", nombre: "CIDRAP (enfermedades infecciosas)", tipo: "gnews", busca: gnEn('site:cidrap.umn.edu when:2d') },
];

const NIVELES = ["peru_oficial", "region", "mundo", "ciencia"];
const MAX_ITEMS = 15; // por fuente y por pasada
const VENTANA = 4 * 86400e3; // solo lo publicado en los últimos 4 días
const CADA = 2 * 3600e3; // cada fuente se revisa cada ~2 horas
const POR_PASADA = 6; // fuentes por ejecución del cron (cada 5 min): reparte la carga

// ---------- Lectura de feeds ----------
const entidades = (s) =>
  String(s || "")
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
const etiqueta = (bloque, t) => {
  const m = bloque.match(new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`, "i"));
  return m ? m[1] : "";
};
function leerFeed(xml) {
  const items = [];
  const bloques = xml.match(/<item[\s>][\s\S]*?<\/item>/gi) || xml.match(/<entry[\s>][\s\S]*?<\/entry>/gi) || [];
  for (const b of bloques) {
    let enlace = entidades(etiqueta(b, "link"));
    if (!enlace) {
      const m = b.match(/<link[^>]*href="([^"]+)"/i);
      enlace = m ? m[1] : "";
    }
    const titulo = entidades(etiqueta(b, "title"));
    const fecha = etiqueta(b, "pubDate") || etiqueta(b, "updated") || etiqueta(b, "published") || etiqueta(b, "dc:date");
    const resumen = entidades(etiqueta(b, "description") || etiqueta(b, "summary") || etiqueta(b, "content"));
    const origen = entidades(etiqueta(b, "source"));
    if (enlace && titulo) items.push({ titulo, enlace, publicado: fecha ? entidades(fecha) : null, resumen, origen });
  }
  return items;
}
const fechaSegura = (s) => {
  if (!s) return null;
  const d = new Date(s);
  return isNaN(d) ? null : d.toISOString();
};

async function traer(url) {
  const r = await fetch(url, {
    headers: {
      "user-agent": "Mozilla/5.0 (compatible; SebasHubRadar/1.0; +https://sebas-contenido.sebastianarrietam.workers.dev)",
      accept: "application/rss+xml, application/atom+xml, application/xml, text/xml, text/html;q=0.9, */*;q=0.8",
      "accept-language": "es-PE,es;q=0.9,en;q=0.8",
    },
    cf: { cacheTtl: 600 },
    redirect: "follow",
  });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.text();
}

async function leerFuente(f) {
  if (f.tipo === "pubmed") {
    const base = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils";
    const q = new URLSearchParams({ db: "pubmed", term: f.term, reldate: String(f.dias || 2), datetype: "edat", retmax: String(MAX_ITEMS), retmode: "json", sort: "pub_date", tool: "sebas-hub", email: "noreply@sebas-hub.dev" });
    const ids = JSON.parse(await traer(`${base}/esearch.fcgi?${q}`)).esearchresult?.idlist || [];
    if (!ids.length) return [];
    await new Promise((r) => setTimeout(r, 700)); // PubMed sin clave: máx. 3 pedidos por segundo (si no, 429)
    const s = JSON.parse(await traer(`${base}/esummary.fcgi?db=pubmed&retmode=json&id=${ids.join(",")}&tool=sebas-hub&email=noreply@sebas-hub.dev`)).result || {};
    return ids.map((id) => s[id]).filter(Boolean).map((a) => ({
      titulo: a.title,
      enlace: `https://pubmed.ncbi.nlm.nih.gov/${a.uid}/`,
      publicado: fechaSegura(a.sortpubdate || a.epubdate || a.pubdate),
      resumen: [a.source, a.pubdate, (a.authors || []).slice(0, 3).map((x) => x.name).join(", ")].filter(Boolean).join(" · "),
    }));
  }
  if (f.tipo === "gnews") {
    const [bing, google] = urlsNoticias(f.busca);
    const ventana = DIAS_Q(f.busca.q) * 86400e3 + 12 * 3600e3;
    let items, err;
    for (const u of [bing, google]) {
      try { items = leerFeed(await traer(u)).map((i) => ({ ...i, publicado: fechaSegura(i.publicado) })); break; }
      catch (e) { err = e; }
    }
    if (!items) throw err;
    // Bing envuelve el enlace real en apiclick.aspx?...&url=<real>: se guarda el real.
    return items
      .map((i) => { try { const u = new URL(i.enlace); const real = u.searchParams.get("url"); return real ? { ...i, enlace: real } : i; } catch { return i; } })
      .filter((i) => !i.publicado || Date.now() - Date.parse(i.publicado) <= ventana);
  }
  const texto = await traer(f.url);
  if (f.tipo === "html") {
    const vistos = new Set(), items = [];
    for (const m of texto.matchAll(f.patron)) {
      const enlace = new URL(m[1], f.base).toString();
      if (vistos.has(enlace)) continue;
      vistos.add(enlace);
      items.push({ titulo: entidades(m[2]), enlace, publicado: null, resumen: "" });
      if (items.length >= MAX_ITEMS) break;
    }
    if (!items.length) throw new Error("La página cargó pero no encontré noticias (¿cambió su diseño?)");
    return items;
  }
  return leerFeed(texto).map((i) => ({ ...i, publicado: fechaSegura(i.publicado) }));
}

// ---------- Guardar lo nuevo ----------
// Las búsquedas de noticias traen ruido (política, sismos, fútbol): solo pasa lo que habla de salud.
const SALUD = /salud|sanitari|m[eé]dic|hospital|cl[ií]nic|enferm|paciente|dengue|sarampi|influenza|gripe|virus|viral|brote|epidemi|vacun|casos|contagi|infecci|neumon|respirat|minsa|essalud|digemid|digesa|senamhi|calor|fr[ií]o|heladas|friaje|ola de|alimento|agua|retiro|alerta sanitaria|f[aá]rmaco|medicament|c[aá]ncer|diabet|obesi|coraz[oó]n|cardi|presi[oó]n|colesterol|sue[ñn]o|nutri|dieta|ultraprocesad|suplement|microbiot|mpox|covid|sarna|leptospir|rabia|tuberculos|vih|health|disease|drug|vaccin|outbreak|patient|cancer|heart|diabetes|obesity|trial|study|FDA|WHO|CDC|recall|infection|virus|medic/i;

async function revisarFuente(env, f) {
  const t = now();
  try {
    let items = (await leerFuente(f)).slice(0, MAX_ITEMS);
    if (f.tipo === "gnews") items = items.filter((i) => SALUD.test(`${i.titulo} ${i.resumen || ""}`));
    let nuevos = 0;
    for (const i of items) {
      if (i.publicado && Date.now() - Date.parse(i.publicado) > VENTANA) continue;
      const titulo = clip(i.titulo, 400);
      // Google Noticias repite la misma nota con enlaces distintos: se descarta si el título ya está (últimos 7 días).
      const ya = await env.HUB_DB.prepare("SELECT id FROM detecciones WHERE titulo = ? AND detectada > ?").bind(titulo, new Date(Date.now() - 7 * 86400e3).toISOString()).first();
      if (ya) continue;
      const r = await env.HUB_DB.prepare(
        "INSERT OR IGNORE INTO detecciones (fuente, nivel, titulo, enlace, resumen, publicado, detectada) VALUES (?, ?, ?, ?, ?, ?, ?)"
      ).bind(f.clave, f.nivel, titulo, clip(i.enlace, 1000), clip([i.origen, i.resumen].filter(Boolean).join(" — "), 1200), i.publicado, t).run();
      nuevos += r.meta?.changes || 0;
    }
    await env.HUB_DB.prepare("INSERT OR REPLACE INTO fuentes_estado (clave, ultima, ok, error, items, nuevos) VALUES (?, ?, 1, NULL, ?, ?)").bind(f.clave, t, items.length, nuevos).run();
    return { clave: f.clave, ok: true, items: items.length, nuevos };
  } catch (e) {
    await env.HUB_DB.prepare("INSERT OR REPLACE INTO fuentes_estado (clave, ultima, ok, error, items, nuevos) VALUES (?, ?, 0, ?, 0, 0)").bind(f.clave, t, clip(e.message, 300)).run();
    return { clave: f.clave, ok: false, error: e.message };
  }
}

// Cron: revisa las fuentes que toca (las más atrasadas primero), unas pocas por vez.
export async function radarFuentes(env, a = {}) {
  const { results } = await env.HUB_DB.prepare("SELECT clave, ultima, ok FROM fuentes_estado").all();
  const ultima = Object.fromEntries(results.map((r) => [r.clave, r.ultima]));
  const fallo = Object.fromEntries(results.map((r) => [r.clave, !r.ok]));
  let lista = FUENTES_RADAR;
  if (a.clave) {
    lista = FUENTES_RADAR.filter((f) => f.clave === a.clave);
    if (!lista.length) throw new Error(`No existe la fuente "${a.clave}". Usa contenido_fuentes_estado para ver las claves.`);
  } else {
    lista = FUENTES_RADAR
      // Las que fallaron se reintentan a los 20 minutos; las que funcionan, cada ~2 horas.
      .filter((f) => a.forzar || !ultima[f.clave] || Date.now() - Date.parse(ultima[f.clave]) > (fallo[f.clave] ? 20 * 60e3 : CADA))
      .sort((x, y) => (ultima[x.clave] || "").localeCompare(ultima[y.clave] || ""))
      .slice(0, Math.min(Number(a.cuantas) || POR_PASADA, 10));
  }
  const out = [];
  for (const f of lista) out.push(await revisarFuente(env, f));
  return { revisadas: out.length, resultados: out };
}

export async function estadoFuentes(env) {
  const { results } = await env.HUB_DB.prepare("SELECT * FROM fuentes_estado").all();
  const est = Object.fromEntries(results.map((r) => [r.clave, r]));
  const { results: cuenta } = await env.HUB_DB.prepare(
    "SELECT fuente, COUNT(*) AS n, SUM(CASE WHEN estado = 'pendiente' THEN 1 ELSE 0 END) AS pendientes FROM detecciones GROUP BY fuente"
  ).all();
  const c = Object.fromEntries(cuenta.map((r) => [r.fuente, r]));
  const fuentes = FUENTES_RADAR.map((f) => ({
    clave: f.clave, nivel: f.nivel, nombre: f.nombre, tipo: f.tipo,
    ultima_revision: est[f.clave]?.ultima || null,
    ok: est[f.clave] ? !!est[f.clave].ok : null,
    error: est[f.clave]?.error || null,
    items_ultima: est[f.clave]?.items ?? null,
    detecciones_total: c[f.clave]?.n || 0,
    pendientes: c[f.clave]?.pendientes || 0,
  }));
  const fallan = fuentes.filter((f) => f.ok === false).length;
  const sin_revisar = fuentes.filter((f) => f.ok == null).length;
  return { total: fuentes.length, funcionando: fuentes.filter((f) => f.ok).length, fallan, sin_revisar, fuentes };
}

export async function listarDetecciones(env, a = {}) {
  const w = [], b = [];
  const estado = a.estado || "pendiente";
  if (estado !== "todas") w.push("estado = ?"), b.push(estado);
  if (a.nivel) {
    if (!NIVELES.includes(a.nivel)) throw new Error(`nivel inválido. Usa: ${NIVELES.join(", ")}`);
    w.push("nivel = ?"), b.push(a.nivel);
  }
  if (a.fuente) w.push("fuente = ?"), b.push(a.fuente);
  if (a.desde) w.push("detectada >= ?"), b.push(new Date(a.desde).toISOString());
  if (a.buscar) w.push("(titulo LIKE ? OR resumen LIKE ?)"), b.push(`%${a.buscar}%`, `%${a.buscar}%`);
  const lim = Math.min(Math.max(Number(a.limite) || 60, 1), 300);
  const { results } = await env.HUB_DB.prepare(
    `SELECT * FROM detecciones ${w.length ? "WHERE " + w.join(" AND ") : ""}
     ORDER BY CASE nivel WHEN 'peru_oficial' THEN 0 WHEN 'region' THEN 1 WHEN 'mundo' THEN 2 ELSE 3 END, id DESC LIMIT ?`
  ).bind(...b, lim).all();
  const nombre = Object.fromEntries(FUENTES_RADAR.map((f) => [f.clave, f.nombre]));
  return results.map((r) => ({ ...r, fuente_nombre: nombre[r.fuente] || r.fuente }));
}

export async function marcarDetecciones(env, a = {}) {
  const ids = (Array.isArray(a.ids) ? a.ids : [a.id]).map(Number).filter((n) => Number.isInteger(n) && n > 0);
  if (!ids.length) throw new Error("Falta ids (lista de números de detección).");
  if (!["convertida", "descartada", "pendiente"].includes(a.estado)) throw new Error('estado debe ser "convertida", "descartada" o "pendiente".');
  if (ids.length > 300) throw new Error("Máximo 300 por vez.");
  const marcas = ids.map(() => "?").join(",");
  const r = await env.HUB_DB.prepare(
    `UPDATE detecciones SET estado = ?, idea_id = COALESCE(?, idea_id), nota = COALESCE(?, nota) WHERE id IN (${marcas})`
  ).bind(a.estado, a.idea_id != null ? Number(a.idea_id) : null, clip(a.nota, 500), ...ids).run();
  return { actualizadas: r.meta?.changes || 0 };
}

// Limpieza: las detecciones descartadas o convertidas de más de 30 días se borran (la idea queda).
export async function limpiarDetecciones(env) {
  await env.HUB_DB.prepare("DELETE FROM detecciones WHERE estado != 'pendiente' AND detectada < ?").bind(new Date(Date.now() - 30 * 86400e3).toISOString()).run();
  await env.HUB_DB.prepare("UPDATE detecciones SET estado = 'descartada', nota = 'vencida sin revisar' WHERE estado = 'pendiente' AND detectada < ?").bind(new Date(Date.now() - 7 * 86400e3).toISOString()).run();
}

export const fuentesTools = [
  {
    name: "contenido_listar_detecciones",
    description: "Lo que el monitor de fuentes detectó (oficiales del Perú, región, mundo y ciencia), aún SIN verificar. Primero lo oficial del Perú. Verifica cada una en su fuente primaria antes de crear la idea y luego márcala con contenido_marcar_detecciones.",
    inputSchema: {
      type: "object",
      properties: {
        estado: { type: "string", enum: ["pendiente", "convertida", "descartada", "todas"], description: "pendiente por defecto" },
        nivel: { type: "string", enum: NIVELES },
        fuente: { type: "string", description: "clave de la fuente (ver contenido_fuentes_estado)" },
        desde: { type: "string", description: "ISO 8601: detectadas desde esta fecha" },
        buscar: { type: "string" },
        limite: { type: "number", description: "60 por defecto, tope 300" },
      },
    },
    run: (env, a) => listarDetecciones(env, a),
  },
  {
    name: "contenido_marcar_detecciones",
    description: "Marca detecciones como convertida (pasó a idea; pasa idea_id) o descartada (no sirve o no se pudo verificar; pasa nota).",
    inputSchema: {
      type: "object",
      properties: {
        ids: { type: "array", items: { type: "number" } },
        estado: { type: "string", enum: ["convertida", "descartada", "pendiente"] },
        idea_id: { type: "number" },
        nota: { type: "string" },
      },
      required: ["ids", "estado"],
    },
    run: (env, a) => marcarDetecciones(env, a),
  },
  {
    name: "contenido_fuentes_estado",
    description: "Estado del monitor de fuentes: cuáles funcionan, cuáles fallan (con el error), cuándo se revisó cada una y cuántas detecciones pendientes dejó.",
    inputSchema: { type: "object", properties: {} },
    run: (env) => estadoFuentes(env),
  },
  {
    name: "contenido_revisar_fuentes",
    description: "Revisa fuentes ahora mismo (sin esperar al cron). Sin clave: las más atrasadas, hasta 10. forzar=true ignora la espera de 2 horas.",
    inputSchema: {
      type: "object",
      properties: { clave: { type: "string" }, cuantas: { type: "number", description: "hasta 10" }, forzar: { type: "boolean" } },
    },
    run: (env, a) => radarFuentes(env, a),
  },
];
