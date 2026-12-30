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
const CHERNIHIV = { ...UZHHOROD, code: "UA74100390010054825", name: "Чернігів", region: "Чернігівська область", raion: "Чернігівський район", hromada: "Чернігівська громада", lat: 51.493, lon: 31.2987 };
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
// Поля вибору сховано в рядку «Проєкт», користувач спершу його розгортає.
const unfold = (page) => page.evaluate(() => { document.getElementById("contextBox").open = true; });
async function pick(page, project, object) {
  await unfold(page);
  if (project !== undefined) { await page.selectOption("#contextProject", { label: project ?? "Швидкий розрахунок — без проєкту" }); await ready(page); }
  if (object !== undefined) await unfold(page);
  if (object !== undefined) await page.selectOption("#contextObject", { label: object ?? "Без об’єкта" });
  await page.evaluate(() => { document.getElementById("contextBox").open = false; });
}
async function typeObject(page, name) {
  await unfold(page);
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
  assert.doesNotMatch(code, /fetch\(|XMLHttpRequest|WebSocket|sendBeacon|indexedDB|innerHTML|insertAdjacentHTML|eval\(/);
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

  test(`${name}: 390 і 1366 пікселів, поля одне під одним, довгі назви й код у назвах`, async () => {
    const long = "Реконструкція мережі водопостачання та водовідведення житлового кварталу ".repeat(3).trim();
    await seed([{ name: long, objects: ["Насосна станція " + "Щ".repeat(120)] }, { name: PAYLOAD, objects: [PAYLOAD] }]);
    const page = await calculator(name);
    for (const width of [1366, 390]) {
      await page.setViewportSize({ width, height: 900 });
      for (const project of [long, PAYLOAD]) {
        await unfold(page);
        await page.selectOption("#contextProject", { label: project }); await ready(page);
        await page.selectOption("#contextObject", { index: 1 });
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `${width}`);
      }
      await unfold(page);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `${width}, поля розгорнуто`);
      const [a, b, box] = await Promise.all(["#contextProject", "#contextObject", ".context-drop"].map((x) => page.locator(x).boundingBox()));
      assert.ok(a.y + a.height < b.y && box.x >= 0 && box.x + box.width <= width);
    }
    assert.equal(await page.evaluate(() => window.hacked), undefined);
  });
}

test("панель згорнута в один рядок: розгортається натисканням, після вибору згортається, важливе видно й у згорнутій", async () => {
  const ids = await seed([{ name: "Проєкт 1", objects: ["Будівля 1"], sites: { "": UZHHOROD } }, { name: "Порожній" }]);
  for (const name of ALL) {
    const page = await calculator(name), open = () => page.evaluate(() => document.getElementById("contextBox").open), now = () => page.textContent("#contextNow"), head = page.locator("#contextBox > summary");
    assert.deepEqual([await open(), await now(), await page.isVisible("#contextProject")], [false, "не вибрано, швидкий розрахунок", false], name);
    assert.ok((await page.locator("#projectContext").boundingBox()).height <= 44, name);
    await head.click();
    await page.selectOption("#contextProject", { label: "Проєкт 1" }); await ready(page);
    assert.equal(await open(), true, "далі вибирають об'єкт");
    await page.selectOption("#contextObject", { label: "Будівля 1" });
    assert.equal(await open(), false);
    assert.match(await now(), /^Проєкт 1 → Будівля 1; Ужгород/);
    // Проєкт без об'єктів: вибрано й згорнуто.
    await head.click(); await page.selectOption("#contextProject", { label: "Порожній" });
    await page.waitForFunction(() => !document.getElementById("contextBox").open);
    assert.equal(await now(), "Порожній");
    // Натискання поза панеллю й Escape згортають її без змін.
    await head.click(); await page.keyboard.press("Escape"); assert.equal(await open(), false);
    await head.click(); await page.locator("h1").click(); assert.equal(await open(), false);
    assert.equal(await now(), "Порожній");
    await page.close();
  }
  const page = await calculator("water-pressure", `#project=${ids["Порожній"]}`);
  await elsewhere(page, TRASH, ids["Порожній"], true);
  await page.waitForFunction(() => /в кошик/.test(document.getElementById("contextAlert").textContent));
  assert.deepEqual([await page.isVisible("#contextAlert"), await page.isVisible("#contextInfo")], [true, false]);
});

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
    assert.equal(decodeURIComponent(new URL(page.url()).hash), `${hash}&own=1&project=${ids["Без місця"]}`);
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

const typeName = (page, text) => page.evaluate((text) => { const x = document.getElementById("objectName"); x.value = text; x.dispatchEvent(new Event("input", { bubbles: true })); }, text);
const again = async (page) => { await page.reload(); await ready(page); };

for (const name of NAMED) test(`${name}: назва для звіту йде за об'єктом; ручна назва належить лише своєму проєкту й об'єкту (4, 11, 12)`, async () => {
  await seed([{ name: "Проєкт 1", objects: ["Будівля 1", "Будівля 2"] }, { name: "Проєкт 2", objects: ["Будівля 1"] }]);
  const page = await calculator(name), is = async (text, why) => assert.equal(await reportName(page), text, why);
  await pick(page, "Проєкт 1", "Будівля 1"); await is("Будівля 1");
  await pick(page, undefined, "Будівля 2"); await is("Будівля 2");
  // Два об'єкти й два проєкти з різними ручними назвами, об'єкти в проєктах названо однаково.
  await typeName(page, "Корпус Б");
  assert.match(await page.textContent("#contextReport"), /У звіті інша назва об’єкта: «Корпус Б», її введено вручну/);
  await pick(page, undefined, "Будівля 1"); await is("Будівля 1", "чужа ручна назва не переходить до іншого об'єкта");
  await typeName(page, "Корпус А");
  await pick(page, "Проєкт 2", "Будівля 1"); await is("Будівля 1", "чужа ручна назва не переходить до іншого проєкту");
  await unfold(page); assert.equal(await page.isHidden("#contextReport"), true);
  await typeName(page, "Склад");
  await again(page); await is("Склад");
  await pick(page, "Проєкт 1", "Будівля 2"); await is("Корпус Б");
  await again(page); await is("Корпус Б");
  await pick(page, undefined, "Будівля 1"); await is("Корпус А");
  await pick(page, "Проєкт 2", "Будівля 1"); await is("Склад");
  assert.deepEqual(await shown(page), ["Проєкт 2", "Будівля 1"]);
  // Навмисно порожня назва теж ручна й теж своя.
  await typeName(page, ""); await again(page); await is("");
  await pick(page, "Проєкт 1", "Будівля 1"); await is("Корпус А");
  await pick(page, "Проєкт 2", "Будівля 1"); await is("");
  assert.match(await page.textContent("#contextReport"), /Назву об’єкта зі звіту прибрано вручну/);
  await unfold(page);
  await page.locator("#contextReport").getByRole("button", { name: "Узяти «Будівля 1»" }).click(); await is("Будівля 1");
  await again(page); await is("Будівля 1", "після кнопки назва знову автоматична");
  // Швидкий режим чужої назви не показує.
  await pick(page, "Проєкт 1", "Будівля 1"); await is("Корпус А"); await pick(page, null); await is("");
});

for (const name of NAMED) test(`${name}: ручна назва швидкого режиму не змішується з назвами проєктів, переживає оновлення сторінки, але не переходить у нову вкладку`, async () => {
  await seed([{ name: "Проєкт 1", objects: ["Будівля 1", "Будівля 2"] }, { name: "Проєкт 2", objects: ["Будівля 1"] }]);
  const page = await calculator(name), is = async (text, why) => assert.equal(await reportName(page), text, why);
  // Сценарій аудиту.
  await typeName(page, "Насосна");
  await pick(page, "Проєкт 1"); await is("", "проєкт без об'єкта назви швидкого режиму не бере");
  await pick(page, undefined, "Будівля 1"); await is("Будівля 1");
  await unfold(page); assert.equal(await page.isHidden("#contextReport"), true);
  await pick(page, null); await is("Насосна");
  await again(page); await is("Насосна", "оновлення сторінки назви швидкого режиму не губить");
  await pick(page, "Проєкт 1", "Будівля 1"); await is("Будівля 1");
  // Оновлення сторінки в проєкті назви швидкого режиму теж не губить і не підставляє.
  await again(page); await is("Будівля 1"); await pick(page, null); await is("Насосна");
  // Ручна, а потім навмисно порожня назва об'єкта поруч із назвою швидкого режиму.
  await pick(page, "Проєкт 1", "Будівля 1"); await typeName(page, "Корпус А");
  await pick(page, null); await is("Насосна"); await again(page); await is("Насосна");
  await pick(page, "Проєкт 1", "Будівля 1"); await is("Корпус А"); await typeName(page, "");
  await pick(page, null); await is("Насосна"); await again(page);
  await pick(page, "Проєкт 1", "Будівля 1"); await is(""); await again(page); await is("");
  // Назва проєкту без об'єкта теж окрема. Інший проєкт чужих назв не бере.
  await pick(page, undefined, null); await is(""); await typeName(page, "Уся забудова");
  await pick(page, undefined, "Будівля 2"); await is("Будівля 2");
  await pick(page, "Проєкт 2"); await is(""); await pick(page, undefined, "Будівля 1"); await is("Будівля 1");
  await pick(page, "Проєкт 1"); await is("Уся забудова");
  // Очищену у швидкому режимі назву не повертаємо.
  await pick(page, null); await is("Насосна"); await typeName(page, ""); await again(page); await is("");
  await typeName(page, "Насосна"); await pick(page, "Проєкт 1", "Будівля 2"); await typeName(page, "Корпус Б");
  // Нова вкладка: ні назви швидкого режиму, ні назви іншого об'єкта. Своя назва об'єкта на місці.
  const link = new URL(page.url()).hash, other = await calculator(name); assert.equal(await reportName(other), "");
  await pick(other, "Проєкт 2", "Будівля 1"); assert.equal(await reportName(other), "Будівля 1");
  await other.close();
  const same = await calculator(name, link); assert.equal(await reportName(same), "Корпус Б"); await pick(same, null); assert.equal(await reportName(same), "");
  await same.close();
  await pick(page, null); await is("Насосна", "у першій вкладці назва швидкого режиму лишилася");
});

test("покрівля: швидкий розрахунок із назвою відкривається в новій вкладці цілим, але в проєкт його назва не потрапляє", async () => {
  await seed([{ name: "Проєкт 1", objects: ["Будівля 1"] }]);
  const page = await calculator("roof-runoff"); await EXAMPLE["roof-runoff"](page); await typeName(page, "Насосна"); await page.close();
  const next = await calculator("roof-runoff");
  assert.deepEqual([await next.inputValue("#roofArea"), await reportName(next)], ["1200", "Насосна"]);
  await pick(next, "Проєкт 1", "Будівля 1"); assert.equal(await reportName(next), "Будівля 1");
});

test("«Показати приклад», «Скинути» та «Очистити перелік»: назва вибраного об'єкта й ручна назва передбачувані", async () => {
  await seed([{ name: "Проєкт 1", objects: ["Будівля 1"] }]);
  for (const name of NAMED) {
    const page = await calculator(name);
    await pick(page, "Проєкт 1", "Будівля 1");
    await EXAMPLE[name](page); assert.equal(await reportName(page), "Будівля 1", name);
    await typeName(page, "Корпус А");
    if (name === "roof-runoff") await page.evaluate(() => { const x = document.getElementById("example"); x.click(); }); else await EXAMPLE[name](page);
    assert.equal(await reportName(page), "Корпус А", `${name}: приклад ручної назви не затирає`);
    if (name === "water-consumption-dbn-64") {
      await page.click("#clear"); assert.equal(await reportName(page), "Корпус А", "очищення переліку стосується лише споживачів");
      await typeName(page, ""); await page.click("#example"); await page.click("#clear"); assert.equal(await reportName(page), "");
    } else {
      await page.click("#reset"); assert.equal(await reportName(page), "Будівля 1", `${name}: після «Скинути» назва знову автоматична`);
      await again(page); assert.equal(await reportName(page), "Будівля 1", name);
    }
    await page.close();
  }
});

test("покрівля пам'ятає розрахунок між відвідинами, але назва одного проєкту не потрапляє в інший, відкритий у новій вкладці", async () => {
  const ids = await seed([{ name: "Проєкт 1", objects: ["Будівля 1"] }, { name: "Проєкт 2", objects: ["Дах"] }]), hash = (project, object) => `#project=${ids[project]}&object=${encodeURIComponent(object)}`;
  for (const [typed, text] of [[null, "Будівля 1"], ["Корпус А", "Корпус А"]]) {
    let page = await calculator("roof-runoff", hash("Проєкт 1", "Будівля 1"));
    await EXAMPLE["roof-runoff"](page); if (typed) await typeName(page, typed);
    await page.close();
    page = await calculator("roof-runoff", hash("Проєкт 2", "Дах"));
    assert.equal(await page.inputValue("#roofArea"), "1200");
    assert.equal(await reportName(page), "Дах");
    await page.close();
    page = await calculator("roof-runoff", hash("Проєкт 1", "Будівля 1"));
    assert.equal(await reportName(page), text);
    await page.close();
  }
});

/* ---------- Місце: переходи між проєктами й місце з карти ---------- */

test("місце з карти, місце проєкту й місце об'єкта не змішуються в жодному з шести переходів", async () => {
  const ids = await seed([{ name: "А", objects: ["З місцем", "Без місця"], sites: { "": UZHHOROD, "З місцем": BROVARY } }, { name: "Б", objects: ["Дах"] }]);
  const place = (page) => page.evaluate(() => new URLSearchParams(location.hash.slice(1)).get("place"));
  for (const name of ["roof-runoff", "water-consumption-dbn-64"]) {
    // 1, 2, 6. Проєкт із місцем і без місця, адресу між ними ніхто не чистить.
    let page = await calculator(name, `#place=${UZHHOROD.code}&project=${ids["А"]}`);
    assert.match(await about(page), /^А\. Місце будівництва: Ужгород.*\(місце проєкту\)/);
    await pick(page, "Б"); assert.match(await about(page), /^Б\. Місце будівництва не задано/); assert.equal(await place(page), null);
    await again(page); assert.match(await about(page), /^Б\. Місце будівництва не задано/);
    await pick(page, "А"); assert.match(await about(page), /Ужгород.*\(місце проєкту\)/);
    // 3, 4. Власне місце об'єкта й місце проєкту.
    await pick(page, undefined, "З місцем"); assert.match(await about(page), /Бровари.*\(власне місце об’єкта\)/);
    await pick(page, undefined, "Без місця"); assert.match(await about(page), /Ужгород.*\(місце проєкту\)/);
    await pick(page, null); assert.doesNotMatch(await about(page), /Місце/); assert.equal(new URL(page.url()).hash, "");
    await page.close();
    // Застаріле посилання: у проєкті вже інше місце. Старе не стає ні місцем проєкту, ні «місцем з карти» для іншого.
    page = await calculator(name, `#place=${BROVARY.code}&project=${ids["А"]}`);
    assert.match(await about(page), /Ужгород.*\(місце проєкту\)/); assert.doesNotMatch(await about(page), /Бровари|на карті/);
    await pick(page, "Б"); assert.match(await about(page), /Місце будівництва не задано/); assert.doesNotMatch(await about(page), /Бровари/);
    await pick(page, null); assert.equal(await about(page), "");
    await page.close();
    page = await calculator(name, `#place=${BROVARY.code}&project=${ids["Б"]}&object=${encodeURIComponent("Дах")}`);
    assert.match(await about(page), /Місце будівництва не задано/); assert.doesNotMatch(await about(page), /Бровари/);
    await page.close();
    // 5. Спершу місце на карті, потім проєкт.
    page = await calculator(name, `#place=${BROVARY.code}`);
    const says = (text) => page.waitForFunction((x) => document.getElementById("contextInfo").textContent.replace(/\s+/g, " ").includes(x), text);
    await says("Місце, вибране на карті: Бровари, Броварський район, Київська область. До жодного проєкту воно не належить.");
    await pick(page, "Б"); await says("тому діє місце, вибране на карті: Бровари"); await says("Місцем проєкту воно не є.");
    assert.doesNotMatch(await about(page), /\(місце проєкту\)/);
    await again(page); await says("тому діє місце, вибране на карті: Бровари");
    await pick(page, "А"); await says("Місце будівництва: Ужгород"); await says("зараз не діє: у проєкті є своє");
    await again(page); await says("Місце будівництва: Ужгород"); await says("Місце, вибране на карті (Бровари");
    await pick(page, null); await says("Місце, вибране на карті: Бровари"); assert.equal(await place(page), BROVARY.code);
    // Інженер прибрав місце сам: далі воно не повертається.
    await unfold(page); await page.getByRole("button", { name: "Прибрати це місце" }).click();
    assert.equal(await about(page), ""); assert.equal(new URL(page.url()).hash, "");
    await pick(page, "Б"); assert.match(await about(page), /Місце будівництва не задано/); await pick(page, null); assert.equal(await about(page), "");
    await page.close();
    // Проєкту з посилання тут немає: його місце корисне, але місцем проєкту не називається.
    page = await calculator(name, `#place=${BROVARY.code}&project=0f0e0d0c-0000-4000-8000-000000000001`);
    await page.waitForFunction(() => /Місце взято з посилання: Бровари.*До жодного проєкту воно не належить/.test(document.getElementById("contextInfo").textContent));
    await page.close();
  }
});

test("водоспоживання: зміна проєкту, об'єкта й місця з карти не змінює споживачів і району в заповненому розрахунку", async () => {
  await seed([{ name: "А", objects: ["Будівля 1"], sites: { "": UZHHOROD, "Будівля 1": BROVARY } }, { name: "Б" }]);
  const page = await calculator("water-consumption-dbn-64", `#place=${BROVARY.code}`), said = (text) => page.waitForFunction((x) => document.getElementById("placeNote").textContent.includes(x), text);
  await page.waitForFunction(() => document.getElementById("siteNow").textContent.includes("Бровари, район I"));
  await pick(page, "А"); await page.waitForFunction(() => document.getElementById("siteNow").textContent.includes("Ужгород, район III"));
  await EXAMPLE["water-consumption-dbn-64"](page);
  const entries = () => page.evaluate(() => [document.getElementById("climate").value, document.querySelector(".entries").textContent, document.getElementById("metrics")?.textContent]), before = await entries();
  // Повернення до швидкого режиму, де діє місце з карти: воно лише пропонується.
  await pick(page, null); await said("Місце змінилося. Норми в розрахунку взято для «Ужгород"); await said("на карті вказано «Бровари");
  assert.deepEqual(await entries(), before);
  for (const [project, object] of [["А", "Будівля 1"], ["Б", undefined], [null, undefined], ["А", undefined]]) { await pick(page, project, object); await page.waitForTimeout(150); assert.deepEqual(await entries(), before, `${project} ${object}`); }
  await pick(page, null); await unfold(page); await page.getByRole("button", { name: "Прибрати це місце" }).click();
  await said("Проєкт не вибрано. Норми в розрахунку взято для «Ужгород"); assert.deepEqual(await entries(), before);
  await pick(page, "А", "Будівля 1"); await page.getByRole("button", { name: "Взяти нове місце" }).click();
  await page.waitForFunction(() => document.getElementById("siteNow").textContent.includes("Бровари, район I"));
});

test("покрівля: ручний дощ, дощ із таблиці й дощ за місцем лишаються після зміни вибору; нове береться лише кнопкою, походження потрапляє у знімок", async () => {
  const ids = await seed([{ name: "А", objects: ["Будівля 1"], sites: { "": UZHHOROD } }, { name: "Чернігів", sites: { "": CHERNIHIV } }, { name: "Б" }]);
  const page = await calculator("roof-runoff"), said = (text) => page.waitForFunction((x) => document.getElementById("placeNote").textContent.includes(x), text);
  const rain = () => page.evaluate(() => { const x = JSON.parse(localStorage.getItem(Object.keys(localStorage).find((k) => /roof/.test(k) && !/report-name/.test(k)))); return JSON.stringify([x.mode, x.rain, x.manual]); });
  // За місцем проєкту.
  await pick(page, "А"); await said("Місце будівництва: Ужгород"); assert.equal(await page.inputValue("#city"), "Ужгород");
  const first = await rain(); assert.match(first, /"place":"project"/);
  await pick(page, "Чернігів"); await said("Місце змінилося. Параметри дощу в розрахунку взято для «Ужгород"); assert.equal(await rain(), first);
  await pick(page, "Б"); await said("Для вибраного проєкту місце будівництва не задано. Параметри дощу в розрахунку взято для «Ужгород"); assert.equal(await rain(), first);
  await pick(page, null); await said("Проєкт не вибрано. Параметри дощу в розрахунку взято для «Ужгород"); assert.equal(await rain(), first);
  await again(page); await said("Проєкт не вибрано. Параметри дощу в розрахунку взято для «Ужгород"); assert.equal(await rain(), first);
  await pick(page, "Чернігів"); await page.locator("#placeNote button").first().click(); assert.equal(await page.inputValue("#city"), "Чернігів");
  const second = await rain(); assert.match(second, new RegExp(CHERNIHIV.code)); await pick(page, "А"); await said("взято для «Чернігів"); assert.equal(await rain(), second);
  // Ручні параметри.
  await page.click("#rainMode");
  for (const [id, value] of [["#manualQ20", "95"], ["#manualN", "0,7"]]) await page.fill(id, value);
  const manual = await rain(); assert.match(manual, /^\["manual"/);
  for (const project of ["Чернігів", "Б", null, "А"]) { await pick(page, project); await page.waitForTimeout(150); assert.equal(await rain(), manual, `${project}`); }
  // Знімок записує, для якого місця взято дощ, навіть коли проєкт має інше.
  const last = await calculator("roof-runoff", `#project=${ids["Чернігів"]}`);
  await last.click("#reset"); await last.click("#example");
  await last.waitForFunction(() => /Чернігів/.test(document.getElementById("placeNote").textContent)); await last.locator("#placeNote button").first().click();
  await pick(last, "А", "Будівля 1"); await save(last);
  const origin = await last.evaluate(async (id) => { const s = await VKProjects.open(), { calculations } = await s.getProject(id), x = calculations.find((y) => y.calculatorId === "roof-runoff"), { items } = await s.getSnapshot(x.currentRevisionId); s.close(); return items[0].inputs.rain.origin; }, ids["А"]);
  assert.deepEqual([origin.code, origin.place], [CHERNIHIV.code, "project"]);
});

/* ---------- Зміни в іншій вкладці ---------- */

// Дія зі сховищем в іншій вкладці, після неї користувач повертається до калькулятора.
async function elsewhere(page, action, ...args) {
  const other = await open(PROJECTS, page.context());
  await other.evaluate(async ([action, args]) => { const s = await VKProjects.open(); try { await (0, eval)(`(${action})`)(s, ...args); } finally { s.close(); } }, [action, args]);
  await other.close();
  await page.evaluate(() => dispatchEvent(new Event("focus")));
}
const RENAME = "async (s, id, name) => s.updateProject(id, (await s.getProject(id)).project.metaVersion, { name })";
const SITE = "async (s, id, object, site) => s.setSite(id, (await s.getProject(id)).project.metaVersion, { object, site })";
const TRASH = "async (s, id, on) => s.setProjectTrashed(id, (await s.getProject(id)).project.metaVersion, on)";
const DROP = "async (s, id) => { for (const x of (await s.getProject(id)).calculations) await s.setCalculationTrashed(x.id, x.metaVersion, true); }";

for (const name of ALL) test(`${name}: проєкт змінили в іншій вкладці: назва, місце, місце об'єкта, об'єкт без розрахунків, кошик, видалення`, async () => {
  const ids = await seed([{ name: "Проєкт 1", objects: ["Будівля 1"], sites: { "": UZHHOROD } }, { name: "Проєкт 2", objects: ["Дах"] }]), id = ids["Проєкт 1"];
  const page = await calculator(name), says = (text) => page.waitForFunction((x) => document.getElementById("contextInfo").textContent.replace(/\s+/g, " ").includes(x), text);
  await pick(page, "Проєкт 1", "Будівля 1"); await EXAMPLE[name](page); await page.waitForTimeout(150);
  const before = [await form(page), await results(page)], kept = async (why) => assert.deepEqual([await form(page), await results(page)], before, why);
  await elsewhere(page, RENAME, id, "Школа"); await says("Проєкт перейменовано, раніше він називався «Проєкт 1»."); assert.deepEqual(await shown(page), ["Школа", "Будівля 1"]);
  await elsewhere(page, SITE, id, null, CHERNIHIV); await says("Місце будівництва: Чернігів"); await says("Місце будівництва в проєкті змінено. Раніше було: Ужгород"); await kept("місце проєкту");
  await elsewhere(page, SITE, id, "Будівля 1", BROVARY); await says("Місце будівництва: Бровари"); await says("(власне місце об’єкта)"); await says("Раніше було: Чернігів"); await kept("місце об'єкта");
  await elsewhere(page, SITE, id, "Будівля 1", null); await says("Місце будівництва: Чернігів"); await says("Раніше було: Бровари");
  await elsewhere(page, DROP, id); await says("Об’єкта «Будівля 1» у проєкті вже немає"); assert.deepEqual(await shown(page), ["Школа", "Будівля 1"]); await kept("об'єкт");
  await elsewhere(page, TRASH, id, true); await says("Проєкт «Школа» переміщено в кошик або видалено. Введене на сторінці лишилося");
  assert.deepEqual(await shown(page), ["Швидкий розрахунок — без проєкту", null]); await kept("кошик");
  await pick(page, "Проєкт 2", "Дах"); assert.doesNotMatch(await about(page), /Школа/);
  await elsewhere(page, "async (s, id) => { await s.setProjectTrashed(id, (await s.getProject(id)).project.metaVersion, true); await s.deleteProjectForever(id); }", ids["Проєкт 2"]);
  await says("Проєкт «Проєкт 2» переміщено в кошик або видалено"); await kept("видалення");
  await again(page); await says("Проєкту з цієї адреси в цьому браузері немає");
});

test("місце змінили в іншій вкладці: водоспоживання й покрівля кажуть про це і чекають згоди інженера", async () => {
  const { А: id } = await seed([{ name: "А", sites: { "": UZHHOROD } }]);
  const water = await calculator("water-consumption-dbn-64"), roof = await calculator("roof-runoff"), said = (page, text) => page.waitForFunction((x) => document.getElementById("placeNote").textContent.includes(x), text);
  await pick(water, "А"); await water.waitForFunction(() => document.getElementById("siteNow").textContent.includes("Ужгород")); await EXAMPLE["water-consumption-dbn-64"](water);
  await pick(roof, "А"); await said(roof, "Ужгород"); await roof.fill("#roofArea", "500");
  await elsewhere(water, SITE, id, null, CHERNIHIV); await roof.evaluate(() => dispatchEvent(new Event("focus")));
  await said(water, "Норми в розрахунку взято для «Ужгород"); await said(water, "вказано «Чернігів"); assert.equal(await water.isVisible("#placeNote button"), true);
  await said(roof, "Параметри дощу в розрахунку взято для «Ужгород"); assert.equal(await roof.inputValue("#city"), "Ужгород");
  await roof.locator("#placeNote button").first().click(); assert.equal(await roof.inputValue("#city"), "Чернігів");
});

test("назву, введену вручну, не втрачено, коли проєкт зник; сховище підвело: вибір лишається з поясненням", async () => {
  const { А: id } = await seed([{ name: "А", objects: ["Дах"] }]), page = await calculator("pe-pipe-bending");
  await pick(page, "А", "Дах"); await typeName(page, "Корпус А");
  await page.evaluate(() => { window.kept = indexedDB.open; IDBFactory.prototype.open = () => { throw new DOMException("ні", "UnknownError"); }; dispatchEvent(new Event("focus")); });
  await page.waitForFunction(() => /Перечитати проєкт не вдалося/.test(document.getElementById("contextInfo").textContent)); assert.deepEqual(await shown(page), ["А", "Дах"]);
  await page.evaluate(() => { IDBFactory.prototype.open = window.kept; dispatchEvent(new Event("focus")); });
  await page.waitForFunction(() => !/Перечитати/.test(document.getElementById("contextInfo").textContent));
  await elsewhere(page, TRASH, id, true); await page.waitForFunction(() => /в кошик/.test(document.getElementById("contextInfo").textContent));
  assert.equal(await reportName(page), "Корпус А");
});

for (const name of SAVING) test(`${name}: відкритий збережений розрахунок бачить нову назву, місце й кошик, а числа не змінюються`, async () => {
  const { "Проєкт 1": id } = await seed([{ name: "Проєкт 1", sites: { "": UZHHOROD } }]);
  const first = await calculator(name); await EXAMPLE[name](first); await pick(first, "Проєкт 1"); await typeObject(first, "Дах"); await save(first);
  const page = await context.newPage(); page.on("pageerror", (e) => errors.push(e.message)); page.on("dialog", (x) => x.accept());
  const calculation = await first.evaluate(async (id) => { const s = await VKProjects.open(), x = (await s.getProject(id)).calculations[0].id; s.close(); return x; }, id);
  await page.goto(address(name, `#calculation=${calculation}`)); await page.waitForSelector("#projectBar h2");
  const says = (text) => page.waitForFunction((x) => document.getElementById("contextInfo").textContent.replace(/\s+/g, " ").includes(x), text), hash = new URL(page.url()).hash;
  await says("Проєкт 1 → Дах. Місце будівництва: Ужгород"); await page.waitForTimeout(200);
  const before = await results(page);
  await elsewhere(page, RENAME, id, "Школа"); await says("Школа → Дах"); await says("раніше він називався «Проєкт 1»");
  await elsewhere(page, SITE, id, null, CHERNIHIV); await says("Місце будівництва: Чернігів"); await says("Раніше було: Ужгород");
  await elsewhere(page, "async (s, id) => { const [x] = (await s.getProject(id)).calculations; await s.updateCalculation(x.id, x.metaVersion, { object: 'Корпус' }); }", id); await says("Школа → Корпус");
  await elsewhere(page, TRASH, id, true); await says("Проєкт «Школа» переміщено в кошик або видалено. Розрахунок на екрані не змінено.");
  await elsewhere(page, TRASH, id, false); await page.waitForFunction(() => !/в кошик/.test(document.getElementById("contextInfo").textContent));
  assert.deepEqual([await results(page), new URL(page.url()).hash, await page.isDisabled("#contextProject")], [before, hash, true]);
  // Нічого не змінено, отже чернетки теж немає.
  assert.equal(await page.evaluate(async (id) => { const s = await VKProjects.open(), x = await s.listDrafts({ projectId: id }); s.close(); return x.length; }, id), 0);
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
  assert.equal(named, "surface-drainage-results_Проєкт_1_Будівля_1.csv");
  assert.equal(same, csv);
});

// Усі види друку: рядок проєкту й об'єкта рівно один на сторінку звіту, решта звіту без змін.
test("водопровід і каналізація: усі види друку, одна й кілька ділянок; рядок проєкту один на сторінку, решта звіту знак у знак", async () => {
  await seed([{ name: "Проєкт <1>", objects: ["Будівля 1"] }]);
  const pressure = await calculator("water-pressure"), line = "<p class=\"report-context beside\"><b>Проєкт:</b> Проєкт &lt;1&gt; · <b>Об’єкт:</b> Будівля 1</p>";
  const pages = (mode) => pressure.evaluate((mode) => { fillReport(mode); const list = [...document.querySelectorAll("#printReportRoot .report-page")].map((x) => x.innerHTML); dispatchEvent(new Event("afterprint")); return list; }, mode);
  for (const count of [1, 3]) {
    while (await pressure.locator("#historyBody [data-edit]").count() < count) await EXAMPLE["water-pressure"](pressure);
    for (const [mode, size] of [["current", 1], ["table", 1], ["note", count], ["full", count + 1]]) {
      await pick(pressure, null); const quick = await pages(mode);
      await pick(pressure, "Проєкт <1>", "Будівля 1"); const full = await pages(mode);
      assert.equal(quick.length, size, mode);
      assert.doesNotMatch(quick.join(""), /Проєкт:|report-context/);
      assert.deepEqual(full.map((x) => x.split("Проєкт &lt;1&gt;").length - 1), Array(size).fill(1), mode);
      assert.deepEqual(full.map((x) => x.split("Будівля 1").length - 1), Array(size).fill(1), mode);
      assert.deepEqual(full.map((x) => x.replace(line, "")), quick, mode);
    }
  }
  // Проєкт без об'єкта: порожнього підпису немає.
  await pick(pressure, undefined, null); assert.match((await pages("note"))[0], /<b>Проєкт:<\/b> Проєкт &lt;1&gt;<\/p>/);
  // Друк через меню браузера.
  await pick(pressure, undefined, "Будівля 1");
  assert.equal(await pressure.evaluate(() => { dispatchEvent(new Event("beforeprint")); const n = document.querySelectorAll("#printReportRoot .report-context").length; dispatchEvent(new Event("afterprint")); return n; }), 4);

  const sewer = await calculator("sewer-hydraulics"), sheet = () => sewer.evaluate(() => { dispatchEvent(new Event("beforeprint")); const x = document.getElementById("printContext"), out = [x.hidden, x.textContent, document.getElementById("historyBody").innerHTML]; dispatchEvent(new Event("afterprint")); return [...out, x.hidden]; });
  await EXAMPLE["sewer-hydraulics"](sewer); await EXAMPLE["sewer-hydraulics"](sewer);
  const quick = await sheet(); assert.deepEqual([quick[0], quick[1], quick[3]], [true, "", true]);
  await pick(sewer, "Проєкт <1>", "Будівля 1");
  assert.deepEqual(await sheet(), [false, "Проєкт: Проєкт <1> · Об’єкт: Будівля 1", quick[2], true]);
  assert.equal(await sewer.evaluate(() => [...document.querySelectorAll("#printContext")].length), 1);
  await pick(sewer, null); assert.deepEqual(await sheet(), quick);
});

test("водоспоживання й покрівля: таблиця, записка й повний звіт; проєкт і об'єкт один раз на аркуші", async () => {
  await seed([{ name: "Проєкт <1>", objects: ["Будівля 1"] }]);
  for (const [name, buttons] of [["water-consumption-dbn-64", ["#printTable", "#printNote", "#printReport"]], ["roof-runoff", ["#printTable", "#printNote", "#printFull"]]]) {
    const page = await calculator(name); await EXAMPLE[name](page);
    const print = async (button) => { await page.evaluate(() => { window.printed = null; }); await page.click(button); await page.waitForFunction(() => window.printed); return page.evaluate(() => { const list = [...document.querySelectorAll("#printReportRoot > section")].map((x) => x.textContent); dispatchEvent(new Event("afterprint")); return list; }); };
    for (const button of buttons) {
      await pick(page, null); const quick = await print(button); assert.ok(quick.length); assert.doesNotMatch(quick.join(""), /Проєкт <1>|Будівля 1/);
      await pick(page, "Проєкт <1>", "Будівля 1"); const full = await print(button); assert.equal(full.length, quick.length);
      const times = (text) => full.map((x) => x.split(text).length - 1);
      assert.ok(times("Проєкт <1>").every((x) => x <= 1) && times("Проєкт <1>")[0] === 1, `${name} ${button} ${times("Проєкт <1>")}`);
      assert.deepEqual(times("Будівля 1"), times("Проєкт <1>"), `${name} ${button}`);
      // Навмисно порожня назва: об'єкта у звіті немає, проєкт лишається.
      await typeName(page, ""); assert.doesNotMatch((await print(button)).join(""), /Об’єкт:/); await unfold(page); await page.locator("#contextReport button").click();
    }
    await page.close();
  }
});

// Розбиття на аркуші видно лише у справжньому PDF, а його вміє робити тільки Chromium.
test("рядок проєкту не додає сторінок у PDF; найдовші назви надруковано повністю", { skip: (process.env.BROWSER || "chromium") !== "chromium" && "PDF складає лише Chromium" }, async () => {
  const usual = ["Нове будівництво багатоквартирного житлового будинку з укриттям на вулиці Садовій, 12, у місті Ужгороді", "Насосна станція підвищення тиску"], long = ["Реконструкція мережі водопостачання ".repeat(9).slice(0, 300).trim(), "Насосна станція підкачування ".repeat(12).slice(0, 300).trim()];
  await seed([usual, long].map(([name, object]) => ({ name, objects: [object] })));
  const count = async (page) => ((await page.pdf({ preferCSSPageSize: true })).toString("latin1").match(/\/Type\s*\/Page\b(?!s)/g) ?? []).length;
  for (const name of ["water-pressure", "sewer-hydraulics"]) {
    const page = await calculator(name), print = async () => { if (name === "water-pressure") await page.evaluate(() => fillReport("full")); return count(page); };
    let added = 0;
    for (const records of [1, 4, 24]) {
      await pick(page, null);
      for (; added < records; added++) await EXAMPLE[name](page);
      const quick = await print();
      if (name === "water-pressure") assert.ok(quick >= records + 1);
      await pick(page, ...usual); assert.equal(await print(), quick, `${name}, ділянок ${records}`);
      // Дві назви на 300 знаків можуть перенести кінець записки на наступний аркуш, але не скорочуються.
      await pick(page, ...long); const pages = await print(); assert.ok(pages >= quick && pages <= quick + records, `${name}, ділянок ${records}: ${pages}`);
      if (name === "water-pressure") { await page.evaluate(() => fillReport("full")); assert.ok((await page.textContent("#printReportRoot")).includes(long[0]) && (await page.textContent("#printReportRoot")).includes(long[1])); await page.evaluate(() => dispatchEvent(new Event("afterprint"))); }
    }
  }
});

test("рельєф: довгі назви, недозволені знаки й порожній об'єкт у назві файла; вміст CSV той самий", async () => {
  const bad = `А/Б\\В:Г*Д?Е"Ж<З>И|К`;
  await seed([{ name: bad, objects: ["Щ".repeat(150)] }, { name: "???" }, { name: "Проєкт 1" }]);
  const page = await calculator("surface-drainage"), file = async () => { const [x] = await Promise.all([page.waitForEvent("download"), page.click("#csvBtn")]); return [x.suggestedFilename(), readFileSync(await x.path(), "utf8")]; };
  await page.click("#demoBtn");
  const [, csv] = await file();
  assert.match(csv.split("\r\n")[0], /^\uFEFF?ID;X_East_m;Y_North_m;Z_m;Depth_m;Area_m2;Volume_m3;Spill_elevation_m;Catchment_m2$/);
  for (const [project, object, name] of [[bad, undefined, "surface-drainage-results_А_Б_В_Г_Д_Е_Ж_З_И_К.csv"], [undefined, "Щ".repeat(150), `surface-drainage-results_А_Б_В_Г_Д_Е_Ж_З_И_К_${"Щ".repeat(60)}.csv`], ["???", undefined, "surface-drainage-results.csv"], ["Проєкт 1", undefined, "surface-drainage-results_Проєкт_1.csv"], [null, undefined, "surface-drainage-results.csv"]]) {
    await pick(page, project, object); assert.deepEqual(await file(), [name, csv]);
  }
});

test("старий файл проєкту й усі його редакції відкриваються з панеллю; вибір на панелі збереженого не змінює", async () => {
  const page = await open(PROJECTS), files = ["zrazok-v1", "zrazok-kanalizatsiia-v1"].map((x) => read(`tests/data/projects/${x}.vk-project.json`));
  const list = await page.evaluate(async (files) => {
    const s = await VKProjects.open(), out = [];
    for (const text of files) await s.importFile(new File([text], "x.vk-project.json"));
    for (const p of await s.listProjects()) for (const x of (await s.getProject(p.id)).calculations) out.push({ project: p.name, object: x.object, id: x.id, calculator: x.calculatorId, revisions: (await s.listRevisions(x.id)).length });
    s.close(); return out;
  }, files);
  assert.ok(list.length >= 2);
  const dump = () => page.evaluate(async () => { const s = await VKProjects.open(), out = []; for (const p of await s.listProjects()) { const x = await s.getProject(p.id); out.push(x.project, x.calculations); for (const c of x.calculations) out.push(await s.listRevisions(c.id)); } s.close(); return JSON.stringify(out); });
  const before = await dump();
  for (const x of list) {
    const opened = await open(address(x.calculator, `#calculation=${x.id}`)); await opened.waitForSelector("#projectBar h2"); await opened.waitForSelector("#projectContext:not([hidden])");
    assert.deepEqual(await shown(opened), [x.project, x.object || "Без об’єкта"]);
    assert.deepEqual([await opened.isDisabled("#contextProject"), await opened.isDisabled("#contextObject")], [true, true]);
    await opened.close();
    const quick = await calculator(x.calculator); await pick(quick, x.project, x.object || null); await quick.close();
  }
  assert.equal(await dump(), before);
});
