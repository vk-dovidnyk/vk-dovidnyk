// Дощовий стік з покрівлі у «Проєктах» (assets/projects-roof-runoff.js): 14 прикладів окремої програми в збереженому проєкті,
// 600 випадкових зон (форма, збереження, ізольована копія), редакції, чернетки, зона без K, зміна таблиці А.1, місце будівництва з проєкту,
// файли змішаного проєкту, пошкоджені записи, вузький екран. Спільну частину докладно перевіряє tests/projects-water-pressure.test.mjs.
// Потрібен Playwright. Запуск: node --test tests/projects-roof-runoff.test.mjs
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
const KEY = "vk-roof-runoff-v1", ORIGIN = "https://projects.test", FILE = "/calculators/roof-runoff.html", PAGE = ORIGIN + FILE, PROJECTS = ORIGIN + "/projects.html", RAIN = "/data/library/normative/dbn-v2-5-75-tables-a1-a9-rainfall.csv";
const PAYLOAD = `"'><img src=x onerror="window.hacked=1"><script>window.hacked=1</script>`;
const html = read(FILE.slice(1)), VERSION = /id="calcVersion">([^<]+)</.exec(html)[1];
const NEWER = (x) => x.replace(`id="calcVersion">${VERSION}<`, 'id="calcVersion">9.0.0<');
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".csv": "text/csv" };
let browser, context, requests, errors, patch, patchCore, patchRain;

before(async () => { browser = await engine.launch({ env: { ...process.env, LC_ALL: "C.UTF-8" } }); });
after(async () => { await browser?.close(); });
// patch, patchCore, patchRain імітують іншу версію сторінки, ядра або таблиці А.1. Перехідник і сторінку відкрито для тесту: window.adapter, window.host.
beforeEach(async () => {
  requests = []; errors = [];
  patch = patchCore = patchRain = (x) => x;
  context = await browser.newContext({ viewport: { width: 1366, height: 900 }, locale: "uk-UA", timezoneId: "Europe/Kyiv" });
  context.on("request", (x) => requests.push(x.url()));
  await context.route("**/*", (route) => {
    const { origin, pathname } = new URL(route.request().url());
    if (origin !== ORIGIN) return route.abort();
    let body;
    try { body = readFileSync(new URL("." + pathname, root)); } catch { return route.fulfill({ status: 404, body: "" }); }
    if (pathname === FILE) {
      const source = body.toString(), opened = source.replace("VKRoofRunoff.connect({", "window.adapter = VKRoofRunoff.connect(window.host = {");
      assert.notEqual(opened, source);
      body = patch(opened);
    }
    if (pathname === "/assets/roof-runoff-core.js") body = patchCore(body.toString());
    if (pathname === RAIN) body = patchRain(body.toString());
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
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (x) => { if (x.type() !== "beforeunload") page.asked.push(x.message()); return x.accept(); });
  await page.goto(address);
  return page;
}
const flat = async (page, selector) => (await page.locator(selector).innerText()).replace(/[\s\u00a0\u202f\u2060]+/g, " ").trim();
async function city(page, name) {
  await page.locator("#city").fill(name);
  await page.locator("#cityList li").first().click();
}
const ZONE = { zoneName: "Дах", roofArea: "1000", length: "10", slope: "0,5", risk: "flat" };
async function zone(page, { walls = "", ...fields } = {}) {
  await page.click(walls ? "#wallsYes" : "#wallsNo");
  if (walls) await page.fill("#wallArea", walls);
  for (const [id, value] of Object.entries({ ...ZONE, ...fields })) {
    if (id === "risk") await page.selectOption("#risk", value);
    else await page.evaluate(([id, value]) => { const x = document.getElementById(id); x.value = value; x.dispatchEvent(new Event("input", { bubbles: true })); }, [id, value]);
  }
}
const local = (page) => page.evaluate((key) => localStorage.getItem(key), KEY);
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
async function saveRevision(page, comment = "") {
  await barButton(page, "Зберегти зміни").click();
  await page.fill("#saveComment", comment);
  await page.click("#saveSubmit");
  await shown(page, "Збережено, редакція");
}
const revisions = (page, id) => store(page, "async (s, id) => Promise.all((await s.listRevisions(id)).map(async (x) => [x.number, x.comment, (await s.getSnapshot(x.id)).items.map((y) => y.results.Q)]))", id);
const comparison = async (page) => { await page.waitForSelector("#projectCompare:not([hidden])"); await page.waitForFunction(() => !/Перераховую/.test(document.getElementById("projectCompare").textContent)); return flat(page, "#projectCompare"); };

/* ---------- Незмінність розрахунку ---------- */

test("файли проєктів підключено з номером, що відповідає їхньому вмісту", () => {
  for (const name of ["projects.js", "projects-calculator.js", "projects-roof-runoff.js"]) {
    const hash = createHash("sha256").update(readFileSync(new URL("assets/" + name, root))).digest("hex").slice(0, 8);
    assert.ok(html.includes(`../assets/${name}?v=${hash}"`), `Файл ${name} змінено. На сторінці калькулятора вкажіть ?v=${hash}, щоб браузери не брали старий файл із пам'яті.`);
  }
});

test("приклади окремої програми: у збереженій редакції ті самі F, B, K, r, Q", async () => {
  const [head, ...rows] = read("calculators/data/roof-runoff/calculation-tests.csv").trim().split("\n").map((x) => x.replace("\r", "").split(",")), cases = rows.map((x) => Object.fromEntries(head.map((h, i) => [h, x[i]])));
  const page = await open();
  await page.click("#rainMode");
  let saved = 0;
  for (const [i, x] of cases.entries()) {
    await page.fill("#manualQ20", x.q20_l_s_ha); await page.fill("#manualN", x.n3); await page.fill("#manualSource", "контрольний приклад");
    await zone(page, { zoneName: `Зона ${i}`, roofArea: x.roof_area_m2, walls: Number(x.wall_area_m2) ? x.wall_area_m2 : "", length: x.length_m, slope: x.slope_percent, risk: { 1: "flat", 1.5: "valley", 2: "inflow", 3: "special" }[Number(x.kr)] });
    const got = await page.evaluate(async (title) => { const s = await VKProjects.open(); try { const { revision } = await s.createCalculation({ newProject: { name: title }, title, snapshot: adapter.createSnapshot() }); return (await s.getSnapshot(revision.id)).items[0].results; } finally { s.close(); } }, `Приклад ${i}`);
    for (const [key, column] of [["F", "F_m2"], ["B", "B"], ["K", "K"], ["r", "r_l_s_m2"], ["Q", "Q_l_s"]]) assert.ok(x[column] === "" ? got[key] === null : Math.abs(got[key] - Number(x[column])) <= 1e-6 * Math.abs(Number(x[column])), `${JSON.stringify(x)}: ${key} = ${got[key]}`);
    saved++;
  }
  assert.ok(saved >= 14);
});

test("600 випадкових зон: форма, збережена редакція й ізольована копія дають ті самі числа до останнього знака", { timeout: 180000 }, async (t) => {
  let seed = 20261229;
  const random = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648, pick = (list) => list[Math.floor(random() * list.length)], num = (min, max, digits) => (min + (max - min) * random()).toFixed(digits).replace(".", pick([",", "."]));
  const list = Array.from({ length: 600 }, (_, i) => {
    const walls = pick(["yes", "no"]);
    return { name: `Зона ${i + 1}`, roofArea: num(5, 5000, 1), walls, wallArea: walls === "yes" ? num(1, 900, 2) : "", length: num(0.5, 60, 2), slope: num(0.1, 12, 2), risk: pick(["eaves", "flat", "overflow", "valley", "protected", "glass", "inflow", "special"]),
      inletCount: pick(["", "1", "2", "7"]), inletCapacity: pick(["", num(2, 60, 1)]), inletNote: pick(["", "паспорт 12"]) };
  });
  // Кожна двадцятка має власний дощ: у таблиці А.1 чи ручний, у межах графіка й поза ними.
  const page = await open();
  await page.waitForFunction(() => VKPlaces.rainCities().then(() => true));
  const result = await page.evaluate(async (list) => {
    const $ = (id) => document.getElementById(id), set = (id, value) => { $(id).value = value; $(id).dispatchEvent(new Event("input", { bubbles: true })); };
    const cities = await VKPlaces.rainCities(), same = (a, b) => VKProjects.canonicalJson(a) === VKProjects.canonicalJson(b), bad = [], states = {}, checks = new Set(), s = await VKProjects.open();
    const { project } = await s.createProject({ name: "Набір" });
    for (let g = 0; g < 30; g++) {
      const city = cities[(g * 37) % cities.length], manual = g % 3 === 2;
      if ($("rainManual").hidden === manual) $("rainMode").click();
      if (manual) { set("manualName", "Пункт"); set("manualQ20", String(60 + g * 4)); set("manualN", String(0.64 + g / 230).slice(0, 6)); set("manualSource", "лист"); }
      else { set("city", city.name); [...$("cityList").children].find((x) => x.querySelector("small")?.textContent.startsWith(city.region)).click(); }
      const zones = list.slice(g * 20, g * 20 + 20), typed = [];
      for (const x of zones) {
        set("zoneName", x.name); $(x.walls === "yes" ? "wallsYes" : "wallsNo").click(); if (x.walls === "yes") set("wallArea", x.wallArea);
        for (const id of ["roofArea", "length", "slope", "inletCount", "inletCapacity", "inletNote"]) set(id, x[id]);
        $("risk").value = x.risk; $("risk").dispatchEvent(new Event("input", { bubbles: true }));
        typed.push({ results: adapter.createSnapshot().items[0].results, shown: $("metrics").textContent, inputs: host.captureInputs() });
      }
      const old = host.getHistory()[0];
      host.setRecords(typed.map(({ inputs }) => ({ itemId: VKProjects.newId(), inputs })));
      const snapshot = adapter.createSnapshot(), { revision } = await s.createCalculation({ projectId: project.id, title: `Група ${g}`, snapshot }), saved = await s.getSnapshot(revision.id);
      if (!same(saved, snapshot)) bad.push(`група ${g}: прочитане не дорівнює записаному`);
      saved.items.forEach((x, i) => {
        states[x.state] = (states[x.state] ?? 0) + 1;
        x.checks.forEach((c) => checks.add(c.id));
        if (!same(x.results, typed[i].results)) bad.push(`${x.title}: форма ${JSON.stringify(typed[i].results)}, редакція ${JSON.stringify(x.results)}`);
        if (x.results.Q !== null && !typed[i].shown.includes(x.display.Q)) bad.push(`${x.title}: на екрані немає ${x.display.Q}`);
        if (x.results.Q === null && x.display.Q !== null) bad.push(`${x.title}: витрата без K`);
      });
      for (const x of (await adapter.compareWithCurrent(saved)).items) if (x.state !== "same") bad.push(JSON.stringify(x));
      host.setRecords([old]);
    }
    s.close();
    return { bad, states, checks: [...checks].sort() };
  }, list);
  assert.deepEqual(result.bad.slice(0, 5), []);
  assert.equal(Object.values(result.states).reduce((a, b) => a + b), 600);
  for (const state of ["passed", "failed", "manual", "caution", "undefined"]) assert.ok(result.states[state] > 0, `у наборі немає стану ${state}`);
  assert.deepEqual(result.checks, ["flat-slope", "inlet-single", "inlet-source", "inlets", "k-undefined", "k-vertical", "rain-manual", "slope-small"]);
  t.diagnostic(JSON.stringify(result.states));
});

/* ---------- Робота з проєктом ---------- */

test("збереження, нова редакція, повернення: звичайний розрахунок у браузері не змінюється", async () => {
  const page = await open();
  assert.equal(await flat(page, "#saveToProject"), "Зберегти в проєкт");
  await page.click("#saveToProject");
  assert.match(await flat(page, "#savePending"), /Спершу заповніть дані або видаліть зайве: «Зона 1» \(бракує/);
  assert.ok(await page.isDisabled("#saveSubmit"));
  await page.click("#saveCancel");
  await city(page, "Київ");
  await zone(page);
  await page.click("#addZone");
  await zone(page, { zoneName: "Прибудова", roofArea: "200", walls: "50", length: "5", slope: "2" });
  const before = await local(page), id = await saveNew(page, { saveObject: "Будинок 1", saveSystem: "К2" });
  assert.match(await flat(page, "#projectSaved"), /редакція 1: 2 зони\. Проєкт «Проєкт», розрахунок «Дощовий стік з покрівлі»/);
  const project = await openCalculation(id);
  assert.match(await bar(project), /Проєкт «Проєкт»Дощовий стік з покрівліРедакція 1.*об’єкт Будинок 1, система К2Незбережених змін немає/);
  assert.ok(await project.locator("#projectCompare").isHidden());
  assert.ok(await barButton(project, "Зберегти зміни").isDisabled());
  await project.locator("#zoneTabs button").nth(1).click();
  assert.match(await bar(project), /Незбережених змін немає/, "перегляд іншої зони не є зміною");
  assert.equal(await project.inputValue("#zoneName"), "Прибудова");
  await project.fill("#roofArea", "300");
  assert.match(await bar(project), /Є незбережені зміни/);
  await project.fill("#roofArea", "200");
  assert.match(await bar(project), /Незбережених змін немає/, "повернуте значення не є зміною");
  await project.fill("#roofArea", "300");
  await saveRevision(project, "Більша прибудова");
  // Заміна міста теж є новою редакцією: дощ лежить у кожній зоні.
  await city(project, "Львів");
  await saveRevision(project, "Львів");
  const [third, second, first] = await revisions(project, id);
  assert.deepEqual([first[0], second[1], third[1]], [1, "Більша прибудова", "Львів"]);
  assert.equal(first[2][0], second[2][0]);
  assert.notEqual(first[2][1], second[2][1]);
  assert.ok(third[2].every((q, i) => q !== second[2][i]));
  await store(project, "async (s, id) => { const all = await s.listRevisions(id); return s.restoreRevision({ calculationId: id, baseRevisionId: all[0].id, revisionId: all.at(-1).id }); }", id);
  const again = await openCalculation(id);
  assert.equal(await again.inputValue("#city"), "Київ");
  assert.equal((await revisions(again, id))[0][2][1], first[2][1]);
  // «Зберегти як новий розрахунок», «Скинути» й «Показати приклад» діють лише на відкритий розрахунок.
  await again.click("#example");
  await again.click("#reset");
  assert.equal(await local(again), before);
  // Адреса змінюється ще до перезавантаження, тому чекаємо саме на нову сторінку: у ній позначки вже немає.
  await again.evaluate(() => { window.beforeReturn = true; });
  await barButton(again, "Повернутися до звичайного розрахунку").click();
  await again.waitForFunction(() => !window.beforeReturn && !location.hash && document.readyState === "complete");
  assert.equal(await again.inputValue("#zoneName"), "Прибудова");
  assert.equal((await snapshotOf(again)).items.length, 2);
});

test("чернетка: незаповнена зона й незбережені зміни повертаються після закриття вкладки, у редакцію незаповнене не йде", async () => {
  const page = await open();
  await city(page, "Київ");
  await zone(page);
  const id = await saveNew(page), project = await openCalculation(id);
  await project.click("#addZone");
  await project.fill("#roofArea", "77");
  await shown(project, "Чернетку записано");
  await barButton(project, "Зберегти зміни").click();
  assert.ok(await project.isDisabled("#saveSubmit"));
  assert.match(await flat(project, "#savePending"), /«Зона 1» \(бракує: довжину стоку/);
  await project.keyboard.press("Escape");
  await project.close();
  const again = await openCalculation(id);
  await again.waitForSelector("#projectBar .draft");
  assert.match(await bar(again), /Є незбережена чернетка від .*: 2 зони\./);
  await barButton(again, "Продовжити чернетку").click();
  await again.waitForFunction(() => document.getElementById("roofArea").value === "77");
  await zone(again, { zoneName: "Нова", roofArea: "77" });
  await saveRevision(again);
  assert.equal((await revisions(again, id))[0][2].length, 2);
  assert.deepEqual(await store(again, "(s) => s.listDrafts()"), []);
  // Аварійний файл приймає й незаповнену зону.
  const file = await again.evaluate(async () => { document.getElementById("addZone").click(); const draft = { draftId: VKProjects.newId(), draftVersion: 1, createdAt: new Date().toISOString(), savedAt: new Date().toISOString(), calculationId: null, projectId: null, calculationTitle: "Дах", object: "", system: "", baseRevisionId: null, ...adapter.captureDraft() }; return (await VKProjects.recoveryFile({ draft, project: null })).blob.text(); });
  const opened = await store(again, "async (s, text) => { await s.importFile(new Blob([text])); return (await s.listDrafts()).map((x) => [x.calculatorId, x.itemCount]); }", file);
  assert.deepEqual(opened, [["roof-runoff", 3]]);
});

test("зона без K зберігається з порожньою витратою, сума позначена неповною", async () => {
  const page = await open();
  await city(page, "Київ");
  await zone(page);
  await page.click("#addZone");
  await zone(page, { zoneName: "Довгий скат", length: "90", slope: "0,1" });
  const id = await saveNew(page), saved = await store(page, "async (s, id) => s.getSnapshot((await s.getCalculation(id)).revision.id)", id);
  assert.deepEqual([saved.items[1].state, saved.items[1].results.K, saved.items[1].results.Q, saved.items[1].display.Q], ["undefined", null, null, null]);
  assert.deepEqual([saved.summary.undefinedCount, saved.summary.manualCheckCount, saved.summary.failedCount, saved.summary.values[0].label], [1, 1, 0, "Q лише 1 з 2 зон"]);
  assert.equal(saved.table.rows[1][10], "не визначено");
  const projects = await open(PROJECTS);
  await projects.locator("#projectList a").first().click();
  await projects.waitForSelector(".main-result");
  assert.match(await flat(projects, ".main-result"), /2 зони Q лише 1 з 2 зон = [\d,]+ л\/ ?с .*Витрату не визначено: 1/);
  assert.doesNotMatch(await flat(projects, "#project"), /Перевірити вручну|Не виконано/);
});

test("після зміни таблиці А.1 збережені числа ті самі; нові беруться лише кнопкою, з показом «було, стало»", async () => {
  const page = await open();
  await city(page, "Київ");
  await zone(page);
  const id = await saveNew(page), [[, , [before]]] = await revisions(page, id);
  patchRain = (x) => { const y = x.replace("1.82,104,143,0.71,0.73,0.69", "1.82,150,143,0.71,0.73,0.75"); assert.notEqual(x, y); return y; };
  const project = await openCalculation(id);
  await project.waitForSelector("#rainUpdate:not([hidden])");
  assert.match(await flat(project, "#rainUpdate"), /q₂₀ було 104, стало 150; n₃ було 0,69, стало 0,75\. Розрахунок лишився з попередніми числами/);
  assert.match(await bar(project), /Незбережених змін немає/);
  assert.match(await flat(project, "#rainNow"), /104/);
  await project.getByRole("button", { name: "Взяти нові числа" }).click();
  assert.ok(await project.locator("#rainUpdate").isHidden());
  await saveRevision(project);
  const [[, , [after]], [, , [old]]] = await revisions(project, id);
  assert.equal(old, before);
  assert.notEqual(after, before);
});

test("новіша версія калькулятора: порівняння в ізольованій копії, збережене не змінюється саме", async () => {
  const page = await open(), frames = [];
  await city(page, "Київ");
  await zone(page);
  await page.click("#addZone");
  await zone(page, { zoneName: "Мала", roofArea: "50", inletCount: "2", inletCapacity: "9" });
  await page.exposeFunction("sawFrame", (x) => frames.push(x));
  await page.evaluate(() => new MutationObserver((list) => { for (const { addedNodes } of list) for (const x of addedNodes) if (x.tagName === "IFRAME") sawFrame([x.getAttribute("sandbox"), x.src]); }).observe(document.body, { childList: true }));
  const asked = requests.length;
  assert.deepEqual(await page.evaluate(async () => (await adapter.compareWithCurrent(adapter.createSnapshot())).items.map((x) => x.state)), ["same", "same"]);
  assert.deepEqual(frames, [["allow-scripts", PAGE + "?compare#compare"]]);
  assert.ok(!requests.slice(asked).some((x) => x.endsWith(".csv")), "ізольована копія не читає таблиці міст");
  const id = await saveNew(page), [[, , before]] = await revisions(page, id);
  patch = NEWER;
  assert.match(await comparison(await openCalculation(id)), /Розбіжностей у числах і висновках не знайдено\. Без змін: 2 зони/);
  // Нові координати графіка дають інше K; решта формул методики 1.0 та сама.
  const change = (from, to) => (x) => { const y = x.replace(from, to); assert.notEqual(x, y); return y; }, ks = await page.evaluate(() => adapter.createSnapshot().items.map((x) => x.results.K));
  patchCore = change("value: Math.round(exact * 100 + 1e-9) / 100, exact,", "value: Math.round(exact * 100 + 5 + 1e-9) / 100, exact: exact + 0.05,");
  const project = await openCalculation(id), text = await comparison(project);
  assert.match(text, /відрізняються: 2 зони\. Зона 1 «Дах».*Витрата Q, л\/с.*Причину не вказано/);
  assert.match(await bar(project), /Незбережених змін немає/);
  await project.getByRole("button", { name: "Взяти поточні числа" }).click();
  assert.match(await bar(project), /Є незбережені зміни/);
  await saveRevision(project);
  const [[, , after], [, , old]] = await revisions(project, id);
  assert.deepEqual(old, before);
  after.forEach((q, i) => assert.ok(Math.abs(q / before[i] - (ks[i] + 0.05) / ks[i]) < 1e-9));
  // Змінена формула без нової версії методики: запис відхиляється, збережене лишається.
  patchCore = change("const runoff = (kr, F, r) => kr * F * r;", "const runoff = (kr, F, r) => 1.01 * kr * F * r;");
  const wrong = await openCalculation(id);
  await wrong.fill("#roofArea", "1500");
  await barButton(wrong, "Зберегти зміни").click();
  await wrong.click("#saveSubmit");
  await wrong.waitForFunction(() => /число не відповідає іншим збереженим числам/.test(document.getElementById("saveDialog").textContent));
  assert.equal((await revisions(wrong, id)).length, 2);
});

test("прихована копія не відкрилася з першого разу: друга спроба сама дає порівняння, зайвого на сторінці не лишається", async () => {
  const page = await open();
  await city(page, "Київ");
  await zone(page);
  let asked = 0;
  // Перший запит лишається без відповіді, наче зв'язок завмер.
  await context.route((url) => url.pathname === FILE && url.search === "?compare", (route) => { if (asked++) return route.fallback(); });
  assert.deepEqual(await page.evaluate(async () => (await adapter.compareWithCurrent(adapter.createSnapshot())).items.map((x) => x.state)), ["same"]);
  assert.equal(asked, 2);
  assert.equal(await page.locator("iframe").count(), 0);
});

/* ---------- Місце будівництва ---------- */

const UZHHOROD = { code: "UA21100230010016545", name: "Ужгород", category: "місто", region: "Закарпатська область", raion: "Ужгородський район", hromada: "Ужгородська громада", lat: 48.6191, lon: 22.2716, point: null, dataset: "GEO-KATOTTG", verified: "2026-12-28", decisions: [] };
const BROVARY = { ...UZHHOROD, code: "UA32060050010081797", name: "Бровари", region: "Київська область", raion: "Броварський район", hromada: "Броварська громада", lat: 50.5096, lon: 30.8032 };

test("місце з картки проєкту: пункт підставляється в новий розрахунок, проєкт і об'єкт уже вибрано", async () => {
  const projects = await open(PROJECTS), id = await store(projects, "async (s, site) => { await s.createProject({ name: 'Інший' }); const { project } = await s.createProject({ name: 'Склад' }); await s.setSite(project.id, project.metaVersion, { site }); await s.createProject({ name: 'Останній' }); return project.id; }", UZHHOROD);
  await projects.goto(`${PROJECTS}#project=${id}`);
  await projects.reload();
  // Загальне посилання на калькулятор має таку саму назву, тому беремо те, що несе місце проєкту.
  await projects.locator(`main a[href*="place="][href*="project=${id}"]`, { hasText: /^Дощовий стік з покрівлі$/ }).click();
  await projects.waitForSelector("#placeNote:not([hidden])");
  assert.match(await flat(projects, "#placeNote"), /^Місце будівництва: Ужгород, .*Параметри дощу взято для цього місця\.$/);
  assert.equal(await projects.inputValue("#city"), "Ужгород");
  await zone(projects);
  await projects.click("#saveToProject");
  await projects.waitForFunction(() => !document.getElementById("saveProject").disabled);
  assert.equal(await projects.locator("#saveProject option:checked").textContent(), "Склад");
  await projects.click("#saveSubmit");
  await projects.waitForSelector("#projectSaved:not([hidden])");
  const calculation = await store(projects, "async (s, id) => (await s.getProject(id)).calculations[0].id", id);
  // Інше місце в картці збереженого розрахунку не змінює: лише повідомлення й кнопка.
  await store(projects, "async (s, [id, site]) => { const { project } = await s.getProject(id); await s.setSite(id, project.metaVersion, { site }); }", [id, BROVARY]);
  const page = await openCalculation(calculation);
  await page.waitForSelector("#placeNote:not([hidden])");
  assert.match(await flat(page, "#placeNote"), /Місця будівництва «Бровари, .*» у таблиці А\.1 немає\. Нижче найближчі пункти таблиці.*пункт вибирає інженер\./);
  assert.match(await bar(page), /Незбережених змін немає/);
  assert.equal(await page.inputValue("#city"), "Ужгород");
  const options = page.locator("#placeNote button");
  assert.equal(await options.count(), 3);
  assert.match(await options.first().textContent(), /^Бориспіль, \d+ км$/);
  // Той самий пункт, вибраний зі списку, ще не є записаним рішенням інженера.
  await city(page, "Бориспіль");
  assert.match(await flat(page, "#placeNote"), /Самого місця в таблиці А\.1 немає, у розрахунку пункт Бориспіль, 19 км\. Вибір підтверджує інженер\. Підтвердити вибір/);
  await options.first().click();
  assert.equal(await page.inputValue("#city"), "Бориспіль");
  assert.match(await flat(page, "#placeNote"), /Пункт вибрав інженер для місця будівництва «Бровари.*у таблиці А\.1 цього місця немає, відстань \d+ км/);
  await saveRevision(page);
  const saved = await store(page, "async (s, id) => s.getSnapshot((await s.getCalculation(id)).revision.id)", calculation);
  assert.match(saved.items[0].inputs.rain.note, /Пункт вибрав інженер/);
  assert.deepEqual(saved.items[0].infos, [saved.items[0].inputs.rain.note]);
});

test("місце з карти: рішення інженера застосовується, а вже введений дощ сам не змінюється", async () => {
  const page = await open(`${PAGE}#place=UA00000000000000000`);
  await page.waitForSelector("#placeNote:not([hidden])");
  assert.match(await flat(page, "#placeNote"), /немає в довіднику/);
  // Без рішення інженера пункт поза таблицею А.1 не підставляється сам.
  await page.goto("about:blank");
  await page.goto(`${PAGE}#place=${BROVARY.code}`);
  await page.waitForSelector("#placeNote button");
  assert.equal(await page.inputValue("#city"), "");
  await page.goto("about:blank");
  await page.goto(`${PAGE}#${new URLSearchParams({ place: BROVARY.code, set: "arch-climate:I;rain-a1:Київ|Північні області" })}`);
  await page.waitForFunction(() => document.getElementById("city").value === "Київ");
  await zone(page);
  const before = await local(page);
  await page.goto("about:blank");
  await page.goto(`${PAGE}#place=${UZHHOROD.code}`);
  await page.waitForSelector("#placeNote button");
  assert.match(await flat(page, "#placeNote"), /Місце будівництва: Ужгород, .*У розрахунку інші параметри дощу\. Взяти: Ужгород/);
  assert.equal(await local(page), before);
  await page.locator("#placeNote button").click();
  assert.equal(await page.inputValue("#city"), "Ужгород");
});

/* ---------- Файли, сумісність, вигляд ---------- */

test("файл проєкту й повна копія: записане й прочитане однакові, копія та кошик працюють", async () => {
  const page = await open();
  await city(page, "Київ");
  await zone(page);
  const id = await saveNew(page, { project: "Будинок" });
  const files = await store(page, `async (s, id) => {
    const [{ id: project }] = await s.listProjects(), read = async ({ files }) => Promise.all(files.map((x) => x.blob.text())), copy = (await s.copyCalculation(id)).calculation;
    await s.setCalculationTrashed(copy.id, copy.metaVersion, true);
    return { project: await read(await s.exportProject(project)), all: await read(await s.exportWorkspace()) };
  }`, id);
  const other = await browser.newContext({ locale: "uk-UA" });
  try {
    await other.route("**/*", (route) => { const { pathname } = new URL(route.request().url()); return route.fulfill({ contentType: TYPES[extname(pathname)] ?? "text/plain", body: readFileSync(new URL("." + pathname, root)) }); });
    const clean = await open(PROJECTS, other);
    for (const [text] of [files.project, files.all]) {
      const got = await store(clean, "async (s, text) => { const { projects: [{ id }] } = await s.importFile(new Blob([text]), { repeat: true }), { calculations } = await s.getProject(id); return VKProjects.canonicalJson(await s.getSnapshot(calculations[0].currentRevisionId)); }", text);
      assert.equal(got, await clean.evaluate((x) => VKProjects.canonicalJson(x), JSON.parse(text).payload.revisions[0].snapshot));
    }
    assert.equal(JSON.parse(files.project[0]).formatVersion, 1);
  } finally { await other.close(); }
});

test("зразок файла відкривається, і поточна версія дає ті самі дані", async () => {
  const sample = read("tests/data/projects/zrazok-pokrivlia-v1.vk-project.json"), page = await open(), saved = JSON.parse(sample).payload.revisions.at(-1).snapshot;
  await store(page, "async (s, text) => { await s.importFile(new Blob([text])); }", sample);
  const now = await page.evaluate((items) => { host.setRecords(items.map(({ itemId, inputs }) => ({ itemId, inputs }))); return adapter.createSnapshot(); }, saved.items);
  const plain = (x) => ({ ...x, calcVersion: "", items: x.items.map((y) => ({ ...y, calcVersion: "" })) });
  assert.deepEqual(plain(now), plain(saved));
  assert.deepEqual(new Set(saved.items.map((x) => x.state)), new Set(["passed", "failed", "manual", "caution", "undefined"]));
});

test("пошкоджений або новіший запис не приймається", async () => {
  const page = await open();
  await city(page, "Київ");
  await zone(page);
  await page.click("#addZone");
  await zone(page, { zoneName: "Б", roofArea: "20" });
  const message = (change) => page.evaluate(async (change) => {
    const snapshot = structuredClone(adapter.createSnapshot());
    Function("x", change)(snapshot);
    const s = await VKProjects.open();
    try { await s.createCalculation({ newProject: { name: "Проба" }, title: "А", snapshot }); return "записано"; } catch (e) { return e.message; } finally { s.close(); }
  }, change);
  assert.match(await message("x.summary.failedCount += 1"), /лічильники не відповідають станам/);
  assert.match(await message("x.items[1].inputs = JSON.parse(JSON.stringify(x.items[1].inputs)); x.items[1].inputs.rain.q20 = 120"), /дощ має бути однаковий для всіх зон/);
  assert.match(await message("x.items[0].results.Q = null"), /витрата не відповідає коефіцієнту K/);
  assert.match(await message("x.items[0].results = null"), /запис неповний/);
  assert.match(await message("x.items[0].state = 'unfilled'"), /запис неповний/);
  assert.match(await message("x.items[0].parameters[0].reference = 'вигадане'"), /немає такого джерела/);
  assert.match(await message("x.items[0].steps[0].formula = 'невідома'"), /немає такої формули/);
  assert.match(await message("x.items[0].inputs.rain.extra = 1"), /невідоме поле/);
  assert.match(await message("delete x.adapterDataVersion"), /adapterDataVersion/);
  assert.equal(await message(""), "записано");
  const file = JSON.parse(read("tests/data/projects/zrazok-pokrivlia-v1.vk-project.json"));
  file.payload.revisions[0].snapshot.adapterDataVersion = 2;
  assert.equal(await store(page, "async (s, text) => s.importFile(new Blob([text])).then(() => '', (e) => e.code)", JSON.stringify(file)), "newer-version");
});

// Змінює готову редакцію й пробує зберегти її напряму та відкрити з файла. Контрольну суму файла перераховано: відхилити має саме перевірка змісту.
const attemptWith = (page, sample, change) => page.evaluate(async ([file, change]) => {
  const { snapshot } = file.payload.revisions[0], s = await VKProjects.open(), attempt = (work) => work.then(() => "записано", (e) => e.message);
  Function("x", change)(snapshot);
  file.checksum.value = await VKProjects.sha256(VKProjects.canonicalJson(file.payload));
  try { return [await attempt(s.createCalculation({ newProject: { name: "Проба" }, title: "А", snapshot })), await attempt(s.importFile(new Blob([JSON.stringify(file)]), { repeat: true }))]; } finally { s.close(); }
}, [sample, change]);

test("кожне збережене число сходиться з іншими: змінене окремо не записується й не відкривається з файла", async () => {
  const page = await open(PROJECTS), sample = JSON.parse(read("tests/data/projects/zrazok-pokrivlia-v1.vk-project.json")), { items } = sample.payload.revisions[0].snapshot;
  const full = items.findIndex((x) => x.results.load !== null && x.results.needed !== null), open0 = items.findIndex((x) => x.results.K === null), noPassport = items.findIndex((x) => x.inlets === "no-passport"), noInlets = items.findIndex((x) => x.inlets === "none");
  assert.ok([full, open0, noPassport, noInlets].every((x) => x >= 0));
  const attempt = (change) => attemptWith(page, sample, change);
  const refused = async (change, reason) => { for (const message of await attempt(change)) assert.match(message, reason, change); };
  assert.deepEqual(await attempt(""), ["записано", "записано"]);
  const at = `x.items[${full}].results`;
  for (const key of ["F", "B", "kr", "r", "Q", "load"]) await refused(`${at}.${key} *= 1.001`, /число не відповідає іншим збереженим числам/);
  await refused(`${at}.K += 0.01`, /results\.K \(число не відповідає/);
  await refused(`${at}.Kexact += 0.01`, /results\.K \(число не відповідає/);
  await refused(`${at}.needed += 1`, /results\.needed \(число не відповідає/);
  // Немає там, де має бути, і є там, де не може бути.
  for (const key of ["Kexact", "r", "load", "needed"]) await refused(`${at}.${key} = null`, /число не відповідає іншим збереженим числам/);
  for (const key of ["Kexact", "r", "load", "needed"]) await refused(`x.items[${open0}].results.${key} = 1`, /число не відповідає іншим збереженим числам/);
  await refused(`x.items[${noPassport}].results.needed = 1`, /results\.needed/);
  await refused(`x.items[${noInlets}].results.load = 1`, /results\.load/);
  // Введене, параметри звіту й висновок про воронки теж мають відповідати числам.
  await refused(`x.items[${full}].inputs.roofArea = "2500"`, /results\.F \(число не відповідає/);
  await refused(`x.items[${full}].parameters.find((y) => y.id === "slope").value *= 2`, /не відповідає введеним даним/);
  await refused(`x.items[${full}].inlets = "none"`, /висновок про воронки/);
  // Похибка в останніх знаках не є розбіжністю.
  assert.deepEqual(await attempt(`for (const key of ["F", "B", "r", "Q", "load"]) ${at}[key] *= 1 + 1e-12`), ["записано", "записано"]);
});

test("тексти, параметри, кроки, таблиця й стан зони відповідають числам: суперечливий запис не зберігається й не відкривається", async (t) => {
  const page = await open(PROJECTS), sample = JSON.parse(read("tests/data/projects/zrazok-pokrivlia-v1.vk-project.json")), { items } = sample.payload.revisions[0].snapshot;
  const of = (state) => `x.items[${items.findIndex((x) => x.state === state)}]`, zone = of("failed"), p = (id) => `${zone}.parameters.find((y) => y.id === "${id}")`, step = (id) => `${zone}.steps.find((y) => y.id === "${id}")`, row = (name) => `${zone}.rows.find((y) => y[0] === "${name}")`;
  // Стан видають за кращий і узгоджують лічильники, статус і рядок таблиці.
  const passed = (at) => `${at}.state = "passed"; ${at}.status = "Витрату пораховано. Не виявлено зауважень у межах реалізованих перевірок."; const n = (s) => x.items.filter((y) => y.state === s).length; Object.assign(x.summary, { warningCount: x.items.length - n("passed"), failedCount: n("failed"), undefinedCount: n("undefined"), manualCheckCount: n("manual") + n("undefined") });`;
  const damage = [
    ...["roofArea", "F", "length", "slope", "kr", "B", "K", "r", "Q"].map((key) => [`display.${key}`, `${zone}.display.${key} = "1,23"`, new RegExp(`display\\.${key} \\(текст не відповідає збереженим числам`)]),
    ["display.wallArea", `${zone}.display.wallArea = "50"`, /display\.wallArea/], ["display.Q без K", `${of("undefined")}.display.Q = "12"`, /display\.Q \(значення не визначено/], ["display.Q огрублено", `${zone}.display.Q = "49"`, /display\.Q/],
    ...["roofArea", "wallArea", "length", "slope", "kr", "q20", "n", "inletCount", "inletCapacity"].map((id) => [`parameters.${id}.text`, `${p(id)}.text = "7,77"`, new RegExp(`parameters\\.${id}\\.text`)]),
    ["одиниця параметра", `${p("length")}.unit = "мм"`, /parameters\.length\.unit/], ["джерело параметра", `${p("q20")}.reference = "dbn64-t18"`, /parameters\.q20\.reference/], ["примітка параметра", `${p("kr")}.note = "Категорія I"`, /parameters\.kr\.note/],
    ...["roofArea", "wallArea", "kr", "q20", "n", "inletCapacity"].map((id) => [`вилучено параметр ${id}`, `${zone}.parameters = ${zone}.parameters.filter((y) => y.id !== "${id}")`, new RegExp(`parameters\\.${id} \\(немає обов'язкового параметра`)]),
    ["продубльовано параметр", `${zone}.parameters.push({ ...${p("slope")} })`, /parameters \(ID повторюється/], ["зайвий параметр", `${of("passed")}.parameters.push({ ...${p("inletCount")} })`, /parameters\.inletCount \(зайвий параметр/],
    ["steps: підстановка F", `${step("F")}.substitution = ${step("F")}.substitution.replace("900", "800")`, /steps\.F\.substitution/], ["steps: підстановка B", `${step("B")}.substitution = ${step("B")}.substitution.replace("·30²", "·20²")`, /steps\.B\.substitution/], ["steps: підстановка r", `${step("r")}.substitution = ${step("r")}.substitution.replace("2,61", "2,16")`, /steps\.r\.substitution/],
    ["steps: підстановка Q", `${step("Q")}.substitution = ${step("Q")}.substitution.replace("= 2·", "= 1·")`, /steps\.Q\.substitution/], ["steps: підстановка K", `${step("K")}.substitution = "Між ізолініями K = 1,2 (B = 30) і K = 1,1 (B = 50) за n = 0,69"`, /steps\.K\.substitution/],
    ...["F", "B", "K", "r", "Q"].map((id) => [`steps: результат ${id}`, `${step(id)}.result = "1,5"`, new RegExp(`steps\\.${id}\\.result`)]), ["steps: вилучено крок", `${zone}.steps.pop()`, /steps \(кроки не відповідають/],
    ["пояснення K", `${zone}.reading.text = "між ізолініями K = 1,2 (B = 30) і K = 1,1 (B = 50) за n = 0,69"; ${step("K")}.substitution = "М" + ${zone}.reading.text.slice(1)`, /reading \(пояснення не відповідає/],
    ...["Параметри дощу", "Площа покрівлі Fк", "Прилеглі стіни Fст", "Розрахункова площа F", "Довжина стоку L", "Середній ухил I", "Параметр B", "Коефіцієнт K", "Інтенсивність r", "Витрата Q", "Кількість воронок", "Продуктивність воронки за паспортом"].map((name) => [`rows: ${name}`, `${row(name)}[1] = "3,21"`, new RegExp(`rows\\.${name}`)]),
    ["rows: вилучено рядок", `${zone}.rows.pop()`, /rows \(рядки/], ["rows: продубльовано рядок", `${zone}.rows[1] = ${zone}.rows[2]`, /rows \(рядки/],
    ["таблиця: Q", `x.table.rows[${items.findIndex((x) => x.state === "failed")}][10] = "1,5"`, /table\.rows\[\d\]/], ["таблиця: застереження", `x.table.rows[${items.findIndex((x) => x.state === "failed")}][11] = "Не виявлено зауважень у межах реалізованих перевірок"`, /table\.rows/], ["таблиця: одиниця", `x.table.columns[10].unit = "м³/с"`, /table \(таблиця/],
    ["підсумок Q", `x.summary.values[0].text = "55"`, /summary\.values\.Q/], ["підсумок F", `x.summary.values[1].text = "55"`, /summary\.values\.F/], ["підсумок видано за повний", `x.summary.values[0].label = "Q усієї покрівлі"`, /summary\.values/],
    ...["caution", "failed", "manual"].map((state) => [`passed замість ${state}, застереження лишилися`, passed(of(state)), /state \(стан зони не відповідає її застереженням/]), ["passed замість undefined", passed(of("undefined")), /витрата не відповідає коефіцієнту K/],
    ["passed і вилучене застереження", `${of("caution")}.checks = ${of("caution")}.checks.filter((y) => y.cls !== "warn"); ${passed(of("caution"))}`, /checks\.inlet-single \(немає обов'язкового застереження/], ["рівень застереження знижено", `${of("caution")}.checks.find((y) => y.cls === "warn").cls = "info"; ${passed(of("caution"))}`, /рівень застереження/],
    ["недостатні воронки названо достатніми", `const c = ${zone}.checks.find((y) => y.id === "inlets"); c.cls = "ok"; c.title = "Паспортна продуктивність за прийнятим розподілом — достатня"; ${passed(zone)}`, /рівень застереження/], ["числа в застереженні", `const c = ${zone}.checks.find((y) => y.id === "inlets"); c.detail = c.detail.replace("24,43", "4,43")`, /checks\.inlets\.detail/],
    ["вигадане застереження", `${of("passed")}.checks.push({ ...${of("caution")}.checks.find((y) => y.id === "inlet-single") })`, /застереження не відповідає даним зони/], ["статус не того стану", `${zone}.status = "Витрату пораховано, є застереження."`, /status \(текст не відповідає стану/],
    ["inlets", `${zone}.inlets = "ok"`, /висновок про воронки/], ["infos", `${zone}.infos = ["Усе перевірено."]`, /infos \(примітки/], ["warnings", `${zone}.warnings = [{ cls: "warn", text: "Зайве" }]`, /infos \(примітки/], ["лічильник", "x.summary.warningCount -= 1", /лічильники не відповідають станам/]
  ];
  for (const [name, change, reason] of damage) {
    const [saved, opened] = await attemptWith(page, sample, change);
    assert.match(saved, reason, `${name}: збереження`); assert.match(opened, reason, `${name}: файл`);
  }
  t.diagnostic(`відхилено під час збереження й відкриття: ${damage.length}: ${damage.map(([name]) => name).join("; ")}`);
  // Інший браузер може ставити між тисячами інший пробіл: це той самий запис.
  for (const space of ["\\u202f", " "]) assert.deepEqual(await attemptWith(page, sample, `Object.assign(x, JSON.parse(JSON.stringify(x).replace(/\\u00a0/g, "${space}")))`), ["записано", "записано"]);
});

test("походження дощу: місце, точка, джерело й спосіб вибору лежать у кожній зоні; без походження запис теж відкривається", async () => {
  const page = await open(), origin = () => page.evaluate(() => { const all = adapter.createSnapshot().items.map((x) => x.inputs.rain.origin ?? null); if (new Set(all.map((x) => JSON.stringify(x))).size !== 1) throw new Error("різне"); return all[0]; });
  await city(page, "Київ");
  await zone(page);
  await page.click("#addZone");
  await zone(page, { zoneName: "Б" });
  assert.deepEqual(await origin(), { name: "", code: null, point: null, place: "own", choice: "engineer" });
  // Приклад не має походження: його ніхто не вибирав.
  await page.click("#example");
  assert.equal(await origin(), null);
  await saveNew(page, { project: "Без походження" });
  // Карта: точка будівництва й рішення інженера.
  await page.goto("about:blank");
  await page.goto(`${PAGE}#${new URLSearchParams({ place: UZHHOROD.code, point: "48.6,22.3" })}`);
  await page.waitForSelector("#placeNote button");
  await page.locator("#placeNote button").click();
  const own = { name: "Ужгород, Закарпатська область", code: UZHHOROD.code, point: { lat: 48.6, lon: 22.3 }, place: "own", choice: "confirmed" }, got = await origin();
  assert.deepEqual({ ...got, name: "" }, { ...own, name: "" });
  assert.match(got.name, /^Ужгород/);
  // Після оновлення сторінки походження лишається.
  await page.reload();
  await page.waitForFunction(() => document.getElementById("city").value === "Ужгород");
  assert.deepEqual(await origin(), got);
  // Ручне введення.
  await page.click("#rainMode");
  await page.waitForSelector("#placeNote:not([hidden])");
  for (const [id, value] of [["manualName", "Ужгород"], ["manualQ20", "100"], ["manualN", "0,7"], ["manualSource", "лист"]]) await page.fill("#" + id, value);
  assert.deepEqual(await origin(), { ...got, choice: "manual" });
  assert.match(await flat(page, "#placeNote"), /Параметри дощу для нього введено вручну/);
  const id = await saveNew(page, { project: "Ручний" }), saved = await store(page, "async (s, id) => s.getSnapshot((await s.getCalculation(id)).revision.id)", id);
  assert.ok(saved.items.length === 2 && saved.items.every((x) => x.rows.some(([name, value]) => name === "Місце, для якого взято дощ" && /^Ужгород, .*код КАТОТТГ UA21100230010016545, точка будівництва 48,6000; 22,3000, вибрано самостійно$/.test(value)) && x.rows.some(([, value]) => value === "значення введено вручну")));
  // Суперечливе або зіпсоване походження не записується.
  for (const change of ["choice = 'confirmed'", "code = null", "place = 'інше'", "code = 'UA1'", "point = { lat: 5, lon: 5 }", "зайве = 1"]) assert.match(await page.evaluate(async (change) => {
    const snapshot = structuredClone(adapter.createSnapshot()), s = await VKProjects.open();
    for (const x of snapshot.items) Function("o", "o." + change)(x.inputs.rain.origin);
    try { await s.createCalculation({ newProject: { name: "Проба" }, title: "А", snapshot }); return "записано"; } catch (e) { return e.message; } finally { s.close(); }
  }, change), /inputs\.rain\.origin/, change);
});

test("місце проєкту змінилося: стара редакція має старий дощ і попередження, новий пункт лише після дії", async () => {
  const projects = await open(PROJECTS), project = await store(projects, "async (s, site) => { const { project } = await s.createProject({ name: 'Склад' }); await s.setSite(project.id, project.metaVersion, { site }); return project.id; }", UZHHOROD);
  const page = await open(`${PAGE}#${new URLSearchParams({ place: UZHHOROD.code, project })}`);
  await page.waitForFunction(() => document.getElementById("city").value === "Ужгород");
  await zone(page);
  const id = await saveNew(page, { project: "Склад", existing: true }), last = (p) => store(p, "async (s, id) => s.getSnapshot((await s.getCalculation(id)).revision.id)", id), before = await last(page), { rain } = before.items[0].inputs;
  assert.deepEqual([rain.origin.code, rain.origin.place, rain.origin.choice], [UZHHOROD.code, "project", "confirmed"]);
  const move = (site, object = null) => store(page, "async (s, [id, site, object]) => { const { project } = await s.getProject(id); await s.setSite(id, project.metaVersion, { site, ...(object && { object }) }); }", [project, site, object]);
  const same = await openCalculation(id);
  await same.waitForSelector("#placeNote:not([hidden])");
  assert.match(await flat(same, "#placeNote"), /^Місце будівництва: Ужгород, .*Параметри дощу взято для цього місця\.$/);

  await move(BROVARY);
  const calculation = await openCalculation(id);
  await calculation.waitForSelector("#placeNote:not([hidden])");
  assert.match(await flat(calculation, "#placeNote"), /^Місце змінилося\. Параметри дощу в розрахунку взято для «Ужгород.*», а тепер у проєкті «Бровари.*»\. Збережений дощ не змінено\. Місця будівництва «Бровари.*» у таблиці А\.1 немає\. Нижче найближчі/);
  assert.ok(await calculation.locator("#placeNote").evaluate((x) => x.classList.contains("moved")));
  assert.equal(await calculation.inputValue("#city"), "Ужгород");
  assert.match(await bar(calculation), /Незбережених змін немає/);
  assert.deepEqual(await calculation.evaluate(() => adapter.createSnapshot().items), before.items);
  assert.deepEqual(await last(calculation), before);

  // Новий пункт вибирає людина; рішення й нове місце потрапляють у нову редакцію, стара лишається.
  await calculation.locator("#placeNote button").first().click();
  assert.doesNotMatch(await flat(calculation, "#placeNote"), /Місце змінилося/);
  assert.match(await bar(calculation), /Є незбережені зміни/);
  await saveRevision(calculation, "Нове місце");
  const after = await last(calculation), now = after.items[0].inputs.rain;
  assert.equal(now.name, "Бориспіль");
  assert.match(now.note, /Пункт вибрав інженер для місця будівництва «Бровари/);
  assert.deepEqual([now.origin.code, now.origin.place, now.origin.choice], [BROVARY.code, "project", "engineer"]);
  assert.deepEqual(await store(calculation, "async (s, id) => s.getSnapshot((await s.listRevisions(id)).at(-1).id)", id), before);

  // Та сама назва, але інша точка: числа ті самі, а місце треба записати.
  await move({ ...BROVARY, point: { lat: 50.52, lon: 30.81 } });
  const point = await openCalculation(id);
  await point.waitForSelector("#placeNote:not([hidden])");
  assert.match(await flat(point, "#placeNote"), /^Місце змінилося\. .*«Бровари.*» з іншою точкою будівництва, а тепер у проєкті/);
});

test("код у назвах і примітках показується як текст", async () => {
  const page = await open();
  await page.click("#rainMode");
  await page.fill("#manualName", PAYLOAD.slice(0, 120)); await page.fill("#manualQ20", "100"); await page.fill("#manualN", "0,7"); await page.fill("#manualSource", PAYLOAD);
  await zone(page, { zoneName: PAYLOAD.slice(0, 80), inletCount: "2", inletNote: PAYLOAD });
  const id = await saveNew(page, { project: PAYLOAD, saveCalculationTitle: PAYLOAD }), project = await openCalculation(id), projects = await open(PROJECTS);
  assert.ok((await bar(project)).includes(PAYLOAD));
  await projects.locator("#projectList a").first().click();
  await projects.waitForSelector(".main-result");
  await projects.locator('[data-key^="history:"]').first().click();
  await projects.locator("#dialog").getByRole("button", { name: /Переглянути|Показати/ }).first().click();
  await projects.waitForSelector("#dialog .view");
  assert.ok((await projects.textContent("#dialog")).includes(PAYLOAD));
  assert.match(await projects.textContent("#dialog"), /Зона 1/);
  for (const x of [page, project, projects]) assert.equal(await x.evaluate(() => window.hacked), undefined);
});

test("екран 390 і 1366 пікселів: панель, вікно, порівняння й місце вміщуються", async () => {
  const first = await open();
  await city(first, "Київ");
  await zone(first, { zoneName: "Дуже довга назва зони покрівлі над сходовою кліткою та ліфтовою шахтою" });
  const id = await saveNew(first);
  await store(first, "async (s, site) => { const [{ id }] = await s.listProjects(), { project } = await s.getProject(id); await s.setSite(id, project.metaVersion, { site }); }", BROVARY);
  patch = NEWER;
  for (const width of [1366, 390]) {
    const page = await openCalculation(id);
    await page.setViewportSize({ width, height: 844 });
    await comparison(page);
    await page.waitForSelector("#placeNote:not([hidden])");
    const over = () => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    assert.ok(await over() <= 0, `${width}: горизонтальне прокручування`);
    await page.fill("#slope", "1");
    await barButton(page, "Зберегти зміни").click();
    const box = await page.locator("#saveDialog").boundingBox();
    assert.ok(box.x >= 0 && box.x + box.width <= width, `${width}: вікно`);
    await page.keyboard.press("Escape");
    assert.equal(await page.evaluate(() => document.getElementById("saveDialog").open), false);
    await page.close();
  }
});

test("без файлів проєктів калькулятор рахує, а розрахунок із проєкту пояснює збій", async () => {
  await context.route("**/assets/projects*.js*", (route) => route.fulfill({ status: 404, body: "" }));
  patch = (x) => x;
  const page = await open();
  await city(page, "Київ");
  await zone(page);
  assert.equal((await flat(page, "#metrics .metric >> nth=0")).match(/\d+,\d+/)[0], "29,43");
  assert.ok(await page.locator("#saveToProject").isHidden());
  const project = await open(`${PAGE}#calculation=00000000-0000-4000-8000-000000000000`);
  assert.match(await bar(project), /Не вдалося завантажити модуль проєктів/);
});
