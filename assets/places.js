// Спільний сервіс населених пунктів і нормативних характеристик місцевості.
// Сторінки беруть місто, його код і нормативні значення лише звідси. Таблиці лежать у data/library/, тут копій немає.
const VKPlaces = (() => {
  "use strict";
  const root = new URL("../", document.currentScript.src);
  const DSTU27 = "ДСТУ-Н Б В.1.1-27:2010";
  // ID, дата звірки і стан набору такі самі, як у data/library/catalog.csv; це перевіряє tests/places.test.mjs.
  const DATASETS = {
    rain: { id: "DBN75-RAIN", verified: "2026-12-28", status: "partially_verified", file: "data/library/normative/dbn-v2-5-75-tables-a1-a9-rainfall.csv", document: "ДБН В.2.5-75:2013 зі Зміною № 1", url: "https://e-construction.gov.ua/laws_detail/3871703014750291581" },
    precipitation: { id: "DSTU27-T29", verified: "2026-12-28", status: "partially_verified", file: "data/library/normative/dstu-n-b-v1-1-27-table-29-precipitation.csv", document: DSTU27 },
    snow: { id: "DSTU27-T29-SNOW", verified: "2026-12-28", status: "partially_verified", file: "data/library/normative/dstu-n-b-v1-1-27-table-29-snow-cover.csv", document: DSTU27 },
    archClimate: { id: "GEO-ARCH-CLIMATE", verified: "2026-12-28", status: "partially_verified", file: "data/library/geography/arch-climate-zones.geojson", document: DSTU27, url: "https://e-construction.gov.ua/laws_detail/3874277768581612585" },
    cClim: { id: "GEO-CCLIM", verified: "2026-12-28", status: "partially_verified", file: "data/library/geography/c-clim-zones.geojson", document: "ДБН В.2.5-75:2013 зі Зміною № 1", url: "https://e-construction.gov.ua/laws_detail/3871703014750291581" },
    outline: { id: "GEO-UA-OUTLINE", verified: "2026-12-28", status: "partially_verified", file: "data/library/geography/ukraine-outline.geojson" },
    links: { id: "GEO-RAIN-KATOTTG", verified: "2026-12-28", status: "partially_verified", file: "data/library/geography/dbn75-rain-katottg.csv" },
    links27: { id: "GEO-DSTU27-KATOTTG", verified: "2026-12-28", status: "partially_verified", file: "data/library/geography/dstu27-katottg.csv" },
    places: { id: "GEO-KATOTTG", verified: "2026-12-28", status: "partially_verified", file: "data/library/geography/katottg-places.csv" },
  };
  const CATEGORIES = { M: "місто", X: "селище", C: "село", K: "місто зі спеціальним статусом" };
  const RANK = { K: 0, M: 0, X: 1, C: 2 };

  function parseCsv(text) {
    const rows = [[""]];
    let quoted = false;
    for (let i = text.charCodeAt(0) === 0xfeff ? 1 : 0; i < text.length; i++) {
      const c = text[i], row = rows[rows.length - 1];
      if (quoted) { if (c !== '"') row[row.length - 1] += c; else if (text[i + 1] === '"') { row[row.length - 1] += '"'; i++; } else quoted = false; }
      else if (c === '"') quoted = true;
      else if (c === ",") row.push("");
      else if (c === "\n") rows.push([""]);
      else if (c !== "\r") row[row.length - 1] += c;
    }
    const [head, ...body] = rows;
    return body.filter((r) => r.length === head.length).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i]])));
  }
  // Назви порівнюємо без апострофів, дефісів і великих літер.
  const clean = (s) => s.toLowerCase().replace(/['`ʼ’«»]/g, "").replace(/[-–]/g, " ").replace(/\s+/g, " ").trim();
  const number = (s) => (s === "" || s === "—" ? null : Number(s));

  // Кожен файл завантажується один раз і лише тоді, коли потрібен. Після невдачі можна спробувати знову.
  const loading = {};
  function once(name, load) {
    return loading[name] ??= load().catch((e) => { delete loading[name]; throw e; });
  }
  async function file(name) {
    const response = await fetch(new URL(DATASETS[name].file, root));
    if (!response.ok) throw new Error(`${DATASETS[name].id}: ${response.status}`);
    return response;
  }
  async function table(name) {
    const rows = parseCsv(await (await file(name)).text());
    if (!rows.length) throw new Error(`${DATASETS[name].id}: порожньо`);
    return rows;
  }

  /* ---------- Таблиці А.1 і А.9 ДБН В.2.5-75 ---------- */

  // inA1: запис має q₂₀ і всі n. a9: undefined, якщо пункту немає в таблиці А.9, і null, якщо там прочерк.
  const rainRecords = () => once("rain", async () => (await table("rain")).map((x) => {
    const r = { name: x.name, currentName: x.current_name, region: x.climate_region, gamma: number(x.gamma), q20: number(x.q20_l_s_ha), mr: number(x.mr), n1: number(x.n1), n2: number(x.n2), n3: number(x.n3), n4: number(x.n4) };
    return { ...r, inA1: [r.q20, r.n1, r.n2, r.n3, r.n4].every((v) => v > 0), a9: x.a9_max_mm_day === "" ? undefined : number(x.a9_max_mm_day),
      lat: number(x.lat), lon: number(x.lon), source: x.coordinate_source, match: x.match_method, onMap: x.on_map === "yes" };
  }));
  const recordName = (r) => r.currentName && clean(r.currentName) !== clean(r.name) ? `${r.name} (${r.currentName})` : r.name;

  // Пункти таблиці А.1 за абеткою, лише з параметрами дощу.
  async function rainCities() {
    return (await rainRecords()).filter((r) => r.inA1).map(({ name, currentName, region, gamma, q20, mr, n1, n2, n3, n4 }) => ({ name, currentName, region, gamma, q20, mr, n1, n2, n3, n4, find: clean(`${name} ${currentName} ${region}`) }))
      .sort((a, b) => a.name.localeCompare(b.name, "uk"));
  }

  /* ---------- Населені пункти за КАТОТТГ ---------- */

  const places = () => once("places", async () => {
    const units = new Map(), list = [];
    // Код області займає перші 4 знаки коду, району 6, громади 9.
    for (const x of await table("places")) {
      if (x.category === "O") units.set(x.code.slice(0, 4), x.name === "Автономна Республіка Крим" ? x.name : `${x.name} область`);
      else if (x.category === "P") units.set(x.code.slice(0, 6), `${x.name} район`);
      else if (x.category === "H") units.set(x.code.slice(0, 9), `${x.name} громада`);
      else list.push(x);
    }
    const byCode = new Map();
    for (const x of list) {
      const special = x.category === "K", part = (n) => (special ? "" : units.get(x.code.slice(0, n)) ?? "");
      const p = { code: x.code, name: x.name, category: CATEGORIES[x.category], region: part(4), raion: part(6), hromada: part(9), lat: number(x.lat), lon: number(x.lon) };
      byCode.set(x.code, { place: p, name: clean(x.name), all: clean(`${x.name} ${p.region} ${p.raion} ${p.hromada}`), rank: RANK[x.category] });
    }
    return byCode;
  });
  const place = async (code) => (await places()).get(code)?.place ?? null;

  // Пошук за назвою; область, район чи громаду можна дописати через кому або пробіл.
  // exact: назва пункту збігається з уведеною.
  async function find(query, limit = 30) {
    const text = clean(query.replace(/,/g, " ")), words = text.split(" ").filter(Boolean), name = clean(query.split(",")[0]);
    if (!words.length) return [];
    const order = (x) => (x.name === name ? 0 : name.startsWith(`${x.name} `) ? 1 : x.name.startsWith(name) ? 2 : 3);
    return [...(await places()).values()].filter((x) => words.every((w) => x.all.includes(w))).map((x) => ({ x, order: order(x) }))
      .sort((a, b) => a.order - b.order || a.x.rank - b.x.rank || a.x.name.localeCompare(b.x.name, "uk") || a.x.all.localeCompare(b.x.all, "uk"))
      .slice(0, limit).map(({ x, order }) => ({ place: x.place, exact: order < 2 }));
  }
  const describe = (p) => [p.category, p.hromada, p.raion, p.region].filter(Boolean).join(", ");
  const label = (p) => [p.name, p.raion, p.region].filter(Boolean).join(", ");

  // Відстань по прямій, км.
  function distanceKm(lat1, lon1, lat2, lon2) {
    const rad = Math.PI / 180, a = Math.sin((lat2 - lat1) * rad / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin((lon2 - lon1) * rad / 2) ** 2;
    return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  // Найближчі до точки населені пункти: з них користувач вибирає свій.
  async function around(lat, lon, limit = 6) {
    const found = [];
    for (const { place } of (await places()).values()) {
      // Груба перевірка за градусами дешевша за відстань, а пунктів майже 30 тисяч.
      if (place.lat === null || Math.abs(place.lat - lat) > 0.6 || Math.abs(place.lon - lon) > 0.9) continue;
      found.push({ place, distanceKm: distanceKm(lat, lon, place.lat, place.lon) });
    }
    return found.sort((a, b) => a.distanceKm - b.distanceKm).slice(0, limit);
  }

  /* ---------- Таблиця 29 ДСТУ-Н Б В.1.1-27 ---------- */

  const MONTHS = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII"];
  // Опади й дні зі сніговим покривом надруковано в одній таблиці, але це дві окремі характеристики.
  // Координати запису: пункт, з яким його пов'язано. Метеостанція могла стояти не в центрі пункту.
  const table29 = (name, unit) => once(name, async () => {
    const [rows, links, known] = await Promise.all([table(name), once("links27", () => table("links27")), places()]);
    return rows.map((x) => {
      const link = links.find((l) => l.name === x.name && l.region === x.region), at = known.get(link?.katottg_code)?.place;
      return { name: x.name, currentName: x.current_name, region: x.region, note: x.note ?? "", lat: at?.lat ?? null, lon: at?.lon ?? null,
        ...Object.fromEntries(MONTHS.map((_, i) => [`m${i + 1}`, number(x[`m${i + 1}_${unit}`])])), ...("year_mm" in x && { year: number(x.year_mm) }) };
    });
  });

  /* ---------- Райони з нормативних рисунків ---------- */

  const outline = () => once("outline", async () => JSON.parse(await (await file("outline")).text()));
  // Шар містить накреслені межі (border) і райони (zone). Опис формату: data/library/geography/README.md.
  const zoneLayer = (name) => once(name, async () => {
    const { vk, features } = JSON.parse(await (await file(name)).text());
    const kind = (k) => features.filter((x) => x.properties.kind === k);
    return { ...vk, borders: kind("border").map((x) => ({ between: x.properties.between, line: x.geometry.coordinates })),
      zones: kind("zone").map((x) => ({ value: x.properties.value, geometry: x.geometry, polygons: x.geometry.type === "Polygon" ? [x.geometry.coordinates] : x.geometry.coordinates })) };
  });
  function inside(polygons, lon, lat) {
    let odd = false;
    for (const rings of polygons) for (const ring of rings) for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [x1, y1] = ring[i], [x2, y2] = ring[j];
      if ((y1 > lat) !== (y2 > lat) && lon < (x2 - x1) * (lat - y1) / (y2 - y1) + x1) odd = !odd;
    }
    return odd;
  }
  // Найменша відстань від точки до ламаної, км. На таких відстанях досить плоского наближення навколо точки.
  function lineDistanceKm(line, lon, lat) {
    const ky = 6371 * Math.PI / 180, kx = ky * Math.cos(lat * Math.PI / 180);
    let best = Infinity;
    for (let i = 1; i < line.length; i++) {
      const ax = (line[i - 1][0] - lon) * kx, ay = (line[i - 1][1] - lat) * ky, dx = (line[i][0] - line[i - 1][0]) * kx, dy = (line[i][1] - line[i - 1][1]) * ky;
      const t = Math.min(1, Math.max(0, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)));
      best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy));
    }
    return best;
  }
  // Контур України спрощено, тому пункт на узбережжі чи кордоні може опинитися трохи поза ним.
  const OUTLINE_KM = 5;
  function zoneAt(layer, lat, lon) {
    const own = layer.zones.find((z) => inside(z.polygons, lon, lat));
    if (own) return own.value;
    const [near] = layer.zones.map((z) => ({ value: z.value, km: Math.min(...z.polygons.flat().map((ring) => lineDistanceKm(ring, lon, lat))) })).sort((a, b) => a.km - b.km);
    return near.km <= OUTLINE_KM ? near.value : null;
  }
  const km = (value) => `${value < 10 ? value.toFixed(1).replace(".", ",") : Math.round(value)} км`;
  // Район місця. Без точки будівництва: район, прочитаний для міста з рисунка норми, а для решти пунктів за точкою пункту.
  // Із точкою будівництва (point): лише за її координатами, центр пункту її не замінює. Рисунок норми тоді служить перевіркою.
  // Повертає один район (confirmed) або кілька можливих (check), з яких вибирає інженер. basis: на чому ґрунтується відповідь.
  function zonesOf(layer, place, point) {
    const read = layer.readFromFigure[place?.code], at = point ?? place, basis = point ? "за координатами точки будівництва" : read ? "прочитано з рисунка норми для міста" : "за точкою населеного пункту";
    if (!point && read) return read.length === 1 ? { status: "confirmed", basis, values: read, note: "Місто нанесено на рисунок норми, район прочитано з нього." }
      : { status: "check", basis, values: read, note: "На рисунку норми місто стоїть на самій межі районів." };
    if (typeof at?.lat !== "number") return { basis: "", values: [], note: "У довіднику немає координат цього пункту. Покажіть точку будівництва на карті." };
    const own = zoneAt(layer, at.lat, at.lon);
    if (own === null) return { basis, values: [], note: "Точка поза межами нормативної карти." };
    const strip = layer.accuracy.stripKm, near = layer.borders.map((b) => ({ ...b, km: lineDistanceKm(b.line, at.lon, at.lat) })).filter((b) => b.km < strip), conflict = Boolean(read) && !read.includes(own);
    const name = (values) => values.map((x) => x.replace(".", ",")).join(" або "), distance = near.length ? Math.min(...near.map((b) => b.km)) : null;
    const edge = near.length ? `До межі районів приблизно ${km(distance)}, а похибка схематичної карти до ${strip} км.` : `До межі понад ${strip} км.`;
    const figure = !read ? "" : conflict ? ` Суперечність: за координатами точки будівництва ${name([own])}, а для міста ${place.name} на рисунку норми ${name(read)}.` : ` Для міста ${place.name} на рисунку норми ${name(read)}.`;
    if (!near.length && !conflict) return { status: "confirmed", basis, conflict, values: [own], note: edge + figure };
    return { status: "check", basis, conflict, values: [...new Set([own, ...near.flatMap((b) => b.between), ...(conflict ? read : [])])], distanceKm: distance, note: edge + figure };
  }

  /* ---------- Нормативний профіль ---------- */

  // Кожна характеристика має власне джерело, одиницю, ID набору та дату його звірки; в один набір їх не зведено.
  // records і links: запис таблиці, пов'язаний із пунктом. layer: район з оцифрованого рисунка.
  const rainLinks = () => once("links", () => table("links")), links27 = () => once("links27", () => table("links27"));
  const byName = (r, l) => r.name === l.name && r.region === (l.climate_region ?? l.region);
  const months = (unit) => MONTHS.map((x, i) => [`m${i + 1}`, x, unit]);
  const CHARACTERISTICS = [
    { id: "arch-climate", title: "Архітектурно-будівельний кліматичний район", clause: "рисунок 1; те саме креслення: ДБН Б.2.2-12:2019, додаток Б", dataset: "archClimate" },
    { id: "c-clim", title: "Географічний параметр C_clim", clause: "рисунок 1", dataset: "cClim" },
    { id: "rain-a1", title: "Параметри дощу", clause: "таблиця А.1", dataset: "rain", records: rainRecords, links: rainLinks, has: (r) => r.inA1, params: [
      ["q20", "q₂₀", "л/(с·га)"], ["n1", "n₁", ""], ["n2", "n₂", ""], ["n3", "n₃", ""], ["n4", "n₄", ""], ["gamma", "γ", ""], ["mr", "mᵣ", ""]] },
    { id: "rain-a9", title: "Найбільша добова кількість опадів", clause: "таблиця А.9", dataset: "rain", records: rainRecords, links: rainLinks, has: (r) => typeof r.a9 === "number", params: [["a9", "Hₘₐₓ", "мм/добу"]] },
    { id: "precipitation", title: "Опади за рік і за місяцями", clause: "таблиця 29", dataset: "precipitation", records: () => table29("precipitation", "mm"), links: links27, has: () => true, params: [["year", "за рік", "мм"], ...months("мм")] },
    { id: "snow-days", title: "Дні зі сніговим покривом за місяцями", clause: "таблиця 29", dataset: "snow", records: () => table29("snow", "days"), links: links27, has: () => true, params: months("дні") },
  ];
  const about = ({ id, title, clause, dataset }) => {
    const { id: datasetId, verified, status, document, url } = DATASETS[dataset];
    return { id, title, dataset: datasetId, datasetStatus: status, verified, document, clause, url };
  };
  const valuesOf = (c, record) => c.params.map(([key, symbol, unit]) => ({ key, symbol, unit, value: record[key] ?? null }));

  // found: значення для місця. status: confirmed або check (вибір має підтвердити інженер). note: чому саме так або чому нічого немає.
  // point: {lat, lon} точки будівництва. ids: лише потрібні характеристики, щоб не завантажувати решту.
  async function profile(code, { point = null, ids = null } = {}) {
    const here = await place(code);
    return Promise.all(CHARACTERISTICS.filter((c) => !ids || ids.includes(c.id)).map(async (c) => {
      if (!c.records) {
        const layer = await zoneLayer(c.dataset), { status, basis, conflict = false, values, note, distanceKm: distance } = zonesOf(layer, here, point);
        return { ...about(c), kind: "zone", basis, conflict, note, distanceKm: distance ?? null, found: values.map((value) => ({ name: value.replace(".", ","), region: "", status, note, value })) };
      }
      const [records, links] = await Promise.all([c.records(), c.links()]);
      const found = links.filter((l) => l.katottg_code === code).flatMap((l) => records.filter((r) => byName(r, l) && c.has(r)).map((r) => ({ name: recordName(r), region: r.region, status: l.status, note: l.note || r.note || "", value: `${r.name}|${r.region}`, values: valuesOf(c, r) })));
      return { ...about(c), kind: "record", note: found.length ? "" : `У ${c.clause.replace("таблиця", "таблиці")} цього пункту немає.`, found };
    }));
  }
  // Найближчі записи таблиці з координатами. Це підказка: жоден не вибирається сам, рішення за інженером.
  async function nearest(id, { lat, lon }, limit = 3) {
    const c = CHARACTERISTICS.find((x) => x.id === id);
    if (!c?.records || typeof lat !== "number") return [];
    return (await c.records()).filter((r) => c.has(r) && r.lat !== null).map((r) => ({ name: recordName(r), region: r.region, lat: r.lat, lon: r.lon, distanceKm: distanceKm(lat, lon, r.lat, r.lon), value: `${r.name}|${r.region}`, values: valuesOf(c, r) }))
      .sort((a, b) => a.distanceKm - b.distanceKm).slice(0, limit);
  }

  return { DATASETS, MONTHS, parseCsv, clean, distanceKm, formatKm: km, rainRecords, rainCities, recordName, places, place, find, around, describe, label, outline, zoneLayer, zoneAt, zonesOf, records: (id) => CHARACTERISTICS.find((x) => x.id === id).records(), profile, nearest };
})();
