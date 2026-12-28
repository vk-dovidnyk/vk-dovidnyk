// Спільний сервіс населених пунктів і нормативних характеристик місцевості.
// Сторінки беруть місто, його код і нормативні значення лише звідси. Таблиці лежать у data/library/, тут копій немає.
const VKPlaces = (() => {
  "use strict";
  const root = new URL("../", document.currentScript.src);
  // ID і дата звірки набору такі самі, як у data/library/catalog.csv; це перевіряє tests/places.test.mjs.
  const DATASETS = {
    rain: { id: "DBN75-RAIN", verified: "2026-12-28", file: "data/library/normative/dbn-v2-5-75-tables-a1-a9-rainfall.csv", document: "ДБН В.2.5-75:2013 зі Зміною № 1", url: "https://e-construction.gov.ua/laws_detail/3871703014750291581" },
    links: { id: "GEO-RAIN-KATOTTG", verified: "2026-12-28", file: "data/library/geography/dbn75-rain-katottg.csv" },
    places: { id: "GEO-KATOTTG", verified: "2026-12-28", file: "data/library/geography/katottg-places.csv" },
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
  async function table(name) {
    const response = await fetch(new URL(DATASETS[name].file, root));
    if (!response.ok) throw new Error(`${DATASETS[name].id}: ${response.status}`);
    const rows = parseCsv(await response.text());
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

  /* ---------- Нормативний профіль ---------- */

  // Кожна характеристика має власне джерело, одиницю, ID набору та дату його звірки; в один набір їх не зведено.
  const CHARACTERISTICS = [
    { id: "rain-a1", title: "Параметри дощу", clause: "таблиця А.1", has: (r) => r.inA1, params: [
      ["q20", "q₂₀", "л/(с·га)"], ["n1", "n₁", ""], ["n2", "n₂", ""], ["n3", "n₃", ""], ["n4", "n₄", ""], ["gamma", "γ", ""], ["mr", "mᵣ", ""]] },
    { id: "rain-a9", title: "Найбільша добова кількість опадів", clause: "таблиця А.9", has: (r) => typeof r.a9 === "number", params: [["a9", "Hₘₐₓ", "мм/добу"]] },
  ];
  // Записи таблиці, пов'язані з пунктом. status: confirmed (той самий пункт) або check (зв'язок має підтвердити інженер).
  async function profile(code) {
    const [records, links] = await Promise.all([rainRecords(), once("links", () => table("links"))]);
    const mine = links.filter((l) => l.katottg_code === code);
    return CHARACTERISTICS.map(({ id, title, clause, has, params }) => {
      const found = mine.flatMap((l) => records.filter((r) => r.name === l.name && r.region === l.climate_region && has(r)).map((record) => ({ record, status: l.status, note: l.note })));
      const { id: dataset, verified, document, url } = DATASETS.rain;
      return { id, title, dataset, verified, document, clause, url, found: found.map(({ record, status, note }) => ({ name: recordName(record), region: record.region, status, note,
        values: params.map(([key, symbol, unit]) => ({ key, symbol, unit, value: record[key] })) })) };
    });
  }

  return { DATASETS, parseCsv, clean, distanceKm, rainRecords, rainCities, recordName, places, place, find, describe, label, profile };
})();
