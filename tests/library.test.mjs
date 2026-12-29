// Перевірка бібліотеки інженерних даних: каталог, файли, посилання та вбудовані у сторінки копії таблиць.
// Запуск: node --test tests/library.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import vm from "node:vm";
import zlib from "node:zlib";

const root = new URL("../", import.meta.url);
const read = (path) => readFileSync(new URL(path, root), "utf8").replace(/^\uFEFF/, "");
const exists = (path) => existsSync(new URL(path, root));
const LIB = "data/library/";

// CSV з лапками. Повертає рядки як об'єкти за назвами колонок.
function parseCsv(text, delimiter = ",") {
  const rows = [[""]];
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i], row = rows.at(-1);
    if (quoted) {
      if (c !== '"') row[row.length - 1] += c;
      else if (text[i + 1] === '"') { row[row.length - 1] += '"'; i++; }
      else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === delimiter) row.push("");
    else if (c === "\n") rows.push([""]);
    else if (c !== "\r") row[row.length - 1] += c;
  }
  if (rows.at(-1).length === 1 && rows.at(-1)[0] === "") rows.pop();
  const [head, ...body] = rows;
  return body.map((cells) => Object.fromEntries(head.map((name, i) => [name, cells[i] ?? ""])));
}
const lib = (path) => parseCsv(read(LIB + path));
const num = (s) => (s === "" ? null : Number(s));
const list = (s) => s.split("; ").filter(Boolean);
const catalog = lib("catalog.csv");

// Виконує фрагмент сторінки від позначки from до позначки to і повертає названі змінні.
function pick(path, from, to, names) {
  const text = read(path), start = text.indexOf(from), end = text.indexOf(to, start);
  assert.ok(start >= 0 && end > start, `${path}: не знайдено фрагмент «${from}»`);
  return JSON.parse(vm.runInNewContext(`${text.slice(start, end)}\nJSON.stringify({${names}})`));
}
const WP = "calculators/water-pressure.html", SEWER = "calculators/sewer-hydraulics.html";
const WATER = "calculators/water-consumption-dbn-64.html", TABLES = "reference/pipe-tables.html";
const CORE = "assets/water-consumption-core.js";
const JS = "assets/hydraulic-reference-tables.js";
const pressure = pick(WP, "// ЯДРО: початок", "// ЯДРО: кінець", "PE_DATA,DN_MAP,STEEL_WATER_GAS,STEEL_D8943,DBN,WATER_NU,TABLE_36,USUAL_VELOCITY");
const sewer = pick(SEWER, "const materials = {", "const num=", "materials,pipeData");
const tables = pick(TABLES, "var MP=", "/*MATH*/", "MP,PIPES");

test("каталог: поля, унікальні ID, стани та дати", () => {
  const fields = ["id", "name", "category", "file", "description", "scope", "units", "primary_source", "source_location", "source_version",
    "verification_status", "last_verified", "used_by", "embedded_copies", "notes", "rows"];
  assert.deepEqual(Object.keys(catalog[0]), fields);
  assert.equal(new Set(catalog.map((x) => x.id)).size, catalog.length, "ID повторюються");
  const statuses = ["normative_confirmed", "reference_verified", "partially_verified", "unverified", "owner_decision"];
  for (const x of catalog) {
    for (const f of ["id", "name", "description", "scope", "units", "primary_source"]) assert.ok(x[f], `${x.id}: порожнє поле ${f}`);
    assert.ok(statuses.includes(x.verification_status), `${x.id}: невідомий стан`);
    assert.equal(x.file.split("/")[0], x.category, `${x.id}: категорія не збігається з папкою`);
    if (x.verification_status === "unverified") assert.equal(x.last_verified, "", `${x.id}: дата є, а перевірки не було`);
    else assert.match(x.last_verified, /^\d{4}-\d\d-\d\d$/, `${x.id}: немає дати перевірки`);
  }
});

test("каталог, файли бібліотеки та README відповідають одне одному", () => {
  const files = [];
  (function walk(dir) {
    for (const e of readdirSync(new URL(LIB + dir, root), { withFileTypes: true })) {
      if (e.isDirectory()) walk(`${dir}${e.name}/`);
      else if (!/README|^catalog\.csv$/.test(e.name)) files.push(dir + e.name);
    }
  })("");
  assert.deepEqual(files.sort(), catalog.map((x) => x.file).sort());
  const readme = read(`${LIB}README.md`);
  for (const x of catalog) {
    assert.ok(readme.includes(`| \`${x.id}\` | [${x.name}](${x.file}) |`), `${x.id}: немає в таблиці README`);
    if (x.rows) assert.equal(parseCsv(read(LIB + x.file), x.file.includes("-derived") ? ";" : ",").length, Number(x.rows), `${x.id}: кількість рядків`);
    for (const page of [...list(x.used_by), ...list(x.embedded_copies)]) assert.ok(exists(page), `${x.id}: немає файла ${page}`);
  }
});

test("посилання сторінок на бібліотеку працюють і записані в каталозі", () => {
  const pages = ["index.html", "map.html", "methodology.html"];
  for (const dir of ["calculators/", "reference/", "assets/"])
    for (const name of readdirSync(new URL(dir, root))) if (/\.(html|js)$/.test(name)) pages.push(dir + name);
  let links = 0;
  for (const page of pages) {
    const text = read(page);
    assert.doesNotMatch(text, /wcdbn64-a5a9|href="downloads\//, `${page}: старе розташування даних`);
    for (const [, file] of text.matchAll(/["'](?:\.\.\/)?data\/library\/([^"'?#]+)/g)) {
      const entry = catalog.find((x) => x.file === file);
      assert.ok(entry && exists(LIB + file), `${page}: немає ${file}`);
      assert.ok(list(entry.used_by).includes(page), `${entry.id}: у used_by немає ${page}`);
      links++;
    }
  }
  assert.ok(links >= 7, `знайдено лише ${links} посилань`);
});

test("таблиці А.5–А.9 водоспоживання завантажуються цілими", () => {
  const encoded = read(`${LIB}normative/dbn-v2-5-64-tables-a5-a9.json.gz.b64`).trim();
  const expected = read(WATER).match(/encoded\.length!==(\d+)/);
  assert.equal(encoded.length, Number(expected[1]), "довжина, яку очікує сторінка");
  const { a5, a6a9 } = JSON.parse(zlib.gunzipSync(Buffer.from(encoded, "base64")));
  for (const t of Object.values(a5)) assert.deepEqual([t.n.length, t.q.length, t.v.length, ...new Set(t.v.map((r) => r.length))], [53, 20, 53, 20]);
  assert.equal(Object.keys(a6a9.tables).length, 8);
  for (const t of Object.values(a6a9.tables)) assert.deepEqual([t.length, ...new Set(t.map((r) => r.length))], [91, 6]);
});

test("копії в напірному калькуляторі збігаються з бібліотекою", () => {
  assert.deepEqual(pressure.PE_DATA.map((x) => [x.od_mm, x.sdr, x.wall_mm, x.mass_kg_m]),
    lib("pipes/pe-pressure-dimensions.csv").map((x) => [num(x.OD_mm), x.SDR, num(x.wall_mm_or_range), num(x.mass_kg_m)]));
  assert.deepEqual(pressure.DN_MAP.map((x) => [x.dn, x.inch, x.en, x.waterGas, x.electric, x.pe]),
    lib("pipes/dn-od-mapping.csv").map((x) => [num(x.dn), x.inch, num(x.od_din_en_mm), num(x.od_water_gas_mm), num(x.od_electric_welded_mm), num(x.od_plastic_pe_pp_pvc_mm)]));
  assert.deepEqual(pressure.STEEL_D8943.flatMap((x) => x.wall_options.map((e) => [x.od_mm, e])),
    lib("pipes/steel-dstu-8943-dimensions.csv").map((x) => [num(x.OD_mm), num(x.wall_mm)]));
  assert.deepEqual(pressure.STEEL_WATER_GAS.flatMap((x) => x.wall_options.map((e) => [x.dn, x.od_mm, e, x.wall_labels[e]])),
    lib("pipes/steel-dstu-8936-dimensions.csv").map((x) => [num(x.dn), num(x.OD_mm), num(x.wall_mm), x.series]));
  const k = ["m", "A0", "A1", "C", "K", "p", "n"];
  assert.deepEqual(Object.values(pressure.DBN).map((x) => [x.id, ...k.map((f) => x[f])]),
    lib("normative/dbn-v2-5-74-appendix-k.csv").map((x) => [x.id, ...k.map((f) => num(x[f]))]));
  const { t } = pick(WP, "const t={PE80", "return t[grade]", "t");
  const pn = lib("pipes/pe-pn-by-sdr.csv");
  assert.equal(pn.length, Object.values(t).flatMap(Object.keys).length);
  for (const x of pn) assert.equal(t[x.grade][x.SDR], num(x.PN_bar), `${x.grade} SDR ${x.SDR}`);
  const own = Object.fromEntries(lib("other/owner-decisions.csv").map((x) => [x.id, x.value]));
  assert.deepEqual(pressure.USUAL_VELOCITY, { min: num(own["usual-velocity-min"]), max: num(own["usual-velocity-max"]) });
});

test("таблиця 36 у калькуляторі збігається з нормативними межами швидкості", () => {
  const rows = lib("normative/velocity-criteria.csv");
  for (const [use, key] of [["pump_suction", "pumpSuction"], ["pump_discharge", "pumpDischarge"]])
    assert.deepEqual(rows.filter((x) => x.pipe_use === use).map((x) => [num(x.velocity_min_m_s), num(x.velocity_max_m_s)]), pressure.TABLE_36.map((x) => x[key]));
});

test("копії типорозмірів каналізаційних труб збігаються з бібліотекою", () => {
  for (const [key, file] of [["pvc", "sewer-pvc-en-1401"], ["pp", "sewer-pp-en-1852"], ["pe", "sewer-pe-en-12666"]]) {
    const rows = lib(`pipes/${file}-dimensions.csv`);
    const classes = Object.fromEntries(["SN4", "SN8"].map((sn) => [sn, rows.filter((x) => x.stiffness_class === sn).map((x) => [num(x.OD_mm), num(x.wall_min_mm)])]));
    assert.deepEqual(sewer.pipeData[key].classes, classes, `${SEWER}: ${key}`);
    assert.deepEqual(tables.PIPES[key], classes, `${TABLES}: ${key}`);
  }
  for (const [key, file] of [["ceramic", "sewer-ceramic-en-295-diameters"], ["concrete", "sewer-concrete-nominal-diameters"], ["castiron", "sewer-cast-iron-en-598-dimensions"],
    ["steel", "steel-en-10220-outside-diameters"], ["corrugated", "sewer-corrugated-en-13476-diameters"]])
    assert.deepEqual(sewer.pipeData[key].sizes, lib(`pipes/${file}.csv`).map((x) => Object.values(x).map(Number)), key);
  assert.deepEqual(tables.PIPES.concrete.ALL.map((x) => x[0]), lib("pipes/sewer-concrete-nominal-diameters.csv").map((x) => num(x.ID_nominal_mm)));
});

test("шорсткість і в'язкість на сторінках збігаються з бібліотекою", () => {
  const t5 = Object.fromEntries(lib("normative/dbn-v2-5-75-table-5.csv").map((x) => [x.material, [num(x.delta_cm), num(x.a2)]]));
  for (const [key, m] of Object.entries(sewer.materials)) if (m.delta !== null) assert.deepEqual([m.delta, m.a2], t5[key], key);
  for (const [key, m] of Object.entries(tables.MP)) assert.deepEqual([m.d, m.a], t5[key], key);
  const n = lib("hydraulics/sewer-roughness-n.csv").map((x) => [x.material, x.coefficient, x.network, num(x.value)]);
  const onPage = Object.entries(sewer.materials).flatMap(([key, m]) => [
    m.manning !== null && [key, "manning", "manningStorm" in m ? "domestic" : "all", m.manning],
    "manningStorm" in m && [key, "manning", "storm", m.manningStorm],
    m.n1 !== null && [key, "pavlovsky_n1", "all", m.n1],
  ].filter(Boolean));
  assert.deepEqual(n, onPage);
  const nu = lib("hydraulics/kinematic-viscosity.csv").map((x) => [x.set, x.temperature_c, num(x.nu_mm2_s)]);
  const set = (name) => nu.filter((x) => x[0] === name).map((x) => [x[1], x[2]]);
  const scaled = (o) => Object.entries(o).map(([t, v]) => [t, Number((v * 1e6).toFixed(6))]);
  const { SHEV_WATER_NU } = pick(JS, "const SHEV_WATER_NU", "function updateShevNuUI", "SHEV_WATER_NU");
  assert.deepEqual(set("water_pressure"), scaled(pressure.WATER_NU));
  assert.deepEqual(set("reference_tables"), scaled(SHEV_WATER_NU));
  assert.ok(read(SEWER).includes(`if(mode==="domestic")return ${set("sewer_domestic")[0][1]}e-6`));
  assert.ok(read(SEWER).includes(`if(mode==="water10")return ${set("sewer_clean_water")[0][1]}e-6`));
  assert.ok(read(TABLES).includes(`var NU=${set("sewer_domestic")[0][1]}e-6`));
});

test("швидкості самопливних труб у калькуляторі відповідають таблиці 6 і пункту 8.4.3", () => {
  const text = read(SEWER);
  const source = text.slice(text.indexOf("function allowedFill"), text.indexOf("function metric"));
  const page = vm.runInNewContext(`${source}\n({allowedFill,minVelocity,maxVelocity})`);
  const rows = lib("normative/dbn-v2-5-75-table-6.csv").map((x) => ({ from: num(x.d_from_mm), to: num(x.d_to_mm) ?? Infinity, fill: num(x.fill), pipe: x.pipe_material, v: num(x.v_min_m_s) }));
  for (let d = 100; d <= 2500; d += 10) for (const material of ["concrete", "pvc"]) for (const fill of [0.6, 0.7, 0.75, 0.8]) {
    const kind = material === "pvc" ? "plastic" : "non_plastic";
    // Калькулятор застосовує рядок і за більшого наповнення.
    const row = rows.find((x) => d >= x.from && d <= x.to && fill >= x.fill && ["any", kind].includes(x.pipe));
    assert.equal(page.minVelocity(d, fill, material), row?.v ?? null, `D ${d}, H/D ${fill}, ${material}`);
  }
  const max = Object.fromEntries(lib("normative/dbn-v2-5-75-max-velocity.csv").map((x) => [`${x.network}/${x.pipe_material}`, num(x.v_max_m_s)]));
  for (const [material, network, key] of [["steel", "domestic", "metal"], ["pe", "domestic", "polyethylene_or_pe_lined_concrete"], ["pvc", "domestic", "other_non_metal"],
    ["concrete", "domestic", "other_non_metal"], ["castiron", "storm", "metal"], ["pe", "storm", "non_metal"]])
    assert.equal(page.maxVelocity(material, network), max[`${network}/${key}`], `${material}, ${network}`);
});

test("найменші діаметри й ухили в калькуляторі відповідають пунктам 8.3.1 і 8.5.1", () => {
  const { minDiameter, minSlope, inletSlope } = pick(SEWER, "const minDiameter=", "const sites=", "minDiameter,minSlope,inletSlope");
  const rows = lib("normative/dbn-v2-5-75-min-diameter-slope.csv"), kinds = ["recommended", "exception", "exception_plastic"];
  const diameter = {};
  for (const x of rows.filter((x) => x.kind === "min_diameter")) (diameter[x.network] ??= {})[x.location] = num(x.value);
  assert.deepEqual(minDiameter, diameter);
  const slope = (d, kind) => num(rows.find((x) => x.kind === "min_slope" && x.diameter_mm === d && x.location === kind).value);
  assert.deepEqual(minSlope, Object.fromEntries(["150", "200"].map((d) => [d, kinds.map((k) => slope(d, k))])));
  assert.equal(inletSlope, num(rows.find((x) => x.location === "inlet").value));
});

test("перевірка діаметра й ухилу: межі, винятки та неоднозначний діаметр", () => {
  const text = read(SEWER);
  const page = vm.runInNewContext(`const fmt=(v,d=3)=>Number(v.toFixed(d)).toLocaleString("uk-UA",{maximumFractionDigits:d});\n${text.slice(text.indexOf("const minDiameter="), text.indexOf("const siteName="))}\n${text.slice(text.indexOf("function checkDiameter"), text.indexOf("function metric"))}\n({checkDiameter,checkSlope})`);
  const kind = (c) => (c.warn ? "вручну" : c.ok ? "так" : "ні");
  // [внутрішній, з позначення, мережа, розташування, очікування]
  for (const [id, dn, net, site, want] of [
    [200, 200, "domestic", "street", "так"], [190.2, 200, "domestic", "street", "вручну"], [152, 160, "domestic", "street", "ні"],
    [150, 150, "domestic", "block", "так"], [147.6, 160, "domestic", "block", "вручну"], [103.2, 110, "domestic", "block", "ні"],
    [152, 160, "domestic", "lowrise", "так"], [103.2, 110, "domestic", "industrial", "вручну"],
    [250, 250, "storm", "street", "так"], [237.6, 250, "storm", "street", "вручну"], [190.2, 200, "storm", "street", "ні"],
    [200, 200, "storm", "block", "так"], [300, 300, "storm", "inlet", "вручну"],
    [190.2, 200, "domestic", "", "вручну"], [200, 200, "domestic", "", "так"], [200, 200, "storm", "", "вручну"], [190, null, "domestic", "street", "вручну"],
  ]) assert.equal(kind(page.checkDiameter(id, dn, net, site)), want, `ID ${id}, DN ${dn}, ${net}, ${site || "не вказано"}`);
  // [ухил, внутрішній, з позначення, матеріал, мережа, розташування, очікування]
  for (const [i, id, dn, material, net, site, want] of [
    [0.008, 150, 150, "ceramic", "domestic", "", "так"], [0.0079, 150, 150, "ceramic", "domestic", "", "вручну"], [0.007, 150, 150, "ceramic", "domestic", "", "вручну"], [0.0069, 150, 150, "ceramic", "domestic", "", "ні"],
    [0.007, 200, 200, "ceramic", "domestic", "", "так"], [0.005, 200, 200, "ceramic", "domestic", "", "вручну"], [0.0049, 200, 200, "ceramic", "domestic", "", "ні"],
    [0.0049, 190.2, 200, "pvc", "domestic", "", "вручну"], [0.004, 190.2, 200, "pvc", "domestic", "", "вручну"], [0.0039, 190.2, 200, "pvc", "domestic", "", "ні"],
    [0.0045, 173, 200, "corrugated", "domestic", "", "вручну"],
    [0.008, 152, 160, "pvc", "domestic", "", "так"], [0.0075, 152, 160, "pvc", "domestic", "", "вручну"], [0.0039, 152, 160, "pvc", "domestic", "", "ні"],
    [0.02, 200, 200, "concrete", "storm", "inlet", "так"], [0.0199, 200, 200, "concrete", "storm", "inlet", "ні"],
    [0.0199, 200, 200, "concrete", "storm", "", "вручну"], [0.02, 200, 200, "concrete", "storm", "", "так"], [0.0199, 200, 200, "concrete", "storm", "street", "так"], [0.0049, 200, 200, "concrete", "storm", "", "ні"],
    [0.0069, 210, null, "other", "domestic", "", "вручну"], [0.05, 400, 400, "concrete", "domestic", "industrial", "вручну"],
    [0.05, 103, 110, "pvc", "domestic", "", "вручну"], [0.005, 296.6, 315, "pvc", "domestic", "", "вручну"],
  ]) assert.equal(kind(page.checkSlope(i, id, dn, material, net, site, null)), want, `i ${i}, DN ${dn}, ${material}, ${site || net}`);
  assert.equal(kind(page.checkSlope(0.003, 400, 400, "concrete", "domestic", "", { v: 0.8, min: 0.8 })), "так");
  assert.equal(kind(page.checkSlope(0.002, 400, 400, "concrete", "domestic", "", { v: 0.79, min: 0.8 })), "ні");
  assert.equal(kind(page.checkSlope(0.003, 400, 400, "concrete", "storm", "", { v: 0.8, min: 0.8 })), "вручну");
});

test("водоспоживання бере таблиці 1 і А.1–А.9 з бібліотеки: копій у коді немає, ядро читає кожне число", () => {
  const W = vm.runInNewContext(`${read(CORE)}\nWaterConsumption`);
  // Перелік наборів у ядрі потрапляє у звіт, тому має збігатися з каталогом.
  for (const x of Object.values(W.DATASETS)) {
    const entry = catalog.find((c) => c.id === x.id);
    assert.deepEqual([entry.file, entry.last_verified, entry.verification_status, entry.embedded_copies], [x.file, x.verified, x.status, ""], x.id);
    assert.ok(read(WATER).includes(`../data/library/${x.file}`), `${x.id}: сторінка завантажує файл`);
  }
  const files = Object.fromEntries(Object.entries(W.DATASETS).map(([k, x]) => [k, read(LIB + x.file)]));
  files.tables = JSON.parse(zlib.gunzipSync(Buffer.from(files.tables.trim(), "base64")));
  const got = W.createData(files), plain = (x) => JSON.parse(JSON.stringify(x));
  assert.deepEqual(plain(got.consumers.map((x) => [x.code, x.table, x.name, x.unit, ...x.first, ...x.other, x.factor, x.T, x.type])),
    lib("normative/dbn-v2-5-64-tables-a1-a2.csv").map((x) => [num(x.code), x.table, x.consumer, x.unit, num(x.total_l_day_zone_1), num(x.hot_l_day_zone_1), num(x.total_l_day_zones_2_4), num(x.hot_l_day_zones_2_4), num(x.factor_zones_3_4), num(x.duration_h), x.calc_type]));
  for (const x of lib("normative/dbn-v2-5-64-table-a3.csv")) {
    const f = got.fixtures.find((y) => y.code === num(x.code));
    assert.deepEqual(plain([f.name, f.drain, f.cells[x.building_type]]), [x.fixture, num(x.drain_max_l_s), x.cold_l_h === "" ? null : [num(x.cold_l_h), num(x.hot_l_h)]]);
  }
  // Kd і kmin: сама функція ядра для кожної клітинки й кожного вузла.
  for (const x of lib("normative/dbn-v2-5-64-table-a4.csv")) for (const n of [num(x.units_from), num(x.units_to)])
    for (const [q, column] of [[9.99, "kd_q_lt_10"], [10, "kd_q_10_15"], [15, "kd_q_15_20"], [20, "kd_q_20_30"], [30, "kd_q_30_80"], [80, "kd_q_30_80"], [80.01, "kd_q_gt_80"]])
      assert.equal(W.kdFor(got, q, n).value, num(x[column]), `Kd ${n}, ${q}`);
  const t1 = lib("normative/dbn-v2-5-64-table-1.csv");
  for (const x of t1.slice(0, -1)) assert.equal(W.kminFor(got, num(x.kmax)), num(x.kmin), `kmin ${x.kmax}`);
  assert.equal(W.kminFor(got, 3.01), num(t1.at(-1).kmin));
  // Копій немає: ні рядків таблиць, ні назв споживачів у коді.
  for (const path of [CORE, WATER, "assets/water-consumption-report.js"]) {
    const text = read(path);
    assert.doesNotMatch(text, /const (data|a3data|kdRows|kminNodes) ?=/, path);
    for (const row of lib("normative/dbn-v2-5-64-tables-a1-a2.csv")) if (row.consumer.length > 40) assert.ok(!text.includes(row.consumer), `${path}: «${row.consumer}»`);
  }
});

test("довідник і вигин ПЕ труб збігаються з бібліотекою", () => {
  const { DP } = pick(JS, "const DP={", "const DP_META", "DP");
  const polymer = ["pe-ld-dobromyslov", "pp-r-wavin", "pe-xa-rehau"].flatMap((f) => lib(`pipes/${f}-dimensions.csv`));
  assert.deepEqual(Object.entries(DP).flatMap(([s, sizes]) => sizes.map((x) => [s, ...x])), polymer.map((x) => [x.series, num(x.OD_mm), num(x.wall_mm)]));

  const text = read(JS);
  const arrays = [...text.slice(text.indexOf("const CAST_LA_DP"), text.indexOf("const preferred", text.indexOf("function shevPreset"))).matchAll(/\[[\d.,]+\]/g)].map((x) => JSON.parse(x[0]));
  const [castLa, castA, steel, asbestos, plastic, glass] = arrays;
  const design = lib("pipes/shevelev-design-diameters.csv");
  for (const [name, sizes] of Object.entries({ steel, cast_iron_la: castLa, cast_iron_a: castA, asbestos_cement: asbestos, plastic, glass }))
    assert.deepEqual(design.filter((x) => x.material === name).map((x) => num(x.d_design_mm)), sizes, name);

  const { presets } = pick("calculators/pe-pipe-bending.html", "const presets = {", " function num", "presets");
  for (const x of lib("normative/dstu-n-b-v2-5-40-table-a2.csv"))
    assert.deepEqual([presets[x.material].E0, presets[x.material].sigma, presets[x.material].range], [num(x.E0_mpa), num(x.yield_strength_min_mpa), `${x.yield_strength_min_mpa}–${x.yield_strength_max_mpa}`]);
});

test("графік K і таблиці 17, 18 дощового стоку з покрівлі збігаються з бібліотекою", () => {
  const roof = JSON.parse(vm.runInNewContext(`${read("assets/roof-runoff-core.js")}\nJSON.stringify(RoofRunoff)`));
  const rows = lib("normative/dbn-v2-5-64-figure-1-k.csv"), part = (name) => rows.filter((x) => x.part === name).map((x) => [num(x.K), num(x.n), num(x.B)]);
  assert.deepEqual(roof.CURVES.flatMap((c) => c.points.map((p) => [c.k, ...p])), part("curve"));
  assert.deepEqual(roof.VERTICALS.map((v) => [v.k, v.n, 0]), part("vertical"));
  assert.deepEqual(roof.RISERS, lib("normative/dbn-v2-5-64-table-17.csv").map((x) => Object.values(x).map(Number)));
  assert.deepEqual(roof.RISK.map((x) => [x.category, x.id, x.text, x.kr]), lib("normative/dbn-v2-5-64-table-18.csv").map((x) => [x.system_category, x.condition_id, x.condition, num(x.kr)]));
});
