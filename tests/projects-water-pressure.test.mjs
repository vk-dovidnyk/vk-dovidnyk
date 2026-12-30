// Напірний водопровід у «Проєктах» (assets/projects-water-pressure.js): знімки, «Змінити», режим проєкту, чернетки,
// конфлікт вкладок, порівняння в ізольованій копії сторінки, збої запису, мережева ізоляція.
// Потрібен Playwright. Запуск: node --test tests/projects-water-pressure.test.mjs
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
const KEY = "vk-water-pressure-history-v1", ORIGIN = "https://projects.test", PAGE = ORIGIN + "/calculators/water-pressure.html";
const PAYLOAD = `"'><img src=x onerror="window.hacked=1"><script>window.hacked=1</script>`;
const VERSION = /id="calcVersion">([^<]+)</.exec(read("calculators/water-pressure.html"))[1];
const oldRecords = JSON.parse(read("tests/data/water-pressure-old-records.json"));
const sample = JSON.parse(read("tests/data/projects/zrazok-v1.vk-project.json")).payload.revisions.map((x) => x.snapshot);
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".woff2": "font/woff2" };
let browser, context, requests, errors;

// Без кодування UTF-8 у системі Chromium на Linux замінює українську назву завантаженого файла.
before(async () => { browser = await engine.launch({ env: { ...process.env, LC_ALL: "C.UTF-8" } }); });
after(async () => { await browser?.close(); });
// Файли сайту віддає сам тест. Будь-який запит на іншу адресу відхиляється й потрапляє до переліку.
beforeEach(async () => {
  requests = [];
  errors = [];
  context = await browser.newContext({ viewport: { width: 1366, height: 900 }, locale: "uk-UA", timezoneId: "Europe/Kyiv" });
  context.on("request", (x) => requests.push(x.url()));
  await context.route("**/*", (route) => {
    const { origin, pathname } = new URL(route.request().url());
    if (origin !== ORIGIN) return route.abort();
    let body;
    try { body = readFileSync(new URL("." + pathname, root)); } catch { return route.fulfill({ status: 404, body: "" }); }
    return route.fulfill({ contentType: TYPES[extname(pathname)] ?? "text/plain", headers: { "access-control-allow-origin": "*" }, body });
  });
});
afterEach(async () => {
  await context.close();
  assert.deepEqual(errors, []);
  assert.deepEqual(requests.filter((x) => !x.startsWith(ORIGIN + "/") && !x.startsWith("data:") && !x.startsWith("blob:")), [], "запити на інші адреси");
});

// answers: чи погоджуватися з вікнами підтвердження; тексти вікон лишаються в page.asked.
async function open(address = PAGE) {
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  page.asked = [];
  page.agree = true;
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (x) => { if (x.type() !== "beforeunload") page.asked.push(x.message()); return page.agree || x.type() === "beforeunload" ? x.accept() : x.dismiss(); });
  await page.goto(address);
  return page;
}
const fill = (page, fields) => page.evaluate((values) => {
  for (const [id, value] of Object.entries(values)) {
    const field = document.getElementById(id);
    field.value = String(value);
    if (field.value !== String(value)) throw new Error(`Немає значення ${value} у полі ${id}`);
    for (const type of ["input", "change"]) field.dispatchEvent(new Event(type, { bubbles: true }));
  }
}, fields);
const add = async (page, fields) => { await fill(page, fields); await page.click("#addRecord"); };
const local = (page) => page.evaluate((key) => localStorage.getItem(key), KEY);
const cells = (page, column) => page.locator(`#historyBody tr td:nth-child(${column})`).allTextContents();
const bar = (page) => page.textContent("#projectBar");
const shown = (page, text) => page.waitForFunction((x) => document.getElementById("projectBar").textContent.includes(x), text);
const barButton = (page, name) => page.locator("#projectBar").getByRole("button", { name, exact: true });
const store = (page, work, arg) => page.evaluate(`(async (arg) => { const s = await VKProjects.open(); try { return await (${work})(s, arg); } finally { s.close(); } })(${JSON.stringify(arg) ?? "null"})`);
// Зберігає відомість у новий проєкт і повертає ID розрахунку.
async function saveNew(page, { project = "Проєкт", ...fields } = {}) {
  await page.click("#saveToProject");
  await page.waitForFunction(() => !document.getElementById("saveProject").disabled);
  await page.selectOption("#saveProject", "new");
  await page.fill("#saveProjectName", project);
  for (const [id, value] of Object.entries(fields)) await page.fill("#" + id, value);
  await page.click("#saveSubmit");
  await page.waitForSelector("#projectSaved:not([hidden])");
  return store(page, "async (s, name) => (await s.getProject((await s.listProjects()).find((x) => x.name === name).id)).calculations.at(-1).id", project);
}
// Звіт збереженого розрахунку відрізняється від звичайного одним: під заголовком кожної сторінки названо проєкт. Решта має збігатися знак у знак.
const withProject = (html, name) => html.replaceAll("</h1>", `</h1><p class="report-context beside"><b>Проєкт:</b> ${name}</p>`);
async function openCalculation(id, page = null) {
  if (page) await page.goto("about:blank"), await page.goto(`${PAGE}#calculation=${id}`);
  else page = await open(`${PAGE}#calculation=${id}`);
  await page.waitForSelector("#projectBar h2");
  return page;
}
async function saveChanges(page, comment = "") {
  await barButton(page, "Зберегти зміни").click();
  await page.fill("#saveComment", comment);
  await page.click("#saveSubmit");
}
const revisions = (page, id) => store(page, "async (s, id) => (await s.listRevisions(id)).map((x) => [x.number, x.comment, x.summary.itemCount])", id);
// Готує розрахунок із двох ділянок у проєкті.
async function twoSections() {
  const page = await open();
  await add(page, { segment: "А1–А2", flow: 10 });
  await add(page, { segment: "А2–А3", flow: 8 });
  return { page, id: await saveNew(page) };
}

test("файли проєктів підключено з номером, що відповідає їхньому вмісту", () => {
  const html = read("calculators/water-pressure.html");
  for (const name of ["projects.js", "projects-calculator.js", "projects-water-pressure.js"]) {
    const hash = createHash("sha256").update(readFileSync(new URL("assets/" + name, root))).digest("hex").slice(0, 8);
    assert.ok(html.includes(`../assets/${name}?v=${hash}"`), `Файл ${name} змінено. На сторінці калькулятора вкажіть ?v=${hash}, щоб браузери не брали старий файл із пам'яті.`);
  }
});

test("знімок збігається з погодженим зразком формату", async () => {
  const page = await open();
  for (const [i, x] of sample.at(-1).items.entries()) {
    await page.evaluate((inputs) => restoreInputs(inputs), x.inputs);
    await page.click("#addRecord");
    const snapshot = await page.evaluate(() => projectAdapter.createSnapshot());
    const expected = structuredClone(sample[i]);
    expected.calcVersion = VERSION;
    // Випадкові ID ділянок інші. Зразок складено у версії 0.5.1.
    expected.items.forEach((y, k) => { y.itemId = snapshot.items[k].itemId; y.calcVersion = VERSION; });
    assert.deepEqual(snapshot, expected);
  }
});

test("набори даних: лише використані, версії джерел як у каталозі бібліотеки", async () => {
  const page = await open(), pe = { material: "pe" }, steel = { material: "steel", steelSeries: "electric", pipeSize: 200, steelWall: 6 };
  const always = ["DBN74-K", "PIPE-DN-OD"];
  const cases = [
    [{ ...pe, segmentUse: "external" }, [...always, "PIPE-PE-PRESSURE", "HYD-VISCOSITY", "OWNER-DECISIONS"]],
    [{ ...pe, segmentUse: "pumpSuction", waterTemp: "manual" }, [...always, "PIPE-PE-PRESSURE", "NORM-VELOCITY", "OWNER-DECISIONS"]],
    [{ ...steel, segmentUse: "pumpDischarge", waterTemp: "10" }, [...always, "PIPE-STEEL-8943", "HYD-VISCOSITY", "NORM-VELOCITY"]],
    [{ ...steel, steelSeries: "waterGas", pipeSize: 100, steelWall: 4.5, flow: 5, segmentUse: "external" }, [...always, "PIPE-STEEL-8936", "HYD-VISCOSITY", "OWNER-DECISIONS"]],
    [{ material: "steel", steelSeries: "din", pipeSize: 200, steelWallManual: 6, segmentUse: "external" }, [...always, "HYD-VISCOSITY", "OWNER-DECISIONS"]]
  ];
  const catalog = new Map(read("data/library/catalog.csv").trim().split(/\r?\n/).slice(1).map((x) => [x.split(",")[0], x]));
  for (const [fields, expected] of cases) {
    await page.click("#reset");
    await add(page, fields);
    const datasets = await page.evaluate(() => projectAdapter.createSnapshot().datasets);
    assert.deepEqual(datasets.map((x) => x.id).sort(), [...expected].sort());
    for (const { id, sourceVersion, embedded } of datasets) {
      assert.equal(embedded, true);
      if (id === "HYD-VISCOSITY") assert.equal(sourceVersion, null);
      else assert.ok(catalog.get(id).includes("," + sourceVersion + ","), `${id}: ${sourceVersion}`);
    }
    await page.click("#clearHistory");
  }
});

test("новий запис зберігає всі поля форми, ID ділянки й повне Re", async () => {
  const page = await open();
  await add(page, { segment: "В1–В2", flow: 12.345 });
  const [record] = JSON.parse(await local(page));
  assert.deepEqual(record.inputs, await page.evaluate(() => captureInputs()));
  assert.deepEqual(Object.keys(record.inputs).sort(), Object.keys(sample[0].items[0].inputs).sort());
  assert.match(record.itemId, /^[0-9a-f-]{36}$/);
  const { v, d, nu, Re } = record.reportData.calc;
  assert.ok(Math.abs(Re - v * d / nu) <= 1e-9 * Re && !Number.isInteger(Re));
});

test("«Змінити»: оновлюється той самий рядок, скасування повертає попередню форму", async () => {
  const page = await open();
  await add(page, { segment: "А", flow: 10 });
  await add(page, { segment: "Б", flow: 11, material: "steel", steelSeries: "waterGas", pipeSize: 100, steelWall: 5, localMode: "zeta", zeta: 4 });
  await add(page, { segment: "В", material: "pe", pipeSize: 160, flow: 12 });
  const before = JSON.parse(await local(page)), form = await page.evaluate(() => captureInputs());
  assert.ok(await page.isHidden("#editNote"));
  await page.locator("[data-edit]").nth(1).click();
  assert.match(await page.textContent("#editNote"), /Редагується ділянка 2 «Б»/);
  assert.equal(await page.textContent("#addRecord"), "Оновити ділянку");
  assert.deepEqual(await page.evaluate(() => captureInputs()), before[1].inputs);
  assert.equal(await page.locator("#historyBody tr.editing").count(), 1);
  // До підтвердження у відомості нічого не змінюється.
  await fill(page, { flow: 13 });
  assert.deepEqual(JSON.parse(await local(page)), before);
  await page.click("#cancelEdit");
  assert.deepEqual(await page.evaluate(() => captureInputs()), form);
  assert.equal(await page.textContent("#addRecord"), "Додати до відомості");

  await page.locator("[data-edit]").nth(1).click();
  await fill(page, { flow: 13 });
  await page.click("#addRecord");
  const changed = JSON.parse(await local(page));
  assert.deepEqual([changed.map((x) => x.segment), changed.map((x) => x.Q)], [["А", "Б", "В"], ["10", "13", "12"]]);
  assert.deepEqual([changed[1].id, changed[1].itemId], [before[1].id, before[1].itemId]);
  assert.deepEqual([changed[0], changed[2]], [before[0], before[2]]);
  assert.ok(await page.isHidden("#editNote"));
  assert.match(await page.textContent("#addState"), /Ділянку оновлено/);

  // Нова назва після додавання знову дозволяє додати ділянку, і її номер не повторюється.
  await page.fill("#segment", "Г");
  await page.click("#addRecord");
  const ids = JSON.parse(await local(page)).map((x) => x.id);
  assert.equal(new Set(ids).size, 4);
  // Видалення рядка, який редагують, завершує редагування.
  await page.locator("[data-edit]").nth(0).click();
  await page.locator("[data-del]").nth(0).click();
  assert.ok(await page.isHidden("#editNote"));
  assert.deepEqual(page.asked, []);
});

test("«Змінити»: зміни у формі не губляться мовчки, а помилка запису лишає старі числа", async () => {
  const page = await open();
  await add(page, { segment: "А", flow: 10 });
  await fill(page, { flow: 15 });
  page.agree = false;
  await page.locator("[data-edit]").click();
  assert.match(page.asked[0], /ще не внесено до відомості/);
  assert.equal(await page.inputValue("#flow"), "15");
  assert.ok(await page.isHidden("#editNote"));
  page.agree = true;
  await page.locator("[data-edit]").click();
  await fill(page, { flow: 14 });
  await page.evaluate(() => { Storage.prototype.setItem = () => { throw new DOMException("повно", "QuotaExceededError"); }; });
  await page.click("#addRecord");
  assert.match(await page.textContent("#addState"), /не дав записати зміну/);
  assert.match(await page.textContent("#historyState"), /Не вдалося записати зміну/);
  assert.deepEqual(await cells(page, 6), ["10"]);
  assert.equal(await page.inputValue("#flow"), "14");
  assert.match(await page.textContent("#editNote"), /Редагується ділянка 1/);
});

test("старі записи: лише перегляд, без змін у браузері, у проєкт переходять із позначкою", async () => {
  const page = await open(), records = oldRecords.map((x, i) => ({ ...x.record, id: i + 1 }));
  const report = () => page.evaluate(() => { fillReport("full"); const x = document.getElementById("printReportRoot"), html = x.innerHTML; x.innerHTML = ""; return html; });
  await page.evaluate(([key, value]) => localStorage.setItem(key, value), [KEY, JSON.stringify(records)]);
  await page.reload();
  assert.equal(await page.locator("[data-edit]").count(), 0);
  assert.equal(await page.locator("#historyBody .row-note").count(), records.length);
  const ordinary = await report();
  const id = await saveNew(page);
  assert.equal(await local(page), JSON.stringify(records));
  const items = await store(page, "async (s, id) => (await s.getSnapshot((await s.listRevisions(id))[0].id)).items", id);
  for (const [i, x] of items.entries()) {
    assert.deepEqual([x.complete, x.missing, x.inputs], [false, ["inputs"], null]);
    assert.equal(x.calcVersion, records[i].calcVersion ?? null);
    assert.equal(x.results === null, !records[i].reportData?.calc);
    assert.doesNotMatch(JSON.stringify([x.warnings, x.infos, x.sources]), /<\/?\w/);
  }
  await openCalculation(id, page);
  assert.equal(await page.locator("#historyBody .row-note").count(), records.length);
  // Звіт із проєкту такий самий, як зі звичайної відомості, з назвою проєкту.
  assert.notEqual(withProject(ordinary, "Проєкт"), ordinary);
  assert.equal(await report(), withProject(ordinary, "Проєкт"));
  const text = await page.textContent("#projectCompare");
  assert.match(text, /Порівняння недоступне: бракує вихідних даних/);
});

test("звіти нових ділянок однакові у звичайній відомості й у проєкті", async () => {
  const page = await open();
  const report = () => page.evaluate(() => { fillReport("full"); const x = document.getElementById("printReportRoot"), html = x.innerHTML; x.innerHTML = ""; return html; });
  for (const x of [{ segment: "PE", initialPressure: 30, elevationDifference: 4 }, { segment: "Сталь", material: "steel", steelSeries: "electric", pipeSize: 200, steelWall: 6, steelState: "used_metal", conditionFactor: 1.4, flow: 40 },
    { segment: "Насосна", material: "pe", pipeSize: 280, segmentUse: "pumpDischarge", flow: 60 }, { segment: "Малий потік", segmentUse: "external", pipeSize: 110, flow: 0.05 }, { segment: "Нестача", flow: 30, initialPressure: 2 },
    { segment: "м³/год", flowUnit: "m3h", flow: 36, elevationDirection: "drop", localMode: "percent" }]) await add(page, x);
  const ordinary = await report();
  await openCalculation(await saveNew(page), page);
  assert.notEqual(withProject(ordinary, "Проєкт"), ordinary);
  assert.equal(await report(), withProject(ordinary, "Проєкт"));
});

test("збереження в проєкт: діалог, редакція 1, звичайна відомість не змінюється", async () => {
  const page = await open();
  await add(page, { segment: "В1–В2", flow: 10 });
  const ordinary = await local(page);
  // Лише змінена ділянка вважається не доданою; типовий розрахунок після скидання — ні.
  await page.click("#reset");
  await page.click("#saveToProject");
  assert.ok(await page.isHidden("#savePending"));
  await page.click("#saveCancel");
  await fill(page, { segment: "В2–В3", flow: 9 });
  await page.click("#saveToProject");
  assert.match(await page.textContent("#savePendingText"), /«В2–В3».*не додано до відомості/);
  await page.click("#savePendingAdd");
  assert.ok(await page.isHidden("#savePending"));
  assert.match(await page.textContent("#saveContent"), /2 ділянки/);
  assert.equal(await page.inputValue("#saveCalculationTitle"), "В1–В2, 2 ділянки");
  const both = await local(page);
  assert.notEqual(both, ordinary);
  // Порожня й задовга назва: помилка біля поля, нічого не записано.
  await page.fill("#saveProjectName", " ");
  await page.click("#saveSubmit");
  await page.waitForSelector("#saveProjectName[aria-invalid]");
  await page.fill("#saveProjectName", "Комплекс");
  await page.fill("#saveObject", "О".repeat(301));
  await page.click("#saveSubmit");
  await page.waitForSelector("#saveObject[aria-invalid]");
  assert.match(await page.textContent("#saveError"), /«Об'єкт» містить 301 символів, дозволено не більше 300/);
  assert.equal((await page.inputValue("#saveObject")).length, 301);
  assert.deepEqual(await store(page, "async (s) => (await s.listProjects()).length"), 0);
  await page.fill("#saveObject", "Будинок 1");
  await page.fill("#saveSystem", "В1");
  await page.fill("#saveComment", "Перша");
  await page.click("#saveSubmit");
  await page.waitForSelector("#projectSaved:not([hidden])");
  assert.match(await page.textContent("#projectSaved"), /Збережено, редакція 1: 2 ділянки\. Проєкт «Комплекс»/);
  assert.equal(await local(page), both);
  assert.equal(page.url(), PAGE);
  // Наступний розрахунок: проєкт уже в списку, позначки підказуються.
  await page.click("#saveToProject");
  await page.waitForFunction(() => document.querySelector("#saveObjects option"));
  assert.deepEqual(await page.evaluate(() => [document.getElementById("saveProject").selectedOptions[0].text, document.querySelector("#saveObjects option").value, document.querySelector("#saveSystems option").value]), ["Комплекс", "Будинок 1", "В1"]);
  await page.click("#saveCancel");
  await page.click("#projectSaved button");
  await page.waitForSelector("#projectBar h2");
  assert.match(page.url(), /#calculation=[0-9a-f-]{36}$/);
  assert.match(await bar(page), /Проєкт «Комплекс».*В1–В2, 2 ділянки.*Редакція 1 від.*об’єкт Будинок 1, система В1.*Незбережених змін немає/);
});

test("порожня відомість: діалог пропонує додати ділянку з форми", async () => {
  const page = await open();
  await page.click("#saveToProject");
  assert.ok(await page.isDisabled("#saveSubmit"));
  assert.match(await page.textContent("#savePendingText"), /хоча б одну ділянку/);
  await page.click("#savePendingAdd");
  assert.ok(await page.isEnabled("#saveSubmit"));
});

test("режим проєкту не читає й не змінює ключ звичайної відомості", async () => {
  const { page, id } = await twoSections(), ordinary = await local(page);
  await page.close();
  await context.addInitScript(() => {
    window.touched = [];
    for (const name of ["getItem", "setItem", "removeItem", "clear", "key"]) { const real = Storage.prototype[name]; Storage.prototype[name] = function (...args) { window.touched.push([name, ...args]); return real.apply(this, args); }; }
  });
  const project = await openCalculation(id);
  assert.deepEqual(await cells(project, 2), ["А1–А2", "А2–А3"]);
  await add(project, { segment: "А3–А4", flow: 7 });
  assert.match(await project.textContent("#addState"), /Ділянку додано\. Щоб зберегти редакцію/);
  assert.match(await bar(project), /Є незбережені зміни/);
  await project.locator("[data-edit]").first().click();
  await fill(project, { flow: 12 });
  await project.click("#addRecord");
  await project.locator("[data-del]").nth(1).click();
  await saveChanges(project, "Три дії");
  await shown(project, "Збережено, редакція 2");
  assert.deepEqual([await cells(project, 2), await cells(project, 6)], [["А1–А2", "А3–А4"], ["12", "7"]]);
  await project.click("#clearHistory");
  assert.match(project.asked.at(-1), /Збережені редакції лишаться/);
  await project.evaluate(() => { fillReport("full"); document.getElementById("printReportRoot").innerHTML = ""; });
  assert.deepEqual(await project.evaluate(() => window.touched), []);
  assert.equal(await local(project), ordinary);
  assert.deepEqual(await revisions(project, id), [[2, "Три дії", 2], [1, "", 2]]);
});

test("нова редакція, збереження без змін і новий розрахунок", async () => {
  const { page: first, id } = await twoSections();
  await first.close();
  const page = await openCalculation(id);
  assert.ok(await barButton(page, "Зберегти зміни").isDisabled());
  // Повернуте до початку значення зміною не вважається.
  await page.locator("[data-edit]").first().click();
  await fill(page, { flow: 11 });
  assert.match(await bar(page), /Ділянку у формі змінено, але до відомості не внесено/);
  await fill(page, { flow: 10 });
  assert.match(await bar(page), /Незбережених змін немає/);
  await page.click("#saveToProject");
  await page.click("#saveSubmit");
  await shown(page, "нову редакцію не створено");
  assert.equal((await revisions(page, id)).length, 1);
  await page.click("#cancelEdit");
  await add(page, { segment: "Нова", flow: 6 });
  await barButton(page, "Зберегти як новий розрахунок").click();
  await page.waitForFunction(() => !document.getElementById("saveProject").disabled);
  assert.equal(await page.inputValue("#saveCalculationTitle"), "А1–А2, 2 ділянки, копія");
  await page.fill("#saveCalculationTitle", "Варіант");
  await page.click("#saveSubmit");
  await shown(page, "Збережено як новий розрахунок, редакція 1");
  const copy = page.url().split("=")[1];
  assert.notEqual(copy, id);
  assert.deepEqual([await revisions(page, id), await revisions(page, copy)], [[[1, "", 2]], [[1, "", 3]]]);
  // Наступні зміни належать уже новому розрахунку.
  await page.locator("[data-del]").first().click();
  await saveChanges(page);
  await shown(page, "Збережено, редакція 2");
  assert.deepEqual((await revisions(page, copy)).map((x) => x[2]), [2, 3]);
  assert.deepEqual(await store(page, "async (s) => (await s.listDrafts()).length"), 0);
});

test("єдина ділянка відкривається у формі, адреса переживає внутрішні посилання", async () => {
  const page = await open();
  await add(page, { segment: "В1–В2", flow: 12, pipeSize: 125 });
  const id = await saveNew(page);
  await openCalculation(id, page);
  assert.match(await page.textContent("#editNote"), /Редагується ділянка 1/);
  assert.equal(await page.inputValue("#flow"), "12");
  assert.match(await bar(page), /Незбережених змін немає/);
  await page.evaluate(() => document.querySelector(".skip").click());
  await page.waitForFunction((x) => location.hash === "#calculation=" + x, id);
  await barButton(page, "Повернутися до звичайної відомості").click();
  await page.waitForFunction(() => location.hash === "" && document.getElementById("projectBar").hidden);
  assert.deepEqual(await cells(page, 2), ["В1–В2"]);
});

test("чернетка: автозапис до секунди, продовження після закриття, відкидання", async () => {
  const { page: first, id } = await twoSections();
  await first.close();
  let page = await openCalculation(id);
  await page.locator("[data-edit]").nth(1).click();
  await fill(page, { flow: 9.5 });
  await page.waitForTimeout(1000);
  await shown(page, "Чернетку записано о");
  assert.deepEqual(await store(page, "async (s) => (await s.listDrafts()).map((x) => [x.itemCount, x.unfinishedItem])"), [[2, true]]);
  await page.close();

  page = await openCalculation(id);
  assert.match(await bar(page), /Є незбережена чернетка від .*: 2 ділянки і незавершена ділянка у формі/);
  assert.deepEqual(await cells(page, 6), ["10", "8"]);
  await barButton(page, "Продовжити чернетку").click();
  await page.waitForFunction(() => document.getElementById("flow").value === "9.5");
  assert.match(await page.textContent("#editNote"), /Редагується ділянка 2 «А2–А3»/);
  await page.click("#addRecord");
  // Редакція прибирає чернетку цієї вкладки, і відкладений автозапис її не повертає.
  await saveChanges(page);
  await shown(page, "Збережено, редакція 2");
  await page.waitForTimeout(1200);
  assert.deepEqual(await store(page, "async (s) => (await s.listDrafts()).length"), 0);
  // Скасовані зміни не лишають чернетки.
  await page.locator("[data-edit]").first().click();
  await fill(page, { flow: 5 });
  await shown(page, "Чернетку записано о");
  await page.click("#cancelEdit");
  await page.waitForFunction(async () => { const s = await VKProjects.open(), n = (await s.listDrafts()).length; s.close(); return n === 0; });

  await fill(page, { flow: 7 });
  await shown(page, "Чернетку записано о");
  await page.reload();
  await shown(page, "Є незбережена чернетка");
  await barButton(page, "Відкинути").click();
  await page.waitForFunction(() => !document.getElementById("projectBar").textContent.includes("чернетка"));
  assert.deepEqual(await store(page, "async (s) => (await s.listDrafts()).length"), 0);
});

test("чернетка без Web Locks: без окремої згоди її не забирають і не відкидають", async () => {
  await context.addInitScript(() => Object.defineProperty(Navigator.prototype, "locks", { value: undefined, configurable: true }));
  const { page: first, id } = await twoSections();
  await first.close();
  const editor = await openCalculation(id);
  await editor.locator("[data-edit]").nth(1).click();
  await fill(editor, { flow: 9.5 });
  await shown(editor, "Чернетку записано о");
  const page = await openCalculation(id), drafts = () => store(page, "async (s) => Promise.all((await s.listDrafts()).map((x) => s.getDraft(x.draftId)))");
  assert.match(await bar(page), /не дає перевірити, чи чернетку відкрито в іншій вкладці\. Спершу закрийте інші вкладки/);
  const before = await drafts();
  assert.equal(before.length, 1);
  page.agree = false;
  for (const name of ["Продовжити чернетку", "Відкинути"]) {
    page.asked.length = 0;
    await barButton(page, name).click();
    await page.waitForTimeout(300);
    assert.equal(page.asked.length, 1, name);
    assert.match(page.asked[0], /Підтвердьте, що інші вкладки цього проєкту закрито/);
    assert.deepEqual(await drafts(), before, name);
  }
  assert.deepEqual(await cells(page, 6), ["10", "8"]);
  page.agree = true;
  await editor.close();
  await barButton(page, "Продовжити чернетку").click();
  await page.waitForFunction(() => document.getElementById("flow").value === "9.5");
  await page.reload();
  await shown(page, "Є незбережена чернетка");
  page.asked.length = 0;
  await barButton(page, "Відкинути").click();
  await page.waitForFunction(() => !document.getElementById("projectBar").textContent.includes("незбережена чернетка"));
  // Згода про вкладки окрема від згоди відкинути чернетку.
  assert.equal(page.asked.length, 2);
  assert.deepEqual(await drafts(), []);
});

// Затримує запис чернеток: транзакція не завершується, доки window.hold не стане false або "abort".
const holdDrafts = (page) => page.evaluate(() => {
  const put = IDBObjectStore.prototype.put;
  window.hold = true;
  window.held = 0;
  IDBObjectStore.prototype.put = function (...args) {
    const request = put.apply(this, args), store = this;
    if (store.name === "drafts" && window.hold) {
      window.held++;
      const wait = () => { if (window.hold === "abort") store.transaction.abort(); else if (window.hold) store.count().onsuccess = wait; };
      wait();
    }
    return request;
  };
});
const status = (page) => page.textContent("#projectBar .project-status");

test("чернетка: «записано» лише після завершення запису, перерваний запис лишає останній підтверджений стан", async () => {
  const { page: first, id } = await twoSections();
  await first.close();
  let page = await openCalculation(id);
  await fill(page, { flow: 6.1 });
  await shown(page, "Чернетку записано о");
  await holdDrafts(page);
  await fill(page, { flow: 6.2 });
  // Нова зміна ще не в чернетці, і панель про це каже, хоча попередній запис був.
  assert.match(await status(page), /Записую чернетку….*Попередній запис о/);
  await page.waitForFunction(() => window.held > 0);
  await page.waitForTimeout(500);
  assert.doesNotMatch(await status(page), /Чернетку записано/);
  // Вкладку закрито посеред запису.
  await page.close();
  page = await openCalculation(id);
  await barButton(page, "Продовжити чернетку").click();
  await page.waitForFunction(() => document.getElementById("flow").value === "6.1");

  // Зміна під час запису: підтвердження стосується лише записаного, далі йде новий запис.
  await holdDrafts(page);
  await fill(page, { flow: 6.3 });
  await page.waitForFunction(() => window.held === 1);
  await fill(page, { flow: 6.4 });
  await page.evaluate(() => { window.hold = false; });
  await shown(page, "Чернетку записано о");
  assert.equal(await store(page, "async (s) => { const [x] = await s.listDrafts(); return (await s.getDraft(x.draftId)).editing.inputs.flow; }"), "6.4");
});

test("чернетка: скасований браузером запис видно, аварійний файл містить поточний стан", async () => {
  const { page: first, id } = await twoSections();
  await first.close();
  const page = await openCalculation(id);
  await fill(page, { flow: 7.1 });
  await shown(page, "Чернетку записано о");
  await holdDrafts(page);
  await fill(page, { flow: 7.2 });
  await page.waitForFunction(() => window.held === 1);
  await page.evaluate(() => { window.hold = "abort"; });
  await shown(page, "Чернетку не записано");
  assert.match(await status(page), /Чернетку не записано\. Браузер не зміг виконати запис.*Останній вдалий запис о/);
  await fill(page, { segment: "Після збою", flow: 7.3 });
  const [download] = await Promise.all([page.waitForEvent("download"), barButton(page, "Зберегти аварійний файл").click()]);
  const [draft] = JSON.parse(readFileSync(await download.path(), "utf8")).payload.drafts;
  assert.deepEqual([draft.items.length, draft.editing.changed, draft.editing.inputs.flow, draft.editing.inputs.segment], [2, true, "7.3", "Після збою"]);
  // У сховищі лишився останній підтверджений стан.
  const stored = () => store(page, "async (s) => { const [x] = await s.listDrafts(); return (await s.getDraft(x.draftId)).editing.inputs.flow; }");
  assert.equal(await stored(), "7.1");
  // Коли запис знову працює, повідомлення про помилку зникає.
  await page.evaluate(() => { window.hold = false; });
  await fill(page, { flow: 7.4 });
  await shown(page, "Чернетку записано о");
  assert.doesNotMatch(await status(page), /не записано/);
  assert.equal(await stored(), "7.4");
});

test("чернетка: невдале збереження редакції не залишає останні зміни без запису", async () => {
  const { page: first, id } = await twoSections();
  await first.close();
  const page = await openCalculation(id);
  await page.evaluate(() => { window.realAdd = IDBObjectStore.prototype.add; IDBObjectStore.prototype.add = () => { throw new DOMException("повно", "QuotaExceededError"); }; });
  // Одразу після зміни, поки автозапис ще не почався.
  await page.evaluate(() => { document.querySelector("[data-del]").click(); document.querySelector("#projectBar .btn.primary").click(); document.getElementById("saveSubmit").click(); });
  await page.waitForSelector("#saveError:not([hidden])");
  await shown(page, "Чернетку записано о");
  assert.deepEqual(await store(page, "async (s) => (await s.listDrafts()).map((x) => x.itemCount)"), [1]);
});

test("дві вкладки: попередження, окремі чернетки, конфлікт не перезаписує розрахунок", async () => {
  const { page: first, id } = await twoSections();
  await first.close();
  const a = await openCalculation(id), b = await openCalculation(id);
  assert.match(await bar(b), /відкрито ще в одній вкладці/);
  await add(a, { segment: "З вкладки А", flow: 6 });
  await add(b, { segment: "З вкладки Б", flow: 5 });
  for (const x of [a, b]) await shown(x, "Чернетку записано о");
  assert.equal(await store(a, "async (s) => (await s.listDrafts()).length"), 2);
  await saveChanges(a);
  await shown(a, "Збережено, редакція 2");
  await saveChanges(b);
  await b.waitForSelector("#saveError:not([hidden])");
  assert.match(await b.textContent("#saveError"), /уже збережено в іншій вкладці/);
  assert.deepEqual(await cells(b, 2), ["А1–А2", "А2–А3", "З вкладки Б"]);
  await b.locator("#saveError").getByRole("button", { name: "Зберегти як новий розрахунок" }).click();
  await b.waitForFunction(() => !document.getElementById("saveProject").disabled);
  await b.click("#saveSubmit");
  await shown(b, "Збережено як новий розрахунок, редакція 1");
  assert.deepEqual((await revisions(a, id)).map((x) => x[2]), [3, 2]);
  assert.deepEqual((await revisions(b, b.url().split("=")[1])).map((x) => x[2]), [3]);
  assert.deepEqual(await cells(a, 2), ["А1–А2", "А2–А3", "З вкладки А"]);
});

test("конфлікт: можна відкрити актуальну редакцію, а свої зміни лишити чернеткою", async () => {
  const { page: first, id } = await twoSections();
  await first.close();
  const a = await openCalculation(id), b = await openCalculation(id);
  await a.locator("[data-del]").first().click();
  await saveChanges(a);
  await shown(a, "Збережено, редакція 2");
  await add(b, { segment: "Б", flow: 5 });
  await saveChanges(b);
  await b.locator("#saveError").getByRole("button", { name: "Відкрити актуальну редакцію" }).click();
  await shown(b, "Є незбережена чернетка");
  assert.match(await bar(b), /Редакція 2 від/);
  assert.deepEqual(await cells(b, 2), ["А2–А3"]);
  await barButton(b, "Продовжити чернетку").click();
  await shown(b, "Чернетку почато від редакції 1, а після неї вже збережено новішу");
  assert.deepEqual(await cells(b, 2), ["А1–А2", "А2–А3", "Б"]);
});

test("збій запису: дані лишаються на екрані, аварійний файл відкривається й продовжується", async () => {
  const { page: first, id } = await twoSections();
  await first.close();
  const page = await openCalculation(id);
  await add(page, { segment: "Врятована", flow: 6 });
  await shown(page, "Чернетку записано о");
  await page.evaluate(() => { window.realPut = IDBObjectStore.prototype.add; IDBObjectStore.prototype.add = () => { throw new DOMException("повно", "QuotaExceededError"); }; });
  await saveChanges(page);
  await page.waitForSelector("#saveError:not([hidden])");
  assert.match(await page.textContent("#saveError"), /не вистачає місця/);
  assert.doesNotMatch(await bar(page), /Збережено, редакція/);
  assert.deepEqual(await cells(page, 2), ["А1–А2", "А2–А3", "Врятована"]);
  const [download] = await Promise.all([page.waitForEvent("download"), page.locator("#saveError").getByRole("button", { name: "Зберегти аварійний файл" }).click()]);
  assert.match(download.suggestedFilename(), /\.vk-recovery\.json$/);
  await page.waitForFunction(() => /Сформовано файл/.test(document.getElementById("saveError").textContent));
  const file = readFileSync(await download.path(), "utf8");
  await page.evaluate(() => { IDBObjectStore.prototype.add = window.realPut; });
  assert.deepEqual(await revisions(page, id), [[1, "", 2]]);

  const draftId = await store(page, "async (s, text) => { const r = await s.importFile(new Blob([text])); return (await s.listDrafts({ projectId: r.projects[0].id }))[0].draftId; }", file);
  const restored = await open(`${PAGE}#draft=${draftId}`);
  await shown(restored, "збереженої редакції ще немає");
  assert.deepEqual(await cells(restored, 2), ["А1–А2", "А2–А3", "Врятована"]);
  await restored.reload();
  await shown(restored, "збереженої редакції ще немає");
  await barButton(restored, "Зберегти в проєкт").click();
  await restored.waitForFunction(() => !document.getElementById("saveProject").disabled);
  await restored.click("#saveSubmit");
  await shown(restored, "Збережено як новий розрахунок, редакція 1");
  assert.match(restored.url(), /#calculation=/);
});

test("сховище недоступне: калькулятор працює, повідомлення зрозуміле", async () => {
  await context.addInitScript(() => { IDBFactory.prototype.open = () => { throw new DOMException("заборонено", "SecurityError"); }; });
  const page = await open();
  await add(page, { segment: "А", flow: 10 });
  await page.click("#saveToProject");
  await page.waitForSelector("#saveError:not([hidden])");
  assert.match(await page.textContent("#saveError"), /не дозволяє зберігати проєкти на цьому пристрої/);
  await page.click("#saveCancel");
  assert.deepEqual(await cells(page, 2), ["А"]);
  const missing = await open(`${PAGE}#calculation=${"0".repeat(8)}-0000-4000-8000-${"0".repeat(12)}`);
  await shown(missing, "не дозволяє зберігати проєкти");
});

test("невідомий розрахунок і розрахунок у кошику: зрозуміле повідомлення", async () => {
  const { page, id } = await twoSections();
  await page.goto(`${PAGE}#calculation=00000000-0000-4000-8000-000000000000`);
  await shown(page, "Розрахунок не знайдено");
  await store(page, "async (s, id) => { const { calculation } = await s.getCalculation(id); await s.setCalculationTrashed(id, calculation.metaVersion, true); }", id);
  const trashed = await open(`${PAGE}#calculation=${id}`);
  await shown(trashed, "Розрахунок у кошику");
  await barButton(trashed, "Повернутися до звичайної відомості").click();
  await trashed.waitForFunction(() => document.getElementById("projectBar")?.hidden);
});

test("оновлення бази в іншій вкладці: чернетку записано, сторінка просить оновити", async () => {
  const { page: first, id } = await twoSections();
  await first.close();
  const page = await openCalculation(id), other = await open();
  await fill(page, { flow: 6 });
  await other.evaluate(async () => { const s = await VKProjects.open({ migrations: [...VKProjects.MIGRATIONS, () => {}] }); window.saved = (await s.listDrafts()).length; s.close(); });
  assert.equal(await other.evaluate(() => window.saved), 1);
  await shown(page, "Сайт оновлено в іншій вкладці");
  assert.ok(await barButton(page, "Оновити сторінку").isVisible());
});

/* ----- Порівняння ----- */

// Змінює збережену редакцію просто в базі, ніби її зробила інша версія калькулятора.
const rewrite = (page, id, change) => page.evaluate(async ([id, body]) => {
  const s = await VKProjects.open(), revisionId = (await s.listRevisions(id))[0].id;
  s.close();
  const db = await new Promise((ok) => { indexedDB.open("vk-projects").onsuccess = (e) => ok(e.target.result); });
  await new Promise((ok, no) => {
    const tx = db.transaction("snapshots", "readwrite"), all = tx.objectStore("snapshots");
    all.get(revisionId).onsuccess = (e) => { const x = e.target.result; new Function("items", body)(x.snapshot.items); all.put(x); };
    tx.oncomplete = ok;
    tx.onabort = no;
  });
  db.close();
}, [id, change]);

test("порівняння: числа, висновки, причина, формулювання, стара версія", async () => {
  const page = await open();
  for (const [i, name] of ["Однакова", "Числа", "Висновок", "Формулювання", "Без чисел", "Розмір"].entries()) await add(page, { segment: name, flow: 10 + i, segmentUse: i === 2 ? "pumpDischarge" : "external" });
  const id = await saveNew(page);
  await rewrite(page, id, `
    for (const x of items) x.calcVersion = "0.4.0";
    items[0].results.H *= 1 + 5e-10;
    items[1].results.Hf *= 1.1; items[1].results.H *= 1.1;
    items[2].checks[0].title = "Старий висновок"; items[2].checks[0].cls = "bad"; items[2].calcVersion = "0.5.9";
    items[3].checks[0].detail = "Старе пояснення.";
    items[4].results = null;
    items[5].inputs.pipeSize = "777";`);
  await openCalculation(id, page);
  const before = await page.evaluate(() => ({ form: captureInputs(), sheet: document.getElementById("historyBody").innerHTML, result: JSON.stringify(lastResult.reportData), local: { ...localStorage } }));
  await page.waitForSelector(".compare-table");
  const text = await page.textContent("#projectCompare");
  assert.match(text, /відрізняються: 2 ділянки\. Без змін: 1 ділянка\./);
  assert.match(text, /Змінено формулювання\. Ділянка 4 «Формулювання»/);
  assert.match(text, /у цій версії зберігалися округлені значення\. Ділянка 5 «Без чисел»/);
  assert.match(text, /поточна версія не приймає полів «Діаметр d, мм»\. Ділянка 6 «Розмір»/);
  const details = await page.locator("#projectCompare details").allTextContents();
  assert.match(details[0], /Ділянка 2 «Числа».*Збережено, версія 0\.4\.0.*Втрати на тертя Hтер, м.*Сумарні втрати HΣ, м.*Причина: Для труб PE у таблиці 36.*Для PE 900 мм/);
  assert.match(details[1], /Старий висновок.*Причину не вказано/);
  const result = await page.evaluate(async () => { const s = projectAdapter.createSnapshot(), text = JSON.stringify(s), r = await projectAdapter.compareWithCurrent(s); return { states: r.items.map((x) => x.state), keys: r.items[1].values.map((x) => x.key), same: JSON.stringify(s) === text }; });
  assert.deepEqual(result, { states: ["same", "different", "different", "wording", "unavailable", "unsupported"], keys: ["Hf", "H"], same: true });
  // Порівняння нічого не змінило й не зберегло.
  assert.deepEqual(await page.evaluate(() => ({ form: captureInputs(), sheet: document.getElementById("historyBody").innerHTML, result: JSON.stringify(lastResult.reportData), local: { ...localStorage } })), before);
  assert.equal((await revisions(page, id)).length, 1);
  assert.match(await bar(page), /Незбережених змін немає/);
  // Ділянку, якої поточна версія не приймає, можна лише переглядати.
  await page.locator("[data-edit]").nth(5).click();
  assert.match(page.asked.at(-1), /можна лише переглядати.*«Діаметр d, мм»/);
  assert.ok(await page.isHidden("#editNote"));
});

test("порівняння: усі режими дають ті самі числа, що й основна сторінка", async () => {
  const page = await open();
  const r = await page.evaluate(async () => {
    const options = (id) => [...document.getElementById(id).options].map((x) => x.value).filter(Boolean), records = [];
    const take = (fields) => {
      document.getElementById("reset").click();
      for (const [id, value] of Object.entries(fields)) { const field = document.getElementById(id); field.value = String(value); for (const type of ["input", "change"]) field.dispatchEvent(new Event(type, { bubbles: true })); }
      if (lastResult) records.push({ ...lastResult, id: records.length + 1, segment: String(records.length), itemId: crypto.randomUUID(), inputs: captureInputs() });
    };
    const both = (fields) => { take(fields); take({ material: "steel", steelState: "used_metal", conditionFactor: 1.3, ...fields }); };
    const three = (list) => [list[0], list[list.length >> 1], list.at(-1)];
    for (const peGrade of options("peGrade")) for (const peSdr of options("peSdr")) { take({ peSdr }); for (const pipeSize of three(options("pipeSize"))) take({ peGrade, peSdr, pipeSize, flow: 12 }); }
    for (const steelSeries of options("steelSeries")) { take({ material: "steel", steelSeries }); for (const pipeSize of three(options("pipeSize"))) for (const steelState of options("steelState")) take({ material: "steel", steelSeries, pipeSize, steelState, flow: 60, steelWallManual: 2.5 }); }
    for (const manualId of [98.5, 60, 30.25]) both({ idMode: "manual", manualId });
    for (const waterTemp of options("waterTemp")) both({ waterTemp, nu: 0.0000011 });
    for (const localPercent of options("localPercent")) both({ localMode: "percent", localPercent });
    for (const zeta of [0, 4.5, 12.75]) both({ localMode: "zeta", zeta });
    for (const elevationDirection of options("elevationDirection")) for (const elevationDifference of [0, 7.5, 40]) both({ initialPressure: 30, elevationDirection, elevationDifference, length: 350 });
    for (const segmentUse of options("segmentUse")) for (const x of [{ flowUnit: "m3h", flow: 36 }, { flow: 0.04 }, { flow: 25 }]) both({ segmentUse, ...x });
    localStorage.setItem("vk-water-pressure-history-v1", JSON.stringify(records));
    const snapshot = projectAdapter.createSnapshot(), compared = await projectAdapter.compareWithCurrent(snapshot);
    // Відновлена форма так само дає ті самі числа.
    const restored = snapshot.items.filter((x) => { const rejected = restoreInputs(x.inputs); return rejected.length || !lastResult || ["Q", "v", "i", "H"].some((k) => lastResult.reportData.calc[k] !== x.results[k]); });
    return { total: records.length, wrong: compared.items.filter((x) => x.state !== "same").slice(0, 5), restored: restored.length };
  });
  assert.ok(r.total > 140, `ділянок ${r.total}`);
  assert.deepEqual([r.wrong, r.restored], [[], 0]);
});

test("порівняння: ізоляція, жодного запиту після завантаження, чужі повідомлення ігноруються", async () => {
  await context.addInitScript(() => {
    if (location.hash === "#compare") {
      window.log = [];
      for (const name of ["localStorage", "sessionStorage", "indexedDB"]) Object.defineProperty(window, name, { get() { window.log.push(name); throw new DOMException("заборонено", "SecurityError"); } });
      addEventListener("message", (e) => { if (e.data === "probe") { fetch(location.pathname).then(() => "виконано", () => "заблоковано").then((network) => parent.postMessage({ probe: { log: window.log, network, origin: self.origin } }, "*")); } });
    }
  });
  const page = await open();
  await add(page, { segment: "А", flow: 10 });
  const r = await page.evaluate(async () => {
    const snapshot = projectAdapter.createSnapshot(), frames = [], real = Element.prototype.append;
    const watch = new MutationObserver((list) => { for (const x of list) for (const y of x.addedNodes) if (y.tagName === "IFRAME") frames.push([y.getAttribute("sandbox"), y.hidden, y.src]); });
    watch.observe(document.body, { childList: true });
    // Підробка: повідомлення з тієї самої сторінки, а не з ізольованої копії.
    const fake = setInterval(() => postMessage({ type: "vk-compare-result", protocol: 1, nonce: VKProjects.newId(), calcVersion: "x", methodVersion: "x", items: [] }, "*"), 1);
    const compared = await projectAdapter.compareWithCurrent(snapshot);
    clearInterval(fake);
    return { state: compared.items[0].state, version: compared.calcVersion, frames, left: document.querySelectorAll("iframe").length, real: !!real };
  });
  assert.deepEqual([r.state, r.version, r.left], ["same", VERSION, 0]);
  assert.deepEqual(r.frames, [["allow-scripts", true, PAGE + "?compare#compare"]]);

  // Окрема копія, щоб побачити її поведінку зсередини.
  await page.evaluate(() => new Promise((ok) => { const f = document.createElement("iframe"); f.setAttribute("sandbox", "allow-scripts"); f.id = "probe"; f.src = location.pathname + "?compare#compare"; f.onload = ok; document.body.append(f); }));
  await page.waitForTimeout(500);
  const loaded = requests.length;
  const inside = await page.evaluate(async () => {
    const target = document.getElementById("probe").contentWindow, nonce = VKProjects.newId(), items = projectAdapter.createSnapshot().items.map(({ itemId, inputs }) => ({ itemId, inputs })), got = [];
    addEventListener("message", (e) => { if (e.source === target) got.push(e.data); });
    const good = { type: "vk-compare", protocol: 1, nonce, items };
    for (const bad of [{ ...good, protocol: 2 }, { ...good, nonce: "1" }, { ...good, extra: 1 }, { ...good, items: [{ ...items[0], html: "<b>" }] }, { ...good, items: [{ itemId: items[0].itemId, inputs: { ...items[0].inputs, flow: 10 } }] }, null, "vk-compare"]) target.postMessage(bad, "*");
    target.postMessage(good, "*");
    target.postMessage({ ...good, nonce: VKProjects.newId() }, "*");
    await new Promise((ok) => setTimeout(ok, 500));
    const answers = got.length;
    target.postMessage("probe", "*");
    await new Promise((ok) => setTimeout(ok, 500));
    return { answers, valid: VKProjects.isCompareMessage("result", "water-pressure", got[0]) && got[0].nonce === nonce, probe: got.at(-1).probe };
  });
  assert.deepEqual([inside.answers, inside.valid], [1, true]);
  assert.deepEqual(inside.probe, { log: [], network: "заблоковано", origin: "null" });
  assert.equal(requests.length, loaded);
});

test("режим порівняння: лише вкладена сторінка з ?compare і #compare", async () => {
  const page = await open();
  await add(page, { segment: "А", flow: 10 });
  // Звичайна сторінка читає відомість зі сховища й на запит порівняння не відповідає.
  const inside = async (address) => page.evaluate(async (src) => {
    const frame = document.createElement("iframe"), nonce = VKProjects.newId();
    let answered = false;
    addEventListener("message", (e) => { if (e.source === frame.contentWindow && e.data?.nonce === nonce) answered = true; });
    frame.src = src;
    await new Promise((ok) => { frame.onload = ok; document.body.append(frame); });
    frame.contentWindow.postMessage({ type: "vk-compare", protocol: 1, nonce, items: projectAdapter.createSnapshot().items.map(({ itemId, inputs }) => ({ itemId, inputs })) }, "*");
    await new Promise((ok) => setTimeout(ok, 400));
    const rows = frame.contentDocument.querySelectorAll("[data-del]").length;
    frame.remove();
    return { answered, rows };
  }, address);
  assert.deepEqual(await inside(PAGE + "?compare#compare"), { answered: true, rows: 0 });
  assert.deepEqual(await inside(PAGE + "#compare"), { answered: false, rows: 1 });
  assert.deepEqual(await inside(PAGE + "?compare"), { answered: false, rows: 1 });
  const top = await open(PAGE + "?compare#compare");
  assert.deepEqual(await cells(top, 2), ["А"]);
  assert.ok(await top.isVisible("#saveToProject"));
  await add(top, { segment: "Б", flow: 11 });
  assert.deepEqual(JSON.parse(await local(top)).map((x) => x.segment), ["А", "Б"]);
});

test("порівняння без відповіді: повідомлення й повтор, збережені числа доступні", async () => {
  const { page, id } = await twoSections();
  await rewrite(page, id, `for (const x of items) x.calcVersion = "0.5.9";`);
  await page.close();
  await context.addInitScript(() => {
    const real = window.setTimeout;
    window.setTimeout = (f, ms, ...rest) => real(f, ms === 20000 ? 300 : ms, ...rest);
    // Ізольована копія мовчить, доки основна сторінка не дозволить.
    if (location.hash === "#compare" && !/&?ok/.test(window.name)) addEventListener("message", (e) => e.stopImmediatePropagation());
  });
  const broken = await openCalculation(id);
  await broken.waitForFunction(() => /немає відповіді/.test(document.getElementById("projectCompare").textContent));
  assert.match(await broken.textContent("#projectCompare"), /Збережені числа доступні й не змінені/);
  assert.deepEqual(await cells(broken, 6), ["10", "8"]);
  assert.ok(await broken.locator("#projectCompare").getByRole("button", { name: "Повторити порівняння" }).isVisible());
  assert.equal(await broken.locator("iframe").count(), 0);
});

/* ----- Безпека ----- */

test("код у назвах і коментарях показується як текст", async () => {
  const page = await open();
  await add(page, { segment: PAYLOAD, flow: 10 });
  const id = await saveNew(page, { project: "П" + PAYLOAD, saveCalculationTitle: "Р" + PAYLOAD, saveObject: PAYLOAD, saveSystem: PAYLOAD, saveComment: PAYLOAD });
  assert.ok((await page.textContent("#projectSaved")).includes("П" + PAYLOAD));
  await rewrite(page, id, `items[0].calcVersion = "0.5.9"; items[0].results.H *= 2; items[0].checks[0].title = ${JSON.stringify(PAYLOAD)}; items[0].warnings.push({ cls: "warn", text: ${JSON.stringify(PAYLOAD)} }); items[0].notes = ${JSON.stringify(PAYLOAD)}; items[0].adopted.pipe = ${JSON.stringify(PAYLOAD)};`);
  await openCalculation(id, page);
  await page.waitForSelector(".compare-table");
  await fill(page, { flow: 11 });
  await barButton(page, "Зберегти як новий розрахунок").click();
  await page.waitForFunction(() => document.querySelector("#saveObjects option"));
  await page.evaluate(() => fillReport("full"));
  const r = await page.evaluate((payload) => ({ hacked: window.hacked, images: document.querySelectorAll('img[src="x"]').length, scripts: [...document.scripts].filter((x) => x.textContent.includes("hacked")).length, bar: document.querySelector("#projectBar h2").textContent === "Р" + payload, compare: document.getElementById("projectCompare").textContent.includes(payload) }), PAYLOAD);
  assert.deepEqual(r, { hacked: undefined, images: 0, scripts: 0, bar: true, compare: true });
});

test("дані проєкту не потрапляють у мережу, адресу й заголовок", async () => {
  const page = await open(), secret = "ТаємнаНазва";
  await add(page, { segment: secret, flow: 10 });
  await page.waitForTimeout(300);
  const loaded = requests.length, id = await saveNew(page, { project: secret, saveCalculationTitle: secret, saveObject: secret, saveSystem: secret, saveComment: secret });
  assert.equal(requests.length, loaded, "збереження не робить запитів");
  await openCalculation(id, page);
  await add(page, { segment: secret + "2", flow: 9 });
  await saveChanges(page, secret);
  await shown(page, "Збережено, редакція 2");
  assert.equal(page.url(), `${PAGE}#calculation=${id}`);
  assert.ok(!(await page.title()).includes(secret));
  assert.ok(requests.every((x) => !decodeURIComponent(x).includes(secret) && !x.includes(id)));
  assert.equal(await page.evaluate(() => document.cookie), "");
  assert.equal(await page.evaluate(() => fetch("/index.html").then(() => "виконано", () => "заблоковано")), "заблоковано");
});

test("задовга назва ділянки: нічого не обрізано, помилка називає ділянку", async () => {
  const { page: first, id } = await twoSections();
  await first.close();
  const page = await openCalculation(id), long = "Д".repeat(301);
  await add(page, { segment: long, flow: 6 });
  await saveChanges(page);
  await page.waitForSelector("#saveError:not([hidden])");
  assert.match(await page.textContent("#saveError"), /Ділянка 3\. .*301 символів, дозволено не більше 300/);
  assert.equal((await cells(page, 2))[2], long);
  assert.equal((await revisions(page, id)).length, 1);
});

test("екран 390 і 1366 пікселів: панель, вікно й порівняння вміщуються", async () => {
  const { page, id } = await twoSections();
  await rewrite(page, id, `for (const x of items) { x.calcVersion = "0.5.9"; x.results.H *= 2; }`);
  for (const [width, height] of [[1366, 36], [390, 44]]) {
    await page.setViewportSize({ width, height: 850 });
    await openCalculation(id, page);
    await page.waitForSelector(".compare-table");
    await barButton(page, "Зберегти як новий розрахунок").click();
    await page.waitForFunction(() => !document.getElementById("saveProject").disabled);
    const r = await page.evaluate(() => {
      const dialog = document.getElementById("saveDialog"), box = dialog.getBoundingClientRect();
      return { page: document.documentElement.scrollWidth, left: box.left, right: box.right, bottom: box.bottom, inside: dialog.scrollWidth - dialog.clientWidth, fields: [...new Set([...dialog.querySelectorAll("input,select")].filter((x) => x.offsetParent).map((x) => x.offsetHeight))] };
    });
    assert.ok(r.page <= width && r.left >= 0 && r.right <= width && r.bottom <= 850 && r.inside <= 0, JSON.stringify(r));
    assert.deepEqual(r.fields, [height]);
    await page.click("#saveCancel");
  }
});

// Найбільша дозволена відомість. Час залежить від комп'ютера, тому він лише друкується; межі перевіряються на розмірах.
test("відомість на 2000 ділянок: збереження, відкриття, редакція й файл", { timeout: 240000 }, async (t) => {
  const { page: first, id: small } = await twoSections();
  const made = await store(first, `async (s, id) => {
    const { project, revision } = await s.getCalculation(id), base = await s.getSnapshot(revision.id), count = VKProjects.LIMITS.items;
    const items = Array.from({ length: count }, (_, i) => ({ ...structuredClone(base.items[i % 2]), itemId: VKProjects.newId(), title: "Ділянка " + (i + 1), calcVersion: "0.5.9" }));
    const snapshot = { ...base, items, table: { ...base.table, rows: items.map((x, i) => [x.title, ...base.table.rows[i % 2].slice(1)]) }, summary: { ...base.summary, itemCount: count, warningCount: base.summary.warningCount * count / 2 } };
    let at = performance.now();
    const { calculation } = await s.createCalculation({ projectId: project.id, title: "Велика відомість", snapshot }), saved = performance.now() - at;
    return { id: calculation.id, projectId: project.id, saved, bytes: new Blob([JSON.stringify(snapshot)]).size };
  }`, small);
  const page = await context.newPage();
  page.setDefaultTimeout(60000);
  page.on("pageerror", (e) => errors.push(e.message));
  let at = Date.now();
  await page.goto(`${PAGE}#calculation=${made.id}`);
  await page.waitForFunction(() => document.querySelectorAll("#historyBody tr").length === 2000);
  const opened = Date.now() - at;
  await page.waitForFunction(() => document.getElementById("projectCompare").textContent.includes("Розбіжностей у числах і висновках не знайдено."));
  const compared = Date.now() - at;
  await page.locator("#historyBody button", { hasText: "Змінити" }).first().click();
  await fill(page, { flow: 12 });
  await page.click("#addRecord");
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
    const { calculations } = await s.getProject(copy.id), big = calculations.find((x) => x.title === "Велика відомість");
    return { size: file.blob.size, exported, imported, items: big.summary.itemCount, revisions: big.revisionCount, limit: VKProjects.LIMITS.fileBytes };
  }`, made.projectId);
  assert.deepEqual([file.items, file.revisions], [2000, 2]);
  assert.ok(file.size < file.limit, "дві редакції вміщуються в один файл");
  const mb = (x) => (x / 1048576).toFixed(1) + " МБ", s = (x) => (x / 1000).toFixed(2) + " с";
  t.diagnostic(`2000 ділянок: знімок ${mb(made.bytes)}; збереження ${s(made.saved)}; відкриття ${s(opened)}, з порівнянням ${s(compared)}; нова редакція ${s(revised)}; файл із двома редакціями ${mb(file.size)}, формування ${s(file.exported)}, відкриття ${s(file.imported)}`);
});
