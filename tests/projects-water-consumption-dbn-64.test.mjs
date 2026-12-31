// Водоспоживання у «Проєктах» (assets/projects-water-consumption-dbn-64.js): 160 об'єктів незалежної програми в збереженому знімку,
// зміна кожного числа окремо, редакції, чернетки, місце з проєкту, зміна таблиць бібліотеки, новіша версія, файли, звіт, вузький екран.
// Спільну частину докладно перевіряє tests/projects-water-pressure.test.mjs. Сценарії 10, 22 і 23 завдання позначено в назвах.
// Потрібен Playwright. Запуск: node --test tests/projects-water-consumption-dbn-64.test.mjs
// Інший браузер: BROWSER=firefox або BROWSER=webkit перед командою.
import test, { after, afterEach, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { extname } from "node:path";
import { HEAT, HOST, P, R, V, fileOf, itemOf, read, readBack, snapshotOf } from "./lib/projects-water.mjs";
import { consumer, custom, cycle, data, fixtures, pool, shift, showers, water, watering } from "./lib/water-consumption.mjs";

const engine = createRequire(import.meta.url)("playwright")[process.env.BROWSER || "chromium"];
const root = new URL("../", import.meta.url);
const ORIGIN = "https://projects.test", FILE = "/calculators/water-consumption-dbn-64.html", PAGE = ORIGIN + FILE, PROJECTS = ORIGIN + "/projects.html", SAMPLE = "tests/data/projects/zrazok-vodospozhyvannia-v1.vk-project.json", SAMPLE_11 = "tests/data/projects/zrazok-vodospozhyvannia-0.3.0.vk-project.json", SAMPLE_12 = "tests/data/projects/zrazok-vodospozhyvannia-0.4.0.vk-project.json";
const PAYLOAD = `"'><img src=x onerror="window.hacked=1"><script>window.hacked=1</script>`;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".csv": "text/csv", ".json": "application/json" };
const VERSION = `const CALC_VERSION = "${HOST.CALC_VERSION}"`, NEWER = (x) => x.replace(VERSION, 'const CALC_VERSION = "9.0.0"');
const same = (a, b) => assert.equal(P.canonicalJson(a), P.canonicalJson(b));
let browser, context, requests, errors, patch, library;

before(async () => { browser = await engine.launch({ env: { ...process.env, LC_ALL: "C.UTF-8" } }); });
after(async () => { await browser?.close(); });
// patch змінює сторінку, library — файли бібліотеки: (шлях, текст) → текст або null, якщо файла «немає». Перехідник і сторінку відкрито для тесту: window.adapter, window.host.
beforeEach(async () => {
  requests = []; errors = []; patch = (x) => x; library = (path, text) => text;
  context = await browser.newContext({ viewport: { width: 1366, height: 900 }, locale: "uk-UA", timezoneId: "Europe/Kyiv" });
  context.on("request", (x) => requests.push(x.url()));
  await context.route("**/*", (route) => {
    const { origin, pathname } = new URL(route.request().url());
    if (origin !== ORIGIN) return route.abort();
    let body;
    try { body = readFileSync(new URL("." + pathname, root)); } catch { return route.fulfill({ status: 404, body: "" }); }
    if (pathname === FILE) {
      const source = body.toString(), opened = source.replace("VKWaterConsumption.connect(host);", "window.host = host; window.adapter = VKWaterConsumption.connect(host);");
      assert.notEqual(opened, source);
      body = patch(opened);
    }
    if (pathname.startsWith("/data/library/normative/")) { body = library(pathname, body.toString()); if (body === null) return route.fulfill({ status: 503, body: "" }); }
    return route.fulfill({ contentType: TYPES[extname(pathname)] ?? "text/plain", headers: { "access-control-allow-origin": "*" }, body });
  });
});
afterEach(async () => {
  await context.close();
  assert.deepEqual(errors, []);
  assert.deepEqual(requests.filter((x) => !x.startsWith(ORIGIN + "/") && !x.startsWith("data:") && !x.startsWith("blob:")), [], "запити на інші адреси");
});

/* ---------- Помічники ---------- */

const loaded = (page) => page.waitForFunction(() => document.querySelector("#a5Doubts table"));
async function open(address = PAGE, target = context) {
  const page = await target.newPage();
  page.setDefaultTimeout(20000);
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (x) => x.accept());
  await page.goto(address);
  if (address.startsWith(PAGE)) await loaded(page);
  return page;
}
const flat = async (page, selector) => (await page.locator(selector).innerText()).replace(/[\s\u00a0\u202f\u2060]+/g, " ").trim();
const bar = (page) => page.textContent("#projectBar");
const shown = (page, text) => page.waitForFunction((x) => document.getElementById("projectBar").textContent.includes(x), text);
const barButton = (page, name) => page.locator("#projectBar").getByRole("button", { name, exact: true });
const store = (page, work, arg) => page.evaluate(`(async (arg) => { const s = await VKProjects.open(); try { return await (${work})(s, arg); } finally { s.close(); } })(${JSON.stringify(arg) ?? "null"})`);
const inputsOf = (items, more = {}) => ({ climate: "2", site: null, residential: "A6A9", specific: "each", drain: 8, heat: HEAT, items, ...more });
const put = (page, inputs) => page.evaluate((x) => host.setRecords([{ itemId: VKProjects.newId(), inputs: x }]), inputs);
// Усе, що видно в результатах, складі об'єкта, відомості та ході розрахунку.
const screen = (page) => page.evaluate(() => ["dailyFlows", "parts", "fillNote", "peakFlows", "showerTable", "heatTable", "conditions", "edgeNote", "tableNotes", "entries", "summary", "summaryNotes", "drainTable", "peakRows", "spans", "steps"].map((id) => document.getElementById(id).textContent.replace(/\s+/g, " ").trim()));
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
async function openCalculation(id, { tables = true } = {}) {
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (x) => x.accept());
  await page.goto(`${PAGE}#calculation=${id}`);
  await page.waitForSelector("#projectBar h2");
  if (tables) await loaded(page);
  return page;
}
async function saveRevision(page, comment = "") {
  await barButton(page, "Зберегти зміни").click();
  await page.fill("#saveComment", comment);
  await page.click("#saveSubmit");
  await shown(page, "Збережено, редакція");
}
const lastOf = (page, id) => store(page, "async (s, id) => s.getSnapshot((await s.getCalculation(id)).revision.id)", id);
const revisions = (page, id) => store(page, "async (s, id) => Promise.all((await s.listRevisions(id)).map(async (x) => ({ number: x.number, comment: x.comment, snapshot: await s.getSnapshot(x.id) })))", id);
const edit = (page, name) => page.getByRole("button", { name: `Змінити: ${name}` }).click();

const work = () => consumer(48, null, { hours: null, shifts: [shift(100, "06:00", 8), shift(80, "14:00", 8)] });
// Об'єкт з усіма видами записів, місцем і тепловтратами.
const everything = () => [
  work(), custom(40, 60, 24, 8, { name: "Лабораторія" }), showers(20, [cycle(10, "14:00"), cycle(8, "22:00", 60, 5)]), watering(60, 400, 2, { norm: 4, minutes: 30, starts: ["05:00", "21:00"], peak: false }),
  pool(120, { start: "06:00", fillHours: 24 }), fixtures("residential", { 2: 3 })
];

/* ---------- Знімок поза браузером: повнота, повернення з файла, звірка чисел ---------- */

test("файли проєктів підключено з номером, що відповідає їхньому вмісту", () => {
  const pages = { "calculators/water-consumption-dbn-64.html": ["projects.js", "projects-calculator.js", "projects-water-consumption-dbn-64.js", "water-consumption-core.js", "water-consumption-report.js"], "projects.html": ["projects.js", "projects-report.js", "water-consumption-core.js", "water-consumption-report.js"] };
  for (const [path, names] of Object.entries(pages)) for (const name of names) {
    const hash = createHash("sha256").update(readFileSync(new URL("assets/" + name, root))).digest("hex").slice(0, 8);
    assert.ok(read(path).includes(`assets/${name}?v=${hash}"`), `Файл ${name} змінено. У ${path} вкажіть ?v=${hash}, щоб браузери не брали старий файл із пам'яті.`);
  }
});

test("160 об'єктів незалежної програми: знімок записується, повертається з файла без змін і має ті самі числа", async (t) => {
  const cases = JSON.parse(read("tests/data/water-consumption-reference.json")), states = {};
  assert.equal(cases.length, 160);
  for (const [i, c] of cases.entries()) {
    const item = itemOf(c.items, { climate: c.climate, residential: c.residential, specific: c.specific, drain: c.drain, heat: c.heat }), back = await readBack(snapshotOf(item));
    same(back.items[0], item);
    states[item.state] = (states[item.state] ?? 0) + 1;
    // Числа звіряємо з програмою на Python, а не з ядром сайту.
    const names = { mean: "QT", max: "Qmax", average: "qT", second: "q", hour: "qhr", min: "qmin" };
    for (const [name, key] of Object.entries(names)) for (const s of ["tot", "hot", "cold"]) {
      const [value] = c.expected[name][s], got = back.items[0].results[`${key}_${s}`];
      assert.ok(Math.abs((got ?? 0) - (value ?? 0)) <= 1e-9 * Math.max(1, Math.abs(value ?? 0)), `об'єкт ${i}, ${name}, ${s}: ${got} замість ${value}`);
    }
  }
  t.diagnostic(JSON.stringify(states));
  for (const state of ["passed", "caution", "partial"]) assert.ok(states[state] > 0, state);
});

test("знімок містить усе потрібне завданням, а екран і друк складаються з нього без перерахунку", async () => {
  const site = { code: "UA46020110010055555", name: "Східниця, Львівська область", zone: "II", row: "2", engineer: true, manual: false, point: { lat: 49.22, lon: 23.36 }, basis: "схематична карта", standard: "ДСТУ-Н Б В.1.1-27:2010", dataset: "CLIM-ARCH", from: "project" };
  const item = (await readBack(snapshotOf(itemOf(everything(), { site, heat: { lengthK: 40, lengthS: 25 } })))).items[0], { inputs, balance } = item;
  assert.deepEqual(inputs.items.map((x) => x.kind), ["consumer", "custom", "showers", "watering", "pool", "fixtures"]);
  assert.deepEqual(inputs.items[0].shifts, [shift(100, "06:00", 8), shift(80, "14:00", 8)]);
  same(inputs.site, site);
  same(inputs.heat, { ...HEAT, lengthK: 40, lengthS: 25 });
  assert.ok(balance.entries.consumers.length && balance.entries.showers.length && balance.entries.steady.length && balance.spans.length > 3 && balance.heat.valid);
  assert.ok(item.checks.length && item.sources.length && item.rows.length);
  assert.equal(item.calcVersion, HOST.CALC_VERSION); assert.equal(item.methodVersion, "1.2"); assert.equal(item.data.version, 2);
  assert.deepEqual(item.data.sets.map((x) => x.id).sort(), Object.values(water.DATASETS).map((x) => x.id).sort());
  // Відновлений знімок дає ті самі сторінки звіту, що й щойно порахований.
  const fresh = R.snapshot({ climate: { row: "2" }, residential: "A6A9", specific: inputs.specific, drain: inputs.drain, heat: inputs.heat, items: inputs.items }, data, { calculator: HOST.CALC_VERSION, object: "Цех", climate: { row: "2", text: item.adopted.climate }, place: site, datasets: item.data.sets });
  const pages = (shot) => R.html(shot, "full", "");
  assert.equal(pages(R.unpack(item, "Цех")), pages(fresh));
});

test("кожне число балансу звіряється з іншими: змінене окремо не записується й не відкривається з файла", async (t) => {
  const item = itemOf(everything(), { heat: { lengthK: 40, lengthS: 25 } }), at = (x, path) => path.split(".").reduce((y, k) => y[k], x);
  const attempt = async (change) => { const x = structuredClone(item); change(x); return readBack(snapshotOf(x)).then(() => "відкрито", (e) => e.message); };
  assert.equal(await attempt(() => {}), "відкрито");
  // Похибка в останніх знаках не є розбіжністю.
  assert.equal(await attempt((x) => { x.results.Qmax_tot *= 1 + 1e-13; }), "відкрито");
  let tried = 0;
  const refused = async (path, change, reason = /^Неправильні дані: /) => { const got = await attempt(change); assert.notEqual(got, "відкрито", path); assert.match(got, reason, path); tried++; };
  // Плоскі числа, усі потоки балансу, склад доби, душові, полив і басейн.
  for (const key of Object.keys(item.results)) if (item.results[key]) await refused(`results.${key}`, (x) => { x.results[key] *= 1.01; });
  for (const path of ["daily.average", "daily.maximum", "peak.hour", "peak.second", "average"]) for (const s of ["tot", "hot", "cold"]) if (at(item.balance, path)[s].value) await refused(`balance.${path}.${s}`, (x) => { at(x.balance, path)[s].value *= 1.01; });
  // Те саме число змінено узгоджено і в балансі, і в результатах: складові все одно не сходяться.
  await refused("узгоджено Qmax", (x) => { x.balance.daily.maximum.tot.value *= 1.01; x.results.Qmax_tot = x.balance.daily.maximum.tot.value; });
  await refused("узгоджено q", (x) => { x.balance.peak.second.tot.value *= 1.01; x.results.q_tot = x.balance.peak.second.tot.value; });
  // Введене змінено, а числа ні.
  await refused("кількість людей", (x) => { x.inputs.items[0].shifts[0].people = 300; });
  await refused("кількість сіток", (x) => { x.inputs.items[2].cycles[0].used = 12; });
  await refused("площа поливу", (x) => { x.inputs.items[3].area = 500; });
  await refused("місткість басейну", (x) => { x.inputs.items[4].volume = 200; });
  await refused("довжина труб", (x) => { x.inputs.heat.lengthK = 400; });
  await refused("холодна вода", (x) => { x.inputs.heat.winter = 8; });
  // Неповний результат не можна видати за повний, а застереження прибрати.
  assert.equal(item.state, "partial");
  await refused("стан passed", (x) => { x.state = "passed"; x.status = "Витрати пораховано. Не виявлено зауважень у межах реалізованих перевірок."; });
  await refused("застереження вилучено", (x) => { x.checks = x.checks.filter((y) => y.cls !== "bad"); x.state = "caution"; });
  await refused("текст на екрані", (x) => { x.display.q = x.display.q.replace(/\d/, "9"); });
  await refused("позначку «частково» прибрано", (x) => { for (const k of Object.keys(x.display)) x.display[k] = x.display[k].replaceAll(" (частково)", ""); });
  await refused("рядок таблиці", (x) => { x.rows.pop(); });
  await refused("немає балансу", (x) => { x.balance = null; });
  await refused("невідоме поле", (x) => { x.inputs.extra = 1; });
  await refused("набір даних", (x) => { x.data.sets.pop(); });
  t.diagnostic(`відхилено окремих змін: ${tried}`);
});

test("проміжок, який не є піковим: крайній стовпець А.5 названо оцінкою, а відсутню клітинку — причиною неповноти", async () => {
  // Уночі працює лише група понад 80 л/год: її витрату взято за стовпцем 80, хоча найбільшу секунду дає інший проміжок.
  const edge = itemOf([consumer(48, 100, { hours: 8, start: "08:00" }), consumer(48, 10, { hours: 2, start: "02:00" })]);
  assert.ok(edge.checks.some((x) => x.id.startsWith("edgeHigh")), "застереження про крайній стовпець є");
  assert.equal(edge.state, "caution");
  assert.ok(Object.values(edge.balance.peak).flatMap((x) => Object.values(x)).every((x) => !x.missing.length && x.value !== null));
  // Для 8000 приладів і 31 л/год клітинка А.5 порожня: числа немає, результат частковий, хоча пік дає інша група.
  const empty = itemOf([custom(8000, 310, 100, 10, { start: "08:00" }), custom(8000, 31, 10, 1, { start: "02:00" })]), cells = Object.values(empty.balance.peak).flatMap((x) => Object.values(x)).concat(Object.values(empty.balance.minimum));
  assert.ok(cells.some((x) => x.missing.length), "приклад справді неповний");
  assert.ok(empty.checks.some((x) => x.id.startsWith("missing")), "причину названо"); assert.equal(empty.state, "partial");
  for (const item of [edge, empty]) same((await readBack(snapshotOf(item))).items[0], item);
  // Прибрати застереження про оцінку або її позначку в числі не можна.
  for (const change of [(x) => { x.checks = x.checks.filter((y) => y.id !== "edgeHigh"); x.state = "passed"; }, (x) => { for (const c of Object.values(x.balance.peak.second)) c.flags = c.flags.filter((f) => f !== "edge-high"); for (const g of x.balance.spans.flatMap((y) => y.groups)) for (const s of ["tot", "hot", "cold"]) delete g.ls[s].limit; }]) {
    const x = structuredClone(edge); change(x); await assert.rejects(readBack(snapshotOf(x)), /Неправильні дані/);
  }
});

test("година на зміні складу споживачів: оцінку й неповноту звірено, підмінити їх не можна", async () => {
  // 10 приладів, зміни перетинаються на 30 хв: визначено 1,5675 м³/год, довідкова оцінка 1,9825.
  const item = itemOf([consumer(52, null, { shifts: [shift(100, "06:00", 8), shift(80, "13:30", 8)], basis: "N", n: { tot: 10, hot: null, cold: null } })]), lost = item.balance.peak.hour.tot.missing;
  assert.deepEqual([item.state, lost.map((m) => m.reason), lost[0].at], ["partial", ["mixed"], 810]);
  assert.ok(Math.abs(item.results.qhr_tot - 1.5675) < 1e-9 && Math.abs(lost[0].upper - 1.9825) < 1e-9);
  assert.match(item.status, /^Результат частковий\. Не всі введені групи мають визначені максимальні витрати\. Не враховано: /);
  assert.match(item.checks.find((x) => x.id === "mixed").detail, /загальна 1,98 м³\/год близько 13:30 \(визначено 1,57\)/);
  assert.equal((await readBack(snapshotOf(item))).items[0].status, item.status);
  const refused = async (name, change) => { const x = structuredClone(item); change(x, x.balance.peak.hour.tot); await assert.rejects(readBack(snapshotOf(x)), /Неправильні дані/, name); };
  await refused("оцінку зменшено", (x, c) => { c.missing[0].upper = 1.6; });
  await refused("час змінено", (x, c) => { c.missing[0].at = 600; });
  await refused("неповноту прибрано", (x, c) => { c.missing = []; c.state = "ok"; });
  await refused("максимум, поділений за часткою години", (x, c) => { c.value = 1.775; c.parts[0].value = 1.775; x.results.qhr_tot = 1.775; });
  await refused("оцінку подано як результат", (x, c) => { c.value = 1.9825; c.parts[0].value = 1.9825; x.results.qhr_tot = 1.9825; });
  await refused("застереження прибрано", (x) => { x.checks = x.checks.filter((y) => y.id !== "mixed"); });
  await refused("число в застереженні", (x) => { const y = x.checks.find((z) => z.id === "mixed"); y.detail = y.detail.replace("1,98", "1,60"); });
  await refused("висновок про повноту", (x) => { x.status = "Витрати визначено для всіх введених груп у межах реалізованих методик. Є застереження."; });
});

test("секундні витрати підводок, які не узгоджуються як сума, зберігаються й відкриваються", async () => {
  const item = itemOf([showers(10, [cycle(10, "14:00", 90)], { q0: { tot: 0.1, hot: 0.25, cold: 0.05 } })]), back = (await readBack(snapshotOf(item))).items[0];
  assert.deepEqual(["tot", "hot", "cold"].map((s) => back.results[`q_${s}`]), [1, 2.5, 0.5]);
  assert.match(back.status, /^Витрати визначено для всіх введених груп у межах реалізованих методик\. /);
});

/* ---------- Робота з проєктом ---------- */

test("сценарій 10: створити, зберегти, закрити, відкрити, нова редакція; старий знімок не змінюється", async () => {
  const page = await open();
  assert.equal(await flat(page, "#saveToProject"), "Зберегти в проєкт");
  // Порожній об'єкт редакцією не стає.
  await page.click("#saveToProject");
  assert.ok(await page.isDisabled("#saveSubmit"));
  assert.match(await flat(page, "#saveDialog"), /Немає споживачів/);
  await page.click("#saveCancel");
  await page.fill("#objectName", "Цех 1");
  await page.selectOption("#consumer", "52");
  await page.click('[data-shifts="2x8"]');
  await page.locator("#shifts [data-field=people]").nth(0).fill("100"); await page.locator("#shifts [data-field=people]").nth(1).fill("80");
  await page.click("#add");
  await page.click('[data-kind="showers"]'); await page.click("#cycleAuto"); await page.click("#add");
  const before = await screen(page);
  await page.click("#saveToProject");
  await page.waitForFunction(() => !document.getElementById("saveProject").disabled);
  assert.equal(await page.inputValue("#saveObject"), "Цех 1");
  await page.click("#saveCancel");
  const id = await saveNew(page, { project: "Завод", saveSystem: "В1" }), [first] = await revisions(page, id);
  assert.match(await flat(page, "#projectSaved"), /редакція 1: 1 об’єкт\. Проєкт «Завод», розрахунок «Водоспоживання»/);
  assert.equal(first.snapshot.items.length, 1, "один запис на весь об'єкт");
  assert.deepEqual(first.snapshot.items[0].inputs.items.map((x) => x.kind), ["consumer", "showers"]);
  await page.close();

  const project = await openCalculation(id);
  assert.match(await bar(project), /Проєкт «Завод»ВодоспоживанняРедакція 1.*об’єкт Цех 1, система В1Незбережених змін немає/);
  assert.deepEqual(await screen(project), before, "екран такий самий, як до збереження");
  assert.ok(await project.locator("#projectCompare").isHidden());
  assert.ok(await project.locator("#objectName").isHidden());
  assert.ok(await barButton(project, "Зберегти зміни").isDisabled());
  await edit(project, "Групові душові");
  assert.match(await bar(project), /Незбережених змін немає/, "відкрити запис ще не є зміною");
  await project.locator("#cycles [data-field=used]").first().fill("6");
  await project.click("#add");
  assert.match(await bar(project), /Є незбережені зміни/);
  await edit(project, "Групові душові");
  await project.locator("#cycles [data-field=used]").first().fill("10");
  await project.click("#add");
  assert.match(await bar(project), /Незбережених змін немає/, "повернуте значення не є зміною");
  assert.deepEqual(await screen(project), before);
  await edit(project, "Групові душові");
  await project.locator("#cycles [data-field=used]").first().fill("6");
  await project.click("#add");
  await saveRevision(project, "Менше сіток");
  const [second, old] = await revisions(project, id);
  same(old.snapshot, first.snapshot);
  assert.deepEqual([second.number, second.comment, old.number], [2, "Менше сіток", 1]);
  assert.ok(second.snapshot.items[0].results.QT_tot < old.snapshot.items[0].results.QT_tot);
  // Повернення першої редакції створює третю з тими самими числами.
  await store(project, "async (s, id) => { const all = await s.listRevisions(id); return s.restoreRevision({ calculationId: id, baseRevisionId: all[0].id, revisionId: all.at(-1).id }); }", id);
  const again = await openCalculation(id);
  assert.deepEqual(await screen(again), before);
  assert.equal((await revisions(again, id)).length, 3);
});

test("усі види записів: форма, збережена редакція й відкрита сторінка мають ті самі дані; зміна назви об'єкта в проєкті чисел не чіпає", async () => {
  const page = await open();
  await put(page, inputsOf(everything(), { heat: { ...HEAT, lengthK: 40, lengthS: 25 } }));
  const before = await screen(page), id = await saveNew(page, { saveObject: "Комплекс" }), saved = await lastOf(page, id), project = await openCalculation(id);
  assert.deepEqual(await screen(project), before);
  same(await project.evaluate(() => adapter.createSnapshot()), saved);
  for (const name of await project.locator("#entries button[aria-label^='Змінити']").evaluateAll((all) => all.map((x) => x.getAttribute("aria-label")))) {
    // Відкрити кожен запис і внести без змін: введене не псується дорогою через форму.
    await project.getByRole("button", { name, exact: true }).click();
    await project.click("#add");
  }
  same(await project.evaluate(() => host.captureInputs()), saved.items[0].inputs);
  assert.match(await bar(project), /Незбережених змін немає/);
});

test("чернетка: незбережені зміни повертаються після закриття; незавершена зміна запису редакцію не дає зберегти", async () => {
  const page = await open();
  await put(page, inputsOf([work()]));
  const id = await saveNew(page), project = await openCalculation(id);
  await project.click('[data-kind="showers"]'); await project.click("#add");
  await shown(project, "Чернетку записано");
  await project.close();
  const again = await openCalculation(id);
  await again.waitForSelector("#projectBar .draft");
  assert.match(await bar(again), /Є незбережена чернетка від .*: 1 об’єкт\./);
  await barButton(again, "Продовжити чернетку").click();
  await again.waitForFunction(() => document.querySelectorAll("#entries > li").length === 2);
  // У формі змінено запис, але не внесено: про це сказано, мовчки зміна не губиться.
  await edit(again, "Групові душові");
  await again.locator("#cycles [data-field=used]").first().fill("7");
  await barButton(again, "Зберегти зміни").click();
  assert.ok(await again.isDisabled("#saveSubmit"));
  assert.match(await flat(again, "#saveDialog"), /Запис «Групові душові» змінено у формі, але не внесено/);
  await again.keyboard.press("Escape");
  await again.click("#add");
  await saveRevision(again);
  assert.equal((await lastOf(again, id)).items[0].inputs.items[1].cycles[0].used, 7);
  assert.deepEqual(await store(again, "(s) => s.listDrafts()"), []);
  // Чернетка приймає й порожній об'єкт, редакція ні.
  const empty = await openCalculation(id);
  await empty.click("#clear");
  await shown(empty, "Чернетку записано");
  assert.deepEqual(await store(empty, "async (s) => (await s.listDrafts()).map((x) => [x.calculatorId, x.itemCount])"), [["water-consumption", 1]]);
  await barButton(empty, "Зберегти зміни").click();
  assert.ok(await empty.isDisabled("#saveSubmit"));
});

test("дві вкладки: друга не затирає редакцію першої", async () => {
  const page = await open();
  await put(page, inputsOf([work()]));
  const id = await saveNew(page), a = await openCalculation(id), b = await openCalculation(id);
  await a.selectOption("#climate", "3"); await b.selectOption("#climate", "4");
  await saveRevision(a, "Перша вкладка");
  await barButton(b, "Зберегти зміни").click();
  await b.click("#saveSubmit");
  await b.waitForFunction(() => /іншій вкладці|новіша редакція|вже змінено/i.test(document.body.innerText));
  const all = await revisions(a, id);
  assert.deepEqual([all.length, all[0].comment, all[0].snapshot.items[0].inputs.climate], [2, "Перша вкладка", "3"]);
});

/* ---------- Незмінність збережених чисел ---------- */

const KYIV = { code: "UA80000000000093317", name: "Київ", category: "місто", region: "", raion: "", hromada: "", lat: 50.4501, lon: 30.5234, point: null, dataset: "GEO-KATOTTG", verified: "2026-12-28", decisions: [] };
const UZHHOROD = { ...KYIV, code: "UA21100230010016545", name: "Ужгород", region: "Закарпатська область", lat: 48.6191, lon: 22.2716 };

test("сценарій 22: місце об'єкта змінено після збереження — числа ті самі, користувач бачить повідомлення", async () => {
  const projects = await open(PROJECTS);
  // Коди беремо з довідника сайту, щоб перевірка не залежала від переписаних вручну.
  const [from, to] = await (async () => { const page = await open(); return page.evaluate(async () => { const out = []; for (const name of ["Ужгород", "Одеса"]) { const { place } = (await VKPlaces.find(name, 40)).find((x) => x.exact); out.push({ code: place.code, name: place.name, category: place.category, region: place.region, raion: place.raion ?? "", hromada: place.hromada ?? "", lat: place.lat, lon: place.lon }); } return out; }); })();
  const site = (x) => ({ ...KYIV, ...x });
  const project = await store(projects, "async (s, site) => { await s.createProject({ name: 'Інший' }); const { project } = await s.createProject({ name: 'Школа' }); await s.setSite(project.id, 1, { site }); return project.id; }", site(from));
  await projects.goto(`${PROJECTS}#project=${project}`); await projects.reload();
  await projects.locator(`main a[href*="place="][href*="project=${project}"]`, { hasText: /^Водоспоживання$/ }).click();
  await loaded(projects);
  await projects.waitForFunction((x) => document.getElementById("siteNow").textContent.includes(x), "Ужгород");
  const choice = projects.locator("#siteChoice button"); if (await choice.count()) await choice.first().click();
  await projects.selectOption("#consumer", "48"); await projects.fill("#qty", "50"); await projects.click("#add");
  await projects.click("#saveToProject");
  await projects.waitForFunction(() => !document.getElementById("saveProject").disabled);
  assert.equal(await projects.locator("#saveProject option:checked").textContent(), "Школа");
  await projects.click("#saveCancel");
  const id = await saveNew(projects, { project: "Школа", existing: true }), before = await lastOf(projects, id), seen = await screen(projects);
  assert.deepEqual([before.items[0].inputs.site.code, before.items[0].inputs.site.from], [from.code, "project"]);
  const same0 = await openCalculation(id);
  await same0.waitForSelector("#placeNote:not([hidden])");
  assert.match(await flat(same0, "#placeNote"), /^Місце будівництва: .*Ужгород.*Норми взято для цього місця\.$/);
  assert.ok(await same0.locator("#placeNote button").count() === 0);

  await store(projects, "async (s, [id, site]) => { const { project } = await s.getProject(id); await s.setSite(id, project.metaVersion, { site }); }", [project, site(to)]);
  const page = await openCalculation(id);
  await page.waitForSelector("#placeNote.moved");
  assert.match(await flat(page, "#placeNote"), /^Місце змінилося\. Норми в розрахунку взято для «.*Ужгород.*», район .*, а тепер у проєкті вказано «.*Одеса.*», район .*\. Числа розрахунку не змінено\. Взяти нове місце$/);
  assert.match(await bar(page), /Незбережених змін немає/);
  assert.deepEqual(await screen(page), seen);
  same(await lastOf(page, id), before);
  same(await page.evaluate(() => adapter.createSnapshot()), before);
  // Нове місце бере людина, і це нова редакція. Стара лишається.
  await page.locator("#placeNote button").click();
  await page.waitForFunction(() => !document.getElementById("placeNote").classList.contains("moved"));
  await shown(page, "Є незбережені зміни");
  await saveRevision(page, "Нове місце");
  const [now, old] = await revisions(page, id);
  same(old.snapshot, before);
  assert.equal(now.snapshot.items[0].inputs.site.code, to.code);
  assert.notEqual(now.snapshot.items[0].inputs.climate, before.items[0].inputs.climate);
});

test("таблицю бібліотеки змінено після збереження: старі числа лишаються, відмінність видно, нові беруться лише кнопкою", async () => {
  const page = await open();
  await put(page, inputsOf([consumer(48, 50, { hours: 8 })]));
  const id = await saveNew(page), before = await lastOf(page, id), seen = await screen(page);
  let changed = 0;
  library = (path, text) => { if (!/a4/i.test(path)) return text; const y = text.replace(/(,|;)1\.(\d+)/g, (all, sep, x) => `${sep}1.${x}5`); if (y !== text) changed++; return y; };
  const project = await openCalculation(id);
  await project.waitForSelector("#projectCompare:not([hidden])");
  assert.ok(changed, "таблицю справді змінено");
  assert.match(await flat(project, "#projectCompare"), /Максимальна добова, загальна, м³\/добу.*Після збереження змінено нормативні таблиці бібліотеки: DBN64-A4.*показано збережені числа, їх не змінено/);
  assert.match(await bar(project), /Незбережених змін немає/);
  assert.deepEqual(await screen(project), seen);
  same(await lastOf(project, id), before);
  await project.getByRole("button", { name: "Взяти поточні числа" }).click();
  await shown(project, "Є незбережені зміни");
  assert.notDeepEqual(await screen(project), seen);
  await saveRevision(project, "Нова таблиця");
  const [now, old] = await revisions(project, id);
  same(old.snapshot, before);
  assert.notEqual(now.snapshot.items[0].results.Qmax_tot, before.items[0].results.Qmax_tot);
  assert.equal(now.snapshot.items[0].results.QT_tot, before.items[0].results.QT_tot);
});

test("новіша версія калькулятора: порівняння показано, збережене не змінюється саме", async () => {
  const page = await open();
  await put(page, inputsOf(everything()));
  const id = await saveNew(page), before = await lastOf(page, id), seen = await screen(page);
  patch = NEWER;
  const project = await openCalculation(id);
  await project.waitForSelector("#projectCompare:not([hidden])");
  assert.match(await flat(project, "#projectCompare"), /версією 9\.0\.0.*Розбіжностей у числах і висновках не знайдено/);
  assert.match(await bar(project), /Незбережених змін немає/);
  assert.deepEqual(await screen(project), seen);
  same(await project.evaluate(() => adapter.createSnapshot().items), before.items);
  assert.equal(before.calcVersion, HOST.CALC_VERSION);
});

test("таблиці не завантажилися: збережений розрахунок усе одно видно з тими самими числами", async () => {
  const page = await open();
  await put(page, inputsOf(everything()));
  const id = await saveNew(page), before = await lastOf(page, id), [daily] = await screen(page);
  library = () => null;
  const project = await openCalculation(id, { tables: false });
  await project.waitForSelector("#projectCompare:not([hidden])");
  assert.match(await flat(project, "#projectCompare"), /таблиц.*Збережені числа доступні й не змінені/);
  assert.equal((await screen(project))[0], daily);
  assert.match(await bar(project), /Незбережених змін немає/);
  same(await lastOf(project, id), before);
});

test("проєкт відкривається й тоді, коли таблиці ще готуються: порядок завантаження не важливий", async () => {
  const page = await open();
  await put(page, inputsOf(everything()));
  const id = await saveNew(page), seen = await screen(page);
  // Відбитки таблиць рахуються повільно, тому розрахунок із сховища приходить раніше.
  await context.addInitScript(() => { const real = SubtleCrypto.prototype.digest; SubtleCrypto.prototype.digest = async function (...args) { await new Promise((ok) => setTimeout(ok, 1000)); return real.apply(this, args); }; });
  const project = await openCalculation(id);
  await project.waitForFunction(() => document.getElementById("dbnDataStatus").textContent === "");
  assert.deepEqual(await screen(project), seen);
  assert.match(await bar(project), /Незбережених змін немає/);
  assert.ok(await project.locator("#projectCompare").isHidden());
});

/* ---------- Файли ---------- */

test("файл проєкту й повна копія: записане й прочитане однакові, копія та кошик працюють", async () => {
  const page = await open();
  await put(page, inputsOf(everything()));
  const id = await saveNew(page, { project: "Комплекс" });
  const out = await store(page, `async (s, id) => {
    const [{ id: project }] = await s.listProjects(), read = async ({ files }) => Promise.all(files.map((x) => x.blob.text())), copy = (await s.copyCalculation(id)).calculation;
    await s.setCalculationTrashed(copy.id, copy.metaVersion, true);
    return { project: await read(await s.exportProject(project)), all: await read(await s.exportWorkspace()) };
  }`, id);
  const other = await browser.newContext({ locale: "uk-UA" });
  try {
    await other.route("**/*", (route) => { const { pathname } = new URL(route.request().url()); return route.fulfill({ contentType: TYPES[extname(pathname)] ?? "text/plain", body: readFileSync(new URL("." + pathname, root)) }); });
    const clean = await open(PROJECTS, other);
    for (const [text] of [out.project, out.all]) {
      const got = await store(clean, "async (s, text) => { const { projects: [{ id }] } = await s.importFile(new Blob([text]), { repeat: true }), { calculations } = await s.getProject(id); return s.getSnapshot(calculations[0].currentRevisionId); }", text);
      same(got, JSON.parse(text).payload.revisions[0].snapshot);
    }
    assert.equal(JSON.parse(out.project[0]).formatVersion, 1);
  } finally { await other.close(); }
});

test("сценарій 23: зіпсований, підмінений або новіший файл відхилено з поясненням, наявні дані цілі", async () => {
  const page = await open();
  await put(page, inputsOf([work()]));
  const id = await saveNew(page, { project: "Наявний" }), before = await lastOf(page, id);
  const good = snapshotOf(itemOf(everything())), text = await fileOf(good), wrong = structuredClone(good), newer = structuredClone(good);
  wrong.items[0].results.Qmax_tot *= 2; newer.adapterDataVersion = 3;
  const files = {
    "обірваний": [text.slice(0, text.length / 2), /пошкоджено|не вдалося|не є файлом/i], "чужий": ['{"a":1}', /не є файлом|не схожий|проєкт/i],
    "змінений без контрольної суми": [text.replace(/"Qmax_tot":[\d.]+/, '"Qmax_tot":1'), /пошкоджено|змінено|контрольн/i], "змінене число з правильною сумою": [await fileOf(wrong), /не відповіда/i], "новіший": [await fileOf(newer), /новіш/i]
  };
  const projects = await open(PROJECTS), state = () => store(projects, "async (s) => { const { files } = await s.exportWorkspace(); return JSON.parse(await files[0].blob.text()).payload; }"), was = await state();
  // Користувач не може вибрати файл, доки сховище відкривається: кнопка ще вимкнена. Тест чекає так само.
  const ready = () => projects.waitForSelector("#openFile:enabled");
  for (const [name, [content, reason]] of Object.entries(files)) {
    await ready();
    await projects.locator('input[type="file"]').first().setInputFiles({ name: "proiekt.vk-project.json", mimeType: "application/json", buffer: Buffer.from(content) });
    await projects.waitForFunction((x) => new RegExp(x, "i").test(document.body.innerText), reason.source).catch(async () => assert.fail(`${name}: ${await projects.evaluate(() => (document.querySelector("dialog[open]") ?? document.getElementById("message") ?? document.body).innerText)}`));
    same(await state(), was);
    await projects.reload();
  }
  same(await lastOf(projects, id), before);
  // Той самий файл без псування відкривається.
  await ready();
  await projects.locator('input[type="file"]').first().setInputFiles({ name: "proiekt.vk-project.json", mimeType: "application/json", buffer: Buffer.from(text) });
  await projects.waitForFunction(() => /Тестовий проєкт/.test(document.body.innerText));
});

// Зразки записано калькуляторами 0.2.0 (методика 1.0, дві температури холодної води) і 0.3.0 (методика 1.1). Нова методика пояснює кожну відмінність:
// душові без Kd (Р-2) і крайній стовпець А.5 там, де раніше було «поза межами» (Р-1). Решта чисел та сама до останнього знака.
test("зразки методик 1.0 і 1.1 відкриваються без змін; поточна версія дає ті самі числа, крім змінених ТЗ 2.0", async () => {
  const page = await open(), all = [SAMPLE, SAMPLE_11].flatMap((x) => JSON.parse(read(x)).payload.revisions.map((y) => y.snapshot)), S = ["tot", "hot", "cold"];
  for (const file of [SAMPLE, SAMPLE_11]) await store(page, "async (s, text) => { await s.importFile(new Blob([text])); }", read(file));
  assert.deepEqual(all.map((x) => x.methodVersion), ["1.0", "1.0", "1.0", "1.1"]);
  const cells = (b) => ({ QT: b.daily.average, Qmax: b.daily.maximum, qhr: b.peak.hour, q: b.peak.second, qT: b.average, qmin: b.minimum }), count = { same: 0, showers: 0, edge: 0 };
  for (const saved of all) {
    same((await readBack(saved)).items, saved.items);
    const now = await page.evaluate(([{ itemId, inputs }]) => { host.setRecords([{ itemId, inputs }]); return adapter.createSnapshot(); }, saved.items), [item] = now.items, [was] = saved.items;
    assert.deepEqual([now.methodVersion, now.adapterDataVersion, item.data.version], ["1.2", 2, 2]);
    assert.deepEqual([item.inputs.heat.summer, item.balance.heat.t, item.inputs.heat.loss, item.inputs.heat.hot, item.results.heatT_summer, item.results.heatHr_summer], [null, { winter: 5, summer: null }, "pipes", 55, null, null]);
    same(item.inputs.items, was.inputs.items);
    const bath = was.balance.daily.parts.find((x) => x.key === "showers"), before = cells(was.balance);
    for (const key of Object.keys(before)) for (const s of S) {
      const a = was.results[`${key}_${s}`], b = item.results[`${key}_${s}`], text = `${saved.methodVersion}, ${key}, ${s}: було ${a}, стало ${b}`;
      if (key === "Qmax" && bath) { assert.ok(Math.abs(a - bath.Q[s] * (bath.max[s].kd - 1) - b) < 1e-9, text); count.showers++; }
      else if (before[key][s].missing.some((m) => ["low", "high"].includes(m.reason))) { assert.notEqual(b, null, text); assert.ok(!cells(item.balance)[key][s].missing.some((m) => ["low", "high"].includes(m.reason)), text); if (key === "q" || key === "qhr") assert.ok(b >= a, text); count.edge++; }
      else { assert.equal(b, a, text); count.same++; }
    }
    for (const k of ["average", "hour"]) assert.deepEqual([item.balance.heat[k].bare.winter, item.balance.heat[k].full.winter], [was.balance.heat[k].bare.winter, was.balance.heat[k].full.winter]);
    await readBack(now);
  }
  assert.deepEqual(new Set(all.map((x) => x.items[0].state)), new Set(["passed", "caution", "partial"]));
  assert.deepEqual(count, { same: 57, showers: 6, edge: 9 });
});

test("редакція методики 1.0: обидві температури на екрані й у друку, порівняння пояснює відмінності; після зміни рахує методика 1.2", async () => {
  const sample = read(SAMPLE), { payload } = JSON.parse(sample), first = await open();
  await store(first, "async (s, text) => { await s.importFile(new Blob([text])); }", sample);
  const id = await store(first, "async (s) => { const [{ id }] = await s.listProjects(); return (await s.getProject(id)).calculations[0].id; }"), before = await lastOf(first, id), page = await openCalculation(id), text = (x) => page.evaluate((y) => document.querySelector(y).textContent.replace(/\s+/g, " "), x);
  same(before, payload.revisions.at(-1).snapshot);
  assert.match(await text("#heatTable"), /tc = 5 °С, опалювальний період ?tc = 15 °С, неопалювальний період/);
  assert.ok((await text("#heatTable")).includes("431,439"));
  assert.match(await bar(page), /Незбережених змін немає/);
  await page.waitForSelector("#projectCompare:not([hidden])");
  assert.match(await flat(page, "#projectCompare"), /версією 0\.4\.0.*Максимальна добова, загальна, м³\/добу 101,036 100,136 .*показано збережені числа, їх не змінено/);
  await page.evaluate(() => { window.print = () => { window.printed = 1; }; document.getElementById("printReport").click(); });
  await page.waitForFunction(() => window.printed);
  assert.match(await page.textContent("#printReportRoot"), /Методика: 1\.0.*холодна вода 5 і 15 °С/s);
  await page.evaluate(() => dispatchEvent(new Event("afterprint")));
  await page.evaluate(() => { document.getElementById("heatInput").open = true; });
  await page.fill("#tcWinter", "6");
  assert.match(await bar(page), /Є незбережені зміни/);
  assert.doesNotMatch(await text("#heatTable"), /опалювальн/);
  await page.fill("#tcWinter", "5");
  assert.match(await bar(page), /Незбережених змін немає/, "повернуте значення не є зміною");
  assert.match(await text("#heatTable"), /неопалювальний період/);
  await page.fill("#tcWinter", "6");
  await saveRevision(page, "Інша температура");
  const now = await lastOf(page, id);
  assert.deepEqual([now.methodVersion, now.items[0].inputs.heat.winter, now.items[0].inputs.heat.summer, now.items[0].results.heatHr_summer], ["1.2", 6, null, null]);
  same((await revisions(page, id))[1].snapshot, before);
});

test("методика 1.2: друга температура або число для неї в запис не потрапляють", async () => {
  const item = itemOf(everything(), { heat: { lengthK: 40 } });
  await readBack(snapshotOf(item));
  for (const [name, change] of Object.entries({
    "вихідні дані": (x) => { x.inputs.heat.summer = 15; }, "температура": (x) => { x.balance.heat.t.summer = 15; }, "потужність": (x) => { x.balance.heat.hour.full.summer = 100; }, "душові": (x) => { x.balance.heat.showers.byVolume.summer = 100; }, "результат": (x) => { x.results.heatHr_summer = 100; }
  })) { const x = structuredClone(item); change(x); await assert.rejects(readBack(snapshotOf(x)), /температура холодної води одна/, name); }
});

/* ---------- Методика 1.2: перемикачі, прилади, тепловтрати, стоки, зведена таблиця ---------- */

const modes = () => [
  { ...consumer(52, null, { shifts: [shift(17, "08:00", 12), shift(17, "20:00", 12)] }), n: { tot: 7, hot: 3, cold: 7 } }, { ...consumer(27, 50, { start: "08:00", hours: 8 }), basis: "N", n: { tot: 19, hot: 12, cold: 19 } },
  { ...consumer(29, 898, { hours: 24 }), n: { tot: 200, hot: null, cold: null } }, { ...consumer(30, 1521, { hours: null }), food: { seats: 48, m: 2, hours: 24, psi: 0.3 } }, showers(11, [cycle(11, "20:00")])
];
const MODES = [["U", { loss: "percent", percent: 10, hot: 60 }, 8], ["N", { loss: "percent", percent: 0 }, 1], ["each", { loss: "pipes", lengthK: 40, lengthS: 25 }, 5]];

test("нові поля звіряються: підмінене, зайве або вилучене поле методики 1.2 файл не відкриває", async (t) => {
  const attempt = async (item, change) => { const x = structuredClone(item), snapshot = snapshotOf(x); change(snapshot.items[0], snapshot); return readBack(snapshot).then(() => "відкрито", (e) => e.message); };
  let tried = 0;
  for (const [specific, heat, drain] of MODES) {
    const item = itemOf(modes(), { climate: "1", specific, heat, drain }), refused = async (name, change) => { const got = await attempt(item, change); assert.match(got, /^Неправильні дані: /, `${specific}, ${name}: ${got}`); tried++; };
    assert.equal(await attempt(item, () => {}), "відкрито");
    for (const [name, change] of Object.entries({
      "основа питомої витрати": (x) => { x.inputs.specific = specific === "U" ? "N" : "U"; }, "прилад для стоків": (x) => { x.inputs.drain = 3; }, "температура гарячої": (x) => { x.inputs.heat.hot = 58; }, "спосіб тепловтрат": (x) => { x.inputs.heat.loss = heat.loss === "pipes" ? "percent" : "pipes"; },
      "відсоток у балансі": (x) => { x.balance.heat.percent = 15; }, "прилади": (x) => { x.inputs.items[0].n.tot = 9; }, "кількість страв": (x) => { x.inputs.items[2].qty = 900; }, "місць у їдальні": (x) => { x.inputs.items[3].food.seats = 50; },
      "прилади групи": (x) => { x.balance.spans[0].groups[0].devices.tot += 1; }, "знаменник групи": (x) => { x.balance.spans[0].groups[0].count.tot += 1; }, "позначка крайнього стовпця": (x) => { delete x.balance.spans[0].groups.find((g) => g.ls.cold.limit).ls.cold.limit; },
      "Kd душових": (x) => { const p = x.balance.daily.parts.find((y) => y.key === "showers"); for (const s of ["tot", "hot", "cold"]) { p.max[s].kd = 1.1; p.max[s].value *= 1.1; } }, "рядки таблиці": (x) => { x.balance.rows.pop(); }, "порядок рядків": (x) => { x.balance.rows.reverse(); },
      "сума рядків": (x) => { x.balance.sum.qhr.tot += 1; }, "сума тепла": (x) => { x.balance.sum.heatHr += 1; }, "стоки": (x) => { x.balance.drain.ls = 8; }, "прилад стоків": (x) => { x.balance.drain.q0 = 0.8; }, "стоків немає": (x) => { x.balance.drain = null; }, "стоки в рядку перегляду": (x) => { const y = x.rows.find(([z]) => z === "Оцінка стоків, л/с"); y[1] = y[1].replace(/\d/, "9"); },
      "версія набору": (x) => { x.data.version = 1; }, "стара методика": (x, all) => { x.methodVersion = "1.1"; all.methodVersion = "1.1"; }, "версія структури": (x, all) => { all.adapterDataVersion = 1; }
    })) await refused(name, change);
    for (const path of ["inputs.specific", "inputs.drain", "inputs.heat.hot", "inputs.heat.loss", "inputs.heat.percent", "balance.rows", "balance.sum", "balance.drain", "balance.heat.hot", "balance.heat.mode", "balance.heat.percent"]) await refused(`немає ${path}`, (x) => { const keys = path.split("."), last = keys.pop(); delete keys.reduce((y, k) => y[k], x)[last]; });
    // Кожне число кожного рядка й підсумку.
    for (const [i, row] of item.balance.rows.entries()) {
      for (const key of ["QT", "Qmax", "qT", "kd"]) if (row[key].tot) await refused(`рядок ${i}, ${key}`, (x) => { x.balance.rows[i][key].tot *= 1.01; });
      if (row.heatHr) await refused(`рядок ${i}, тепло`, (x) => { x.balance.rows[i].heatHr *= 1.01; });
    }
    for (const key of ["QT", "Qmax", "qhr", "q", "qT", "qmin"]) for (const s of ["tot", "hot", "cold"]) await refused(`сума ${key} ${s}`, (x) => { x.balance.sum[key][s] *= 1.01; });
    for (const key of ["average", "maximum", "hour", "second"]) await refused(`стоки ${key}`, (x) => { x.balance.drain[key].value *= 1.01; });
  }
  // Запису старої методики нові поля не додаються.
  const [old] = JSON.parse(read(SAMPLE_11)).payload.revisions.map((x) => x.snapshot);
  await readBack(old);
  for (const change of [(x) => { x.inputs.specific = "U"; }, (x) => { x.inputs.heat.hot = 55; }, (x) => { x.balance.rows = []; }, (x) => { x.balance.drain = null; }]) { const x = structuredClone(old); change(x.items[0]); await assert.rejects(readBack(x), /Неправильні дані/); }
  t.diagnostic(`відхилено змін: ${tried}`);
});

test("душові за таблицями А.4 і А.5: редакція зберігається, відкривається й друкується; підмінені числа відхилено", async () => {
  const page = await open(), inputs = inputsOf([work(), { ...consumer(54, 11, { hours: 1 }), id: "nets" }], { climate: "1", specific: "U" });
  await put(page, inputs);
  const before = await screen(page), id = await saveNew(page, { project: "Душові" }), saved = await lastOf(page, id), project = await openCalculation(id);
  same(saved.items[0].inputs, inputs); assert.deepEqual(await screen(project), before); assert.equal(saved.items[0].balance.tanks, true);
  assert.ok(saved.items[0].checks.some((x) => x.id === "showerTables" || /Душові пораховано за таблицями/.test(x.title)));
  same((await readBack(saved)).items[0], saved.items[0]);
  for (const change of [(x) => { x.balance.tanks = false; }, (x) => { x.inputs.items[1].qty = 12; }, (x) => { x.inputs.items[1].hours = 2; }, (x) => { x.balance.rows[1].Qmax.tot = 5.5; }, (x) => { x.balance.spans[0].groups.find((g) => g.names[0].startsWith("Душові")).m3h.tot.value = 2.395; }]) {
    const x = structuredClone(saved); change(x.items[0]); await assert.rejects(readBack(x), /Неправильні дані/);
  }
  await project.evaluate(() => { window.print = () => {}; }); await project.click("#printNote");
  await project.waitForFunction(() => document.getElementById("printReportRoot").textContent.length > 500);
  assert.match(await project.evaluate(() => document.getElementById("printReportRoot").textContent.replace(/\s+/g, " ")), /Спосіб розрахунку душових вибрав інженер: за таблицями А\.4 і А\.5/);
  await project.close();
});

test("попередній аудит: обидва способи душових, полив, басейн і власний споживач в одному об'єкті: проєкт, файл, форма й друк", async () => {
  const page = await open(), nets = { ...consumer(54, null, { shifts: [shift(11, "08:00", 1), shift(8, "20:00", 1.5)] }), title: "Душові Б" };
  const inputs = inputsOf([work(), { ...showers(12, [cycle(11, "14:00", 40, 9), cycle(8, "22:00", 60)], { q0: { tot: 0.22, hot: 0.14, cold: 0.15 } }), title: "Душові А" }, nets,
    watering(60, 2000, 2, { norm: 4.5, minutes: 45, starts: ["05:00", "14:15"], ls: 3 }), watering(59, 300, 1, { norm: 0.5, minutes: 30, daily: false }), pool(500, { percent: 8, hours: 6, start: "21:00", fillHours: 24, peak: false }), custom(300, 12.5, 4, 7.5, { name: "Мийка тари", unit: "кг продукції", source: "Завдання, арк. 3", factor: 1.2 })], { climate: "3" });
  await put(page, inputs);
  const before = await screen(page), id = await saveNew(page, { project: "Способи" }), saved = await lastOf(page, id), project = await openCalculation(id);
  same(saved.items[0].inputs, inputs); assert.deepEqual(await screen(project), before); assert.match(await bar(project), /Незбережених змін немає/);
  // Кожен запис відкрито у формі й внесено без змін: жодне поле не загубилося.
  for (const name of await project.locator("#entries button[aria-label^='Змінити']").evaluateAll((all) => all.map((x) => x.getAttribute("aria-label")))) { await project.getByRole("button", { name, exact: true }).click(); await project.click("#add"); }
  same(await project.evaluate(() => host.captureInputs()), inputs); assert.deepEqual(await screen(project), before);
  // Спосіб перемкнуто й повернуто: запис знову такий, як у збереженій редакції.
  for (const [name, there, back] of [["Душові А", "tables", "book"], ["Душові Б", "book", "tables"]]) { await edit(project, name); for (const x of [there, back]) await project.click(`#showerHow [data-value="${x}"]`); await project.click("#add"); }
  same(await project.evaluate(() => host.captureInputs()), inputs); assert.match(await bar(project), /Незбережених змін немає/);
  const text = await store(project, "async (s) => { const { files } = await s.exportProject((await s.listProjects())[0].id); return files[0].blob.text(); }"), file = await P.readFile(new Blob([text]));
  assert.equal(JSON.parse(text).formatVersion, 1); same(file.payload.revisions[0].snapshot, saved);
  await project.evaluate(() => { window.print = () => {}; }); await project.click("#printReport"); await project.waitForFunction(() => document.getElementById("printReportRoot").textContent.length > 500);
  const paper = await project.evaluate(() => document.getElementById("printReportRoot").textContent.replace(/\s+/g, " "));
  for (const part of [/Душові А/, /Душові Б/, /одночасно працює 9, 40 хв/, /Спосіб розрахунку душових вибрав інженер/, /2 000 м² × 5,4 л\/м² × 2/, /Поповнення басейну/, /лише в добовому балансі/, /Мийка тари/, /Завдання, арк\. 3/]) assert.match(paper, part);
  await project.close();
});

test("фінальний аудит: параметри обох способів душових є в проєкті, файлі, чистому браузері й після перемикання, а на числа не впливають", async () => {
  const page = await open(), how = (target, x) => target.click(`#showerHow [data-value="${x}"]`), form = (target) => target.evaluate(() => { const { id, ...x } = readForm(); return JSON.parse(JSON.stringify(x)); });
  const rows = async (target, holder, list) => { for (const [i, x] of list.entries()) for (const [key, value] of Object.entries(x)) await target.locator(`#${holder} .shift`).nth(i).locator(`[data-field=${key}]`).fill(String(value)); };
  // Усе введено руками у формі. А: рахується за довідником, другий спосіб має свої години. Б: рахується за таблицями, другий спосіб має свої хвилини, сітки й витрату.
  await page.selectOption("#consumer", "54"); await page.fill("#showerTitle", "Душові А"); await page.fill("#showerCount", "12"); await page.click("#cycleAdd");
  await rows(page, "cycles", [{ used: 11, together: 9, start: "14:00", minutes: 40 }, { used: 8, start: "22:00", minutes: 60 }]); await page.fill("#q0tot", "0.22"); await page.fill("#q0cold", "0.15");
  await how(page, "tables"); await rows(page, "shifts", [{ hours: 1.5 }, { hours: 2 }]); await how(page, "book"); await page.click("#add");
  await page.fill("#showerTitle", "Душові Б"); await page.fill("#showerCount", "6"); await page.locator("#cycles .mini").nth(1).click(); await rows(page, "cycles", [{ used: 5, together: 4, start: "08:00", minutes: 30 }]);
  await how(page, "tables"); await page.fill("#duration", "3"); await page.click("#add");
  const A = { book: { installed: 12, cycles: [{ used: 11, together: 9, start: "14:00", minutes: 40 }, { used: 8, together: null, start: "22:00", minutes: 60 }], q0: { tot: 0.22, hot: 0.14, cold: 0.15 } }, tables: { basis: "U", shifts: [{ people: 11, start: "14:00", hours: 1.5 }, { people: 8, start: "22:00", hours: 2 }] } };
  const B = { book: { installed: 6, cycles: [{ used: 5, together: 4, start: "08:00", minutes: 30 }], q0: { tot: 0.22, hot: 0.14, cold: 0.15 } }, tables: { basis: "U", shifts: [{ people: 5, start: "08:00", hours: 3 }] } };
  // Обидва набори запису, незалежно від того, яким способом він рахується.
  const both = (x) => (x.kind === "showers" ? { book: { installed: x.installed, cycles: x.cycles, q0: x.q0 }, tables: x.tables } : { book: x.book, tables: { basis: x.basis, shifts: x.shifts.length ? x.shifts : [{ people: x.qty, start: x.start, hours: x.hours }] } });
  const kept = (items) => { assert.deepEqual(items.map((x) => x.kind), ["showers", "consumer"]); same(both(items[0]), A); same(both(items[1]), B); };
  const id = await saveNew(page, { project: "Два способи" }), saved = await lastOf(page, id), numbers = await screen(page);
  kept(saved.items[0].inputs.items); assert.equal(saved.adapterDataVersion, 2);
  // На числа набір другого способу не впливає: без нього результат той самий.
  const bare = await page.evaluate((x) => { const { climate, site, ...input } = x, cut = { ...input, items: input.items.map(({ book, tables, ...y }) => y) }, run = (y) => JSON.stringify(W.calculate({ climate: { row: climate }, ...y }, data), (key, v) => (key === "item" ? undefined : v)); return [run(input) === run(cut), run(input).length]; }, saved.items[0].inputs);
  assert.equal(bare[0], true); assert.ok(bare[1] > 1000);
  // Повторне відкриття: кожен спосіб показує свої параметри; якщо перемкнути й повернути, незбережених змін немає.
  const check = async (target) => {
    assert.match(await bar(target), /Незбережених змін немає/); assert.deepEqual(await screen(target), numbers);
    for (const [name, set, ways] of [["Душові А", A, ["tables", "book"]], ["Душові Б", B, ["book", "tables"]]]) { await edit(target, name); same(both(await form(target)), set); for (const x of ways) { await how(target, x); same(both(await form(target)), set); } assert.equal(await target.locator("#draftNote").isHidden(), true, "запис не змінено"); assert.deepEqual(await screen(target), numbers); await target.click("#add"); }
    kept(await target.evaluate(() => host.captureInputs().items)); assert.match(await bar(target), /Незбережених змін немає/);
  };
  const project = await openCalculation(id); await check(project);
  // Файл проєкту: формат 1, обидва набори всередині.
  const text = await store(project, "async (s) => { const { files } = await s.exportProject((await s.listProjects())[0].id); return files[0].blob.text(); }"), file = JSON.parse(text);
  assert.equal(file.formatVersion, 1); kept(file.payload.revisions[0].snapshot.items[0].inputs.items);
  // Інший браузер, у якому довідника ще не відкривали.
  const other = await browser.newContext({ locale: "uk-UA", viewport: { width: 1366, height: 900 } });
  try {
    await other.route("**/*", (route) => { const { pathname } = new URL(route.request().url()); let body = readFileSync(new URL("." + pathname, root)); if (pathname === FILE) body = body.toString().replace("VKWaterConsumption.connect(host);", "window.host = host; VKWaterConsumption.connect(host);"); return route.fulfill({ contentType: TYPES[extname(pathname)] ?? "text/plain", body }); });
    const first = await open(PROJECTS, other), there = await store(first, "async (s, text) => { const { projects: [{ id }] } = await s.importFile(new Blob([text])); return (await s.getProject(id)).calculations[0].id; }", text), clean = await open(`${PAGE}#calculation=${there}`, other);
    await clean.waitForSelector("#projectBar h2"); same(await lastOf(clean, there), saved); await check(clean);
    // Спосіб змінено й збережено: нова редакція, перша та сама, а повернення знов дає початкові числа.
    await edit(clean, "Душові А"); await how(clean, "tables"); await clean.click("#add"); await saveRevision(clean, "За таблицями");
    await edit(clean, "Душові А"); await how(clean, "book"); await clean.click("#add"); assert.deepEqual(await screen(clean), numbers); await saveRevision(clean, "Знов за довідником");
    const [last, middle, start] = await revisions(clean, there);
    same(start.snapshot, saved); same(last.snapshot.items[0].results, saved.items[0].results); kept(last.snapshot.items[0].inputs.items);
    const [x] = middle.snapshot.items[0].inputs.items; assert.equal(x.kind, "consumer"); same(both(x), A); assert.notDeepEqual(middle.snapshot.items[0].results, saved.items[0].results);
  } finally { await other.close(); }
  // Чернетка несе обидва набори так само.
  await edit(project, "Душові Б"); await how(project, "book"); await project.click("#add"); await shown(project, "Чернетку записано"); await project.close();
  const again = await openCalculation(id); await barButton(again, "Продовжити чернетку").click(); await again.waitForFunction(() => items[1]?.kind === "showers"); same(both(await again.evaluate(() => items[1])), B);
});

test("параметри другого способу мають лише душові методики 1.2: чуже, зайве або зіпсоване поле файл не відкриває", async () => {
  const book = { installed: 12, cycles: [cycle(11, "16:00", 40, 9)], q0: { tot: 0.22, hot: 0.14, cold: 0.15 } }, tables = { basis: "N", shifts: [shift(11, "16:00", 2)] };
  const item = itemOf([work(), { ...showers(11, [cycle(11, "16:00")]), tables }, { ...consumer(54, 11, { hours: 1 }), book }, watering(60, 2000, 2)]), at = (x) => x.inputs.items;
  const back = await readBack(snapshotOf(structuredClone(item))); same(at(back.items[0]), at(item));
  // Недописаний другий спосіб збережено як є: порожнє поле лишається порожнім.
  await readBack(snapshotOf(((x) => { at(x)[1].tables.shifts[0].hours = null; at(x)[2].book.q0.tot = null; at(x)[2].book.cycles[0].minutes = null; return x; })(structuredClone(item))));
  for (const [name, change] of Object.entries({
    "набір за довідником у цеху": (x) => { at(x)[0].book = book; }, "набір за таблицями у споживача": (x) => { at(x)[2].tables = tables; }, "набір за довідником у душових за довідником": (x) => { at(x)[1].book = book; }, "набір у поливу": (x) => { at(x)[3].tables = tables; },
    "невідоме поле": (x) => { at(x)[1].tables.note = "x"; }, "основа each": (x) => { at(x)[1].tables.basis = "each"; }, "години текстом": (x) => { at(x)[1].tables.shifts[0].hours = "2"; }, "час 25:00": (x) => { at(x)[2].book.cycles[0].start = "25:00"; }, "немає витрати": (x) => { delete at(x)[2].book.q0; }, "набір порожній": (x) => { at(x)[2].book = null; },
  })) { const x = structuredClone(item); change(x); await assert.rejects(readBack(snapshotOf(x)), /Неправильні дані/, name); }
  const [old] = JSON.parse(read(SAMPLE_11)).payload.revisions.map((x) => x.snapshot), nets = old.items[0].inputs.items.findIndex((x) => x.kind === "showers"); assert.ok(nets >= 0);
  const x = structuredClone(old); x.items[0].inputs.items[nets].tables = tables; await assert.rejects(readBack(x), /у цій методиці такого поля немає/);
});

test("режими питомої витрати, страви, тепловтрати й прилад для стоків: збережено, відкрито, експортовано й імпортовано без змін", async () => {
  const page = await open();
  for (const [i, [specific, heat, drain]] of MODES.entries()) {
    const inputs = inputsOf(modes(), { climate: "1", specific, drain, heat: { ...HEAT, ...heat } });
    await put(page, inputs);
    const before = await screen(page), id = await saveNew(page, { project: `Режим ${i}` }), saved = await lastOf(page, id), project = await openCalculation(id);
    same(saved.items[0].inputs, inputs); assert.deepEqual([saved.adapterDataVersion, saved.methodVersion, saved.calcVersion], [2, "1.2", "0.4.0"]);
    assert.deepEqual(await screen(project), before);
    assert.match(await bar(project), /Незбережених змін немає/); assert.ok(await project.locator("#projectCompare").isHidden());
    assert.deepEqual(await project.evaluate(() => ["specific", "lossMode"].map((x) => document.querySelector(`#${x} [aria-pressed="true"]`).dataset.value).concat(document.getElementById("drainFixture").value)), [specific, heat.loss, String(drain)]);
    // Кожен запис відкрито у формі й внесено без змін.
    for (const name of await project.locator("#entries button[aria-label^='Змінити']").evaluateAll((all) => all.map((x) => x.getAttribute("aria-label")))) { await project.getByRole("button", { name, exact: true }).click(); await project.click("#add"); }
    same(await project.evaluate(() => host.captureInputs()), inputs);
    const text = await store(project, "async (s, name) => { const { files } = await s.exportProject((await s.listProjects()).find((x) => x.name === name).id); return files[0].blob.text(); }", `Режим ${i}`), back = await P.readFile(new Blob([text]));
    assert.equal(back.formatVersion ?? JSON.parse(text).formatVersion, 1); same(back.payload.revisions[0].snapshot, saved);
    await project.close();
  }
});

test("редакція методики 1.1 відкривається зі своїми числами; після зміни рахує методика 1.2 й про це сказано, а стара редакція лишається", async () => {
  const sample = read(SAMPLE_11), { payload } = JSON.parse(sample), first = await open(), [was] = payload.revisions;
  await store(first, "async (s, text) => { await s.importFile(new Blob([text])); }", sample);
  const id = await store(first, "async (s) => { const [{ id }] = await s.listProjects(); return (await s.getProject(id)).calculations[0].id; }"), page = await openCalculation(id), text = (x) => page.evaluate((y) => document.querySelector(y).textContent.replace(/\s+/g, " "), x);
  same(await lastOf(page, id), was.snapshot);
  assert.match(await bar(page), /Незбережених змін немає/); assert.match(await text("#dailyFlows"), /16,629/);
  // Погляд на другий спосіб душових і повернення старих чисел не чіпає.
  await edit(page, "Групові душові"); await page.click('#showerHow [data-value="tables"]'); assert.equal(await page.locator("#draftNote").isVisible(), true); await page.click('#showerHow [data-value="book"]'); assert.equal(await page.locator("#draftNote").isVisible(), false); assert.match(await text("#dailyFlows"), /16,629/); await page.click("#add");
  same(await page.evaluate(() => host.captureInputs()), was.snapshot.items[0].inputs); assert.match(await bar(page), /Незбережених змін немає/);
  await page.waitForSelector("#projectCompare:not([hidden])");
  assert.match(await flat(page, "#projectCompare"), /Максимальна добова, загальна, м³\/добу 16,629 15,529 /);
  assert.equal(await page.locator("[data-recalc]:visible").count(), 0, "без зміни перерахунку немає");
  await page.evaluate(() => { document.getElementById("heatInput").open = true; });
  await page.fill("#tcWinter", "6");
  assert.match(await text("#dailyFlows"), /15,529/); assert.match(await page.locator("[data-recalc]:visible").first().innerText(), /за методикою 1\.2/);
  await page.fill("#tcWinter", "5");
  assert.match(await text("#dailyFlows"), /16,629/, "повернуте значення повертає збережені числа"); assert.match(await bar(page), /Незбережених змін немає/);
  await page.fill("#tcWinter", "6"); await saveRevision(page, "Нова методика");
  const [now, old] = await revisions(page, id);
  same(old.snapshot, was.snapshot); assert.deepEqual([now.snapshot.methodVersion, now.snapshot.adapterDataVersion, now.number, old.number], ["1.2", 2, 2, 1]);
  assert.deepEqual([now.snapshot.items[0].inputs.specific, now.snapshot.items[0].inputs.heat.loss], ["N", "pipes"], "основа й тепловтрати ті самі, що були");
});

test("чернетка версії 0.3.0 продовжується зі своїми числами; після зміни рахує методика 1.2, незмінене збережено з власною версією", async () => {
  const page = await open(), [{ snapshot }] = JSON.parse(read(SAMPLE_11)).payload.revisions, { inputs } = snapshot.items[0];
  await store(page, `async (s, items) => { await s.createProject({ name: "Чернетка" }); const [{ id: projectId }] = await s.listProjects();
    await s.saveDraft({ draftId: VKProjects.newId(), projectId, calculationId: null, baseRevisionId: null, calculatorId: "water-consumption", adapterDataVersion: 1, calculationTitle: "Водоспоживання", object: "", system: "", items, editing: { itemId: null, inputs: items[0].inputs, changed: false } }); }`, snapshot.items);
  const draft = await store(page, "async (s) => (await s.listDrafts())[0]");
  const again = await open(`${PAGE}#draft=${draft.draftId}`);
  await again.waitForFunction(() => document.querySelectorAll("#entries > li").length === 4);
  same(await again.evaluate(() => host.captureInputs()), inputs); assert.match(await flat(again, "#dailyFlows"), /16,629/);
  // Нічого не змінено: редакція має ті самі числа, а звіт називає методику, за якою їх пораховано.
  await barButton(again, "Зберегти в проєкт").click(); await again.click("#saveSubmit"); await again.waitForFunction(() => !document.getElementById("saveDialog").open);
  const id = await store(again, "async (s) => (await s.getProject((await s.listProjects())[0].id)).calculations[0].id"), saved = await lastOf(again, id); same(saved.items, snapshot.items); await readBack(saved);
  const projects = await open(PROJECTS), pid = await store(projects, "async (s) => (await s.listProjects())[0].id"); await projects.goto(`${PROJECTS}#project=${pid}`); await projects.reload(); await projects.evaluate(() => { window.print = () => { window.printed = 1; }; });
  await projects.click('[data-key="report"]'); await projects.locator("#dialog").getByRole("button", { name: "Сформувати звіт", exact: true }).click(); await projects.waitForFunction(() => window.printed && document.getElementById("projectReport"));
  const report = await projects.textContent("#projectReport"); assert.match(report, /Калькулятор: версія 0\.3\.0/); assert.match(report, /Методика: версія 1\.1/); assert.doesNotMatch(report, /Методика: версія 1\.2/);
  // Після зміни введене переходить у теперішній вигляд, решта полів та сама.
  await again.evaluate(() => { document.getElementById("heatInput").open = true; }); await again.fill("#tcWinter", "6");
  const now = await again.evaluate(() => host.captureInputs());
  same(now.items, inputs.items); assert.deepEqual([now.specific, now.heat.loss, now.heat.hot, now.drain, now.climate], ["N", "pipes", 55, 8, inputs.climate]);
  assert.match(await flat(again, "#dailyFlows"), /15,529/);
});

test("зразок версії 0.4.0: три редакції відкриваються без змін, числа ті самі, порівнювати нічого", async () => {
  const { payload } = JSON.parse(read(SAMPLE_12)), first = await open(), saved = payload.revisions.map((x) => x.snapshot);
  assert.deepEqual(saved.map((x) => [x.calcVersion, x.methodVersion, x.adapterDataVersion, x.items[0].inputs.specific, x.items[0].inputs.heat.loss, x.items[0].inputs.items.length]), [["0.4.0", "1.2", 2, "U", "percent", 5], ["0.4.0", "1.2", 2, "N", "pipes", 2], ["0.4.0", "1.2", 2, "each", "percent", 7]]);
  for (const snapshot of saved) {
    same((await readBack(snapshot)).items, snapshot.items);
    const { results } = (await first.evaluate(([{ itemId, inputs }]) => { host.setRecords([{ itemId, inputs }]); return adapter.createSnapshot(); }, snapshot.items)).items[0]; same(results, snapshot.items[0].results);
  }
  await store(first, "async (s, text) => { await s.importFile(new Blob([text])); }", read(SAMPLE_12));
  const id = await store(first, "async (s) => (await s.getProject((await s.listProjects())[0].id)).calculations[0].id"), page = await openCalculation(id);
  same((await revisions(page, id)).map((x) => x.snapshot).reverse(), saved); same(await page.evaluate(() => host.captureInputs()), saved[2].items[0].inputs);
  assert.match(await bar(page), /Незбережених змін немає/); assert.ok(await page.locator("#projectCompare").isHidden());
});

test("PDF-звіт проєкту за методикою 1.2: зведена таблиця, хід розрахунку й стоки ті самі, що в калькуляторі; звіт старої редакції без нових розділів", async () => {
  const page = await open();
  await put(page, inputsOf(modes(), { climate: "1", specific: "U", heat: { ...HEAT, loss: "percent", percent: 10 } }));
  const own = await page.evaluate(() => [...document.querySelectorAll("#summary tbody tr")].map((x) => [...x.cells].map((y) => y.textContent.replace(/[\s\u00a0]+/g, " ").trim()))), id = await saveNew(page, { project: "Новий" });
  assert.ok(id && own.length === 7, "п'ять записів, сума рядків і спільний розрахунок");
  await store(page, "async (s, text) => { await s.importFile(new Blob([text])); }", read(SAMPLE_11));
  const projects = await open(PROJECTS), list = await store(projects, "async (s) => (await s.listProjects()).map((x) => [x.id, x.name])");
  const report = async (name, mode) => {
    await projects.goto(`${PROJECTS}#project=${list.find(([, x]) => x === name)[0]}`); await projects.reload(); await projects.evaluate(() => { window.printed = 0; window.print = () => { window.printed++; }; });
    await projects.click('[data-key="report"]'); await projects.locator(`#dialog input[value="${mode}"]`).check(); await projects.locator("#dialog").getByRole("button", { name: "Сформувати звіт", exact: true }).click();
    await projects.waitForFunction(() => window.printed && document.getElementById("projectReport"));
    return projects.evaluate(() => ({ text: document.getElementById("projectReport").textContent.replace(/[\s\u00a0]+/g, " "), grids: [...document.querySelectorAll("#projectReport .vkr-grid")].map((t) => [...t.querySelectorAll("tbody tr")].map((x) => [...x.cells].map((y) => y.textContent.replace(/[\s\u00a0]+/g, " ").trim()))), heads: [...document.querySelectorAll("#projectReport h3")].map((x) => x.textContent.trim()) }));
  };
  for (const mode of ["table", "note", "full"]) {
    const { text, grids, heads } = await report("Новий", mode);
    assert.doesNotMatch(text, /undefined|NaN|\[object/); assert.equal(grids.length, 2, `${mode}: дві половини зведеної таблиці, по одному разу`);
    // Дві половини разом містять усі клітинки таблиці калькулятора в тому самому порядку.
    own.forEach((cells, i) => { const got = [...grids[0][i], ...grids[1][i].slice(2)]; assert.deepEqual(got, cells, `${mode}, рядок ${i}`); });
    assert.match(text, /Довідкова сума індивідуальних максимумів/); assert.match(text, /Не замінює розрахунок конкретного каналізаційного стояка за п\. 5\.4/);
    if (mode !== "table") assert.deepEqual(heads.filter((x) => /^\d+\. /.test(x)).map((x) => Number.parseInt(x, 10)), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  }
  const { text, grids } = await report("Зразок 0.3.0", "full");
  assert.equal(grids.length, 0); assert.match(text, /16,629/); assert.doesNotMatch(text, /Оцінка стоків|Сума рядків|undefined|NaN/);
});

/* ---------- Екран, друк і звіт проєкту ---------- */

test("екран, друк розрахунку, звіт проєкту та знімок показують однакові числа і застереження", async () => {
  const page = await open();
  await put(page, inputsOf(everything(), { heat: { ...HEAT, lengthK: 40 } }));
  const id = await saveNew(page, { project: "Комплекс", saveObject: "Корпус" }), { items: [item] } = await lastOf(page, id);
  const clean = (x) => x.replace(/[\s\u00a0\u202f\u2060]+/g, " ").trim(), values = [...new Set(["dailyFlows", "peakFlows"])];
  const project = await openCalculation(id);
  const seen = await project.evaluate((ids) => ids.flatMap((x) => [...document.querySelectorAll(`#${x} td .num, #${x} td b, #${x} td`)].map((y) => (y.textContent.match(/\d[\d\u00a0\u202f ]*(?:,\d+)?/) ?? [""])[0].trim())).filter(Boolean), values);
  assert.ok(seen.length >= 9);
  await project.evaluate(() => { window.print = () => { window.printed = 1; }; document.getElementById("printReport").click(); });
  await project.waitForFunction(() => window.printed);
  const own = clean(await project.evaluate(() => document.getElementById("printReportRoot").textContent));
  const projects = await open(PROJECTS), pid = await store(projects, "async (s) => (await s.listProjects())[0].id");
  await projects.goto(`${PROJECTS}#project=${pid}`); await projects.reload();
  await projects.evaluate(() => { window.printed = 0; window.print = () => { window.printed++; }; });
  assert.match(await flat(projects, ".main-result"), /Qmax.*м³\/ ?добу.*Результат частковий/);
  await projects.click('[data-key="report"]');
  await projects.locator("#dialog").getByRole("button", { name: "Сформувати звіт", exact: true }).click();
  await projects.waitForFunction(() => window.printed && document.getElementById("projectReport"));
  const whole = clean(await projects.evaluate(() => [...document.querySelectorAll("#projectReport .vkr-page")].map((x) => x.textContent).join(" ")));
  for (const [name, text] of [["друк", own], ["звіт проєкту", whole]]) {
    for (const x of seen) assert.ok(text.includes(clean(x)), `${name}: немає ${x}`);
    for (const x of item.checks) assert.ok(text.includes(clean(x.detail)), `${name}: немає застереження «${x.detail}»`);
    for (const x of item.sources) assert.ok(text.includes(clean(x)), `${name}: немає джерела ${x}`);
    assert.doesNotMatch(text, /undefined|NaN|\[object/);
  }
  // Житла в цьому розрахунку немає: ні звіти, ні перегляд редакції про нього не згадують, хоч у записі рядок є.
  assert.deepEqual(item.rows.find(([name]) => name === "Житло")?.length, 2);
  assert.doesNotMatch(own + whole, /Житло:/);
  const view = await open(PROJECTS); await view.goto(`${PROJECTS}#project=${pid}`); await view.reload();
  await view.click(`[data-key="history:${id}"]`); await view.locator("#dialog .revisions").getByRole("button", { name: "Переглянути" }).first().click();
  await view.waitForSelector("#dialog .data.rows");
  const lines = await view.locator("#dialog .data.rows tr").evaluateAll((list) => list.map((x) => [...x.cells].map((y) => y.textContent)));
  assert.deepEqual(lines.filter(([name]) => /Житло|Максимальні витрати споживачів/.test(name)), [["Максимальні витрати споживачів", "за таблицею А.5"]]);
  assert.equal(lines.length, item.rows.length);
  // Збережені плоскі числа й таблиця редакції — ті самі, що на екрані.
  for (const key of ["QT", "Qmax", "qhr", "q"]) for (const x of clean(item.display[key]).match(/\d+(?:,\d+)?/g)) assert.ok(own.includes(x) && whole.includes(x), `${key}: ${x}`);
});

test("код у назвах і примітках показується як текст", async () => {
  const page = await open();
  await put(page, inputsOf([custom(10, 50, 20, 8, { name: PAYLOAD.slice(0, 120), unit: PAYLOAD.slice(0, 40), source: PAYLOAD }), showers(5, [cycle(5, "08:00")], { title: PAYLOAD.slice(0, 80) })]));
  const id = await saveNew(page, { project: PAYLOAD, saveCalculationTitle: PAYLOAD, saveObject: PAYLOAD }), project = await openCalculation(id), projects = await open(PROJECTS);
  assert.ok((await bar(project)).includes(PAYLOAD));
  const pid = await store(projects, "async (s) => (await s.listProjects())[0].id");
  await projects.goto(`${PROJECTS}#project=${pid}`); await projects.reload();
  await projects.evaluate(() => { window.printed = 0; window.print = () => { window.printed++; }; });
  await projects.click('[data-key="report"]');
  await projects.locator("#dialog").getByRole("button", { name: "Сформувати звіт", exact: true }).click();
  await projects.waitForFunction(() => window.printed && document.getElementById("projectReport"));
  assert.ok((await projects.textContent("#projectReport")).includes(PAYLOAD.slice(0, 80)));
  assert.equal(await projects.locator("#projectReport img[src='x'], #projectReport script").count(), 0);
  for (const x of [page, project, projects]) assert.equal(await x.evaluate(() => window.hacked), undefined);
});

test("екран 390 і 1366 пікселів: панель, вікно, порівняння й місце вміщуються", async () => {
  const first = await open();
  await put(first, inputsOf(everything()));
  const id = await saveNew(first, { saveObject: "Дуже довга назва об'єкта з прибудовою, складом і адміністративним корпусом" });
  await store(first, "async (s, site) => { const [{ id }] = await s.listProjects(), { project } = await s.getProject(id); await s.setSite(id, project.metaVersion, { site }); }", UZHHOROD);
  patch = NEWER;
  for (const width of [1366, 390]) {
    const page = await openCalculation(id);
    await page.setViewportSize({ width, height: 844 });
    await page.waitForSelector("#projectCompare:not([hidden])");
    await page.waitForSelector("#placeNote:not([hidden])");
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth) <= 0, `${width}: горизонтальне прокручування`);
    await page.selectOption("#climate", "3");
    await barButton(page, "Зберегти зміни").click();
    const box = await page.locator("#saveDialog").boundingBox();
    assert.ok(box.x >= 0 && box.x + box.width <= width, `${width}: вікно`);
    await page.keyboard.press("Escape");
    await page.close();
  }
});

test("без файлів проєктів калькулятор рахує, а розрахунок із проєкту пояснює збій", async () => {
  await context.route("**/assets/projects*.js*", (route) => route.fulfill({ status: 404, body: "" }));
  const page = await open();
  await page.selectOption("#consumer", "48"); await page.fill("#qty", "50"); await page.click("#add");
  assert.match(await flat(page, "#dailyFlows"), /\d/);
  assert.ok(await page.locator("#saveToProject").isHidden());
  const project = await open(`${PAGE}#calculation=00000000-0000-4000-8000-000000000000`);
  assert.match(await bar(project), /Не вдалося завантажити модуль проєктів/);
});
