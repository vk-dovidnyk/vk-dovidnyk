// Спільна панель «Контекст розрахунку» (assets/projects-context.js) на всіх шести калькуляторах: вибір проєкту й об'єкта,
// місце будівництва, назва у звіті, адреса сторінки, збережені розрахунки й чернетки, недоступне сховище, вузький екран.
// Номер у назві тесту — сценарій із завдання (docs/projects/CONTEXT_SPEC.md, розділ 7).
// Потрібен Playwright. Запуск: node --test tests/projects-context.test.mjs
// Інший браузер: BROWSER=firefox або BROWSER=webkit перед командою.
import test, { after, afterEach, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { extname } from "node:path";

const engine = createRequire(import.meta.url)("playwright")[process.env.BROWSER || "chromium"];
const root = new URL("../", import.meta.url), read = (path) => readFileSync(new URL(path, root), "utf8");
const ORIGIN = "https://projects.test", PROJECTS = ORIGIN + "/projects.html";
const SAVING = ["water-pressure", "sewer-hydraulics", "water-consumption-dbn-64", "roof-runoff"], OTHER = ["pe-pipe-bending", "surface-drainage"], ALL = [...SAVING, ...OTHER], NAMED = ["water-consumption-dbn-64", "roof-runoff", "pe-pipe-bending"];
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".csv": "text/csv" };
const PAYLOAD = `"'><img src=x onerror="window.hacked=1">`;
const UZHHOROD = { code: "UA21100230010016545", name: "Ужгород", category: "місто", region: "Закарпатська область", raion: "Ужгородський район", hromada: "Ужгородська громада", lat: 48.6191, lon: 22.2716, point: null, dataset: "GEO-KATOTTG", verified: "2026-12-28", decisions: [] };
const BROVARY = { ...UZHHOROD, code: "UA32060050010081797", name: "Бровари", region: "Київська область", raion: "Броварський район", hromada: "Броварська громада", lat: 50.5096, lon: 30.8032 };
let browser, context, requests, errors;

before(async () => { browser = await engine.launch({ env: { ...process.env, LC_ALL: "C.UTF-8" } }); });
after(async () => { await browser?.close(); });
beforeEach(async () => { requests = []; errors = []; context = await fresh(); });
afterEach(async () => {
  await context.close();
  assert.deepEqual(errors, [], "помилки на сторінках");
  assert.deepEqual(requests.filter((x) => !x.url.startsWith(ORIGIN + "/") && !/^(data|blob):/.test(x.url)), [], "запити на інші адреси");
  // Вибір стоїть після #, тому ні назв, ні ID, ні місця в запитах немає.
  assert.deepEqual(requests.filter((x) => x.method !== "GET" || /project=|object=|place=|UA\d{17}|%D0/.test(x.url.split("#")[0])), [], "дані користувача в запитах");
});
async function fresh(options = {}) {
  const made = await browser.newContext({ viewport: { width: 1366, height: 900 }, locale: "uk-UA", timezoneId: "Europe/Kyiv", acceptDownloads: true, ...options });
  made.on("request", (x) => requests.push({ url: x.url(), method: x.method() }));
  await made.addInitScript(() => { window.print = () => { window.printed = document.title; }; });
  await made.route("**/*", (route) => {
    const { origin, pathname } = new URL(route.request().url());
    if (origin !== ORIGIN) return route.abort();
    try { return route.fulfill({ contentType: TYPES[extname(pathname)] ?? "text/plain", body: readFileSync(new URL("." + pathname, root)) }); } catch { return route.fulfill({ status: 404, body: "" }); }
  });
  return made;
}

/* ---------- Дії ---------- */

const address = (name, hash = "") => `${ORIGIN}/calculators/${name}.html${hash}`;
async function open(url, target = context) {
  const page = await target.newPage();
  page.setDefaultTimeout(15000);
  page.asked = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (x) => { if (x.type() !== "beforeunload") page.asked.push(x.message()); return x.accept(); });
  await page.goto(url);
  return page;
}
const ready = (page) => page.waitForFunction(() => { const x = document.getElementById("contextProject"); return x && !x.disabled && !x.hasAttribute("aria-busy"); });
async function calculator(name, hash = "", target = context) { const page = await open(address(name, hash), target); await ready(page); return page; }
// Проєкти для перевірок. sites: { "": місце проєкту, "Об'єкт": окреме місце }, objects: об'єкти збережених розрахунків.
async function seed(list, target = context) {
  const page = await open(PROJECTS, target), sample = JSON.parse(read("tests/data/projects/zrazok-kanalizatsiia-v1.vk-project.json")).payload.revisions.at(-1).snapshot;
  const ids = await page.evaluate(async ([list, snapshot]) => {
    const store = await VKProjects.open(), ids = {};
    for (const { name, sites = {}, objects = [] } of list) {
      const { project: { id } } = await store.createProject({ name });
      for (const object of objects) await store.createCalculation({ projectId: id, title: "К1", object, system: "", comment: "", snapshot, draftId: null });
      for (const [object, site] of Object.entries(sites)) await store.setSite(id, (await store.getProject(id)).project.metaVersion, { object: object || null, site });
      ids[name] = id;
    }
    store.close();
    return ids;
  }, [list, sample]);
  await page.close();
  return ids;
}
const picks = async (page, box) => page.locator(`${box} option`).allTextContents();
const shown = (page) => page.evaluate(() => { const of = (id) => { const x = document.getElementById(id); return x.closest(".field").hidden ? null : x.selectedOptions[0].textContent; }; return [of("contextProject"), of("contextObject")]; });
const about = async (page) => (await page.locator("#contextInfo").textContent()).replace(/\s+/g, " ");
async function pick(page, project, object) {
  if (project !== undefined) { await page.selectOption("#contextProject", { label: project ?? "Швидкий розрахунок — без проєкту" }); await ready(page); }
  if (object !== undefined) await page.selectOption("#contextObject", { label: object ?? "Без об’єкта" });
}
async function typeObject(page, name) {
  await page.selectOption("#contextObject", { label: "Новий об’єкт…" });
  await page.fill("#contextNewObject", name);
  await page.press("#contextNewObject", "Enter");
}
const reportName = (page) => page.inputValue("#objectName");
// Розрахунок, який уже можна зберегти.
const EXAMPLE = {
  "water-pressure": async (page) => { await page.click("#example"); await page.click("#addRecord"); },
  "sewer-hydraulics": async (page) => { await page.click("#example"); await page.click("#addSegment"); },
  "water-consumption-dbn-64": async (page) => { await page.click("#example"); await page.waitForSelector("#entries li, .entries li"); },
  "roof-runoff": async (page) => { await page.waitForFunction(() => { if (!document.getElementById("roofArea").value) document.getElementById("example").click(); return document.getElementById("roofArea").value !== ""; }); },
  "pe-pipe-bending": async (page) => { await page.click("#example"); },
  "surface-drainage": async (page) => { await page.click("#demoBtn"); }
};
const openDialog = async (page) => { await page.click("#saveToProject"); await page.waitForFunction(() => !document.getElementById("saveProject").disabled); };
const inDialog = (page) => page.evaluate(() => [document.getElementById("saveProject").selectedOptions[0].textContent, document.getElementById("saveObject").value]);
const bindings = (page, id) => page.evaluate(async (id) => { const store = await VKProjects.open(), { calculations } = await store.getProject(id); store.close(); return calculations.map((x) => x.object); }, id);
async function save(page) { await openDialog(page); await page.click("#saveSubmit"); await page.waitForSelector("#projectSaved:not([hidden])"); }
// Уміст полів форми без самої панелі й без назви для звіту.
const form = (page) => page.evaluate(() => JSON.stringify([...document.querySelectorAll("main input, main select")].filter((x) => !x.closest("#projectContext") && x.id !== "objectName" && x.type !== "file").map((x) => [x.id, x.type === "checkbox" ? x.checked : x.value])));
const results = (page) => page.evaluate(() => (document.getElementById("metrics") ?? document.querySelector(".result-panel, .stats")).textContent);

/* ---------- Спільне ---------- */

test("панель одна на всіх сторінках: спільний файл підключено з номером вмісту, свого коду вибору сторінки не мають", () => {
  const code = read("assets/projects-context.js"), hash = createHash("sha256").update(code).digest("hex").slice(0, 8);
  assert.doesNotMatch(code, /fetch\(|XMLHttpRequest|WebSocket|sendBeacon|localStorage|indexedDB|innerHTML|insertAdjacentHTML|eval\(/);
  for (const name of ALL) {
    const html = read(`calculators/${name}.html`);
    assert.ok(html.includes(`assets/projects-context.js?v=${hash}"`), `${name}: вкажіть ?v=${hash}, щоб браузери не брали старий файл`);
    assert.equal(html.split("VKProjectContext.connect(").length, 2, name);
    assert.ok(html.indexOf('id="projectContext"') < html.indexOf(name === "surface-drainage" ? 'class="panel load"' : 'class="panel input-panel"'), `${name}: панель стоїть перед вихідними даними`);
    assert.doesNotMatch(html, /contextProject|contextObject|listProjects|getProject\(/, name);
  }
});

for (const name of ALL) {
  test(`${name}: швидкий режим як раніше, проєкт сам не вибирається; вибір видно й він переживає оновлення (1, 2, 4, 19)`, async () => {
    const empty = await calculator(name);
    assert.deepEqual(await shown(empty), ["Швидкий розрахунок — без проєкту", null]);
    assert.match(await about(empty), /Проєктів ще немає\. Створити проєкт/);
    await empty.close();
    const ids = await seed([{ name: "Проєкт 1", objects: ["Будівля 1", "Будівля 2"], sites: { "": UZHHOROD } }, { name: "Проєкт 2" }]);
    const page = await calculator(name);
    assert.deepEqual(await shown(page), ["Швидкий розрахунок — без проєкту", null]);
    assert.equal(new URL(page.url()).hash, "");
    assert.equal(await about(page), "");
    if (NAMED.includes(name)) assert.equal(await reportName(page), "");
    await pick(page, "Проєкт 1", "Будівля 1");
    assert.match(await about(page), /^Проєкт 1 → Будівля 1\. Місце будівництва: Ужгород.*\(місце проєкту\)/);
    if (NAMED.includes(name)) assert.equal(await reportName(page), "Будівля 1");
    assert.equal((await about(page)).includes("ще не зберігає"), OTHER.includes(name));
    assert.equal(await page.locator("#projectContext a").getAttribute("href"), `../projects.html#project=${ids["Проєкт 1"]}`);
    // Посилання «До результату» не губить вибору.
    await page.evaluate(() => { location.hash = "#main"; });
    await page.waitForFunction(() => location.hash.includes("project="));
    await page.reload(); await ready(page);
    assert.deepEqual(await shown(page), ["Проєкт 1", "Будівля 1"]);
    if (NAMED.includes(name)) assert.equal(await reportName(page), "Будівля 1");
    await pick(page, null);
    assert.deepEqual(await shown(page), ["Швидкий розрахунок — без проєкту", null]);
    if (NAMED.includes(name)) assert.equal(await reportName(page), "");
    await page.reload(); await ready(page);
    assert.deepEqual(await shown(page), ["Швидкий розрахунок — без проєкту", null]);
  });

  test(`${name}: перемикання не чіпає введених даних і результату (10); сховище недоступне, а розрахунок працює (18)`, async () => {
    await seed([{ name: "Проєкт 1", objects: ["Будівля 1"], sites: { "": UZHHOROD, "Будівля 1": BROVARY } }, { name: "Проєкт 2" }]);
    const page = await calculator(name);
    await EXAMPLE[name](page);
    const before = [await form(page), await results(page)];
    for (const [project, object] of [["Проєкт 1", undefined], [undefined, "Будівля 1"], ["Проєкт 2", undefined], [null, undefined]]) {
      await pick(page, project, object);
      await page.waitForTimeout(150);
      assert.deepEqual([await form(page), await results(page)], before, `${project} ${object}`);
    }
    const closed = await fresh();
    await closed.addInitScript(() => { Object.defineProperty(window, "indexedDB", { value: { open() { throw new DOMException("ні", "SecurityError"); } } }); });
    const blocked = await open(address(name, "#project=0f0e0d0c-0000-4000-8000-000000000001&object=Дах"), closed);
    await blocked.waitForFunction(() => /Проєкти зараз недоступні/.test(document.getElementById("contextInfo").textContent));
    assert.equal(await blocked.isDisabled("#contextProject"), true);
    await EXAMPLE[name](blocked);
    assert.equal(await results(blocked), before[1]);
    await closed.close();
  });

  test(`${name}: 390 і 1366 пікселів, поля на телефоні одне під одним, довгі назви й код у назвах`, async () => {
    const long = "Реконструкція мережі водопостачання та водовідведення житлового кварталу ".repeat(3).trim();
    await seed([{ name: long, objects: ["Насосна станція " + "Щ".repeat(120)] }, { name: PAYLOAD, objects: [PAYLOAD] }]);
    const page = await calculator(name);
    for (const width of [1366, 390]) {
      await page.setViewportSize({ width, height: 900 });
      for (const project of [long, PAYLOAD]) {
        await page.selectOption("#contextProject", { label: project }); await ready(page);
        await page.selectOption("#contextObject", { index: 1 });
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `${width}`);
      }
      const [a, b] = await Promise.all(["#contextProject", "#contextObject"].map((x) => page.locator(x).boundingBox()));
      assert.equal(a.y === b.y, width === 1366);
    }
    assert.equal(await page.evaluate(() => window.hacked), undefined);
  });
}

test("об'єкти: без повторів, лише з розрахунків і окремих місць; новий можна ввести, та сама назва не роздвоюється (3, 6)", async () => {
  await seed([{ name: "Склад", objects: ["Будівля 2", "Будівля 10", "Будівля 2", ""], sites: { "Будівля 2": BROVARY, "Насосна станція": UZHHOROD } }, { name: "Порожній" }]);
  const page = await calculator("water-pressure");
  await pick(page, "Склад");
  assert.deepEqual(await picks(page, "#contextObject"), ["Без об’єкта", "Будівля 2", "Будівля 10", "Насосна станція", "Новий об’єкт…"]);
  await typeObject(page, "  насосна   СТАНЦІЯ ");
  assert.deepEqual(await shown(page), ["Склад", "Насосна станція"]);
  await pick(page, "Порожній");
  assert.deepEqual(await picks(page, "#contextObject"), ["Без об’єкта", "Новий об’єкт…"]);
  assert.deepEqual(await shown(page), ["Порожній", "Без об’єкта"]);
  await typeObject(page, "Резервуар");
  assert.deepEqual(await shown(page), ["Порожній", "Резервуар"]);
  assert.match(await about(page), /Новий об’єкт з’явиться в проєкті після збереження/);
  await page.reload(); await ready(page);
  assert.deepEqual(await shown(page), ["Порожній", "Резервуар"]);
  await typeObject(page, "   ");
  assert.deepEqual(await shown(page), ["Порожній", "Без об’єкта"]);
});

for (const name of SAVING) test(`${name}: вікно збереження вже має вибрані проєкт і об'єкт, новий об'єкт після збереження є в списку (5, 16)`, async () => {
  const ids = await seed([{ name: "Проєкт 1" }, { name: "Проєкт 2", objects: ["Корпус"] }]);
  const page = await calculator(name);
  await EXAMPLE[name](page);
  await pick(page, "Проєкт 1");
  await openDialog(page);
  assert.deepEqual(await inDialog(page), ["Проєкт 1", ""]);
  await page.click("#saveCancel");
  await typeObject(page, "Будівля 1");
  await openDialog(page);
  assert.deepEqual(await inDialog(page), ["Проєкт 1", "Будівля 1"]);
  await page.click("#saveSubmit");
  await page.waitForSelector("#projectSaved:not([hidden])");
  assert.deepEqual(await bindings(page, ids["Проєкт 1"]), ["Будівля 1"]);
  await page.waitForFunction(() => !/Новий об’єкт з’явиться/.test(document.getElementById("contextInfo").textContent));
  assert.deepEqual(await shown(page), ["Проєкт 1", "Будівля 1"]);

  // Збережений розрахунок: прив'язку видно, але перемикач її не змінює (15).
  await page.locator("#projectSaved").getByRole("button", { name: "Відкрити розрахунок у проєкті" }).click();
  await page.waitForSelector("#projectBar h2"); await page.waitForSelector("#projectContext:not([hidden])");
  assert.deepEqual(await shown(page), ["Проєкт 1", "Будівля 1"]);
  assert.deepEqual([await page.isDisabled("#contextProject"), await page.isDisabled("#contextObject")], [true, true]);
  assert.deepEqual(await picks(page, "#contextProject"), ["Швидкий розрахунок — без проєкту", "Проєкт 1"]);
  assert.match(await about(page), /узято зі збереженого запису.*«Зберегти як новий розрахунок»/);
  // Інший проєкт — лише новим розрахунком; старий лишається на місці.
  await page.locator("#projectBar").getByRole("button", { name: "Зберегти як новий розрахунок" }).click();
  await page.waitForFunction(() => !document.getElementById("saveProject").disabled);
  assert.deepEqual(await inDialog(page), ["Проєкт 1", "Будівля 1"]);
  await page.selectOption("#saveProject", { label: "Проєкт 2" });
  await page.fill("#saveObject", "Корпус");
  await page.click("#saveSubmit");
  await page.waitForFunction(() => document.getElementById("contextProject").selectedOptions[0].textContent === "Проєкт 2");
  assert.deepEqual(await shown(page), ["Проєкт 2", "Корпус"]);
  assert.deepEqual([await bindings(page, ids["Проєкт 1"]), await bindings(page, ids["Проєкт 2"])], [["Будівля 1"], ["Корпус", "Корпус"]]);
});

test("чернетка: проєкт і об'єкт із запису, перемикач закрито (15)", async () => {
  const ids = await seed([{ name: "Проєкт 1", objects: ["Будівля 1"] }]);
  const page = await open(PROJECTS), draft = await page.evaluate(async (id) => {
    const store = await VKProjects.open(), { calculations: [x] } = await store.getProject(id), revision = (await store.listRevisions(x.id)).at(-1), { items } = await store.getSnapshot(revision.id), draftId = VKProjects.newId();
    await store.saveDraft({ draftId, calculationId: null, projectId: id, calculationTitle: "Чернетка", object: "Насосна", system: "", baseRevisionId: null, calculatorId: "sewer-hydraulics", adapterDataVersion: revision.adapterDataVersion, items, editing: { itemId: null, inputs: items[0].inputs, changed: true } });
    store.close(); return draftId;
  }, ids["Проєкт 1"]);
  const sewer = await open(address("sewer-hydraulics", `#draft=${draft}`));
  await sewer.waitForSelector("#projectContext:not([hidden])");
  assert.deepEqual(await shown(sewer), ["Проєкт 1", "Насосна"]);
  assert.equal(await sewer.isDisabled("#contextProject"), true);
  assert.match(new URL(sewer.url()).hash, /^#draft=[0-9a-f-]{36}$/);
});

/* ---------- Місце будівництва ---------- */

test("покрівля: власне місце об'єкта важливіше за місце проєкту, без місця нічого не вигадується (7, 8, 9)", async () => {
  await seed([{ name: "Проєкт 1", objects: ["Будівля 1", "Будівля 2"], sites: { "": UZHHOROD, "Будівля 1": BROVARY } }, { name: "Без місця", objects: ["Дах"] }]);
  const page = await calculator("roof-runoff"), note = () => page.textContent("#placeNote"), said = (text) => page.waitForFunction((x) => document.getElementById("placeNote").textContent.includes(x), text);
  await pick(page, "Без місця", "Дах");
  assert.match(await about(page), /Місце будівництва не задано\. Параметри, що залежать від місця, не підставлено/);
  await page.waitForTimeout(200);
  assert.deepEqual([await page.inputValue("#city"), await page.isHidden("#placeNote")], ["", true]);
  await pick(page, "Проєкт 1", "Будівля 1");
  assert.match(await about(page), /Місце будівництва: Бровари.*\(власне місце об’єкта\)/);
  await said("Місця будівництва «Бровари");
  await pick(page, undefined, "Будівля 2");
  assert.match(await about(page), /Місце будівництва: Ужгород.*\(місце проєкту\)/);
  // Дощу ще не введено, а запис таблиці однозначний: параметри підставлено з походженням.
  await said("Місце будівництва: Ужгород");
  assert.equal(await page.inputValue("#city"), "Ужгород");
  // Далі інше місце лише пропонується.
  await pick(page, undefined, "Будівля 1");
  await said("Місце змінилося. Параметри дощу в розрахунку взято для «Ужгород");
  assert.match(await note(), /тепер для об’єкта «Бровари/);
  assert.equal(await page.inputValue("#city"), "Ужгород");
  await pick(page, "Без місця");
  await said("Для вибраного проєкту місце будівництва не задано. Параметри дощу в розрахунку взято для «Ужгород");
  assert.equal(await page.inputValue("#city"), "Ужгород");
});

test("водоспоживання: район за місцем об'єкта чи проєкту; введене вручну й розраховане не замінюється (7, 8, 9, 10)", async () => {
  await seed([{ name: "Проєкт 1", objects: ["Будівля 1", "Будівля 2"], sites: { "": UZHHOROD, "Будівля 1": BROVARY } }, { name: "Без місця" }]);
  const page = await calculator("water-consumption-dbn-64"), now = (text) => page.waitForFunction((x) => document.getElementById("siteNow").textContent.includes(x), text), said = (text) => page.waitForFunction((x) => document.getElementById("placeNote").textContent.includes(x), text);
  await pick(page, "Без місця");
  assert.match(await about(page), /Місце будівництва не задано/);
  assert.deepEqual([await page.textContent("#siteNow"), await page.inputValue("#climate")], ["не вибрано", "2"]);
  // Порожній розрахунок: район підставляється й іде за вибором.
  await pick(page, "Проєкт 1"); await now("Ужгород, район III");
  await pick(page, undefined, "Будівля 1"); await now("Бровари, район I");
  const row = await page.inputValue("#climate");
  await page.click("#example"); await page.waitForSelector(".entries li");
  const before = await results(page);
  await pick(page, undefined, "Будівля 2");
  await said("Місце змінилося. Норми в розрахунку взято для «Бровари");
  assert.deepEqual([await page.inputValue("#climate"), await results(page)], [row, before]);
  await pick(page, "Без місця");
  await said("Для вибраного проєкту місце будівництва не задано. Норми в розрахунку взято для «Бровари");
  await pick(page, "Проєкт 1");
  await page.getByRole("button", { name: "Взяти нове місце" }).click(); await now("Ужгород, район III");
  // Район, змінений вручну, зміна об'єкта не чіпає навіть у порожньому розрахунку.
  await page.click("#clear"); await page.selectOption("#climate", "4");
  await pick(page, undefined, "Будівля 1"); await said("Місце змінилося");
  assert.equal(await page.inputValue("#climate"), "4");
});

test("з картки проєкту: проєкт, об'єкт і місце вибрано самі (13, 17); з карти місце й рішення інженера не губляться (14)", async () => {
  const point = { lat: 48.62, lon: 22.3 };
  const ids = await seed([{ name: "Проєкт 1", objects: ["Будівля 1"], sites: { "": UZHHOROD, "Будівля 1": { ...BROVARY, point: { lat: 50.51, lon: 30.8 }, decisions: [{ id: "arch-climate", value: "I", text: "кліматичний район I" }] } } }, { name: "Без місця" }]);
  const projects = await open(`${PROJECTS}#project=${ids["Проєкт 1"]}`);
  await projects.waitForSelector(".site");
  for (const [name, title] of [["roof-runoff", "Дощовий стік"], ["water-consumption-dbn-64", "Водоспоживання"]]) {
    const link = await projects.locator(`main a[href*="calculators/${name}.html"][href*="object="]`).getAttribute("href"), own = await projects.locator(`main a[href*="calculators/${name}.html"][href*="place="]:not([href*="object="])`).getAttribute("href");
    const page = await calculator(name, link.slice(link.indexOf("#")));
    assert.deepEqual(await shown(page), ["Проєкт 1", "Будівля 1"], title);
    assert.match(await about(page), /Бровари.*точка 50,51.*\(власне місце об’єкта\)/);
    assert.equal(await reportName(page), "Будівля 1");
    await page.goto("about:blank"); await page.goto(address(name, own.slice(own.indexOf("#")))); await ready(page);
    assert.deepEqual(await shown(page), ["Проєкт 1", "Без об’єкта"]);
    // Місце з посилання належало проєкту, тому до іншого проєкту воно не переходить.
    await pick(page, "Без місця");
    assert.match(await about(page), /Місце будівництва не задано/);
    assert.doesNotMatch(page.url(), /place=/);
    await page.close();
  }
  const hash = `#place=${UZHHOROD.code}&point=${point.lat},${point.lon}&set=arch-climate:III;rain-a1:x`;
  for (const name of ["roof-runoff", "water-consumption-dbn-64"]) {
    const page = await calculator(name, hash);
    assert.deepEqual(await shown(page), ["Швидкий розрахунок — без проєкту", null]);
    const taken = () => page.waitForFunction(() => /Ужгород/.test((document.getElementById("siteNow") ?? document.getElementById("placeNote")).textContent));
    await taken();
    await pick(page, "Без місця");
    assert.match(await about(page), /діє місце, вибране на карті/);
    assert.equal(decodeURIComponent(new URL(page.url()).hash), `${hash}&project=${ids["Без місця"]}`);
    await page.reload(); await ready(page); await taken();
    // У проєкті є своє місце: діє воно, а місце з карти повертається разом зі швидким режимом.
    await pick(page, "Проєкт 1"); await pick(page, null);
    assert.equal(decodeURIComponent(new URL(page.url()).hash), hash);
    await taken();
    await page.close();
  }
});

test("проєкт з адреси видалено: калькулятор працює, повідомлення зрозуміле; новий проєкт з іншої вкладки з'являється сам", async () => {
  const page = await calculator("pe-pipe-bending", "#project=0f0e0d0c-0000-4000-8000-000000000001&object=Дах");
  assert.match(await about(page), /Проєкту з цієї адреси в цьому браузері немає/);
  assert.equal(await reportName(page), "");
  await seed([{ name: "Щойно створений" }]);
  await page.evaluate(() => dispatchEvent(new Event("focus")));
  await page.waitForFunction(() => document.getElementById("contextProject").options.length === 2);
  await pick(page, "Щойно створений");
  assert.deepEqual(await shown(page), ["Щойно створений", "Без об’єкта"]);
});

/* ---------- Назва у звіті ---------- */

for (const name of NAMED) test(`${name}: назва для звіту йде за об'єктом, доки її не змінено вручну (4, 11, 12)`, async () => {
  await seed([{ name: "Проєкт 1", objects: ["Будівля 1", "Будівля 2"] }]);
  const page = await calculator(name), type = (text) => page.evaluate((text) => { const x = document.getElementById("objectName"); x.value = text; x.dispatchEvent(new Event("input", { bubbles: true })); }, text);
  await pick(page, "Проєкт 1", "Будівля 1"); assert.equal(await reportName(page), "Будівля 1");
  await pick(page, undefined, "Будівля 2"); assert.equal(await reportName(page), "Будівля 2");
  await type("Адміністративний корпус");
  await EXAMPLE[name](page).catch(() => {});
  await type("Адміністративний корпус");
  assert.match(await page.textContent("#contextReport"), /У звіті інша назва об’єкта: «Адміністративний корпус»/);
  await pick(page, undefined, "Будівля 1"); assert.equal(await reportName(page), "Адміністративний корпус");
  assert.deepEqual(await shown(page), ["Проєкт 1", "Будівля 1"]);
  await page.reload(); await ready(page);
  assert.equal(await reportName(page), "Адміністративний корпус");
  // Навмисно порожня назва теж є ручною.
  await type(""); await page.reload(); await ready(page);
  assert.equal(await reportName(page), "");
  await page.locator("#contextReport").getByRole("button", { name: "Узяти «Будівля 1»" }).click();
  assert.equal(await reportName(page), "Будівля 1");
  await pick(page, undefined, "Будівля 2"); assert.equal(await reportName(page), "Будівля 2");
  // Текст, введений до вибору проєкту, теж лишається.
  await pick(page, null); assert.equal(await reportName(page), "");
  await type("Склад"); await pick(page, "Проєкт 1", "Будівля 1");
  assert.equal(await reportName(page), "Склад");
});

test("проєкт і об'єкт у кожному друкованому звіті, без проєкту звіт такий, як був (20)", async () => {
  await seed([{ name: "Проєкт <1>", objects: ["Будівля 1"] }]);
  const PRINT = {
    "water-pressure": (page) => page.evaluate(() => { fillReport("full"); return document.getElementById("printReportRoot").innerText || document.getElementById("printReportRoot").textContent; }),
    "sewer-hydraulics": (page) => page.evaluate(() => { dispatchEvent(new Event("beforeprint")); const x = document.getElementById("printContext"); return x.hidden ? "" : x.textContent; }),
    "water-consumption-dbn-64": async (page) => { await page.click("#printReport"); await page.waitForFunction(() => window.printed); return page.textContent("#printReportRoot"); },
    "roof-runoff": async (page) => { await page.click("#printFull"); await page.waitForFunction(() => window.printed); return page.textContent("#printReportRoot"); },
    "pe-pipe-bending": async (page) => { await page.click("#printReportButton"); return page.evaluate(() => [...document.querySelectorAll("#printReport .report-meta-item")].map((x) => `${x.children[0].textContent}: ${x.children[1].textContent}`).join(" ")); }
  };
  for (const [name, text] of Object.entries(PRINT)) {
    const page = await calculator(name);
    await EXAMPLE[name](page);
    const quick = await text(page);
    assert.doesNotMatch(quick, /Проєкт:/, name);
    await page.evaluate(() => { dispatchEvent(new Event("afterprint")); window.printed = null; });
    await pick(page, "Проєкт <1>", "Будівля 1");
    const full = (await text(page)).replace(/\s+/g, " ");
    assert.match(full, /Проєкт: Проєкт <1>/, name);
    assert.match(full, /Об[’'ʼ]єкт: Будівля 1/, name);
    await page.close();
  }
  // Рельєф: назви лише в імені файла, стовпці CSV ті самі.
  const page = await calculator("surface-drainage"), file = async () => { const [x] = await Promise.all([page.waitForEvent("download"), page.click("#csvBtn")]); return [x.suggestedFilename(), readFileSync(await x.path(), "utf8")]; };
  await page.click("#demoBtn");
  const [name, csv] = await file();
  assert.equal(name, "surface-drainage-results.csv");
  await pick(page, "Проєкт <1>", "Будівля 1");
  const [named, same] = await file();
  assert.equal(named, "surface-drainage-results, Проєкт 1, Будівля 1.csv");
  assert.equal(same, csv);
});
