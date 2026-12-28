// Самопливна каналізація у «Проєктах» (assets/projects-sewer-hydraulics.js): незмінність розрахунку, контрольні приклади,
// 777 випадкових поєднань, повнота знімка, «Змінити», збереження, чернетки, порівняння, файли, змішаний проєкт.
// Спільну частину (панель, конфлікт вкладок, збої запису) докладно перевіряє tests/projects-water-pressure.test.mjs.
// Потрібен Playwright. Запуск: node --test tests/projects-sewer-hydraulics.test.mjs
// Інший браузер: BROWSER=firefox або BROWSER=webkit перед командою.
import test, { after, afterEach, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { extname } from "node:path";

const engine = createRequire(import.meta.url)("playwright")[process.env.BROWSER || "chromium"];
const root = new URL("../", import.meta.url);
const read = (path) => readFileSync(new URL(path, root), "utf8");
const sha = (text) => createHash("sha256").update(text).digest("hex");
const KEY = "vk-sewer-calculator-history-v1", ORIGIN = "https://projects.test", FILE = "/calculators/sewer-hydraulics.html", PAGE = ORIGIN + FILE, WATER = ORIGIN + "/calculators/water-pressure.html";
const PAYLOAD = `"'><img src=x onerror="window.hacked=1"><script>window.hacked=1</script>`;
const html = read(FILE.slice(1)), VERSION = /id="calcVersion">([^<]+)</.exec(html)[1];
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".woff2": "font/woff2" };
let browser, context, requests, errors, patch;

before(async () => { browser = await engine.launch({ env: { ...process.env, LC_ALL: "C.UTF-8" } }); });
after(async () => { await browser?.close(); });
// Файли сайту віддає сам тест. Код сторінки закритий, тому для перевірки тест відкриває доступ до перехідника й сторінки: window.adapter, window.host.
// patch(html) імітує іншу версію калькулятора.
beforeEach(async () => {
  requests = [];
  errors = [];
  patch = (x) => x;
  context = await browser.newContext({ viewport: { width: 1366, height: 900 }, locale: "uk-UA", timezoneId: "Europe/Kyiv" });
  context.on("request", (x) => requests.push(x.url()));
  await context.route("**/*", (route) => {
    const { origin, pathname } = new URL(route.request().url());
    if (origin !== ORIGIN) return route.abort();
    let body;
    try { body = readFileSync(new URL("." + pathname, root)); } catch { return route.fulfill({ status: 404, body: "" }); }
    if (pathname === FILE) {
      const source = body.toString(), opened = source.replace("VKSewerHydraulics.connect({", "window.adapter=VKSewerHydraulics.connect(window.host={");
      assert.notEqual(opened, source);
      body = patch(opened);
    }
    return route.fulfill({ contentType: TYPES[extname(pathname)] ?? "text/plain", headers: { "access-control-allow-origin": "*" }, body });
  });
});
afterEach(async () => {
  await context.close();
  assert.deepEqual(errors, []);
  assert.deepEqual(requests.filter((x) => !x.startsWith(ORIGIN + "/") && !x.startsWith("data:") && !x.startsWith("blob:")), [], "запити на інші адреси");
});

async function open(address = PAGE, target = context) {
  const page = await target.newPage();
  page.setDefaultTimeout(15000);
  page.asked = [];
  page.agree = true;
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (x) => { if (x.type() !== "beforeunload") page.asked.push(x.message()); return page.agree || x.type() === "beforeunload" ? x.accept() : x.dismiss(); });
  await page.goto(address);
  return page;
}
const NETWORK = { domestic: "domesticTab", storm: "stormTab" }, MODE = { solve: "solveMode", capacity: "capacityMode" };
// Заповнює форму так, як людина: кнопки, списки, поля. pipeSize — умовний діаметр або "manual".
const fill = (page, fields) => page.evaluate(({ fields: { network, mode, pipeSize, ...rest }, NETWORK, MODE }) => {
  const $ = (id) => document.getElementById(id), order = ["material", "pipeClass", "pipeSize", "diameter", "od", "calcMethod"];
  const set = (id, value) => {
    $(id).value = String(value);
    if ($(id).value !== String(value)) throw new Error(`Немає значення ${value} у полі ${id}`);
    for (const type of ["input", "change"]) $(id).dispatchEvent(new Event(type, { bubbles: true }));
  };
  if (network) $(NETWORK[network]).click();
  if (mode) $(MODE[mode]).click();
  if (pipeSize !== undefined) rest.pipeSize = null;
  for (const id of Object.keys(rest).sort((a, b) => (order.indexOf(a) + 1 || 9) - (order.indexOf(b) + 1 || 9))) {
    if (id !== "pipeSize") set(id, rest[id]);
    else {
      const option = [...$("pipeSize").options].find((x) => x.value === String(pipeSize) && Number.isNaN(Number(x.value)) || new RegExp(`^DN(/OD|/ID)? ${pipeSize}(\\D|$)`).test(x.textContent));
      if (!option) throw new Error("Немає розміру " + pipeSize);
      set("pipeSize", option.value);
    }
  }
}, { fields, NETWORK, MODE });
const BASE = { network: "domestic", mode: "solve", material: "pvc", pipeClass: "SN8", pipeSize: 200, slope: 0.007, flow: 10, site: "street", calcMethod: "delta" };
const add = async (page, fields = {}) => { await fill(page, { ...BASE, ...fields }); await page.click("#addSegment"); };
const local = (page) => page.evaluate((key) => localStorage.getItem(key), KEY);
const cells = (page, column) => page.locator(`#historyBody tr td:nth-child(${column})`).allTextContents();
const bar = (page) => page.textContent("#projectBar");
const shown = (page, text) => page.waitForFunction((x) => document.getElementById("projectBar").textContent.includes(x), text);
const barButton = (page, name) => page.locator("#projectBar").getByRole("button", { name, exact: true });
const store = (page, work, arg) => page.evaluate(`(async (arg) => { const s = await VKProjects.open(); try { return await (${work})(s, arg); } finally { s.close(); } })(${JSON.stringify(arg) ?? "null"})`);
const snapshotOf = (page) => page.evaluate(() => adapter.createSnapshot());
async function saveNew(page, { project = "Проєкт", existing = false, ...fields } = {}) {
  await page.click("#saveToProject");
  await page.waitForFunction(() => !document.getElementById("saveProject").disabled);
  await page.selectOption("#saveProject", existing ? { label: project } : "new");
  if (!existing) await page.fill("#saveProjectName", project);
  for (const [id, value] of Object.entries(fields)) await page.fill("#" + id, value);
  await page.click("#saveSubmit");
  await page.waitForSelector("#projectSaved:not([hidden])");
  return store(page, "async (s, name) => (await s.getProject((await s.listProjects()).find((x) => x.name === name).id)).calculations.at(-1).id", project);
}
async function openCalculation(id, page = null) {
  if (page) await page.goto("about:blank"), await page.goto(`${PAGE}#calculation=${id}`);
  else page = await open(`${PAGE}#calculation=${id}`);
  await page.waitForSelector("#projectBar h2");
  return page;
}
const revisions = (page, id) => store(page, "async (s, id) => (await s.listRevisions(id)).map((x) => [x.number, x.comment, x.summary.itemCount])", id);
const edit = (page, row) => page.locator("#historyBody tr").nth(row).getByRole("button", { name: "Змінити" }).click();

/* ---------- Незмінність розрахунку ---------- */

test("файли проєктів підключено з номером, що відповідає їхньому вмісту", () => {
  for (const name of ["projects.js", "projects-calculator.js", "projects-sewer-hydraulics.js"]) {
    const hash = sha(readFileSync(new URL("assets/" + name, root))).slice(0, 8);
    assert.ok(html.includes(`../assets/${name}?v=${hash}"`), `Файл ${name} змінено. На сторінці калькулятора вкажіть ?v=${hash}, щоб браузери не брали старий файл із пам'яті.`);
  }
});

test("розрахункове ядро, таблиці й версія методики змінюються лише разом", () => {
  const parts = html.split("// ЯДРО: початок").slice(1).map((x) => { assert.ok(x.includes("// ЯДРО: кінець."), "немає позначки кінця"); return x.slice(x.indexOf("\n"), x.indexOf("// ЯДРО: кінець.")); });
  const core = parts.join("\n");
  for (const name of ["const materials", "const pipeData", "function geometry", "function solveVelocityDelta", "function calcAt", "function rootsForQ", "function allowedFill", "function minVelocity", "function checkDiameter", "function checkSlope", "stormPlasticRange", "rootsForQ(D,i,method,p,q,maxFill)", "const vmax", "const state="]) assert.ok(core.includes(name), `Поза ядром: ${name}`);
  const known = { "1.0": "b0bcf46f31b9331d909a7d2944e745b5ba632755562fba4060dbfb7d1711ea83" }, version = /METHOD_VERSION="([^"]+)"/.exec(html)[1];
  assert.equal(sha(core), known[version], "Змінено формулу, таблицю, межу чи висновок. Потрібні нова версія методики, її паспорт і новий відбиток тут; старі рядки не змінювати.");
  assert.ok(read(`calculators/data/sewer-hydraulics/METHOD_${version}.md`).includes(`версія ${version}`));
});

test("контрольні приклади незалежної програми: три методи, мале наповнення, межа, повна труба, задана витрата", async () => {
  const [head, ...lines] = read("calculators/data/sewer-hydraulics/calculation-tests.csv").trim().split("\n").map((x) => [...x.matchAll(/(?:"([^"]*)"|([^,]*))(?:,|$)/g)].slice(0, -1).map((m) => m[1] ?? m[2]));
  const rows = lines.map((x) => Object.fromEntries(head.map((key, i) => [key, x[i] ?? ""])));
  assert.equal(rows.length, 12);
  for (const method of ["delta", "n1", "manning"]) assert.ok(rows.filter((x) => x.method === method).length >= 3);
  const page = await open();
  for (const x of rows) {
    const fluid = { "1.49e-06": "domestic", "1.308e-06": "water10" }[x.nu_m2_s];
    await fill(page, {
      network: x.network, mode: x.given === "Q" ? "solve" : "capacity", material: x.material, pipeSize: "manual", diameter: x.D_mm, slope: x.slope, [x.given === "Q" ? "flow" : "fill"]: x.given_value,
      calcMethod: x.method, ...(fluid && { viscosityMode: fluid }), ...(x.n1 && { roughness: x.n1 }), ...(x.n_manning && { manningN: x.n_manning })
    });
    const { results, parameters } = await page.evaluate(() => host.result());
    for (const [column, key, scale = 1] of [["fill", "fill"], ["R_m", "R"], ["A_m2", "A"], ["Re", "Re"], ["lambda", "lambda"], ["y", "y"], ["C", "C"], ["v_m_s", "v"], ["Q_l_s", "Q", 1000], ["delta_cm", "deltaCm"], ["a2", "a2"], ["nu_m2_s", "nu"], ["n1", "n1"], ["n_manning", "nManning"]]) {
      const expected = x[column] === "" ? null : Number(x[column]), got = results[key];
      if (expected === null) assert.equal(got, null, `${x.test_id} ${key}`);
      else assert.ok(Math.abs(got * scale - expected) <= 1e-9 * Math.abs(expected), `${x.test_id} ${key}: ${got * scale} замість ${expected}`);
    }
    assert.ok(parameters.length >= 4);
  }
});

/* ---------- 777 випадкових поєднань ---------- */

// Генератор власний, тому набір однаковий у всіх браузерах. Поєднання складається через форму, як його склала б людина.
const SEED = 20261228, COUNT = 777, SET_HASH = "c0ca78d4629cac04a78c16373b3e165ce300443b3959bb21b8de7bdd719ed249";
const randomCases = (page) => page.evaluate(({ SEED, COUNT, NETWORK, MODE }) => {
  let state = SEED;
  const random = () => { state = (state + 0x6D2B79F5) | 0; let t = Math.imul(state ^ (state >>> 15), 1 | state); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const pick = (list) => list[Math.floor(random() * list.length)], $ = (id) => document.getElementById(id), options = (id) => [...$(id).options].map((x) => x.value).filter(Boolean);
  const set = (id, value) => { $(id).value = String(value); for (const type of ["input", "change"]) $(id).dispatchEvent(new Event(type, { bubbles: true })); };
  const DIAMETERS = [100, 146, 150, 200, 215.4, 250, 275, 300, 400, 450, 500, 550, 600, 800, 850, 900, 1000, 1200, 1300, 1400, 1500, 1600, 2000, 2200];
  const cases = [];
  while (cases.length < COUNT) {
    // Без витрати проміжні стани форми не шукають глибину: набір складається швидше.
    $("flow").value = "";
    $(NETWORK[pick(["domestic", "storm"])]).click();
    $(MODE[pick(["solve", "capacity"])]).click();
    set("material", pick(options("material")));
    if ($("material").value === "pvc" || random() < 0.5) set("pipeClass", pick(options("pipeClass")));
    set("pipeSize", random() < 0.3 ? "manual" : pick(options("pipeSize")));
    if (!$("diameter").value || random() < 0.1) set("diameter", pick(DIAMETERS));
    set("calcMethod", pick(["delta", "n1", "manning"]));
    set("site", pick(["", ...options("site")]));
    set("viscosityMode", pick(options("viscosityMode")));
    set("nuValue", pick(["0.0000011", "0.00000149", "0.000002"]));
    set("roughness", pick(["0.012", "0.013", "0.014", "0.016"]));
    if (!$("manningN").value || random() < 0.3) set("manningN", pick(["0.009", "0.011", "0.013", "0.015"]));
    set("deltaValue", pick(["0.01", "0.05", "0.2"]));
    set("a2Value", pick(["20", "50", "100"]));
    set("fill", pick(["0.1", "0.35", "0.5", "0.6", "0.7", "0.75", "0.8", "0.95", "1"]));
    set("returnPeriod", pick(["0.33", "0.5", "1", "2", "5"]));
    set("segmentName", "Ділянка " + (cases.length + 1));
    set("slope", pick(["0.0008", "0.0015", "0.002", "0.003", "0.004", "0.005", "0.006", "0.007", "0.008", "0.01", "0.015", "0.02", "0.04"]));
    set("flow", pick(["1", "2.5", "5", "10", "18.75", "40", "90", "250", "800", "2000"]));
    if (host.result()) cases.push(host.captureInputs());
  }
  return cases;
}, { SEED, COUNT, NETWORK, MODE });

// Обчислює підстановку зі знімка окремо від калькулятора: лише за текстом.
function evaluate(step) {
  let text = step.substitution.split("=").at(-1).trim().replace(/[\u00a0\u202f\s](?=\d{3})/g, "").replace(/,/g, ".").replace(/·10⁻⁶/g, "e-6").replace(/−/g, "-").replace(/·/g, "*").replace(/²/g, "**2").replace(/\^/g, "**");
  text = text.replace(/√\(/g, "Math.sqrt(").replace(/√([\d.e-]+)/g, "Math.sqrt($1)").replace(/lg\(/g, "Math.log10(").replace(/arccos\(/g, "Math.acos(").replace(/sin ([\d.]+)/g, "Math.sin($1)");
  assert.match(text, /^[\d.e+\-*/() Mathsqrtlog10acosin]+$/, step.substitution);
  const value = Function(`"use strict"; return (${text});`)();
  return step.id === "lambda" ? 1 / value ** 2 : value;
}

test("777 випадкових поєднань: форма, числа, перевірки, стани, ізольована копія й повнота знімка", { timeout: 180000 }, async (t) => {
  const page = await open(), cases = await randomCases(page);
  assert.equal(sha(JSON.stringify(cases)), SET_HASH, "Набір випадкових поєднань змінився: змінено генератор, перелік розмірів труб або форму.");
  const place = (i) => `seed ${SEED}, випадок ${i + 1}: ${JSON.stringify(cases[i])}`;
  // Кожне поєднання відновлюється у формі з іншим попереднім вмістом і дає те саме.
  const records = await page.evaluate((cases) => {
    const once = () => cases.map((inputs) => { const rejected = host.restoreInputs(inputs), result = host.result(); return { rejected, inputs: host.captureInputs(), text: document.getElementById("checks").textContent, intro: host.statusText(), result }; });
    const first = once();
    document.getElementById("reset").click();
    const second = cases.map((_, i) => cases.length - 1 - i).map((i) => { host.restoreInputs(cases[i]); return [i, host.result()]; });
    const plain = ({ id, calculatedAt, ...x }) => JSON.stringify(x);
    return { first, unstable: second.filter(([i, x]) => plain(x) !== plain(first[i].result)).map(([i]) => i) };
  }, cases);
  assert.deepEqual(records.unstable.map(place), []);
  records.first.forEach((x, i) => {
    assert.deepEqual(x.rejected, [], place(i));
    assert.deepEqual(x.inputs, cases[i], place(i));
    const { state, checks, status, solution } = x.result, has = (kind) => checks.some((c) => c.result === kind);
    assert.equal(state, has("failed") ? "failed" : has("manual") ? "manual" : has("caution") || solution.count > 1 ? "caution" : "passed", place(i));
    assert.equal(status, x.intro, place(i));
    assert.equal(checks.length, 5 + checks.filter((c) => ["method-reference", "corrugated"].includes(c.id)).length, place(i));
    for (const c of checks) {
      assert.ok(x.text.includes(c.text), place(i));
      assert.equal(c.result === "manual" || c.result === "caution", !!c.reason, `${c.id}: причина є лише там, де немає висновку. ${place(i)}`);
      // Висновок має випливати із записаних чисел: звіт покаже саме їх.
      if (["passed", "failed"].includes(c.result) && c.id !== "slope-min") {
        assert.ok(c.actual && c.limits.length, `${c.id} ${place(i)}`);
        const holds = c.limits.every((l) => l.op === "≥" ? c.actual.value >= l.value * (1 - 1e-6) : c.actual.value <= l.value * (1 + 1e-6));
        assert.equal(holds, c.result === "passed", `${c.id} ${place(i)}`);
      }
    }
    if (cases[i].site === "industrial" && cases[i].network === "domestic") {
      assert.ok(["failed", "manual"].includes(state), place(i));
      for (const id of ["fill-domestic", "velocity-min", "diameter-min"]) assert.equal(checks.find((c) => c.id === id).result, "manual", place(i));
    }
  });

  // Усі ділянки в одному розрахунку: сховище перевіряє схему, лічильники й посилання, а прочитане дорівнює записаному.
  await page.evaluate(async (cases) => {
    const s = await VKProjects.open();
    const { calculation } = await s.createCalculation({ newProject: { name: "Набір" }, title: "Заготовка", snapshot: (() => { host.restoreInputs(cases[0]); host.addToSheet(); return adapter.createSnapshot(); })() });
    s.close();
    window.name = calculation.id;
  }, cases);
  const calculation = await page.evaluate(() => window.name);
  await openCalculation(calculation, page);
  const done = await page.evaluate(async (cases) => {
    host.stopEditing();
    for (const inputs of cases) { host.restoreInputs(inputs); if (!host.addToSheet()) throw new Error("Ділянку не додано"); }
    const snapshot = adapter.createSnapshot(), s = await VKProjects.open(), { revision } = await s.getCalculation(location.hash.split("=")[1]);
    const saved = await s.saveRevision({ calculationId: revision.calculationId, baseRevisionId: revision.id, snapshot });
    const read = await s.getSnapshot(saved.revision.id), at = performance.now(), compared = await adapter.compareWithCurrent(read);
    s.close();
    return { snapshot: read, same: VKProjects.canonicalJson(read) === VKProjects.canonicalJson(snapshot), summary: saved.revision.summary, version: saved.revision.adapterDataVersion, compared: compared.items.filter((x) => x.state !== "same").map((x) => JSON.stringify(x)), time: performance.now() - at };
  }, cases);
  assert.ok(done.same);
  assert.equal(done.version, 1);
  assert.deepEqual(done.compared, [], "ізольована копія дає ті самі числа, перевірки й тексти");
  const { items, references, methods, datasets, summary } = done.snapshot, count = (state) => items.filter((x) => x.state === state).length;
  assert.equal(items.length, COUNT + 1);
  assert.deepEqual([summary.itemCount, summary.warningCount, summary.failedCount, summary.manualCheckCount], [items.length, items.length - count("passed"), count("failed"), count("manual")]);
  for (const state of ["passed", "failed", "manual", "caution"]) assert.ok(count(state) > 0, `у наборі немає стану ${state}`);

  // Повнота: кожне посилання веде на джерело, кожне джерело використано, підстановки дають записані числа.
  const used = new Set(methods.flatMap((x) => x.formulas.map((y) => y.reference)).filter(Boolean));
  const kinds = new Set(), formulas = new Set(methods[0].formulas.map((x) => x.id));
  items.slice(1).forEach((x, i) => {
    assert.ok(x.complete && !x.missing.length && x.calculatedAt && x.normsCheckedAt === "2026-12-28", place(i));
    for (const c of x.checks) { kinds.add(c.id); c.references.forEach((id) => used.add(id)); assert.ok(c.label && c.title && c.detail && c.source, place(i)); }
    for (const p of x.parameters) { if (p.reference) used.add(p.reference); assert.equal(p.dataset !== null, ["table", "computed"].includes(p.origin), `${p.id} ${place(i)}`); assert.equal(p.reference === "user", p.origin === "input", place(i)); }
    assert.equal(x.sources.length > 0, true);
    for (const step of x.steps) {
      assert.ok(formulas.has(step.formula));
      const value = evaluate(step);
      assert.ok(Math.abs(value - step.value) <= 3e-3 * Math.abs(step.value), `${step.id}: ${step.substitution} дає ${value}, записано ${step.value}. ${place(i)}`);
    }
  });
  assert.deepEqual([...kinds].sort(), ["corrugated", "diameter-min", "fill-domestic", "fill-storm", "method-reference", "slope-min", "velocity-max", "velocity-min"]);
  assert.deepEqual(references.map((x) => x.id).filter((id) => !used.has(id)), []);
  assert.deepEqual([...used].filter((id) => !references.some((x) => x.id === id)), []);
  assert.ok(references.every((x) => x.title));
  assert.deepEqual(methods.map((x) => x.version), ["1.0"]);
  assert.ok(datasets.length >= 10);
  t.diagnostic(`777 поєднань: виконано ${count("passed")}, застереження ${count("caution")}, вручну ${count("manual")}, не виконано ${count("failed")}; порівняння в ізольованій копії ${(done.time / 1000).toFixed(1)} с`);
});

test("кожне число має своє джерело: набори бібліотеки, їхні версії, ручні значення", async () => {
  const catalog = new Map(read("data/library/catalog.csv").split("\n").map((x) => [x.split(",")[0], x])), page = await open();
  const always = ["DBN75-DMIN-IMIN", "DBN75-VMAX"], t6 = "DBN75-T6", delta = ["DBN75-T5", "HYD-VISCOSITY"], n = "HYD-SEWER-N";
  const cases = [
    [{}, ["PIPE-SEWER-PVC", ...delta, t6], { D: ["computed", "pipe-pvc"], OD: ["table", "pipe-pvc"], delta: ["table", "dbn75-t5"], nu: ["table", "dstu-40"], Q: ["input", "user"], i: ["input", "user"], g: ["constant", null] }],
    [{ material: "pe", pipeSize: 250, network: "storm", viscosityMode: "water10" }, ["PIPE-SEWER-PE", ...delta, t6], { nu: ["table", "iec-63461"], P: ["input", "user"] }],
    [{ material: "pp", pipeSize: 200, diameter: 180 }, ["PIPE-SEWER-PP", ...delta, t6], { D: ["input", "user"], OD: ["table", "pipe-pp"] }],
    [{ material: "concrete", pipeSize: 300, calcMethod: "n1" }, ["PIPE-SEWER-CONCRETE", n, t6], { D: ["table", "pipe-concrete"], n1: ["table", "lukynykh"] }],
    [{ material: "concrete", pipeSize: 300, calcMethod: "n1", roughness: 0.016 }, ["PIPE-SEWER-CONCRETE", t6], { n1: ["input", "user"] }],
    [{ material: "ceramic", pipeSize: 200, viscosityMode: "manual", nuValue: 0.0000012 }, ["PIPE-SEWER-CERAMIC", "DBN75-T5", t6], { nu: ["input", "user"] }],
    [{ material: "castiron", pipeSize: 200, diameter: 210, calcMethod: "manning" }, ["PIPE-SEWER-CASTIRON", n, t6], { D: ["input", "user"], nManning: ["table", "ppi"] }],
    [{ material: "steel", pipeSize: 200, diameter: 207, calcMethod: "manning", manningN: 0.012 }, ["PIPE-STEEL-10220", t6], { nManning: ["input", "user"] }],
    [{ material: "pvc", pipeSize: 200, calcMethod: "manning" }, ["PIPE-SEWER-PVC", n, t6], { nManning: ["table", "uni-bell"] }],
    [{ material: "corrugated", pipeSize: 250, calcMethod: "manning", manningN: 0.012 }, ["PIPE-SEWER-CORRUGATED", t6], { D: ["table", "pipe-corrugated"] }],
    [{ material: "other", pipeSize: "manual", diameter: 300, deltaValue: 0.05, a2Value: 50 }, ["HYD-VISCOSITY", t6], { delta: ["input", "user"], a2: ["input", "user"] }],
    // Внутрішній діаметр 296,6 мм між рядками: з таблиці 6 нічого не взято.
    [{ pipeSize: 315 }, ["PIPE-SEWER-PVC", ...delta], { D: ["computed", "pipe-pvc"] }]
  ];
  const all = new Set();
  for (const [fields, expected, sources] of cases) {
    await page.click("#reset");
    await add(page, fields);
    const { datasets, items: [item], references } = await snapshotOf(page), text = JSON.stringify(fields);
    assert.deepEqual(datasets.map((x) => x.id).sort(), [...always, ...expected].sort(), text);
    for (const [id, [origin, reference]] of Object.entries(sources)) { const p = item.parameters.find((x) => x.id === id); assert.deepEqual([p.origin, p.reference], [origin, reference], `${id} ${text}`); }
    for (const { id, sourceVersion } of datasets) { all.add(id); if (sourceVersion !== null) assert.ok(sourceVersion.split("; ").every((x) => catalog.get(id).includes(x)), `${id}: ${sourceVersion}`); }
    const manual = ["delta", "a2", "n1", "nManning"].some((id) => item.parameters.find((x) => x.id === id)?.origin === "input");
    assert.equal(item.display.source.startsWith("Ручне значення користувача"), manual, text);
    assert.equal(item.sources.some((x) => x.startsWith("Ручне значення користувача")), references.some((x) => x.id === "user"));
    await page.click("#clearHistory");
  }
  assert.equal(all.size, 14, "кожен набір трапився хоч раз");
  // Пункти перевірок із таблиці 4.3 погодженої специфікації.
  await add(page, {});
  await add(page, { network: "storm", pipeSize: 250, returnPeriod: 0.33 });
  const [domestic, storm] = (await snapshotOf(page)).items.map((x) => Object.fromEntries(x.checks.map((c) => [c.id, c.references])));
  assert.deepEqual(domestic["fill-domestic"], ["dbn75-8.4.1", "dbn75-8.4.7", "dbn75-t6"]);
  assert.deepEqual(domestic["velocity-min"], ["dbn75-8.4.1", "dbn75-t6"]);
  assert.deepEqual([domestic["velocity-max"], domestic["diameter-min"]], [["dbn75-8.4.3"], ["dbn75-8.3.1"]]);
  assert.equal(domestic["slope-min"][0], "dbn75-8.5.1");
  assert.deepEqual(storm["fill-storm"], ["dbn75-8.4.7", "dbn75-8.4.1"]);
  assert.deepEqual(storm["velocity-min"], ["dbn75-8.4.1", "dbn75-t6", "dbn75-t6-n4"]);
});

/* ---------- Відомість, «Змінити», проєкт ---------- */

test("«Змінити»: оновлюється той самий рядок, без змін нової редакції немає", async () => {
  const page = await open();
  await add(page, { segmentName: "К1–К2" });
  await add(page, { segmentName: "К2–К3", flow: 12 });
  assert.equal(await page.textContent("#addSegment"), "Додати до відомості");
  await edit(page, 0);
  assert.equal(await page.inputValue("#segmentName"), "К1–К2");
  assert.equal(await page.textContent("#addSegment"), "Оновити ділянку");
  assert.match(await page.textContent("#editNote"), /Редагується ділянка 1 «К1–К2»/);
  await fill(page, { flow: 11 });
  await page.click("#addSegment");
  assert.deepEqual(await cells(page, 7), ["11", "12"]);
  assert.ok(await page.isHidden("#editNote") && await page.isHidden("#cancelEdit"));
  await edit(page, 1);
  await page.click("#cancelEdit");
  assert.equal(await page.inputValue("#flow"), "11");
  assert.deepEqual(await cells(page, 7), ["11", "12"]);
  // Незавершену зміну не губимо мовчки.
  await fill(page, { flow: 33 });
  page.agree = false;
  await edit(page, 1);
  assert.match(page.asked.at(-1), /ще не внесено до відомості/);
  assert.equal(await page.inputValue("#flow"), "33");
  page.agree = true;

  const id = await saveNew(page), project = await openCalculation(id);
  await edit(project, 1);
  await project.waitForTimeout(20);
  await project.click("#addSegment");
  assert.match(await bar(project), /Незбережених змін немає/, "оновлення без змін не створює незбережених змін");
  await edit(project, 1);
  await fill(project, { flow: 13 });
  await project.click("#addSegment");
  await barButton(project, "Зберегти зміни").click();
  await project.fill("#saveComment", "Уточнено витрату");
  await project.click("#saveSubmit");
  await shown(project, "Збережено, редакція 2.");
  assert.deepEqual(await revisions(project, id), [[2, "Уточнено витрату", 2], [1, "", 2]]);
  assert.deepEqual(await cells(page, 7), ["11", "12"], "звичайна відомість не змінилася");
  assert.deepEqual(JSON.parse(await local(project)).map((x) => x.Q), ["11", "12"]);
});

test("режим проєкту: приклад, скидання й очищення діють лише на відкритий розрахунок", async () => {
  const page = await open();
  await add(page, { segmentName: "Своя" });
  const before = await local(page), id = await saveNew(page), project = await openCalculation(id);
  assert.equal(await project.inputValue("#segmentName"), "Своя", "єдину ділянку одразу видно у формі");
  await project.click("#example");
  await project.click("#addSegment");
  await project.click("#reset");
  await project.click("#clearHistory");
  assert.equal(await project.locator("[data-edit]").count(), 0);
  await shown(project, "Чернетку записано");
  assert.equal(await local(project), before);
  assert.equal((await revisions(project, id)).length, 1);
  // Чернетка з незавершеною ділянкою повертається після закриття вкладки.
  await fill(project, { ...BASE, flow: 14, segmentName: "Незавершена" });
  await project.waitForTimeout(1200);
  await project.close();
  const again = await openCalculation(id);
  await again.waitForSelector("#projectBar .draft");
  await again.getByRole("button", { name: "Продовжити чернетку" }).click();
  await shown(again, "ще немає ділянок").catch(() => {});
  await again.waitForFunction(() => document.getElementById("segmentName").value === "Незавершена");
  assert.equal(await again.inputValue("#flow"), "14");
  assert.equal((await store(again, "(s) => s.listDrafts()"))[0].adapterDataVersion, 1);
});

test("вікно збереження: без результату лише пояснення, з результатом пропозиція додати ділянку", async () => {
  const page = await open();
  await page.click("#saveToProject");
  assert.ok(await page.isDisabled("#saveSubmit"));
  await page.click("#saveCancel");
  await fill(page, { ...BASE, segmentName: "К5–К6", flow: 100000 });
  await page.click("#saveToProject");
  assert.match(await page.textContent("#savePendingText"), /Ділянку «К5–К6» у формі ще не має результату|Ділянка «К5–К6» у формі ще не має результату/);
  assert.ok(await page.isHidden("#savePendingAdd"));
  await page.click("#saveCancel");
  await fill(page, { flow: 10 });
  await page.click("#saveToProject");
  await page.click("#savePendingAdd");
  assert.match(await page.textContent("#saveContent"), /1 ділянка/);
  assert.ok(await page.isEnabled("#saveSubmit"));
});

test("старі записи: лише перегляд, без вигаданих даних, запис у браузері не змінюється", async () => {
  const old = [
    { id: 1, segment: "Стара", network: "Госп.-побутова", Q: "25", ID: "300", OD: "", designation: "DN 300", fill: "40,00 %", v: "1,1", R: "0,05", i: "0,005", method: "Маннінг — довідковий альтернативний метод", roughness: "nₘ=0,013", source: "PPI", Re: "—", lambda: "—", material: "Залізобетон", notes: "Перевірте метод.", checks: [{ ok: true, text: "Наповнення 40 %." }, { warn: true, text: "Перевірте метод." }] },
    { id: 2, segment: PAYLOAD, network: "Дощова", Q: "30", ID: "300", fill: "50 %", v: "0,4", i: "0,001", notes: "Швидкість мала.", checks: [{ ok: false, text: "Швидкість мала." }] },
    { id: 3, segment: "Найстаріша", network: "Дощова", Q: "5", ID: "200", fill: "30 %", v: "0,8", i: "0,004", notes: "Зауважень немає" }
  ];
  const page = await open("about:blank");
  await page.goto(ORIGIN + "/about.html");
  const text = JSON.stringify(old);
  await page.evaluate(([key, value]) => localStorage.setItem(key, value), [KEY, text]);
  await page.goto(PAGE);
  assert.equal(await page.locator("[data-edit]").count(), 0);
  assert.equal(await page.getByText("Лише перегляд: недостатньо вихідних даних").count(), 3);
  const id = await saveNew(page, { project: "Старі" });
  assert.equal(await local(page), text);
  const snapshot = await store(page, "async (s, id) => s.getSnapshot((await s.getCalculation(id)).revision.id)", id);
  assert.deepEqual(snapshot.items.map((x) => [x.complete, x.state, x.inputs, x.results, x.solution, x.parameters.length, x.steps.length]), [[false, "manual", null, null, null, 0, 0], [false, "failed", null, null, null, 0, 0], [false, "manual", null, null, null, 0, 0]]);
  assert.deepEqual([snapshot.summary.warningCount, snapshot.summary.failedCount, snapshot.summary.manualCheckCount], [3, 1, 2]);
  assert.deepEqual([snapshot.methods, snapshot.references, snapshot.datasets], [[], [], []]);
  assert.ok(snapshot.items.every((x) => x.missing.includes("inputs") && x.missing.includes("limits")));
  assert.deepEqual(snapshot.items[0].checks.map((x) => [x.id, x.result, x.detail]), [["legacy", "passed", "Наповнення 40 %."], ["legacy", "manual", "Перевірте метод."]]);
  // Кожна стара ділянка лишається у відомості такою, як була.
  const project = await openCalculation(id);
  assert.deepEqual(await cells(project, 2), await cells(page, 2));
  assert.deepEqual(await cells(project, 11), await cells(page, 11));
  assert.match(await project.textContent("#projectCompare"), /Порівняння/);
  const projects = await open(ORIGIN + "/projects.html");
  await projects.locator("#projectList a").first().click();
  await projects.getByRole("button", { name: /1 редакція/ }).or(projects.getByText("1 редакція")).first().click();
  await projects.getByRole("button", { name: /Переглянути|Показати/ }).first().click();
  await projects.locator("dialog").getByText("Лише перегляд: у цьому записі недостатньо вихідних даних").first().waitFor({ state: "attached" });
  for (const x of [page, project, projects]) assert.equal(await x.evaluate(() => window.hacked), undefined);
});

/* ---------- Порівняння ---------- */

async function savedFor(page, list) {
  for (const x of list) await add(page, x);
  return saveNew(page);
}
const comparison = async (page) => { await page.waitForFunction(() => { const x = document.getElementById("projectCompare"); return !x.hidden && !x.textContent.includes("Перераховую"); }); return page.textContent("#projectCompare"); };
const NEWER = (x) => x.replace(`id="calcVersion">${VERSION}<`, 'id="calcVersion">0.9.0<');

test("порівняння: змінені формула, висновок і лише текст; без змін розбіжностей немає", async () => {
  const id = await savedFor(await open(), [{ segmentName: "А" }, { segmentName: "Б", calcMethod: "manning" }]);
  const replace = (x, from, to) => { assert.ok(x.includes(from), from); return x.replaceAll(from, to); };
  patch = NEWER;
  assert.match(await comparison(await openCalculation(id)), /Розбіжностей у числах і висновках не знайдено.*Без змін: 2 ділянки/);
  patch = (x) => NEWER(replace(x, "Math.pow(g.R,2/3)", "1.001*Math.pow(g.R,2/3)"));
  const formula = await comparison(await openCalculation(id));
  assert.match(formula, /відрізняються: 1 ділянка\..*Ділянка 2 «Б».*Швидкість v, м\/с/s);
  assert.doesNotMatch(formula, /Ділянка 1 «А»/);
  patch = (x) => NEWER(replace(x, "ok:r.v<=vmax", "ok:r.v<=0.1*vmax"));
  assert.match(await comparison(await openCalculation(id)), /відрізняються: 2 ділянки.*Найбільша швидкість.*Виконано.*Не виконано/s);
  patch = (x) => NEWER(replace(x, "попередня межа vmax", "допустима швидкість"));
  assert.match(await comparison(await openCalculation(id)), /не знайдено.*Змінено формулювання\. Ділянка 1 «А», Ділянка 2 «Б»/s);
});

test("таблиця труб: новий рядок не змінює збереженої труби, вилучений дає «лише перегляд»", async () => {
  const first = await open(), id = await savedFor(first, [{ segmentName: "А", pipeSize: 250 }, { segmentName: "Б", pipeSize: 200 }]);
  const sizes = /pvc:\{kind:"polymer".*?SN8:\[.*?\]\]/s.exec(html)[0], own = sizes.slice(sizes.indexOf("SN8:[")), row = /\[250,[^\]]*\]/.exec(own)[0];
  patch = (x) => NEWER(x.replace(own, own.replace("SN8:[", "SN8:[[63,3],")));
  const shifted = await openCalculation(id);
  assert.match(await comparison(shifted), /Без змін: 2 ділянки/);
  await edit(shifted, 0);
  assert.match(await shifted.locator("#pipeSize option:checked").textContent(), /250/);
  patch = (x) => NEWER(x.replace(own, own.replace(row + ",", "")));
  const removed = await openCalculation(id);
  assert.match(await comparison(removed), /Лише перегляд: поточна версія не приймає полів «Розмір труби»\. Ділянка 1 «А»/);
  await edit(removed, 0);
  assert.match(removed.asked.at(-1), /можна лише переглядати.*«Розмір труби»/);
  await edit(removed, 1);
  assert.equal(await removed.inputValue("#segmentName"), "Б", "інші ділянки працюють");
});

test("ізольована копія: без сховища, лише allow-scripts, сторінка нічого не надсилає", async () => {
  const page = await open(), frames = [];
  await page.exposeFunction("sawFrame", (x) => frames.push(x));
  await page.evaluate(() => new MutationObserver((list) => { for (const { addedNodes } of list) for (const x of addedNodes) if (x.tagName === "IFRAME") sawFrame([x.getAttribute("sandbox"), x.src]); }).observe(document.body, { childList: true }));
  await add(page, { segmentName: PAYLOAD });
  const before = requests.length;
  assert.deepEqual((await page.evaluate(async () => (await adapter.compareWithCurrent(adapter.createSnapshot())).items.map((x) => x.state))), ["same"]);
  assert.deepEqual(frames, [["allow-scripts", PAGE + "?compare#compare"]]);
  assert.ok(requests.slice(before).every((x) => x.startsWith(ORIGIN + "/")));
  assert.match(html, /<meta http-equiv="Content-Security-Policy" content="connect-src 'none'">/);
  assert.equal(await page.evaluate(() => fetch("https://example.com/").then(() => "надіслано", () => "заборонено")), "заборонено");
  assert.equal(await page.evaluate(() => window.hacked), undefined);
  // Адреса ?compare#compare поза вкладеною сторінкою є звичайним калькулятором.
  const plain = await open(PAGE + "?compare#compare");
  assert.ok(await plain.isVisible("#saveToProject"));
});

/* ---------- Файли, сумісність, спільний проєкт ---------- */

test("водопровід і каналізація в одному проєкті: сторінка «Проєкти», файл проєкту, повна копія", async () => {
  const water = await open(WATER);
  await water.fill("#segment", "В1");
  await water.click("#addRecord");
  await water.click("#saveToProject");
  await water.waitForFunction(() => !document.getElementById("saveProject").disabled);
  await water.fill("#saveProjectName", "Будинок");
  await water.click("#saveSubmit");
  await water.waitForSelector("#projectSaved:not([hidden])");
  const page = await open();
  await add(page, { segmentName: "К1", material: "concrete", pipeSize: 300, flow: 30, slope: 0.006 });
  await add(page, { segmentName: "К2", site: "industrial" });
  await add(page, { segmentName: "К3", slope: 0.001, flow: 1 });
  await add(page, { segmentName: "К4", material: "concrete", pipeSize: 300, flow: 30, slope: 0.006, calcMethod: "manning" });
  assert.deepEqual((await snapshotOf(page)).items.map((x) => x.state), ["passed", "manual", "failed", "caution"]);
  await saveNew(page, { project: "Будинок", existing: true, saveCalculationTitle: "Побутова мережа" });
  const projects = await open(ORIGIN + "/projects.html");
  await projects.locator("#projectList a").first().click();
  await projects.waitForSelector(".main-result");
  const text = await projects.textContent("#project");
  assert.match(text, /Напірний водопровід/);
  assert.match(text, /Самопливна каналізація.*4 ділянки.*v від .* до .*Не виконано вимоги: 1.*Перевірити вручну: 1.*Є застереження: 1/s);
  const files = await store(page, `async (s) => {
    const [{ id }] = await s.listProjects(), read = async ({ files }) => Promise.all(files.map((x) => x.blob.text()));
    return { project: await read(await s.exportProject(id)), all: await read(await s.exportWorkspace()) };
  }`);
  const other = await browser.newContext({ locale: "uk-UA" });
  try {
    await other.route("**/*", (route) => { const { pathname } = new URL(route.request().url()); return route.fulfill({ contentType: TYPES[extname(pathname)] ?? "text/plain", body: readFileSync(new URL("." + pathname, root)) }); });
    const clean = await open(ORIGIN + "/projects.html", other);
    for (const list of [files.project, files.all]) {
      const got = await store(clean, `async (s, texts) => {
        const { projects: [{ id }] } = await s.importFile(new Blob([texts[0]]), { repeat: true }), { calculations } = await s.getProject(id), out = [];
        for (const x of calculations) out.push([x.calculatorId, VKProjects.canonicalJson(await s.getSnapshot(x.currentRevisionId))]);
        return out;
      }`, list);
      const payload = JSON.parse(list[0]).payload;
      assert.deepEqual(got.map(([id]) => id).sort(), ["sewer-hydraulics", "water-pressure"]);
      const saved = await clean.evaluate((list) => list.map((x) => VKProjects.canonicalJson(x)), payload.revisions.map((x) => x.snapshot));
      assert.deepEqual(got.map(([, x]) => x).sort(), saved.sort());
      // Знімок водопроводу лишається в погодженому форматі: без нових полів.
      const plain = payload.revisions.find((x) => x.snapshot.calculatorId === "water-pressure").snapshot;
      assert.deepEqual(Object.keys(plain).sort(), ["calcVersion", "calculatorId", "datasets", "items", "methodVersion", "snapshotVersion", "summary", "table"]);
      assert.deepEqual(Object.keys(plain.summary).sort(), ["itemCount", "values", "warningCount"]);
    }
  } finally { await other.close(); }
});

test("зразок файла каналізації відкривається, і поточна версія дає ті самі дані", async () => {
  const sample = read("tests/data/projects/zrazok-kanalizatsiia-v1.vk-project.json"), page = await open();
  const id = await store(page, `async (s, text) => { const { projects: [{ id }] } = await s.importFile(new Blob([text])); return (await s.getProject(id)).calculations[0].id; }`, sample);
  const project = await openCalculation(id), saved = JSON.parse(sample).payload.revisions.at(-1).snapshot;
  const now = await project.evaluate(async (items) => { host.stopEditing(); document.getElementById("clearHistory").click(); for (const x of items) { host.restoreInputs(x.inputs); host.addToSheet(); } return adapter.createSnapshot(); }, saved.items);
  const plain = (x) => ({ ...x, calcVersion: "", items: x.items.map((y) => ({ ...y, itemId: "", calculatedAt: "", calcVersion: "" })) });
  assert.deepEqual(plain(now), plain(saved));
  assert.equal(saved.items.length, 4);
  assert.deepEqual(new Set(saved.items.map((x) => x.state)), new Set(["passed", "failed", "manual", "caution"]));
});

test("пошкоджений або новіший запис каналізації: лічильники, посилання, версія структури", async () => {
  const page = await open();
  await add(page, {});
  const message = (change) => page.evaluate(async (change) => {
    const snapshot = structuredClone(adapter.createSnapshot());
    Function("x", change)(snapshot);
    const s = await VKProjects.open();
    try { await s.createCalculation({ newProject: { name: "Проба" }, title: "А", snapshot }); return "записано"; } catch (e) { return e.message; } finally { s.close(); }
  }, change);
  assert.match(await message("x.summary.failedCount += 1"), /лічильники не відповідають станам/);
  assert.match(await message("x.items[0].checks[0].references.push('вигадане')"), /немає такого джерела/);
  assert.match(await message("x.items[0].steps[0].formula = 'невідома'"), /немає такої формули/);
  assert.match(await message("x.items[0].results = null"), /запис неповний/);
  assert.match(await message("delete x.adapterDataVersion"), /adapterDataVersion/);
  assert.match(await message("x.items[0].checks[0].extra = 1"), /невідоме поле/);
  assert.equal(await message(""), "записано");
  // Новіша структура: файл не приймається, у базі розрахунок лише для перегляду, збережене не змінюється.
  const file = JSON.parse(read("tests/data/projects/zrazok-kanalizatsiia-v1.vk-project.json"));
  file.payload.revisions[0].snapshot.adapterDataVersion = 2;
  const refused = await store(page, "async (s, text) => s.importFile(new Blob([text])).then(() => '', (e) => [e.code, e.message])", JSON.stringify(file));
  assert.deepEqual([refused[0], /новішою версією сайту/.test(refused[1])], ["newer-version", true]);
});

test("код у назві, позначенні й коментарі показується як текст", async () => {
  const page = await open();
  await add(page, { segmentName: PAYLOAD, designation: PAYLOAD });
  assert.deepEqual([(await cells(page, 2))[0], (await cells(page, 4))[0]], [PAYLOAD, PAYLOAD]);
  const id = await saveNew(page, { project: PAYLOAD, saveCalculationTitle: PAYLOAD, saveComment: PAYLOAD }), project = await openCalculation(id);
  assert.ok((await bar(project)).includes(PAYLOAD));
  for (const x of [page, project]) assert.equal(await x.evaluate(() => window.hacked), undefined);
  assert.ok(requests.every((x) => !decodeURIComponent(x).includes("onerror")));
});

test("екран 390 і 1366 пікселів: панель, «Змінити», вікно й порівняння вміщуються", async () => {
  const id = await savedFor(await open(), [{ segmentName: "Дуже довга назва ділянки від колодязя К1 до колодязя К2" }, { segmentName: "Б", calcMethod: "manning" }]);
  patch = NEWER;
  for (const width of [1366, 390]) {
    const page = await openCalculation(id);
    await page.setViewportSize({ width, height: 844 });
    await comparison(page);
    await edit(page, 0);
    const over = () => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    assert.ok(await over() <= 0, `${width}: горизонтальне прокручування`);
    await fill(page, { flow: 11 });
    await barButton(page, "Зберегти зміни").click();
    const box = await page.locator("#saveDialog").boundingBox();
    assert.ok(box.x >= 0 && box.x + box.width <= width, `${width}: вікно`);
    assert.ok(await over() <= 0);
    // Клавіатура: Escape закриває вікно, «Змінити» доступна з клавіатури.
    await page.keyboard.press("Escape");
    assert.equal(await page.evaluate(() => document.getElementById("saveDialog").open), false);
    await page.locator("[data-edit]").nth(1).focus();
    await page.keyboard.press("Enter");
    assert.equal(await page.inputValue("#segmentName"), "Б");
    await page.close();
  }
});

test("відомість каналізації на 2000 ділянок: збереження, відкриття, редакція й файл", { timeout: 240000 }, async (t) => {
  const first = await open(), small = await savedFor(first, [{ segmentName: "А" }, { segmentName: "Б", calcMethod: "manning" }]);
  const made = await store(first, `async (s, id) => {
    const { project, revision } = await s.getCalculation(id), base = await s.getSnapshot(revision.id), count = VKProjects.LIMITS.items, half = count / 2;
    const items = Array.from({ length: count }, (_, i) => ({ ...structuredClone(base.items[i % 2]), itemId: VKProjects.newId(), title: "Ділянка " + (i + 1), calcVersion: "0.7.9" })), { summary } = base;
    const snapshot = { ...base, items, table: { ...base.table, rows: items.map((x, i) => [x.title, ...base.table.rows[i % 2].slice(1)]) }, summary: { ...summary, itemCount: count, warningCount: summary.warningCount * half, failedCount: summary.failedCount * half, manualCheckCount: summary.manualCheckCount * half } };
    const at = performance.now(), { calculation } = await s.createCalculation({ projectId: project.id, title: "Велика відомість", snapshot }), saved = performance.now() - at;
    return { id: calculation.id, projectId: project.id, saved, bytes: new Blob([JSON.stringify(snapshot)]).size };
  }`, small);
  const page = await context.newPage();
  page.setDefaultTimeout(90000);
  page.on("pageerror", (e) => errors.push(e.message));
  let at = Date.now();
  await page.goto(`${PAGE}#calculation=${made.id}`);
  await page.waitForFunction(() => document.querySelectorAll("#historyBody tr").length === 2000);
  const opened = Date.now() - at;
  assert.match(await comparison(page), /не знайдено/);
  const compared = Date.now() - at;
  await edit(page, 0);
  await fill(page, { flow: 11 });
  await page.click("#addSegment");
  await barButton(page, "Зберегти зміни").click();
  at = Date.now();
  await page.click("#saveSubmit");
  await shown(page, "редакція 2");
  const revised = Date.now() - at;
  const file = await store(page, `async (s, id) => {
    let at = performance.now();
    const { files: [file] } = await s.exportProject(id), exported = performance.now() - at;
    at = performance.now();
    const { projects: [copy] } = await s.importFile(file.blob, { repeat: true }), imported = performance.now() - at;
    const big = (await s.getProject(copy.id)).calculations.find((x) => x.title === "Велика відомість");
    return { size: file.blob.size, exported, imported, items: big.summary.itemCount, revisions: big.revisionCount, limit: VKProjects.LIMITS.fileBytes };
  }`, made.projectId);
  assert.deepEqual([file.items, file.revisions], [2000, 2]);
  assert.ok(file.size < file.limit, "дві редакції вміщуються в один файл");
  const mb = (x) => (x / 1048576).toFixed(1) + " МБ", s = (x) => (x / 1000).toFixed(2) + " с";
  t.diagnostic(`2000 ділянок: знімок ${mb(made.bytes)}; збереження ${s(made.saved)}; відкриття ${s(opened)}, з порівнянням ${s(compared)}; нова редакція ${s(revised)}; файл із двома редакціями ${mb(file.size)}, формування ${s(file.exported)}, відкриття ${s(file.imported)}`);
});
