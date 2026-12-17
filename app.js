/* Estaciones Ecowitt · Gran Valparaíso — visor estático (GitHub Pages).
   Mismo diseño que el visor de San Felipe. Datos agregados en la rama "datos" (90 días, regenerados a diario); capas estáticas en geo/. */
"use strict";

const CONFIG = {
  TZ: "America/Santiago",
  BASEMAP: "gris",   // gris | calles | oscuro | osm | sat
  METHOD: "kriging", // kriging (ordinario, variograma lineal, como Surfer) | idw
  IDW_POWER: 2,
  MIN_REG: 6,        // estaciones mínimas para la regresión con altitud y distancia a la costa
  // Datos diarios: rama "datos" del mismo repositorio (se sobrescribe a diario, sin historial).
  // En GitHub Pages se leen desde raw.githubusercontent.com; en local, desde la carpeta datos/.
  DATOS: location.hostname.endsWith("github.io")
    ? `https://raw.githubusercontent.com/${location.hostname.split(".")[0]}/${location.pathname.split("/").filter(Boolean)[0] || "ecowitt-valparaiso"}/datos/`
    : "datos/",
  GEO: "geo/",       // capas estáticas (rama main)
};

// ---------------------------------------------------------------- utilidades
const $ = id => document.getElementById(id);
const fmt = (x, d) => x == null || !isFinite(x) ? "—" : Number(x).toFixed(d).replace(".", ",");
const fmtS = (x, d) => { if (x == null || !isFinite(x)) return "—"; const s = fmt(x, d); return +x.toFixed(d) > 0 ? "+" + s : s === "-" + fmt(0, d) ? fmt(0, d) : s; };
const trimNum = x => String(+(+x).toFixed(2)).replace(".", ",");
const fmtN = n => Math.round(n).toLocaleString("es-CL");
const hexRGB = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
function rampColor(ramp, f) {
  f = Math.max(0, Math.min(1, f)); const x = f * (ramp.length - 1), i = Math.floor(x), k = x - i;
  if (i >= ramp.length - 1) return ramp[ramp.length - 1];
  const a = hexRGB(ramp[i]), b = hexRGB(ramp[i + 1]);
  return `rgb(${a.map((c, j) => Math.round(c + (b[j] - c) * k)).join(",")})`;
}
function niceStep(span, v) {
  const opts = v === "rh" ? [1, 2, 5, 10] : v === "pp" ? [0.2, 0.5, 1, 2, 5, 10] : v === "olap" ? [5, 10, 20, 25] : [0.25, 0.5, 1, 2];
  for (const s of opts) if (span / s <= 8) return s;
  return opts[opts.length - 1];
}

const DTF = new Intl.DateTimeFormat("en-CA", { timeZone: CONFIG.TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
function partsLocal(ms) { const p = Object.fromEntries(DTF.formatToParts(new Date(ms)).map(x => [x.type, x.value])); return { date: `${p.year}-${p.month}-${p.day}`, hour: +p.hour, min: +p.minute }; }
function localToUTC(date, hour) {
  const [Y, M, D] = date.split("-").map(Number);
  for (const off of [3, 4, 2, 5]) { const ms = Date.UTC(Y, M - 1, D, hour + off); const p = partsLocal(ms); if (p.date === date && p.hour === hour) return ms; }
  return null;
}
const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const DIAS_S = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"];
function fechaLarga(d) { const [Y, M, D] = d.split("-").map(Number); const w = new Date(Date.UTC(Y, M - 1, D, 12)).getUTCDay(); return `${DIAS_S[w]} ${D}-${MESES[M - 1]}-${Y}`; }
const fechaCorta = d => { const [, M, D] = d.split("-").map(Number); return `${D}-${MESES[M - 1]}`; };
const hhmm = ms => { const p = partsLocal(ms); return `${String(p.hour).padStart(2, "0")}:${String(p.min).padStart(2, "0")}`; };

// Humidex (Masterton y Richardson, 1979), punto de rocío de Magnus
function dewpoint(t, rh) { const a = 17.625, b = 243.04; const g = Math.log(rh / 100) + a * t / (b + t); return b * g / (a - g); }
function humidex(t, rh) {
  if (t == null || rh == null || !isFinite(t) || !isFinite(rh) || rh <= 0) return null;
  const td = dewpoint(t, rh), e = 6.11 * Math.exp(5417.7530 * (1 / 273.16 - 1 / (273.15 + td)));
  return t + 0.5555 * (e - 10);
}
const HX_CLASSES = [
  { min: -Infinity, max: 30, label: "Sin malestar", color: "#74c476" },
  { min: 30, max: 40, label: "Algo de malestar", color: "#fee08b" },
  { min: 40, max: 46, label: "Gran malestar; evitar esfuerzo", color: "#fd8d3c" },
  { min: 46, max: 54, label: "Peligroso", color: "#d7301f" },
  { min: 54, max: Infinity, label: "Golpe de calor inminente", color: "#7f0000" },
];
const hxCuts = () => HX_CLASSES.filter(c => c.min > -Infinity).map(c => c.min);
const hxClass = x => x == null || !isFinite(x) ? null : HX_CLASSES.find(c => x >= c.min && x < c.max);
const hxLabel = (hx, t) => hx == null ? "—" : (t != null && t < 20 ? "No aplica (T < 20 °C)" : hxClass(hx).label);

const VARS = {
  t: { name: "Temperatura", short: "T", unit: "°C", sfx: "°", dec: 1, ramp: ["#313695", "#4575b4", "#74add1", "#abd9e9", "#e0f3f8", "#fee090", "#fdae61", "#f46d43", "#d73027", "#a50026"] },
  rh: { name: "Humedad relativa", short: "HR", unit: "%", sfx: "%", dec: 0, ramp: ["#8c510a", "#bf812d", "#dfc27d", "#f6e8c3", "#c7eae5", "#80cdc1", "#35978f", "#01665e"] },
  hx: { name: "Humidex", short: "Humidex", unit: "", sfx: "", dec: 1, ramp: ["#ffffcc", "#ffeda0", "#fed976", "#feb24c", "#fd8d3c", "#fc4e2a", "#e31a1c", "#b10026"] },
  icu: { name: "Isla de calor (ΔT vs referencia de la zona)", short: "ΔT", unit: "°C", sfx: "°", dec: 1, div: true, ramp: ["#2166ac", "#67a9cf", "#d1e5f0", "#f7f7f7", "#fddbc7", "#ef8a62", "#b2182b"] },
  ola: { name: "Intensidad de la ola de calor", short: "Intensidad", unit: "°C", sfx: "°", dec: 1, div: true, ramp: ["#2166ac", "#67a9cf", "#d1e5f0", "#f7f7f7", "#fddbc7", "#ef8a62", "#b2182b"] },
  olap: { name: "Días sobre el umbral", short: "% días", unit: "%", sfx: "%", dec: 0, ramp: ["#fff5eb", "#fdd0a2", "#fdae6b", "#fd8d3c", "#e6550d", "#a63603"] },
  pp: { name: "Precipitación", short: "Lluvia", unit: "mm", sfx: "", dec: 1, ramp: ["#f7fbff", "#deebf7", "#c6dbef", "#9ecae1", "#6baed6", "#3182bd", "#08519c", "#08306b"] },
};
const DIV_RAMP = VARS.icu.ramp;
const ZONA = { costa_baja: { name: "Costa baja", color: "#2a78d6", ref: "costa" }, interior: { name: "Interior", color: "#eb6834", ref: "interior" } };
const REF_NAME = { costa: "302869 Laguna Verde", interior: "291651" };
const HOURS = [0, 8, 12, 16, 20];

// ---------------------------------------------------------------- estado y datos
const state = { olaVista: "dia", olaDia: null, tab: "mapa", v: "t", mom: "ultimo", date: null, bands: true, pts: false, mz: true, trend: true, k: CONFIG.METHOD, b: CONFIG.BASEMAP, w: "noche", o: "d", sel: null, selPP: null, selOla: null };
const D = {};
async function load() {
  const names = ["meta", "estaciones", "horario", "diario", "icu", "olas", "grilla", "area", "ultimo"];
  const url = n => (n === "grilla" || n === "area" ? CONFIG.GEO : CONFIG.DATOS) + n + ".json";
  const res = await Promise.all(names.map(n => fetch(url(n), { cache: "no-cache" }).then(async r => r.ok ? JSON.parse((await r.text()).replace(/:\s*NaN\b/g, ":null")) : null).catch(e => { console.error(n, e); return null; })));
  names.forEach((n, i) => D[n] = res[i]);
  D.estaciones = D.estaciones.filter(s => ZONA[s.zona]);   // estaciones sin metadatos (zona) quedan fuera hasta completarlas
  D.byId = Object.fromEntries(D.estaciones.map(s => [s.id, s]));
  D.t0 = Date.parse(D.horario.t0);
  D.ult = D.ultimo ? Object.fromEntries(D.ultimo.est.map(e => [e.id, e])) : {};
  D.refId = Object.fromEntries(D.estaciones.filter(s => s.ref).map(s => [s.ref, s.id]));
  D.areaF = turf.feature(D.area.buffer);
  D.grilla.altS = suavizar(D.grilla.alt, 2);
  state.date = D.diario.dias[D.diario.dias.length - 1];
  const g = Date.parse(D.meta.generado_utc);
  $("gen").textContent = `${fechaLarga(partsLocal(g).date)} ${hhmm(g)}`;
  $("periodo").textContent = `${fechaCorta(D.meta.periodo[0])} a ${fechaCorta(D.meta.periodo[1])} ${D.meta.periodo[1].slice(0, 4)}`;
  const fi = $("fecha"); fi.min = D.diario.dias[0]; fi.max = state.date; fi.value = state.date;
}
function suavizar(Z, r) {   // media móvil (2r+1)² sobre celdas válidas: escala de ~2 km que representa una estación
  return Z.map((row, j) => row.map((z, i) => {
    if (z == null) return null; let s = 0, n = 0;
    for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) { const v = Z[j + dj]?.[i + di]; if (v != null) { s += v; n++; } }
    return s / n;
  }));
}
function celda(lat, lon) {
  const G = D.grilla, i = Math.max(0, Math.min(G.nx - 1, Math.round((lon - G.lon0) / G.dlon))), j = Math.max(0, Math.min(G.ny - 1, Math.round((lat - G.lat0) / G.dlat)));
  return { alt: G.altS[j][i], dist: G.dist[j][i] };
}

// ---------------------------------------------------------------- mapa
const map = L.map("map", { zoomControl: true, attributionControl: true, maxZoom: 19 });
map.createPane("labels"); map.getPane("labels").style.zIndex = 450; map.getPane("labels").style.pointerEvents = "none";
map.createPane("mz"); map.getPane("mz").style.zIndex = 420;
const ESRI = "https://server.arcgisonline.com/ArcGIS/rest/services/";
const esri = (svc, opt = {}) => L.tileLayer(ESRI + svc + "/MapServer/tile/{z}/{y}/{x}",
  { attribution: "Tiles &copy; Esri &mdash; Esri, HERE, Garmin, &copy; OpenStreetMap", maxNativeZoom: opt.native || 16, maxZoom: 19, ...opt });
const BASEMAPS = {
  gris: { dark: false, bandOp: 0.6, make: () => [esri("Canvas/World_Light_Gray_Base"), esri("Reference/World_Transportation", { pane: "labels", native: 19, opacity: 0.9 }), esri("Canvas/World_Light_Gray_Reference", { pane: "labels" })] },
  calles: { dark: false, bandOp: 0.45, make: () => [esri("World_Street_Map", { native: 19 })] },
  oscuro: { dark: true, bandOp: 0.6, make: () => [esri("Canvas/World_Dark_Gray_Base"), esri("Reference/World_Transportation", { pane: "labels", native: 19, opacity: 0.55 }), esri("Canvas/World_Dark_Gray_Reference", { pane: "labels" })] },
  osm: { dark: false, bandOp: 0.45, make: () => [L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { attribution: "&copy; OpenStreetMap", maxZoom: 19 })] },
  sat: { dark: true, bandOp: 0.55, make: () => [esri("World_Imagery", { native: 19 }), esri("Reference/World_Transportation", { pane: "labels", native: 19 }), esri("Reference/World_Boundaries_and_Places", { pane: "labels" })] },
};
let baseLayers = [];
function setBasemap(k) { baseLayers.forEach(l => map.removeLayer(l)); baseLayers = BASEMAPS[k].make(); baseLayers.forEach(l => l.addTo(map)); state.b = k; }
const layers = { bands: L.layerGroup().addTo(map), lines: L.layerGroup().addTo(map), pts: L.layerGroup().addTo(map) };
const legend = L.control({ position: "bottomright" });
legend.onAdd = () => { const d = L.DomUtil.create("div", "legend"); d.id = "legend"; return d; };
legend.addTo(map);
let limiteLayer = null;

// ---------- manzanas Censo 2024 (formato de San Felipe: [personas, hogares, [x0,y0,dx,dy,...]] en 1e-5 grados)
const mzRenderer = L.canvas({ padding: 0.5, pane: "mz" });
let MZ = null, mzLayer = null, N_MZ = 0;
function decodeMz(js) {
  N_MZ = js.n_manzanas;
  return js.rows.map(([p, h, d], idx) => {
    const w = js.w[idx] ?? 1; let x = 0, y = 0, sx = 0, sy = 0; const ring = [];
    for (let i = 0; i < d.length; i += 2) { x += d[i]; y += d[i + 1]; ring.push([y / 1e5, x / 1e5]); sx += x; sy += y; }
    const n = ring.length || 1, lat = sy / n / 1e5, lon = sx / n / 1e5;
    const poly = L.polygon(ring, { renderer: mzRenderer, pane: "mz", color: "#5a6064", weight: 0.4, opacity: 0.5, fillColor: "#ffffff", fillOpacity: 0.01 })
      .bindTooltip(`Manzana censo 2024<br>${p ?? "—"} personas · ${h ?? "—"} hogares`, { sticky: true });
    return { p: p || 0, h: h || 0, w, lat, lon, poly, ...celda(lat, lon) };
  });
}
async function loadMz() {
  try { const r = await fetch(CONFIG.GEO + "mz.json"); MZ = decodeMz(await r.json()); mzLayer = L.layerGroup(MZ.map(m => m.poly)); }
  catch (e) { console.warn("manzanas", e); return; }
  showManzanas(state.mz); if (state.tab === "mapa") renderMapa();
}
function showManzanas(on) { state.mz = on; if (mzLayer) (on && state.tab === "mapa") ? mzLayer.addTo(map) : map.removeLayer(mzLayer); }

// ---------- marcadores
function marker(s, fill, label, cls) {
  let mk;
  if (s.ref) {
    const zc = ZONA[s.zona].color;
    const ic = L.divIcon({ className: "", html: `<div class="ref-ic" style="background:${fill};box-shadow:0 0 0 2px ${zc},0 1px 4px rgba(0,0,0,.35)"></div>`, iconSize: [20, 20], iconAnchor: [10, 10], popupAnchor: [0, -12] });
    mk = L.marker([s.lat, s.lon], { icon: ic, zIndexOffset: 1000, title: `Referencia ${REF_NAME[s.ref]}` });
  } else {
    mk = L.circleMarker([s.lat, s.lon], { radius: 7, color: "#1d2326", weight: label === "s/d" ? 1 : 1.5, fillColor: fill, fillOpacity: label === "s/d" ? 0.4 : 1 });
  }
  mk.bindTooltip(label, { permanent: true, direction: "top", offset: [0, s.ref ? -11 : -8], className: "st-label " + (cls || "") });
  return mk;
}
const nombreEst = s => s.ref ? `Ref. ${REF_NAME[s.ref]}` : s.id;

// ---------------------------------------------------------------- valores por estación
function momentos(v) {
  const base = [{ k: "ultimo", l: "Último dato" }, ...HOURS.map(h => ({ k: h, l: `${String(h).padStart(2, "0")} h` }))];
  return v === "pp" ? [...base, { k: "dia", l: "Total del día" }] : [...base, { k: "max", l: "Máx. diaria" }, { k: "min", l: "Mín. diaria" }];
}
function hourIndex(date, h) { const ms = localToUTC(date, h); if (ms == null) return null; const i = Math.round((ms - D.t0) / 3.6e6); return i >= 0 && i < D.horario.n ? i : null; }
function valorBase(s, v, mom, date) {   // v ∈ t, rh, hx, pp
  const H = D.horario.est[s.id], Dd = D.diario.est[s.id];
  if (mom === "ultimo") {
    const u = D.ult[s.id]; if (!u) return { v: null };
    const t = u.t ?? null, rh = u.rh ?? null;
    return { v: v === "t" ? t : v === "rh" ? rh : v === "hx" ? humidex(t, rh) : (u.pp_dia ?? null), t, rh, ts: u.ts ? u.ts * 1000 : null };
  }
  if (typeof mom === "number") {
    const i = hourIndex(date, mom); if (i == null || !H) return { v: null };
    const t = H.t[i], rh = H.rh[i];
    return { v: v === "t" ? t : v === "rh" ? rh : v === "hx" ? humidex(t, rh) : H.pp[i], t, rh };
  }
  const j = D.diario.dias.indexOf(date); if (j < 0 || !Dd) return { v: null };
  const key = { t: { max: "tx", min: "tn" }, rh: { max: "hx", min: "hn" }, hx: { max: "ix", min: "in" }, pp: { dia: "pp" } }[v][mom];
  return { v: key ? Dd[key][j] : null, t: mom === "max" ? Dd.tx[j] : mom === "min" ? Dd.tn[j] : null };
}
function valor(s, v, mom, date) {
  if (v !== "icu") return valorBase(s, v, mom, date);
  if (s.ref) return { v: null, isRef: true };
  const a = valorBase(s, "t", mom, date), r = valorBase(D.byId[D.refId[ZONA[s.zona].ref]], "t", mom, date);
  return { v: a.v != null && r.v != null ? a.v - r.v : null, t: a.t, rh: a.rh, ts: a.ts };
}
function momTxt() {
  const m = state.mom;
  if (m === "ultimo") { const g = D.ultimo ? Date.parse(D.ultimo.generado_utc) : null; return `Último dato del mapa de Ecowitt${g ? " · " + fechaLarga(partsLocal(g).date) + " " + hhmm(g) : ""}`; }
  if (typeof m === "number") return `${String(m).padStart(2, "0")}:00 h · ${fechaLarga(state.date)}`;
  return `${m === "max" ? "Máxima diaria" : m === "min" ? "Mínima diaria" : "Total diario"} · ${fechaLarga(state.date)}`;
}

// ---------------------------------------------------------------- interpolación
function idw(pts, lat, lon, p) {
  const kx = 111320 * Math.cos(lat * Math.PI / 180), ky = 110540; let sw = 0, s = 0;
  for (const q of pts) { const dx = (lon - q.lon) * kx, dy = (lat - q.lat) * ky, d2 = dx * dx + dy * dy; if (d2 < 1) return q.v; const w = 1 / Math.pow(d2, p / 2); sw += w; s += w * q.v; }
  return s / sw;
}
// Kriging ordinario con variograma lineal γ(h) = h, sin pepita ni deriva (por defecto en Surfer).
// Con variograma lineal la pendiente no cambia la estimación, así que no hace falta ajustarla.
function krigingSetup(pts) {
  const lat0 = pts.reduce((a, q) => a + q.lat, 0) / pts.length;
  const kx = 111320 * Math.cos(lat0 * Math.PI / 180), ky = 110540;
  const xy = pts.map(q => [q.lon * kx, q.lat * ky]);
  const n = pts.length, N = n + 1;
  const A = Array.from({ length: N }, (_, i) => Array.from({ length: N }, (_, j) => {
    if (i === n && j === n) return 0; if (i === n || j === n) return 1;
    return Math.hypot(xy[i][0] - xy[j][0], xy[i][1] - xy[j][1]);
  }));
  const b = [...pts.map(q => q.v), 0];
  for (let c = 0; c < N; c++) {
    let p = c; for (let r = c + 1; r < N; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    [A[c], A[p]] = [A[p], A[c]]; [b[c], b[p]] = [b[p], b[c]];
    if (Math.abs(A[c][c]) < 1e-12) return null;
    for (let r = c + 1; r < N; r++) { const f = A[r][c] / A[c][c]; for (let k = c; k < N; k++) A[r][k] -= f * A[c][k]; b[r] -= f * b[c]; }
  }
  const w = new Array(N);
  for (let r = N - 1; r >= 0; r--) { let s = b[r]; for (let k = r + 1; k < N; k++) s -= A[r][k] * w[k]; w[r] = s / A[r][r]; }
  return (lat, lon) => { let s = w[n]; const x = lon * kx, y = lat * ky; for (let i = 0; i < n; i++) s += w[i] * Math.hypot(x - xy[i][0], y - xy[i][1]); return s; };
}
function solve3(A, y) {
  const M = A.map((r, i) => [...r, y[i]]);
  for (let c = 0; c < 3; c++) {
    let p = c; for (let r = c + 1; r < 3; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-9) return null; [M[c], M[p]] = [M[p], M[c]];
    for (let r = 0; r < 3; r++) if (r !== c) { const f = M[r][c] / M[c][c]; for (let k = c; k < 4; k++) M[r][k] -= f * M[c][k]; }
  }
  return M.map((r, i) => r[3] / M[i][i]);
}
// Estimador: tendencia (a + b·alt + c·dist, sin extrapolar fuera del rango de las estaciones) + residuo interpolado
function estimador(pts, useTrend) {
  let trend = () => 0, coef = null;
  const use = pts.filter(p => p.alt != null && p.dist != null);
  if (useTrend && use.length >= CONFIG.MIN_REG) {
    const A = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], y = [0, 0, 0];
    use.forEach(p => { const x = [1, p.alt, p.dist]; for (let i = 0; i < 3; i++) { y[i] += x[i] * p.v; for (let j = 0; j < 3; j++) A[i][j] += x[i] * x[j]; } });
    coef = solve3(A, y);
    if (coef) {
      const aMin = Math.min(...use.map(p => p.alt)), aMax = Math.max(...use.map(p => p.alt)), dMax = Math.max(...use.map(p => p.dist));
      const cl = (x, a, b) => Math.max(a, Math.min(b, x ?? a));
      trend = (alt, dist) => coef[0] + coef[1] * cl(alt, aMin, aMax) + coef[2] * cl(dist, 0, dMax);
    }
  }
  const res = pts.map(p => ({ lat: p.lat, lon: p.lon, v: p.v - trend(p.alt, p.dist) }));
  const kr = state.k === "kriging" ? krigingSetup(res) : null;
  const interp = kr || ((la, lo) => idw(res, la, lo, CONFIG.IDW_POWER));
  return { coef, est: (lat, lon, alt, dist) => trend(alt, dist) + interp(lat, lon) };
}

// ---------------------------------------------------------------- mapa principal
// Campo interpolado (bandas + isolíneas recortadas al área urbana + 500 m), como en San Felipe.
// pts: [{lat, lon, alt, dist, v}]. Devuelve cortes, escala de color y el estimador.
function campo(pts, v, useTrend) {
  const meta = VARS[v], theme = BASEMAPS[state.b];
  let breaks = [], step = null, lo = null, hi = null, iso = null;
  const colorFor = x => {
    if (x == null || !isFinite(x)) return "#c9cdd0";
    if (v === "hx") return hxClass(x).color;
    if (meta.div) { const M = Math.max(Math.abs(lo), Math.abs(hi), 1e-6); return rampColor(meta.ramp, (x + M) / (2 * M)); }
    return rampColor(meta.ramp, (x - lo) / (hi - lo || 1));
  };
  if (pts.length < 3) return { breaks, step, lo, hi, colorFor, iso, est: null, n: pts.length };
  iso = estimador(pts, useTrend);
  const G = D.grilla, feats = [], inside = [];
  for (let j = 0; j < G.ny; j++) for (let i = 0; i < G.nx; i++) {
    const lat = G.lat0 + j * G.dlat, lon = G.lon0 + i * G.dlon;
    let x = iso.est(lat, lon, G.altS[j][i], G.dist[j][i]); if (v === "pp") x = Math.max(0, x);
    feats.push(turf.point([lon, lat], { v: x })); if (G.alt[j][i] != null) inside.push(x);
  }
  const grid = turf.featureCollection(feats);
  const vals = [...pts.map(p => p.v), ...inside];
  const mn = Math.min(...vals), mx = Math.max(...vals);
  step = niceStep(mx - mn || 1, v);
  lo = Math.floor(mn / step) * step; hi = Math.ceil(mx / step) * step; if (hi === lo) hi = lo + step;
  if (v === "pp") lo = Math.max(0, lo);
  for (let b = lo; b <= hi + 1e-9; b += step) breaks.push(+b.toFixed(3));
  if (v === "hx") { hxCuts().forEach(t => { if (t > lo && t < hi) breaks.push(t); }); breaks = [...new Set(breaks)].sort((a, b) => a - b); }
  if (state.bands) {
    const clipped = [];
    turf.isobands(grid, breaks, { zProperty: "v" }).features.forEach(f => {
      if (!f.geometry || !f.geometry.coordinates.length) return;
      let c = null; try { c = turf.intersect(f, D.areaF); } catch (e) { c = null; }
      if (c) { c.properties = f.properties; clipped.push(c); }
    });
    L.geoJSON(turf.featureCollection(clipped), { interactive: false, style: f => { const [a, b] = String(f.properties.v).split(/(?<=\d)-/).map(parseFloat); return { stroke: false, fillColor: colorFor((a + b) / 2), fillOpacity: theme.bandOp }; } }).addTo(layers.bands);
  }
  const lineCol = theme.dark ? "#f2f2f2" : "#2b2b2b";
  const clipLine = cs => { const runs = []; let cur = []; cs.forEach(p => { if (turf.booleanPointInPolygon(p, D.areaF)) cur.push(p); else { if (cur.length > 1) runs.push(cur); cur = []; } }); if (cur.length > 1) runs.push(cur); return runs; };
  turf.isolines(grid, breaks, { zProperty: "v" }).features.forEach(f => {
    const val = f.properties.v;
    const parts = (f.geometry.type === "MultiLineString" ? f.geometry.coordinates : [f.geometry.coordinates]).flatMap(clipLine);
    if (!parts.length) return;
    const bold = (v === "hx" && hxCuts().includes(+val)) || ((v === "icu" || v === "ola") && Math.abs(+val) < 1e-9);
    L.polyline(parts.map(c => c.map(([x, y]) => [y, x])), { color: lineCol, weight: bold ? 2.2 : 1, opacity: 0.8, interactive: false }).addTo(layers.lines);
    parts.filter(c => c.length >= 8).sort((a, b) => b.length - a.length).slice(0, 2).forEach(c => {
      const [x, y] = c[Math.floor(c.length / 2)];
      L.tooltip({ permanent: true, direction: "center", className: "iso-label", interactive: false }).setLatLng([y, x]).setContent(trimNum(val)).addTo(layers.lines);
    });
  });
  return { breaks, step, lo, hi, colorFor, iso, est: iso.est, n: pts.length };
}

function renderMapa() {
  const v = state.v, meta = VARS[v];
  Object.values(layers).forEach(l => l.clearLayers());
  const snap = D.estaciones.filter(s => !s.fuera).map(s => ({ s, ...valor(s, v, state.mom, state.date) }));
  const good = snap.filter(o => o.v != null && isFinite(o.v));
  const F = campo(good.map(o => ({ lat: o.s.lat, lon: o.s.lon, alt: o.s.alt, dist: o.s.dist, v: o.v })), v, state.trend && v !== "icu" && v !== "pp");
  const { breaks, step, lo, hi, colorFor, iso } = F;
  const ex = F.est && v !== "pp" ? (MZ ? exposureCalc(F.est, breaks, colorFor, v, meta) : "loading") : null;
  renderExposure(ex, v, meta);

  // estaciones (ocultas por defecto)
  $("refKey").hidden = !state.pts;
  snap.forEach(o => {
    const s = o.s, has = o.v != null && isFinite(o.v);
    const lab = o.isRef ? "ref" : has ? (meta.div ? fmtS(o.v, meta.dec) : fmt(o.v, meta.dec)) + meta.sfx : "s/d";
    const prelim = v === "icu" && s.zona === "interior" && (state.mom === "max" || (typeof state.mom === "number" && state.mom >= 10 && state.mom <= 18) || state.mom === "ultimo");
    const mk = marker(s, o.isRef ? "#ffffff" : has ? colorFor(o.v) : "#c9cdd0", lab + (prelim && has ? "*" : ""), has || o.isRef ? (prelim ? "prelim" : "") : "stale");
    mk.bindPopup(() => popupHTML(s, o), { maxWidth: 380, minWidth: 330 });
    mk.on("popupopen", () => popupChart(s));
    if (state.pts) mk.addTo(layers.pts);
    s._mk = mk;
  });

  // tabla
  $("thVal").textContent = meta.short + (meta.unit ? ` (${meta.unit})` : "");
  const tb = $("tbody"); tb.innerHTML = "";
  [...snap].sort((a, b) => (b.v ?? -1e9) - (a.v ?? -1e9)).forEach(o => {
    const s = o.s, tr = document.createElement("tr"); if (o.v == null) tr.className = "stale";
    const sub = v === "hx" && o.v != null ? `<div class="note" style="margin:0">${hxLabel(o.v, o.t)}</div>` : "";
    tr.innerHTML = `<td><span class="dot" style="background:${o.v != null ? colorFor(o.v) : "#c9cdd0"}"></span><span class="mono">${nombreEst(s)}</span>${s.qc === false && v !== "rh" && v !== "pp" ? '<span class="tag">sin T (QC)</span>' : ""}${sub}</td>
      <td class="v">${meta.div ? fmtS(o.v, meta.dec) : fmt(o.v, meta.dec)}</td><td class="h">${ZONA[s.zona].name}</td>`;
    tr.onclick = () => {
      map.setView([s.lat, s.lon], Math.max(map.getZoom(), 14));
      if (state.pts) { s._mk.openPopup(); return; }
      L.popup({ maxWidth: 380, minWidth: 330 }).setLatLng([s.lat, s.lon]).setContent(popupHTML(s, o)).openOn(map);
      setTimeout(() => popupChart(s), 0);
    };
    tb.appendChild(tr);
  });

  // leyenda (como San Felipe)
  const metTxt = state.k === "kriging" ? "Kriging ordinario" : "IDW";
  let html = `<div class="t">${meta.name}${meta.unit ? " (" + meta.unit + ")" : ""}</div><div style="color:#67727a;margin:-3px 0 6px">${momTxt()}</div>`;
  if (breaks.length >= 2 && v === "hx") {
    for (let i = HX_CLASSES.length - 1; i >= 0; i--) { const c = HX_CLASSES[i]; const rng = c.min === -Infinity ? `< ${c.max}` : c.max === Infinity ? `≥ ${c.min}` : `${c.min}–${c.max - 1}`; const on = !(c.max <= lo || c.min >= hi); html += `<div class="r" style="opacity:${on ? 1 : 0.4}"><span class="sw" style="background:${c.color}"></span>${rng} · ${c.label}</div>`; }
  } else if (breaks.length >= 2) {
    for (let i = breaks.length - 2; i >= 0; i--) { const a = breaks[i], b = breaks[i + 1]; html += `<div class="r"><span class="sw" style="background:${colorFor((a + b) / 2)}"></span>${trimNum(a)} – ${trimNum(b)}</div>`; }
  }
  if (breaks.length >= 2) {
    html += `<div class="note">Isolíneas cada ${trimNum(step)} ${meta.unit || "unid."} · ${metTxt} · ${good.length} estaciones` +
      (iso && iso.coef ? `<br>Tendencia: ${fmtS(iso.coef[1] * 100, 2)} ${meta.unit || "u."}/100 m · ${fmtS(iso.coef[2], 2)} ${meta.unit || "u."}/km desde la costa; se interpolan los residuos` : "") +
      (v === "icu" ? `<br>ΔT contra 302869 (costa baja) o 291651 (interior); línea gruesa en 0. * interior de día: preliminar` : "") + `</div>`;
  } else html += `<div class="note">Se necesitan ≥ 3 estaciones con datos para interpolar (hay ${good.length}).</div>`;
  $("legend").innerHTML = html;
  $("status").textContent = `${momTxt()} · ${good.length} de ${snap.length} estaciones con dato`;
}

// ---------- población expuesta (como San Felipe)
function exposureCalc(est, breaks, colorFor, v, meta) {
  const unit = v === "t" || v === "icu" || v === "ola" ? " °C" : v === "rh" || v === "olap" ? " %" : "";
  let bins;
  if (v === "hx") bins = HX_CLASSES.map(c => ({ a: c.min, b: c.max, color: c.color, label: c.min === -Infinity ? `< ${c.max} · ${c.label}` : c.max === Infinity ? `≥ ${c.min} · ${c.label}` : `${c.min}–${c.max - 1} · ${c.label}`, p: 0, n: 0 }));
  else bins = breaks.slice(0, -1).map((a, i) => ({ a, b: breaks[i + 1], color: colorFor((a + breaks[i + 1]) / 2), label: `${trimNum(a)} – ${trimNum(breaks[i + 1])}${unit}`, p: 0, n: 0 }));
  let tot = 0, wsum = 0;
  MZ.forEach(m => {
    const x = est(m.lat, m.lon, m.alt, m.dist); m.v = x;
    m.poly.setTooltipContent(`Manzana censo 2024<br>${m.p} personas · ${m.h} hogares<br>${meta.short} interpolado: <b>${meta.div ? fmtS(x, meta.dec) : fmt(x, meta.dec)}${unit}</b>` + (v === "hx" ? ` · ${hxClass(x).label}` : ""));
    const bi = bins.findIndex(bn => x >= bn.a && x < bn.b);
    const bn = bins[bi >= 0 ? bi : (x < bins[0].a ? 0 : bins.length - 1)];
    const pw = m.p * m.w; bn.p += pw; bn.n++; tot += pw; wsum += pw * x;
  });
  return { bins, tot, mean: tot ? wsum / tot : null, unit };
}
function renderExposure(ex, v, meta, boxId = "expoBox", elId = "expo") {
  const box = $(boxId), el = $(elId);
  if (!ex) { box.hidden = true; return; }
  box.hidden = false;
  if (ex === "loading") { el.innerHTML = `<div class="ex-note">Cargando manzanas…</div>`; return; }
  const pct = n => ex.tot ? (100 * n / ex.tot) : 0;
  let sum;
  if (v === "ola") {
    const sob = ex.bins.reduce((s, b) => s + (b.a >= 0 ? b.p : 0), 0);
    sum = `<b>${fmtN(sob)}</b> personas (${pct(sob).toFixed(0)} %) viven donde se superó el umbral de Rodelillo. Intensidad media ponderada por población: <b>${fmtS(ex.mean, 1)} °C</b>.`;
  } else if (v === "olap") {
    sum = `En promedio, la población vive donde el ${fmt(ex.mean, 0)} % de los ${state.o === "d" ? "días" : "noches"} superó el umbral de Rodelillo.`;
  } else if (v === "hx") {
    const hot = ex.bins.filter(b => b.a >= 30).reduce((s, b) => s + b.p, 0);
    sum = `<b>${fmtN(hot)}</b> personas (${pct(hot).toFixed(0)} %) viven donde el humidex indica malestar (≥ 30).`;
  } else {
    const top = [...ex.bins].reverse().find(b => b.p > 0);
    const lab = v === "t" ? "banda más cálida" : v === "icu" ? "banda de mayor isla de calor" : "banda más húmeda";
    const warm = v === "icu" ? ex.bins.filter(b => b.a >= 1).reduce((s, b) => s + b.p, 0) : null;
    sum = `Promedio ponderado por población: <b>${v === "icu" ? fmtS(ex.mean, meta.dec) : fmt(ex.mean, meta.dec)}${ex.unit}</b>. ` +
      (v === "icu" ? `<b>${fmtN(warm)}</b> personas (${pct(warm).toFixed(0)} %) viven donde ΔT ≥ +1 °C. ` : "") +
      (top ? `En la ${lab} (${top.label}): <b>${fmtN(top.p)}</b> personas (${pct(top.p).toFixed(0)} %).` : "");
  }
  const max = Math.max(...ex.bins.map(b => b.p), 1);
  const rows = [...ex.bins].reverse().filter(b => v === "hx" || b.p > 0).map(b =>
    `<div class="ex-r" title="${b.n} polígonos de manzana"><span class="sw" style="background:${b.color}"></span><div class="bar"><i style="width:${(100 * b.p / max).toFixed(1)}%;background:${b.color}"></i><span>${b.label}</span></div><span class="n">${fmtN(b.p)} · ${pct(b.p).toFixed(0)} %</span></div>`).join("");
  el.innerHTML = `<div class="ex-sum">${sum}</div>${rows}<div class="ex-note">${fmtN(ex.tot)} personas en ${fmtN(N_MZ)} manzanas. Cada manzana toma el valor interpolado en su centroide; las manzanas de varias partes reparten su población según el área.</div>`;
}

function popupHTML(s, o) {
  const meta = VARS[state.v], hx = humidex(o.t, o.rh);
  return `<b class="mono">${nombreEst(s)}</b>${s.ref ? ` <span class="tag">referencia ${s.ref === "costa" ? "costa baja" : "interior"}</span>` : ""}
  <table class="pop"><tr><td>Zona</td><td>${ZONA[s.zona].name} · ${s.comuna || "—"}</td></tr>
  <tr><td>Altitud / costa</td><td>${s.alt ?? "—"} m · ${fmt(s.dist, 1)} km</td></tr>
  ${o.isRef ? "" : `<tr><td>${meta.short}</td><td><b>${meta.div ? fmtS(o.v, meta.dec) : fmt(o.v, meta.dec)} ${meta.unit}</b>${o.ts ? " · " + hhmm(o.ts) : ""}</td></tr>`}
  ${state.v !== "pp" && o.t != null ? `<tr><td>T · HR</td><td>${fmt(o.t, 1)} °C · ${fmt(o.rh, 0)} %</td></tr><tr><td>Humidex</td><td>${fmt(hx, 1)} · ${hxLabel(hx, o.t)}</td></tr>` : ""}
  <tr><td>Cobertura 90 d</td><td>${fmt(s.cob, 1)} %${s.qc === false ? ` · <span style="color:var(--warn)">T excluida por QC</span>` : ""}</td></tr></table>
  <div id="pc-${s.id}" class="chart" style="margin-top:6px"></div>`;
}
function popupChart(s) {
  const el = $(`pc-${s.id}`); if (!el) return;
  const v = state.v === "pp" ? "pp" : state.v === "rh" ? "rh" : "t", H = D.horario.est[s.id];
  const end = hourIndex(state.date, 23) ?? D.horario.n - 1, start = Math.max(0, end - 71);
  const xs = [], ys = [], yh = [];
  for (let i = start; i <= end; i++) { xs.push(D.t0 + i * 3.6e6); ys.push(H[v][i]); if (state.v === "hx") yh.push(humidex(H.t[i], H.rh[i])); }
  el.innerHTML = `<div class="cap">72 h hasta el ${fechaCorta(state.date)} (valores horarios)</div>`;
  const box = document.createElement("div"); el.appendChild(box);
  const xf = ms => `${fechaCorta(partsLocal(ms).date)} ${hhmm(ms)}`, tk = tick72(xs);
  if (v === "pp") barChart(box, { x: xs, vals: ys, color: "#3182bd", unit: "mm", xfmt: xf, xticks: tk, w: 330, h: 120 });
  else lineChart(box, { x: xs, series: state.v === "hx" ? [{ name: "T (°C)", color: "#1d2326", vals: ys }, { name: "Humidex", color: "#eb6834", vals: yh }] : [{ name: VARS[v].name, color: "#0f6e7a", vals: ys }], unit: VARS[v].unit, dec: VARS[v].dec, xfmt: xf, xticks: tk, w: 330, h: 130 });
}
const tick72 = xs => xs.map((x, i) => [x, i]).filter(([x]) => partsLocal(x).hour === 0).map(([x, i]) => ({ i, l: fechaCorta(partsLocal(x).date) }));

// ---------------------------------------------------------------- isla de calor
function renderICU() {
  Object.values(layers).forEach(l => l.clearLayers());
  const w = state.w, rows = D.icu.est.map(e => ({ ...e, s: D.byId[e.id], v: e[w] })).filter(r => r.s && !r.s.fuera);
  // ΔT media de cada estación interpolada por kriging (sin tendencia: ya está referida a su zona)
  const F = campo(rows.filter(r => r.v != null).map(r => ({ lat: r.s.lat, lon: r.s.lon, alt: r.s.alt, dist: r.s.dist, v: r.v })), "icu", false);
  const colorFor = F.colorFor;
  renderExposure(F.est ? (MZ ? exposureCalc(F.est, F.breaks, F.colorFor, "icu", VARS.icu) : "loading") : null, "icu", VARS.icu, "icuExpoBox", "icuExpo");
  rows.forEach(r => {
    const prelim = w === "dia" && r.dia_estado === "preliminar";
    const mk = marker(r.s, colorFor(r.v), (r.v != null ? fmtS(r.v, 1) + "°" : "s/d") + (prelim ? "*" : ""), prelim ? "prelim" : "");
    mk.bindPopup(`<b class="mono">${r.id}</b> · ${ZONA[r.zona].name}<table class="pop"><tr><td>ΔT nocturna</td><td><b>${fmtS(r.noche, 2)} °C</b> (${r.n_noche} noches)</td></tr><tr><td>ΔT diurna</td><td><b>${fmtS(r.dia, 2)} °C</b> (${r.n_dia} días)${r.dia_estado === "preliminar" ? ' <span class="tag">preliminar</span>' : ""}</td></tr><tr><td>Referencia</td><td>${REF_NAME[ZONA[r.zona].ref]}</td></tr><tr><td>Altitud / costa</td><td>${r.s.alt ?? "—"} m · ${fmt(r.s.dist, 1)} km</td></tr></table>`);
    mk.on("click", () => { state.sel = r.id; renderICUCharts(); });
    mk.addTo(layers.pts); r.s._mk = mk;
  });
  ["costa", "interior"].forEach(k => marker(D.byId[D.refId[k]], "#ffffff", "ref", "").bindPopup(`<b>Referencia ${REF_NAME[k]}</b><br>${k === "costa" ? "Rural costera, ~64 m, a 0,4 km del mar" : "Rural, ~62 m, a 5,8 km del mar, valle bajo del Aconcagua (15 km al norte de Quilpué); fuera del área urbana"}`).addTo(layers.pts));
  $("icuWarn").hidden = w !== "dia";
  const tb = $("icuBody"); tb.innerHTML = "";
  [...rows].sort((a, b) => (b.v ?? -1e9) - (a.v ?? -1e9)).forEach(r => {
    const tr = document.createElement("tr");
    tr.innerHTML = `<td><span class="dot" style="background:${ZONA[r.zona].color}"></span><span class="mono">${r.id}</span>${w === "dia" && r.dia_estado === "preliminar" ? '<span class="tag">prelim.</span>' : ""}</td><td class="v">${fmtS(r.v, 2)}</td><td class="h">${w === "noche" ? r.n_noche : r.n_dia}</td>`;
    tr.onclick = () => { state.sel = r.id; map.setView([r.s.lat, r.s.lon], Math.max(map.getZoom(), 13)); r.s._mk.openPopup(); renderICUCharts(); };
    tb.appendChild(tr);
  });
  const med = z => { const a = rows.filter(r => r.zona === z && r.v != null).map(r => r.v).sort((x, y) => x - y); return a.length ? (a[Math.floor((a.length - 1) / 2)] + a[Math.ceil((a.length - 1) / 2)]) / 2 : null; };
  $("icuResumen").innerHTML = `<div class="lbl">Mediana por zona</div>` + ["costa_baja", "interior"].map(z => `<div class="row" style="justify-content:space-between"><span><span class="dot" style="background:${ZONA[z].color}"></span>${ZONA[z].name} (vs ${REF_NAME[ZONA[z].ref]})</span><b style="font-variant-numeric:tabular-nums">${fmtS(med(z), 2)} °C${w === "dia" && z === "interior" ? "*" : ""}</b></div>`).join("");
  let lg = `<div class="t">ΔT ${w === "noche" ? "nocturna 00–06 h" : "diurna 12–17 h"} (°C)</div><div style="color:#67727a;margin:-3px 0 6px">Media del período por estación</div>`;
  for (let i = F.breaks.length - 2; i >= 0; i--) { const a = F.breaks[i], b = F.breaks[i + 1]; lg += `<div class="r"><span class="sw" style="background:${colorFor((a + b) / 2)}"></span>${fmtS(a, 2)} – ${fmtS(b, 2)}</div>`; }
  lg += `<div class="note">Isolíneas cada ${trimNum(F.step)} °C · ${state.k === "kriging" ? "Kriging ordinario" : "IDW"} · ${F.n} estaciones; línea gruesa en 0. Rojo: más cálida que su referencia.${w === "dia" ? " * preliminar (interior)." : ""}</div>`;
  $("legend").innerHTML = lg;
  renderICUCharts();
}
function renderICUCharts() {
  const C = $("charts"); C.className = "on"; C.innerHTML = "";
  const a = document.createElement("div"), b = document.createElement("div"); a.className = b.className = "chart"; C.append(a, b);
  const cy = D.icu.ciclo, xs = [...Array(48).keys()].map(k => k / 2);
  a.innerHTML = `<h3>Ciclo diario medio de ΔT por zona</h3><div class="cap">Mediana entre estaciones (banda: percentiles 25–75), cada zona contra su referencia</div>`;
  const ba = document.createElement("div"); a.appendChild(ba);
  lineChart(ba, { x: xs, series: ["costa_baja", "interior"].map(z => ({ name: `${ZONA[z].name} (n=${cy[z].n})`, color: ZONA[z].color, vals: cy[z].med, band: [cy[z].p25, cy[z].p75] })), unit: "°C", dec: 2, signed: true, zero: true,
    xfmt: x => `${String(Math.floor(x)).padStart(2, "0")}:${x % 1 ? "30" : "00"}`, xticks: [0, 3, 6, 9, 12, 15, 18, 21].map(h => ({ i: h * 2, l: `${h} h` })), shade: [[0, 12], [24, 34]], h: 210, notes: [{ i: 6, t: "noche" }, { i: 29, t: "día · interior preliminar" }] });
  const dias = D.icu.dias, sel = state.sel;
  b.innerHTML = `<h3>ΔT nocturna diaria (00–06 h), últimos 90 días</h3><div class="cap">Mediana por zona${sel ? ` y estación <span class="mono">${sel}</span>` : " · haga clic en una estación del mapa para agregarla"}</div>`;
  const bb = document.createElement("div"); b.appendChild(bb);
  const series = ["costa_baja", "interior"].map(z => ({ name: ZONA[z].name, color: ZONA[z].color, vals: D.icu.noche_zona[z] }));
  if (sel && D.icu.noche_est[sel]) series.push({ name: sel, color: "#1d2326", vals: D.icu.noche_est[sel], width: 1.5 });
  lineChart(bb, { x: dias.map((d, i) => i), series, unit: "°C", dec: 2, signed: true, zero: true, xfmt: i => fechaLarga(dias[i]), xticks: ticksFecha(dias), h: 210 });
}
const ticksFecha = dias => dias.map((d, i) => ({ i, l: fechaCorta(d) })).filter(t => dias[t.i].endsWith("-01") || dias[t.i].endsWith("-15"));

// ---------------------------------------------------------------- olas de calor
const OLA_COL = { null: "#eceae4", 0: "#ffffff", 1: "#fdae61", 2: "#b2182b" };
// Ola de calor en el espacio: cada estación contra el umbral diario de Rodelillo
function olaTop(o) {   // días más intensos: mediana de la red del exceso sobre el umbral
  const T = o === "d" ? "tx" : "tn", U = o === "d" ? D.olas.umbral_dia : D.olas.umbral_noche;
  return D.olas.dias.map((d, i) => {
    const ex = D.estaciones.filter(s => !s.fuera && D.olas.est[s.id]).map(s => D.olas.est[s.id][T][i]).filter(x => x != null).map(x => x - U[i]).sort((x, y) => x - y);
    return { d, i, med: ex.length >= 8 ? (ex[Math.floor((ex.length - 1) / 2)] + ex[Math.ceil((ex.length - 1) / 2)]) / 2 : null };
  }).filter(x => x.med != null).sort((x, y) => y.med - x.med);
}
function renderOlas() {
  Object.values(layers).forEach(l => l.clearLayers());
  const o = state.o, dias = D.olas.dias, T = o === "d" ? "tx" : "tn", U = o === "d" ? D.olas.umbral_dia : D.olas.umbral_noche;
  const top = olaTop(o);
  if (!state.olaDia || !dias.includes(state.olaDia)) state.olaDia = top[0]?.d || dias[dias.length - 1];
  const i = dias.indexOf(state.olaDia), dia = state.olaVista === "dia";
  const fi = $("olaFecha"); fi.min = dias[0]; fi.max = dias[dias.length - 1]; fi.value = state.olaDia;
  $("olaDiaBox").hidden = !dia;
  $("olaTop").innerHTML = top.slice(0, 6).sort((x, y) => x.i - y.i).map(t => `<button data-d="${t.d}" class="${t.d === state.olaDia ? "on" : ""}">${fechaCorta(t.d)} · ${fmtS(t.med, 1)}°</button>`).join("");
  $("olaWarn").hidden = o !== "n";
  const R = Object.fromEntries(D.olas.resumen.map(r => [r.station_id, r]));
  const key = o === "d" ? { en: "dias_en_ola_diurna", n: "olas_diurnas" } : { en: "noches_en_ola_nocturna", n: "olas_nocturnas" };
  const rows = D.estaciones.filter(s => !s.fuera && D.olas.est[s.id]).map(s => {
    const e = D.olas.est[s.id];
    if (dia) return { s, v: e[T][i] != null ? e[T][i] - U[i] : null, t: e[T][i], st: e[o][i] };
    const val = e[o].filter(x => x != null).length;
    return { s, v: val >= 60 ? 100 * e[o].filter(x => x >= 1).length / val : null, en: R[s.id]?.[key.en], n: R[s.id]?.[key.n], val };
  });
  const v = dia ? "ola" : "olap", meta = VARS[v];
  const F = campo(rows.filter(r => r.v != null).map(r => ({ lat: r.s.lat, lon: r.s.lon, alt: r.s.alt, dist: r.s.dist, v: r.v })), v, dia && state.trend);
  renderExposure(F.est ? (MZ ? exposureCalc(F.est, F.breaks, F.colorFor, v, meta) : "loading") : null, v, meta, "olaExpoBox", "olaExpo");
  const ST = { null: "sin dato", 0: "bajo el umbral", 1: "sobre el umbral", 2: "en ola de calor" };
  rows.forEach(r => {
    const has = r.v != null;
    const lab = has ? (dia ? fmtS(r.v, 1) + "°" : fmt(r.v, 0) + "%") : "s/d";
    const mk = marker(r.s, has ? F.colorFor(r.v) : "#c9cdd0", lab, !has ? "stale" : (dia && r.st === 2 ? "enola" : ""));
    mk.bindPopup(`<b class="mono">${nombreEst(r.s)}</b> · ${ZONA[r.s.zona].name}<table class="pop">` + (dia
      ? `<tr><td>${fechaLarga(state.olaDia)}</td><td>${o === "d" ? "Tmáx" : "Tmín"} <b>${fmt(r.t, 1)} °C</b></td></tr><tr><td>Umbral Rodelillo</td><td>${fmt(U[i], 1)} °C</td></tr><tr><td>Intensidad</td><td><b>${fmtS(r.v, 1)} °C</b> · ${ST[r.st ?? null]}</td></tr>`
      : `<tr><td>${o === "d" ? "Días" : "Noches"} sobre el umbral</td><td><b>${fmt(r.v, 0)} %</b> de ${r.val} con dato</td></tr><tr><td>Olas de calor</td><td><b>${r.n ?? "—"}</b> · ${r.en ?? "—"} ${o === "d" ? "días" : "noches"} en ola</td></tr>`) + `</table>`);
    mk.on("click", () => { state.selOla = r.s.id; renderOlaCharts(); });
    mk.addTo(layers.pts);
  });
  // tabla
  $("olaHead").innerHTML = dia ? `<th>Estación</th><th style="text-align:right">${o === "d" ? "Tmáx" : "Tmín"}</th><th style="text-align:right">Intensidad</th><th style="text-align:right">Estado</th>`
    : `<th>Estación</th><th style="text-align:right">% sobre umbral</th><th style="text-align:right">Olas</th><th style="text-align:right">${o === "d" ? "Días" : "Noches"} en ola</th>`;
  const tb = $("olaBody"); tb.innerHTML = "";
  [...rows].sort((a, b) => (b.v ?? -1e9) - (a.v ?? -1e9)).forEach(r => {
    const tr = document.createElement("tr"); if (r.v == null) tr.className = "stale";
    tr.innerHTML = `<td><span class="dot" style="background:${r.v != null ? F.colorFor(r.v) : "#c9cdd0"}"></span><span class="mono">${nombreEst(r.s)}</span></td>` + (dia
      ? `<td class="v">${fmt(r.t, 1)}</td><td class="v">${fmtS(r.v, 1)}</td><td class="h">${r.st === 2 ? '<b style="color:#b2182b">ola</b>' : r.st === 1 ? "sobre" : r.st === 0 ? "bajo" : "—"}</td>`
      : `<td class="v">${fmt(r.v, 0)}</td><td class="v">${r.n ?? "—"}</td><td class="v">${r.en ?? "—"}</td>`);
    tr.onclick = () => { state.selOla = r.s.id; map.setView([r.s.lat, r.s.lon], Math.max(map.getZoom(), 13)); renderOlaCharts(); };
    tb.appendChild(tr);
  });
  // resumen y leyenda
  const conDato = rows.filter(r => r.v != null);
  if (dia) {
    const sobre = conDato.filter(r => r.v > 0).length, ola = rows.filter(r => r.st === 2).length, t0 = top.find(t => t.d === state.olaDia);
    $("olaResumen").innerHTML = `<div class="lbl">${fechaLarga(state.olaDia)}</div><div class="note" style="margin:0;color:var(--ink)">Umbral ${o === "d" ? "diurno" : "nocturno"} de Rodelillo: <b>${fmt(U[i], 1)} °C</b>. Intensidad mediana de la red: <b>${fmtS(t0?.med, 1)} °C</b>. Sobre el umbral: <b>${sobre}</b> de ${conDato.length} estaciones; en ola de calor: <b>${ola}</b>.</div>`;
  } else {
    const nMitad = dias.filter((d, k) => { const x = rows.map(r => D.olas.est[r.s.id][o][k]).filter(z => z != null); return x.length && x.filter(z => z === 2).length / x.length >= 0.5; }).length;
    $("olaResumen").innerHTML = `<div class="lbl">Período ${fechaCorta(dias[0])} – ${fechaCorta(dias[dias.length - 1])}</div><div class="note" style="margin:0;color:var(--ink)">Umbral ${o === "d" ? "diurno (Tmáx)" : "nocturno (Tmín)"}: ${fmt(Math.min(...U), 1)}–${fmt(Math.max(...U), 1)} °C. Días con al menos la mitad de las estaciones en ola: <b>${nMitad}</b> de ${dias.length}.</div>`;
  }
  let lg = `<div class="t">${dia ? `Intensidad: ${o === "d" ? "Tmáx" : "Tmín"} − umbral Rodelillo (°C)` : `${o === "d" ? "Días" : "Noches"} sobre el umbral (%)`}</div><div style="color:#67727a;margin:-3px 0 6px">${dia ? fechaLarga(state.olaDia) + " · umbral " + fmt(U[i], 1) + " °C" : "Período completo"}</div>`;
  for (let k = F.breaks.length - 2; k >= 0; k--) { const a = F.breaks[k], b = F.breaks[k + 1]; lg += `<div class="r"><span class="sw" style="background:${F.colorFor((a + b) / 2)}"></span>${dia ? fmtS(a, 1) + " – " + fmtS(b, 1) : trimNum(a) + " – " + trimNum(b)}</div>`; }
  lg += `<div class="note">${state.k === "kriging" ? "Kriging ordinario" : "IDW"} · ${F.n} estaciones${dia ? (state.trend ? " · con tendencia de altitud y costa" : "") + "; línea gruesa = umbral (0). Borde rojo: estación en ola de calor." : ""}</div>`;
  $("legend").innerHTML = lg;
  renderOlaCharts();
}
function renderOlaCharts() {
  const C = $("charts"); C.className = "on"; C.innerHTML = "";
  const o = state.o, dias = D.olas.dias, U = o === "d" ? D.olas.umbral_dia : D.olas.umbral_noche;
  const a = document.createElement("div"), b = document.createElement("div"); a.className = b.className = "chart"; C.append(a, b);
  // calendario estación × día
  a.innerHTML = `<h3>Calendario de ${o === "d" ? "días" : "noches"} cálidos y olas</h3><div class="cap"><span class="dot" style="background:${OLA_COL[2]}"></span>en ola de calor · <span class="dot" style="background:${OLA_COL[1]}"></span>sobre el umbral · <span class="dot" style="background:#fff;box-shadow:0 0 0 1px #ccc"></span>bajo el umbral · <span class="dot" style="background:${OLA_COL.null}"></span>sin dato</div>`;
  const ids = [...D.olas.resumen].sort((x, y) => (D.byId[x.station_id]?.zona || "").localeCompare(D.byId[y.station_id]?.zona || "") || (y[o === "d" ? "dias_en_ola_diurna" : "noches_en_ola_nocturna"] - x[o === "d" ? "dias_en_ola_diurna" : "noches_en_ola_nocturna"])).map(r => r.station_id).filter(id => D.byId[id]);
  heatmap(a, { rows: ids.filter(id => !D.byId[id].fuera || D.byId[id].ref).map(id => ({ id, label: nombreEst(D.byId[id]), color: ZONA[D.byId[id].zona].color, vals: D.olas.est[id][o], T: D.olas.est[id][o === "d" ? "tx" : "tn"] })), dias, U, o, sel: state.olaVista === "dia" ? dias.indexOf(state.olaDia) : -1 });
  // serie: umbral vs mediana de la red y estación seleccionada
  const sel = state.selOla, T = o === "d" ? "tx" : "tn";
  const med = dias.map((d, i) => { const v = Object.values(D.olas.est).map(e => e[T][i]).filter(x => x != null).sort((x, y) => x - y); return v.length ? (v[Math.floor((v.length - 1) / 2)] + v[Math.ceil((v.length - 1) / 2)]) / 2 : null; });
  b.innerHTML = `<h3>${o === "d" ? "Tmáx" : "Tmín"} diaria y umbral de Rodelillo</h3><div class="cap">Mediana de la red${sel ? ` y estación <span class="mono">${nombreEst(D.byId[sel])}</span>` : " · haga clic en una estación para agregarla"}</div>`;
  const bb = document.createElement("div"); b.appendChild(bb);
  const series = [{ name: "Umbral Rodelillo", color: "#7a4a12", vals: U, width: 1.5 }, { name: "Mediana red", color: "#0f6e7a", vals: med }];
  if (sel) series.push({ name: nombreEst(D.byId[sel]), color: "#1d2326", vals: D.olas.est[sel][T], width: 1.5 });
  const k = dias.indexOf(state.olaDia);
  lineChart(bb, { x: dias.map((d, i) => i), series, unit: "°C", dec: 1, xfmt: i => fechaLarga(dias[i]), xticks: ticksFecha(dias), h: 220, shade: state.olaVista === "dia" && k >= 0 ? [[Math.max(0, k - 0.5), Math.min(dias.length - 1, k + 0.5)]] : [] });
}
function heatmap(el, o) {
  const W = Math.max(320, el.clientWidth || 600), rowH = 9, m = { l: 92, r: 6, t: 4, b: 20 }, n = o.dias.length;
  const H = m.t + m.b + o.rows.length * rowH, cw = (W - m.l - m.r) / n;
  const svg = svgEl("svg", { class: "ch", viewBox: `0 0 ${W} ${H}` }, el);
  o.rows.forEach((r, k) => {
    const y = m.t + k * rowH;
    const t = svgEl("text", { x: m.l - 14, y: y + rowH - 1.5, "text-anchor": "end", class: "ax", "font-size": "9" }, svg); t.textContent = r.label.replace("Ref. ", "★ ").slice(0, 16);
    svgEl("rect", { x: m.l - 10, y: y + 2, width: 5, height: rowH - 3, fill: r.color, rx: 1 }, svg);
    r.vals.forEach((v, i) => svgEl("rect", { x: m.l + i * cw, y, width: Math.max(0.5, cw - 0.6), height: rowH - 1, fill: OLA_COL[v] ?? OLA_COL.null, stroke: v === 0 ? "#eceae4" : "none", "stroke-width": 0.4 }, svg));
  });
  if (o.sel >= 0) svgEl("rect", { x: m.l + o.sel * cw - 0.8, y: m.t - 2, width: cw + 1, height: o.rows.length * rowH + 3, fill: "none", stroke: "#1d2326", "stroke-width": 1.2 }, svg);
  ticksFecha(o.dias).forEach(tk => { const t = svgEl("text", { x: m.l + (tk.i + 0.5) * cw, y: H - 6, "text-anchor": "middle", class: "ax" }, svg); t.textContent = tk.l; });
  const hit = svgEl("rect", { x: m.l, y: m.t, width: W - m.l - m.r, height: H - m.t - m.b, fill: "transparent" }, svg);
  hit.addEventListener("mousemove", ev => {
    const rc = svg.getBoundingClientRect(), x = (ev.clientX - rc.left) * (W / rc.width), y = (ev.clientY - rc.top) * (H / rc.height);
    const i = Math.floor((x - m.l) / cw), k = Math.floor((y - m.t) / rowH); const r = o.rows[k]; if (!r || i < 0 || i >= n) return hideTT();
    const st = { null: "sin dato", 0: "bajo el umbral", 1: "sobre el umbral", 2: "en ola de calor" }[r.vals[i]];
    showTT(ev, `<b class="mono">${r.label}</b><br>${fechaLarga(o.dias[i])}<br>${o.o === "d" ? "Tmáx" : "Tmín"}: <b>${fmt(r.T[i], 1)} °C</b> · umbral ${fmt(o.U[i], 1)} °C<br>${st}`);
  });
  hit.addEventListener("mouseleave", hideTT);
  hit.addEventListener("click", ev => {   // clic: elige la estación (serie) y el día (mapa de intensidad)
    const rc = svg.getBoundingClientRect(), x = (ev.clientX - rc.left) * (W / rc.width), y = (ev.clientY - rc.top) * (H / rc.height);
    const k = Math.floor((y - m.t) / rowH), i = Math.floor((x - m.l) / cw);
    if (o.rows[k]) state.selOla = o.rows[k].id;
    if (i >= 0 && i < n) { state.olaDia = o.dias[i]; state.olaVista = "dia"; $("olaVistaSeg").querySelectorAll("button").forEach(b => b.classList.toggle("on", b.dataset.x === "dia")); }
    renderOlas();
  });
}

// ---------------------------------------------------------------- precipitación
function totalesPP() { return D.estaciones.filter(s => s.pp).map(s => { const a = D.diario.est[s.id].pp, ok = a.filter(x => x != null); return { s, tot: ok.reduce((x, y) => x + y, 0), n: ok.length }; }); }
function renderPP() {
  Object.values(layers).forEach(l => l.clearLayers());
  const T = totalesPP(), mx = Math.max(...T.map(t => t.tot), 1), colorFor = x => rampColor(VARS.pp.ramp.slice(1), x / mx);
  T.forEach(t => {
    const mk = marker(t.s, colorFor(t.tot), fmt(t.tot, 0), t.n < 80 ? "stale" : "");
    mk.bindPopup(`<b class="mono">${nombreEst(t.s)}</b><table class="pop"><tr><td>Acumulado</td><td><b>${fmt(t.tot, 1)} mm</b></td></tr><tr><td>Días con dato</td><td>${t.n} de ${D.diario.dias.length}</td></tr><tr><td>Pluviómetro</td><td>${t.s.pluvio === "yrain_piezo" ? "piezoeléctrico" : "balancín"}</td></tr></table>`);
    mk.on("click", () => { state.selPP = t.s.id; renderPPCharts(); });
    mk.addTo(layers.pts);
  });
  const box = $("ppBars"); box.innerHTML = "";
  [...T].sort((a, b) => b.tot - a.tot).forEach(t => {
    const d = document.createElement("div"); d.className = "r";
    d.innerHTML = `<span><span class="mono">${nombreEst(t.s)}</span>${t.n < 80 ? `<span class="tag">${t.n} d</span>` : ""}</span><span class="bar"><i style="width:${100 * t.tot / mx}%;background:${colorFor(t.tot)}"></i></span><span class="n">${fmt(t.tot, 1)}</span>`;
    d.onclick = () => { state.selPP = t.s.id; map.setView([t.s.lat, t.s.lon], Math.max(map.getZoom(), 13)); renderPPCharts(); };
    box.appendChild(d);
  });
  $("legend").innerHTML = `<div class="t">Acumulado del período (mm)</div>` + [1, 0.75, 0.5, 0.25, 0].map(f => `<div class="r"><span class="sw" style="background:${colorFor(f * mx)}"></span>${fmt(f * mx, 0)}</div>`).join("") + `<div class="note">Etiqueta gris: menos de 80 días con dato (subestima el total). ◆ referencias.</div>`;
  if (!state.selPP) state.selPP = [...T].sort((a, b) => b.n - a.n || b.tot - a.tot).find(t => !t.s.ref)?.s.id;
  renderPPCharts();
}
function renderPPCharts() {
  const C = $("charts"); C.className = "on"; C.innerHTML = "";
  const sid = state.selPP, dias = D.diario.dias, s = D.byId[sid];
  const rc = D.diario.est[D.refId.costa].pp, ri = D.diario.est[D.refId.interior].pp, st = D.diario.est[sid].pp;
  const a = document.createElement("div"), b = document.createElement("div"); a.className = b.className = "chart"; C.append(a, b);
  a.innerHTML = `<h3>Lluvia diaria · <span class="mono">${nombreEst(s)}</span></h3><div class="cap">Barras: estación seleccionada · puntos: referencias (mm/día)</div>`;
  const ba = document.createElement("div"); a.appendChild(ba);
  barChart(ba, { x: dias.map((d, i) => i), vals: st, color: "#0f6e7a", name: nombreEst(s), unit: "mm", xfmt: i => fechaLarga(dias[i]), xticks: ticksFecha(dias), h: 200, markers: [{ name: REF_NAME.costa, color: ZONA.costa_baja.color, vals: rc }, { name: REF_NAME.interior, color: ZONA.interior.color, vals: ri }] });
  b.innerHTML = `<h3>Acumulado del período</h3><div class="cap">Suma de los días con dato; un tramo plano largo puede ser un hueco de datos</div>`;
  const bb = document.createElement("div"); b.appendChild(bb);
  const cum = a => { let c = 0; return a.map(x => (c += x ?? 0)); };
  lineChart(bb, { x: dias.map((d, i) => i), series: [{ name: nombreEst(s), color: "#0f6e7a", vals: cum(st) }, { name: REF_NAME.costa, color: ZONA.costa_baja.color, vals: cum(rc) }, { name: REF_NAME.interior, color: ZONA.interior.color, vals: cum(ri) }], unit: "mm", dec: 1, xfmt: i => fechaLarga(dias[i]), xticks: ticksFecha(dias), h: 200 });
}

// ---------------------------------------------------------------- gráficos SVG (con tooltip al pasar el cursor)
const tt = $("tt");
function showTT(ev, html) { tt.innerHTML = html; tt.style.display = "block"; tt.style.left = Math.min(ev.clientX + 14, innerWidth - tt.offsetWidth - 8) + "px"; tt.style.top = Math.min(ev.clientY + 14, innerHeight - tt.offsetHeight - 8) + "px"; }
function hideTT() { tt.style.display = "none"; }
const NS = "http://www.w3.org/2000/svg";
function svgEl(tag, at, parent) { const e = document.createElementNS(NS, tag); for (const k in at) e.setAttribute(k, at[k]); if (parent) parent.appendChild(e); return e; }
function scaleY(vals, opts) {
  let mn = Math.min(...vals), mx = Math.max(...vals); if (opts.zero) { mn = Math.min(mn, 0); mx = Math.max(mx, 0); }
  if (!isFinite(mn)) { mn = 0; mx = 1; } if (mx === mn) mx = mn + 1;
  const raw = (mx - mn) / 4, p = Math.pow(10, Math.floor(Math.log10(raw))), st = [1, 2, 2.5, 5, 10].map(k => k * p).find(k => k >= raw);
  return { lo: Math.floor(mn / st) * st, hi: Math.ceil(mx / st) * st, st };
}
function frame(el, o, yr) {
  const W = o.w || Math.max(280, el.clientWidth || el.parentElement.clientWidth || 400), H = o.h || 200, m = { l: 40, r: 76, t: 8, b: 22 };
  const svg = svgEl("svg", { class: "ch", viewBox: `0 0 ${W} ${H}`, role: "img" }, el);
  const n = o.x.length, X = i => m.l + (n <= 1 ? 0 : i / (n - 1)) * (W - m.l - m.r), Y = v => m.t + (1 - (v - yr.lo) / (yr.hi - yr.lo)) * (H - m.t - m.b);
  (o.shade || []).forEach(([a, b]) => svgEl("rect", { x: X(a), y: m.t, width: X(b) - X(a), height: H - m.t - m.b, fill: "#f3f2ee" }, svg));
  for (let v = yr.lo; v <= yr.hi + 1e-9; v += yr.st) { svgEl("line", { x1: m.l, x2: W - m.r, y1: Y(v), y2: Y(v), class: Math.abs(v) < 1e-9 && o.zero ? "zero" : "gl" }, svg); const t = svgEl("text", { x: m.l - 6, y: Y(v) + 3.5, "text-anchor": "end", class: "ax" }, svg); t.textContent = o.signed ? fmtS(v, yr.st < 1 ? 1 : 0) : fmt(v, yr.st < 1 ? 1 : 0); }
  (o.xticks || []).forEach(tk => { const t = svgEl("text", { x: X(tk.i), y: H - 6, "text-anchor": "middle", class: "ax" }, svg); t.textContent = tk.l; });
  return { svg, W, H, m, X, Y, n };
}
function lineChart(el, o) {
  el.innerHTML = "";
  if (o.series.length > 1) { const k = document.createElement("div"); k.className = "key"; k.innerHTML = o.series.map(s => `<span><i style="background:${s.color}"></i>${s.name}</span>`).join(""); el.appendChild(k); }
  const all = o.series.flatMap(s => [...s.vals, ...(s.band ? [...s.band[0], ...s.band[1]] : [])]).filter(v => v != null && isFinite(v));
  const yr = scaleY(all, o), F = frame(el, o, yr), { svg, X, Y } = F;
  o.series.forEach(s => {
    if (s.band) { const up = [], dn = []; s.vals.forEach((v, i) => { if (s.band[0][i] != null && s.band[1][i] != null) { up.push(`${X(i)},${Y(s.band[1][i])}`); dn.unshift(`${X(i)},${Y(s.band[0][i])}`); } }); svgEl("polygon", { points: [...up, ...dn].join(" "), fill: s.color, opacity: 0.13 }, svg); }
    let d = "", pen = false; s.vals.forEach((v, i) => { if (v == null || !isFinite(v)) { pen = false; return; } d += (pen ? "L" : "M") + X(i) + "," + Y(v); pen = true; });
    svgEl("path", { d, fill: "none", stroke: s.color, "stroke-width": s.width || 2, "stroke-linejoin": "round", "stroke-linecap": "round" }, svg);
  });
  const labs = o.series.map(s => { let li = s.vals.length - 1; while (li > 0 && (s.vals[li] == null || !isFinite(s.vals[li]))) li--; return s.vals[li] == null ? null : { x: X(li) + 5, y: Y(s.vals[li]) + 3.5, t: s.name.split(" (")[0].slice(0, 15) }; }).filter(Boolean).sort((a, b) => a.y - b.y);
  for (let k = 1; k < labs.length; k++) if (labs[k].y - labs[k - 1].y < 12) labs[k].y = labs[k - 1].y + 12;
  if (labs.length <= 4) labs.forEach(l => { const t = svgEl("text", { x: l.x, y: l.y, fill: "#1d2326", "font-size": "10.5" }, svg); t.textContent = l.t; });
  (o.notes || []).forEach(nt => { const t = svgEl("text", { x: X(nt.i), y: F.m.t + 11, "text-anchor": "middle", fill: "#7a4a12", "font-size": "10" }, svg); t.textContent = nt.t; });
  hover(F, i => `<b>${o.xfmt(o.x[i])}</b><br>` + o.series.map(s => `<span class="dot" style="background:${s.color}"></span>${s.name}: <b>${o.signed ? fmtS(s.vals[i], o.dec) : fmt(s.vals[i], o.dec)}</b> ${o.unit}`).join("<br>"));
}
function barChart(el, o) {
  el.innerHTML = "";
  if (o.markers) { const k = document.createElement("div"); k.className = "key"; k.innerHTML = `<span><i class="sq" style="background:${o.color}"></i>${o.name || "Estación"}</span>` + o.markers.map(m => `<span><i class="sq" style="background:${m.color};border-radius:50%"></i>${m.name}</span>`).join(""); el.appendChild(k); }
  const all = [...o.vals, ...(o.markers || []).flatMap(m => m.vals)].filter(v => v != null); all.push(0);
  const yr = scaleY(all, { zero: true }), F = frame(el, o, yr), { svg, X, Y, W, m, n } = F;
  const bw = Math.max(1, (W - m.l - m.r) / n - 2);
  o.vals.forEach((v, i) => { if (v == null || v <= 0) return; svgEl("rect", { x: X(i) - bw / 2, y: Y(v), width: bw, height: Math.max(0, Y(0) - Y(v)), fill: o.color, rx: Math.min(2, bw / 2) }, svg); });
  (o.markers || []).forEach(mk => mk.vals.forEach((v, i) => { if (v == null || v <= 0) return; svgEl("circle", { cx: X(i), cy: Y(v), r: 3.2, fill: mk.color, stroke: "#fff", "stroke-width": 1.5 }, svg); }));
  hover(F, i => `<b>${o.xfmt(o.x[i])}</b><br>${o.name || "Lluvia"}: <b>${fmt(o.vals[i], 1)}</b> ${o.unit}` + (o.markers || []).map(mk => `<br><span class="dot" style="background:${mk.color}"></span>${mk.name}: ${fmt(mk.vals[i], 1)} ${o.unit}`).join(""));
}
function hover(F, html) {
  const { svg, X, H, m, n, W } = F;
  const cross = svgEl("line", { y1: m.t, y2: H - m.b, stroke: "#9aa0a4", "stroke-width": 1, visibility: "hidden" }, svg);
  const hit = svgEl("rect", { x: m.l, y: 0, width: W - m.l - m.r, height: H, fill: "transparent" }, svg);
  hit.addEventListener("mousemove", ev => { const r = svg.getBoundingClientRect(), x = (ev.clientX - r.left) * (W / r.width); const i = Math.max(0, Math.min(n - 1, Math.round((x - m.l) / ((W - m.l - m.r) / Math.max(1, n - 1))))); cross.setAttribute("x1", X(i)); cross.setAttribute("x2", X(i)); cross.setAttribute("visibility", "visible"); showTT(ev, html(i)); });
  hit.addEventListener("mouseleave", () => { cross.setAttribute("visibility", "hidden"); hideTT(); });
}

// ---------------------------------------------------------------- controles
function buildMom() {
  const ms = momentos(state.v); if (!ms.some(m => m.k === state.mom)) state.mom = "ultimo";
  $("momSeg").innerHTML = ms.map(m => `<button data-m="${m.k}" class="${m.k === state.mom ? "on" : ""}">${m.l}</button>`).join("");
  $("fecha").disabled = $("prevDay").disabled = $("nextDay").disabled = state.mom === "ultimo";
  $("icuOpts").hidden = state.v !== "icu";
}
function setTab(t) {
  state.tab = t;
  document.querySelectorAll("#tabs button").forEach(b => b.classList.toggle("on", b.dataset.t === t));
  ["mapa", "icu", "olas", "pp", "met"].forEach(k => $("p-" + k).hidden = k !== t);
  $("doc").classList.toggle("on", t === "met");
  $("map").style.display = t === "met" ? "none" : "";
  $("charts").className = (t === "mapa" || t === "met") ? "" : "on";   // antes de encuadrar el mapa
  if (limiteLayer) (t === "mapa" ? limiteLayer.addTo(map) : map.removeLayer(limiteLayer));
  showManzanas(state.mz);
  if (t === "met") { $("doc").innerHTML = window.METODOLOGIA_HTML || ""; return; }
  setTimeout(() => {
    render();                 // primero se dibujan los gráficos (fijan la altura del panel)
    map.invalidateSize();     // luego el mapa toma su tamaño real y se encuadra
    if (t === "mapa") map.fitBounds(L.geoJSON(D.area.buffer).getBounds(), { padding: [6, 6] });
    else map.fitBounds(L.latLngBounds(D.estaciones.filter(s => !s.fuera).map(s => [s.lat, s.lon])), { padding: [28, 28] });
  }, 0);
}
function render() { ({ mapa: renderMapa, icu: renderICU, olas: renderOlas, pp: renderPP })[state.tab]?.(); }
const segClick = (id, fn) => $(id).addEventListener("click", e => { const b = e.target.closest("button"); if (!b) return; $(id).querySelectorAll("button").forEach(x => x.classList.toggle("on", x === b)); fn(b); });
$("tabs").onclick = e => { const b = e.target.closest("button"); if (b) setTab(b.dataset.t); };
segClick("varSeg", b => { state.v = b.dataset.v; buildMom(); render(); });
$("momSeg").onclick = e => { const b = e.target.closest("button"); if (!b) return; const k = b.dataset.m; state.mom = isNaN(+k) ? k : +k; buildMom(); render(); };
segClick("metSeg", b => { state.k = b.dataset.k; render(); });
segClick("baseSeg", b => { setBasemap(b.dataset.b); render(); });
segClick("icuSeg", b => { state.w = b.dataset.w; render(); });
segClick("olaSeg", b => { state.o = b.dataset.o; state.olaDia = null; render(); });
segClick("olaVistaSeg", b => { state.olaVista = b.dataset.x; render(); });
$("olaTop").addEventListener("click", e => { const b = e.target.closest("button"); if (b) { state.olaDia = b.dataset.d; render(); } });
$("olaFecha").onchange = e => { if (e.target.value) { state.olaDia = e.target.value; render(); } };
const shiftOla = n => { const k = D.olas.dias.indexOf(state.olaDia) + n; if (k >= 0 && k < D.olas.dias.length) { state.olaDia = D.olas.dias[k]; render(); } };
$("olaPrev").onclick = () => shiftOla(-1); $("olaNext").onclick = () => shiftOla(1);
$("fecha").onchange = e => { if (e.target.value) { state.date = e.target.value; render(); } };
const shift = n => { const i = D.diario.dias.indexOf(state.date) + n; if (i >= 0 && i < D.diario.dias.length) { state.date = D.diario.dias[i]; $("fecha").value = state.date; render(); } };
$("prevDay").onclick = () => shift(-1); $("nextDay").onclick = () => shift(1);
$("bandChk").onchange = e => { state.bands = e.target.checked; render(); };
$("ptsChk").onchange = e => { state.pts = e.target.checked; render(); };
$("mzChk").onchange = e => showManzanas(e.target.checked);
$("trendChk").onchange = e => { state.trend = e.target.checked; render(); };
let rz; addEventListener("resize", () => { clearTimeout(rz); rz = setTimeout(() => { if (state.tab === "icu") renderICUCharts(); if (state.tab === "pp") renderPPCharts(); if (state.tab === "olas") renderOlaCharts(); }, 200); });

(async function init() {
  try { await load(); } catch (e) { $("status").textContent = "No se pudieron cargar los datos."; console.error(e); return; }
  setBasemap(state.b);
  limiteLayer = L.geoJSON(D.area.limite, { pane: "mz", interactive: false, style: { color: "#3b3f42", weight: 1.6, opacity: 0.9, fill: false } }).addTo(map);
  map.fitBounds(L.geoJSON(D.area.buffer).getBounds(), { padding: [6, 6] });
  if (!D.ultimo) state.mom = 20;
  buildMom(); render(); loadMz();
})();
