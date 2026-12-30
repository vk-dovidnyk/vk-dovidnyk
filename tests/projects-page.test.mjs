// Сторінка «Проєкти» (projects.html): список, групування за об'єктами, історія редакцій, кошик, файли, чернетки,
// перехід до калькулятора й назад, конфлікт вкладок, відмова сховища, мережева ізоляція.
// Потрібен Playwright. Запуск: node --test tests/projects-page.test.mjs
// Інший браузер: BROWSER=firefox або BROWSER=webkit перед командою.
import test, { after, afterEach, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { extname } from "node:path";
import { fileURLToPath } from "node:url";

const engine = createRequire(import.meta.url)("playwright")[process.env.BROWSER || "chromium"];
const root = new URL("../", import.meta.url);
const read = (path) => readFileSync(new URL(path, root), "utf8");
const data = (name) => fileURLToPath(new URL("tests/data/projects/" + name, root));
const ORIGIN = "https://projects.test", PAGE = ORIGIN + "/projects.html", CALCULATOR = ORIGIN + "/calculators/water-pressure.html";
const PAYLOAD = `"'><img src=x onerror="window.hacked=1"><script>window.hacked=1</script>`;
// Знімки погодженого зразка: одна ділянка та дві ділянки із застереженням.
const [one, two] = JSON.parse(read("tests/data/projects/zrazok-v1.vk-project.json")).payload.revisions.map((x) => x.snapshot);
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".woff2": "font/woff2" };
let browser, context, requests, errors, change;

// Без кодування UTF-8 у системі Chromium на Linux замінює українську назву завантаженого файла.
before(async () => { browser = await engine.launch({ env: { ...process.env, LC_ALL: "C.UTF-8" } }); });
after(async () => { await browser?.close(); });
// Файли сайту віддає сам тест. Будь-який запит на іншу адресу відхиляється й потрапляє до переліку.
async function newContext(options = {}) {
  const made = await browser.newContext({ viewport: { width: 1366, height: 900 }, locale: "uk-UA", timezoneId: "Europe/Kyiv", ...options });
  made.setDefaultTimeout(10000);
  made.on("request", (x) => requests.push(x.url()));
  await made.route("**/*", (route) => {
    const { origin, pathname } = new URL(route.request().url());
    if (origin !== ORIGIN) return route.abort();
    let body;
    try { body = readFileSync(new URL("." + pathname, root)); } catch { return route.fulfill({ status: 404, body: "" }); }
    return route.fulfill({ contentType: TYPES[extname(pathname)] ?? "text/plain", body: change(pathname, body) });
  });
  return made;
}
beforeEach(async () => { requests = []; errors = []; change = (_, body) => body; context = await newContext(); });
afterEach(async () => {
  await context.close();
  assert.deepEqual(errors, []);
  assert.deepEqual(requests.filter((x) => !x.startsWith(ORIGIN + "/") && !x.startsWith("data:") && !x.startsWith("blob:")), [], "запити на інші адреси");
});

const ready = (page) => page.waitForFunction(() => !document.getElementById("projectList").textContent.includes("Відкриваю"));
async function open(address = PAGE, from = context) {
  const page = await from.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (x) => x.accept());
  await page.goto(address);
  if (address.startsWith(PAGE)) await ready(page);
  return page;
}
const store = (page, work, arg) => page.evaluate(`(async (arg) => { const s = await VKProjects.open(); try { return await (${work})(s, arg); } finally { s.close(); } })(${JSON.stringify(arg) ?? "null"})`);
// Готує записи просто в сховищі й відкриває сторінку. Повертає ID за назвами.
async function prepare(projects) {
  const page = await open();
  const ids = await store(page, `async (s, list) => {
    const ids = {};
    for (const { calculations = [], ...fields } of list) {
      const { project } = await s.createProject(fields);
      ids[project.name] = project.id;
      for (const { more = [], ...x } of calculations) {
        let { calculation, revision } = await s.createCalculation({ projectId: project.id, ...x });
        ids[calculation.title] = calculation.id;
        for (const y of more) ({ revision } = await s.saveRevision({ calculationId: calculation.id, baseRevisionId: revision.id, ...y }));
      }
    }
    return ids;
  }`, projects);
  await page.reload();
  await ready(page);
  return { page, ids };
}
const byKey = (page, key) => page.locator(`[data-key="${key}"]`);
const inDialog = (page, name) => page.locator("#dialog").getByRole("button", { name, exact: true });
const closed = (page) => page.waitForSelector("#dialog", { state: "hidden" });
const said = (page, text) => page.waitForFunction((x) => document.getElementById("noticeText")?.textContent.includes(x), text);
const names = (page) => page.locator("#projectList strong").allTextContents();
const titles = (page) => page.locator(".calcs .name input").evaluateAll((all) => all.map((x) => x.value));
const text = (page, selector) => page.locator(selector).innerText();
const everything = (page) => store(page, `async (s) => {
  const out = [];
  for (const trashed of [false, true]) for (const p of await s.listProjects({ trashed })) {
    const { calculations } = await s.getProject(p.id);
    out.push([p.name, trashed, calculations.map((c) => [c.title, c.trashedAt !== null, c.revisionCount]).sort()]);
  }
  return out;
}`);
async function save(page, start) {
  const [file] = await Promise.all([page.waitForEvent("download"), start()]);
  return { name: file.suggestedFilename(), path: await file.path() };
}
const choose = (page, name) => page.setInputFiles("#fileInput", name);
const calc = (title, snapshot = one, fields = {}) => ({ title, snapshot, ...fields });

test("сховище підключено з номером, що відповідає вмісту файла", () => {
  const hash = createHash("sha256").update(readFileSync(new URL("assets/projects.js", root))).digest("hex").slice(0, 8);
  assert.ok(read("projects.html").includes(`src="assets/projects.js?v=${hash}"`), `У projects.html вкажіть ?v=${hash}`);
});

test("перше відвідування: порожній список, створення проєкту, опис зберігається після перезавантаження", async () => {
  const page = await open();
  assert.match(await text(page, "#projectList"), /Проєктів ще немає/);
  assert.ok(await page.isDisabled("#saveAll"));
  assert.equal(await text(page, "#trash"), "Порожній");
  await page.click("#newProject");
  await page.click("#dialog [type=submit]");
  await page.waitForSelector("#ask-name[aria-invalid]");
  assert.match(await text(page, ".dialog-error"), /Заповніть поле «Назва проєкту»/);
  await page.fill("#ask-name", "Селище");
  await page.keyboard.press("Enter");
  await closed(page);
  assert.deepEqual(await names(page), ["Селище"]);
  assert.match(await text(page, "#project"), /У проєкті ще немає розрахунків/);
  const values = { code: "24-017", client: "Замовник", place: "Полтава", author: "Іванко", note: "Черга 1" };
  for (const [key, value] of Object.entries(values)) await page.fill("#project-" + key, value);
  await page.fill("#project-name", "Селище, черга 1");
  await page.keyboard.press("Tab");
  await page.waitForFunction(() => document.querySelector("#projectList strong").textContent === "Селище, черга 1");
  await page.reload();
  await ready(page);
  for (const [key, value] of Object.entries(values)) assert.equal(await page.inputValue("#project-" + key), value);
  assert.equal(await text(page, "#projectTitle"), "Селище, черга 1");
});

test("проєкт без місця будівництва: на сторінці немає слова undefined", async () => {
  const page = await open();
  await page.click("#newProject");
  await page.fill("#ask-name", "Без місця");
  await page.click("#dialog [type=submit]");
  await page.waitForSelector("#project .site");
  assert.doesNotMatch(await page.evaluate(() => document.body.innerText), /undefined|null|\[object/);
  assert.equal(await page.locator("#project .site .actions > *").count(), 1);
  await page.close();
});

test("після запису одного поля виділення й курсор у наступному полі лишаються на місці", async () => {
  const page = await open();
  await page.evaluate(async () => { const store = await VKProjects.open(); await store.createProject({ name: "Селище", client: "Замовник", place: "Полтава" }); store.close(); });
  await page.reload();
  await ready(page);
  // Чекаємо, доки сторінка після запису створить поля заново: саме тоді губилося виділення.
  const saved = async (change) => {
    await page.evaluate(() => { document.querySelector("#project-code").dataset.old = "1"; });
    await change();
    await page.waitForFunction(() => !document.querySelector("#project-code").dataset.old);
  };
  await page.fill("#project-code", "24-017");
  await saved(() => page.focus("#project-client").then(() => page.evaluate(() => document.activeElement.select())));
  await page.keyboard.insertText("Нова назва");
  assert.equal(await page.inputValue("#project-client"), "Нова назва");
  await saved(() => page.focus("#project-place").then(() => page.evaluate(() => document.activeElement.setSelectionRange(3, 3))));
  await page.keyboard.insertText("-");
  assert.equal(await page.inputValue("#project-place"), "Пол-тава");
});

test("розрахунки поділено смугами за об'єктами, без об'єкта — звичайним списком", async () => {
  const { page } = await prepare([{ name: "Селище", calculations: [
    calc("Вулиця", two, { object: "Мережі", system: "В1" }), calc("Будинок", one, { object: "Будинок 1", system: "В2" }), calc("Без об'єкта"), calc("Провулок", one, { object: "Мережі" })
  ] }]);
  const rows = await page.locator(".calcs tbody tr").evaluateAll((all) => all.map((x) => x.className === "strip" ? "— " + x.querySelector(".object-name").textContent : x.querySelector(".no").textContent + " " + x.querySelector(".name input").value));
  assert.deepEqual(rows, ["1 Без об'єкта", "— Мережі", "2 Вулиця", "3 Провулок", "— Будинок 1", "4 Будинок"]);
  assert.deepEqual(await page.locator(".strip .object-site").allInnerTexts(), ["Місце: як у проєкті Інше місце", "Місце: як у проєкті Інше місце"]);
  const row = page.locator(".calcs tbody tr", { has: page.locator("input") }), plain = async (i) => (await row.nth(i).innerText()).replaceAll("\u2060", "").replaceAll("\u00a0", " ");
  assert.match(await plain(1), /Напірний водопровід\s+Система В1/);
  // Втрати різних ділянок не додаються: показано кількість, межі швидкості й застереження.
  assert.match(await plain(1), /2 ділянки\s+v від 1,189 до 1,463 м\/с\s+Із застереженнями: 1/);
  assert.match(await plain(3), /HΣ = 2,538 м/);
  // PDF згадано рівно раз: це справжня кнопка звіту (перевіряє projects-report.test.mjs), обіцянок і тек немає.
  assert.deepEqual((await text(page, "main")).match(/[^\n]*PDF[^\n]*/g), ["Звіт PDF"]);
  assert.doesNotMatch(await text(page, "main"), /теку/);
});

test("об'єкт, система й назва змінюються без нової редакції", async () => {
  const { page, ids } = await prepare([{ name: "Селище", calculations: [calc("Вулиця", one, { object: "Мережі" }), calc("Двір")] }]);
  await byKey(page, `labels:${ids["Двір"]}`).click();
  assert.deepEqual(await page.locator("#ask-object-known option").evaluateAll((all) => all.map((x) => x.value)), ["Мережі"]);
  await page.fill("#ask-object", "Мережі");
  await page.fill("#ask-system", "В1");
  await page.click("#dialog [type=submit]");
  await closed(page);
  assert.equal(await page.locator(".strip").count(), 1);
  // Фокус повертається на ту саму кнопку. Подія закриття вікна приходить на мить пізніше, ніж воно зникає.
  await page.waitForFunction((key) => document.activeElement.dataset.key === key, `labels:${ids["Двір"]}`);
  await page.fill(`[id="title-${ids["Двір"]}"]`, "Двір, уточнено");
  await page.keyboard.press("Tab");
  await page.waitForFunction(() => document.getElementById("fieldState").textContent === "Зміни збережено.");
  const saved = await store(page, "async (s, id) => { const { calculation: c } = await s.getCalculation(id); return [c.title, c.object, c.system, (await s.listRevisions(id)).length]; }", ids["Двір"]);
  assert.deepEqual(saved, ["Двір, уточнено", "Мережі", "В1", 1]);
});

test("місце клавіатури повертається, навіть коли браузер пропустив першу спробу", async () => {
  const { page, ids } = await prepare([{ name: "Селище", calculations: [calc("Двір")] }]);
  const key = `labels:${ids["Двір"]}`;
  await byKey(page, key).click();
  // Так інколи поводиться WebKit одразу після закриття вікна.
  await page.evaluate((key) => {
    const focus = HTMLElement.prototype.focus;
    window.skipped = 0;
    HTMLElement.prototype.focus = function (...options) { if (this.dataset.key === key && !window.skipped) { window.skipped++; return; } focus.apply(this, options); };
  }, key);
  // Після збереження список перемальовано, тому сам браузер на кнопку вже не поверне.
  await page.fill("#ask-object", "Мережі");
  await page.click("#dialog [type=submit]");
  await closed(page);
  await page.waitForFunction((key) => document.activeElement.dataset.key === key, key);
  assert.equal(await page.evaluate(() => window.skipped), 1);
});

test("задовгий текст не обрізається й лишається в полі з поясненням", async () => {
  const { page, ids } = await prepare([{ name: "Селище" }]);
  await page.fill("#project-code", "я".repeat(301));
  await page.keyboard.press("Tab");
  await page.waitForSelector("#project-code[aria-invalid]");
  assert.match(await text(page, "#project-code-error"), /301 символ.*не більше 300/);
  assert.equal((await page.inputValue("#project-code")).length, 301);
  assert.doesNotMatch(await text(page, "#fieldState"), /Зміни збережено/);
  await page.fill("#project-code", "я".repeat(300));
  await page.keyboard.press("Tab");
  await page.waitForFunction(() => document.getElementById("fieldState").textContent === "Зміни збережено.");
  assert.equal(await page.locator("#project-code[aria-invalid]").count(), 0);
  assert.equal(await store(page, "async (s, id) => (await s.getProject(id)).project.code.length", ids["Селище"]), 300);
});

test("копія незалежна: один запис, редакція 1, без старої історії", async () => {
  const { page, ids } = await prepare([{ name: "Селище", calculations: [calc("Вулиця", one, { object: "Мережі", system: "В1", more: [{ snapshot: two }] })] }]);
  await byKey(page, `copy:${ids["Вулиця"]}`).click();
  await said(page, "Створено окремий розрахунок «Вулиця, копія», редакція 1");
  assert.deepEqual(await titles(page), ["Вулиця", "Вулиця, копія"]);
  const [source, copy] = await store(page, `async (s, id) => { const { calculations } = await s.getProject((await s.getCalculation(id)).project.id); return Promise.all(calculations.map(async (c) => [c.revisionCount, c.object, c.system, await s.getSnapshot(c.currentRevisionId)])); }`, ids["Вулиця"]);
  assert.deepEqual(source.slice(0, 3), [2, "Мережі", "В1"]);
  assert.deepEqual(copy.slice(0, 3), [1, "Мережі", "В1"]);
  assert.deepEqual(copy[3], two);
});

test("історія: перегляд старої редакції та нова редакція з неї", async () => {
  const { page, ids } = await prepare([{ name: "Селище", calculations: [calc("Вулиця", one, { comment: "Перша", more: [{ snapshot: two, comment: "Друга" }] })] }]);
  await byKey(page, `history:${ids["Вулиця"]}`).click();
  const items = page.locator("#dialog .revisions li");
  await items.first().waitFor();
  assert.deepEqual(await items.locator("strong").allTextContents(), ["Редакція 2, чинна", "Редакція 1"]);
  assert.deepEqual(await items.locator("input").evaluateAll((all) => all.map((x) => x.value)), ["Друга", "Перша"]);
  assert.match(await items.first().innerText(), /калькулятор 0\.5\.1/);
  assert.equal(await items.first().getByRole("button", { name: "Створити нову редакцію з цієї" }).count(), 0, "для чинної дія зайва");
  // Перегляд показує збережений знімок.
  await items.nth(1).getByRole("button", { name: "Переглянути" }).click();
  await page.waitForSelector("#dialog .sheet");
  assert.deepEqual(await page.locator("#dialog .sheet td").allTextContents(), one.table.rows[0]);
  const view = await page.textContent("#dialog");
  for (const value of [...one.items[0].rows.flat(), ...one.items[0].sources, ...one.items[0].checks.map((x) => x.title)]) assert.ok(view.includes(value), value);
  await inDialog(page, "Назад до історії").click();
  // Коментар: помилкову редакцію можна позначити.
  await items.nth(1).locator("input").fill("Помилкова витрата");
  await page.keyboard.press("Tab");
  await page.waitForFunction(() => document.getElementById("dialog").textContent.includes("Коментар збережено."));
  await items.nth(1).getByRole("button", { name: "Створити нову редакцію з цієї" }).click();
  await said(page, "Створено редакцію 3 з редакції 1");
  await closed(page);
  const saved = await store(page, "async (s, id) => { const all = await s.listRevisions(id); return Promise.all(all.map(async (r) => [r.number, r.comment, await s.getSnapshot(r.id)])); }", ids["Вулиця"]);
  assert.deepEqual(saved, [[3, "", one], [2, "Друга", two], [1, "Помилкова витрата", one]]);
  await byKey(page, `history:${ids["Вулиця"]}`).click();
  assert.match(await items.first().innerText(), /створено з редакції 1/);
  // Ті самі дані, що й у чинній, нової редакції не створюють.
  await items.nth(2).getByRole("button", { name: "Створити нову редакцію з цієї" }).click();
  await said(page, "збігаються з чинною");
  assert.equal(await byKey(page, `history:${ids["Вулиця"]}`).textContent(), "3 редакції");
});

// Вкладку давно не оновлювали, а новіша версія сайту вже записала розрахунок іншого калькулятора.
test("розрахунок новішої версії сайту: видно назву, результат і редакції, дії над ним вимкнено", async () => {
  const { page, ids } = await prepare([{ name: "Селище", calculations: [calc("Колектор", two, { object: "Вулиця Нова", system: "К1", comment: "Перша", more: [{ snapshot: one, comment: "Друга" }] }), calc("Вулиця")] }]);
  const plant = (broken) => page.evaluate(({ id, broken }) => new Promise((resolve) => {
    const request = indexedDB.open("vk-projects");
    request.onsuccess = () => {
      const db = request.result, tx = db.transaction(["calculations", "revisions", "snapshots"], "readwrite"), s = (name) => tx.objectStore(name);
      s("calculations").get(id).onsuccess = (e) => s("calculations").put({ ...e.target.result, calculatorId: "future-calc" });
      s("revisions").index("calculationId").getAll(id).onsuccess = (e) => {
        for (const x of e.target.result) {
          s("revisions").put({ ...x, adapterDataVersion: 1, summary: broken ? "інша будова" : x.summary });
          s("snapshots").get(x.id).onsuccess = ({ target: { result: y } }) => s("snapshots").put({ ...y, snapshot: { ...y.snapshot, calculatorId: "future-calc", adapterDataVersion: 1, summary: broken ? "інша будова" : y.snapshot.summary, items: y.snapshot.items.map(({ display, adopted, ...item }) => ({ ...item, steps: [] })) } });
        }
      };
      tx.oncomplete = () => { db.close(); resolve(); };
    };
  }), { id: ids["Колектор"], broken });
  await plant(false);
  await page.reload();
  await ready(page);
  const row = page.locator("tr", { has: byKey(page, `history:${ids["Колектор"]}`) });
  const shown = await row.innerText();
  for (const value of ["Невідомий калькулятор", "Система К1", "Колектор", "Цей розрахунок створено новішою версією сайту. Оновіть сторінку.", "Оновити сторінку", one.summary.values[0].text, "2 редакції"]) assert.ok(shown.includes(value), value);
  assert.match(await text(page, "#project"), /Вулиця Нова/);
  assert.deepEqual([await row.locator("input").count(), await row.getByRole("button").allTextContents()], [0, ["2 редакції", "Видалити"]]);
  assert.equal(await byKey(page, `copy:${ids["Вулиця"]}`).count(), 1, "сусідній розрахунок працює як завжди");
  // Історія й перегляд лише для читання.
  await byKey(page, `history:${ids["Колектор"]}`).click();
  const items = page.locator("#dialog .revisions li");
  await items.first().waitFor();
  assert.deepEqual([await items.count(), await page.locator("#dialog input").count(), await page.getByRole("button", { name: "Створити нову редакцію з цієї" }).count()], [2, 0, 0]);
  assert.match(await items.nth(1).innerText(), /Коментар: Перша/);
  await items.first().getByRole("button", { name: "Переглянути" }).click();
  await page.waitForSelector("#dialog .sheet");
  assert.deepEqual(await page.locator("#dialog .sheet td").allTextContents(), one.table.rows[0]);
  const view = await page.textContent("#dialog");
  for (const value of [...one.items[0].rows.flat(), ...one.items[0].checks.map((x) => x.title)]) assert.ok(view.includes(value), value);
  await inDialog(page, "Закрити").click();
  // Файла з пропущеним розрахунком не буде.
  let downloads = 0;
  page.on("download", () => downloads++);
  await byKey(page, "export").click();
  await inDialog(page, "Сформувати файл").click();
  await page.waitForFunction(() => document.getElementById("dialog").textContent.includes("Файл не створено: у проєкті «Селище» є розрахунок, створений новішою версією сайту. Оновіть сторінку й повторіть."));
  await inDialog(page, "Скасувати").click();
  assert.equal(downloads, 0);
  // Калькулятор такий розрахунок теж не відкриває.
  const calculator = await open(`${CALCULATOR}#calculation=${ids["Колектор"]}`);
  await calculator.waitForFunction(() => document.body.innerText.includes("Цей розрахунок створено новішою версією сайту. Оновіть сторінку."));
  // Кошик і повернення.
  await byKey(page, `trash:${ids["Колектор"]}`).click();
  await said(page, "Розрахунок «Колектор» перенесено в кошик");
  await page.keyboard.press("Enter");
  await said(page, "Розрахунок «Колектор» відновлено");
  // Спільна частина теж нечитабельна: сторінка працює, числа не вигадує.
  await plant(true);
  await page.reload();
  await ready(page);
  assert.equal((await row.locator(".main-result").innerText()).trim(), "—");
  await byKey(page, `history:${ids["Колектор"]}`).click();
  await items.first().getByRole("button", { name: "Переглянути" }).click();
  await page.waitForFunction(() => document.querySelector("#dialog .dialog-error:not([hidden])")?.textContent.includes("Оновіть сторінку"));
  assert.equal(await page.locator("#dialog .sheet").count(), 0);
});

test("кошик: розрахунок, видалений раніше, не повертається разом із проєктом", async () => {
  const { page, ids } = await prepare([{ name: "Інший" }, { name: "Селище", calculations: [calc("Вулиця", one, { more: [{ snapshot: two }] }), calc("Двір")] }]);
  await byKey(page, `trash:${ids["Двір"]}`).click();
  await said(page, "Розрахунок «Двір» перенесено в кошик");
  assert.equal(await page.evaluate(() => document.activeElement.textContent), "Повернути");
  await page.keyboard.press("Enter");
  await said(page, "Розрахунок «Двір» відновлено");
  assert.deepEqual(await titles(page), ["Вулиця", "Двір"]);
  await byKey(page, `trash:${ids["Двір"]}`).click();
  await said(page, "перенесено в кошик");
  await byKey(page, "trash-project").click();
  await said(page, "Проєкт «Селище» перенесено в кошик");
  assert.deepEqual(await names(page), ["Інший"]);
  assert.match(await text(page, "#trash"), /Проєкт теж у кошику\. Спершу відновіть його\./);
  assert.equal(await byKey(page, `restore:${ids["Двір"]}`).count(), 0);
  await byKey(page, `restore:${ids["Селище"]}`).click();
  await said(page, "Проєкт «Селище» відновлено");
  assert.deepEqual(await everything(page), [["Селище", false, [["Вулиця", false, 2], ["Двір", true, 1]]], ["Інший", false, []]]);
  assert.deepEqual(await titles(page), ["Вулиця"], "відкрито відновлений проєкт");
});

test("видалення назавжди: пропонує копію, без згоди нічого не зникає", async () => {
  const { page, ids } = await prepare([{ name: "Селище", calculations: [calc("Вулиця"), calc("Двір")] }]);
  await byKey(page, `trash:${ids["Двір"]}`).click();
  await byKey(page, `forever:${ids["Двір"]}`).click();
  await page.waitForSelector("#dialog h2");
  assert.match(await text(page, "#dialog"), /Повернути їх буде неможливо/);
  const whole = await save(page, () => inDialog(page, "Зберегти всі проєкти у файл").click());
  assert.match(whole.name, /^VK-usi-proekty-\d{4}-\d\d-\d\d\.vk-workspace\.json$/);
  assert.deepEqual(JSON.parse(readFileSync(whole.path, "utf8")).payload.calculations.map((x) => x.title).sort(), ["Вулиця", "Двір"]);
  await inDialog(page, "Скасувати").click();
  assert.equal(await byKey(page, `forever:${ids["Двір"]}`).count(), 1);
  await byKey(page, `forever:${ids["Двір"]}`).click();
  await inDialog(page, "Видалити назавжди").click();
  await closed(page);
  assert.deepEqual(await everything(page), [["Селище", false, [["Вулиця", false, 1]]]]);
  await byKey(page, "trash-project").click();
  await byKey(page, `forever:${ids["Селище"]}`).click();
  const own = await save(page, () => inDialog(page, "Зберегти проєкт у файл").click());
  assert.equal(own.name, "Селище.vk-project.json");
  await inDialog(page, "Видалити назавжди").click();
  await closed(page);
  assert.deepEqual(await everything(page), []);
  await choose(page, own.path);
  await said(page, "З файла додано 1 проєкт «Селище»");
  assert.deepEqual(await everything(page), [["Селище", false, [["Вулиця", false, 1]]]]);
});

test("файл проєкту: попередження, назва, стан після формування й після змін", async () => {
  const { page, ids } = await prepare([{ name: "Селище", calculations: [calc("Вулиця"), calc("Двір")] }]);
  assert.match(await text(page, "#project"), /Файл цього проєкту ще не формували/);
  await byKey(page, `trash:${ids["Двір"]}`).click();
  await said(page, "перенесено в кошик");
  await byKey(page, "export").click();
  assert.match(await text(page, "#dialog"), /не зашифровано[\s\S]*Розрахунки в кошику не ввійдуть до файла проєкту: 1/);
  const file = await save(page, () => page.click("#dialog [type=submit]"));
  assert.equal(file.name, "Селище.vk-project.json");
  await said(page, "браузер почав завантаження");
  const state = () => page.locator("#project > .small").first().textContent();
  assert.match(await state(), /Файл цього проєкту сформовано .* Змін після цього немає\./);
  // Браузер не повідомляє, чи файл справді записано, тому сторінка цього не стверджує.
  assert.doesNotMatch(await text(page, "main"), /[Кк]опію збережено|[Фф]айл збережено/);
  await page.fill("#project-code", "7");
  await page.keyboard.press("Tab");
  await page.waitForFunction(() => document.querySelector("#project > .small").textContent.includes("Після цього були зміни."));
  assert.deepEqual(JSON.parse(readFileSync(file.path, "utf8")).payload.calculations.map((x) => x.title), ["Вулиця"]);
});

test("повна копія відновлюється в чистому браузері: проєкти, редакції, чернетки й кошик", async () => {
  const { page, ids } = await prepare([{ name: "Станція" }, { name: "Селище", calculations: [calc("Вулиця", one, { object: "Мережі", more: [{ snapshot: two }] }), calc("Двір")] }]);
  await store(page, `async (s, { id, item }) => { const { project, revision } = await s.getCalculation(id);
    await s.saveDraft({ draftId: VKProjects.newId(), calculationId: id, projectId: project.id, calculatorId: "water-pressure", calculationTitle: "Вулиця", object: "", system: "", baseRevisionId: revision.id, items: [item], editing: { itemId: null, inputs: item.inputs, changed: true } }); }`, { id: ids["Вулиця"], item: one.items[0] });
  await byKey(page, `trash:${ids["Двір"]}`).click();
  await said(page, "перенесено в кошик");
  const before = await everything(page);
  await page.click("#saveAll");
  const file = await save(page, () => page.click("#dialog [type=submit]"));
  await page.waitForFunction(() => document.getElementById("workspaceState").textContent.includes("Змін після цього немає."));
  const other = await newContext();
  try {
    const clean = await open(PAGE, other);
    await choose(clean, file.path);
    await said(clean, "З файла додано 2 проєкти");
    assert.deepEqual((await everything(clean)).sort(), before.sort());
    await clean.locator("#projectList a", { hasText: "Селище" }).click();
    await clean.waitForSelector(".project-note.draft");
    assert.match(await text(clean, ".project-note.draft"), /1 ділянка і незавершена ділянка у формі/);
    await clean.getByRole("link", { name: "Продовжити" }).click();
    await clean.waitForSelector("#projectBar h2");
    assert.match(await clean.textContent("#projectBar"), /Вулиця.*Редакція 2.*Є незбережені зміни/);
  } finally { await other.close(); }
});

test("зіпсовані й чужі файли: зрозуміла причина, жодного запису", async () => {
  const { page } = await prepare([{ name: "Селище" }]), before = await store(page, "(s) => s.workspace()");
  for (const [name, reason] of [["zipsovanyi-chyslo-zmineno.vk-recovery.json", /контрольна сума/], ["zipsovanyi-novisha-versiia.vk-recovery.json", /новішою версією сайту/], ["zipsovanyi-obirvanyi.vk-recovery.json", /не вдалося прочитати/], ["jcs-vectors.json", /не файл проєктів/]]) {
    await choose(page, data(name));
    await page.waitForFunction(() => document.getElementById("notice").classList.contains("bad"));
    const message = await text(page, "#noticeText");
    assert.match(message, reason);
    assert.match(message, /З файла нічого не додано\./);
    assert.deepEqual(await store(page, "(s) => s.workspace()"), before);
    await byKey(page, "notice").click();
  }
});

test("той самий файл двічі: сторінка питає, потім створює окрему копію", async () => {
  const page = await open();
  await choose(page, data("zrazok-v1.vk-project.json"));
  await said(page, "З файла додано 1 проєкт");
  await choose(page, data("zrazok-v1.vk-project.json"));
  await said(page, "Цей файл уже відкривали");
  assert.equal((await names(page)).length, 1);
  await byKey(page, "notice-action").click();
  await said(page, "З файла додано 1 проєкт");
  assert.equal((await names(page)).length, 2);
});

test("частина великої копії: сторінка називає, яких частин бракує", async () => {
  const page = await open();
  await choose(page, data("zrazok-v1.vk-workspace-part.json"));
  await said(page, "Ще не відкрито частину 1 з 2: «Зразок: водопостачання селища».");
  assert.deepEqual(await names(page), ["Зразок: насосна станція"]);
});

test("велика копія ділиться на частини, завеликий проєкт сторінка називає", async () => {
  const size = JSON.stringify(two).length;
  change = (path, body) => path === "/assets/projects.js" ? String(body).replace("fileBytes: 100 * 1024 * 1024", `fileBytes: ${Math.round(size * 2)}`) : body;
  const { page, ids } = await prepare([{ name: "Перший", calculations: [calc("А", two)] }, { name: "Другий", calculations: [calc("Б", two)] }]);
  await page.click("#saveAll");
  await page.click("#dialog [type=submit]");
  await page.waitForSelector("#dialog .revisions li");
  assert.match(await text(page, "#dialog"), /Сформовано файлів: 2/);
  const files = [];
  for (let i = 0; i < 2; i++) files.push(await save(page, () => page.locator("#dialog .revisions button").nth(i).click()));
  assert.match(files[1].name, /-2-z-2\.vk-workspace-part\.json$/);
  await inDialog(page, "Готово").click();
  // Один проєкт на частини не ділиться і не зберігається неповним.
  await store(page, "async (s, { id, snapshot }) => { for (const title of ['В', 'Г']) await s.createCalculation({ projectId: id, title, snapshot }); }", { id: ids["Перший"], snapshot: two });
  await page.click("#saveAll");
  await page.click("#dialog [type=submit]");
  await page.waitForSelector(".dialog-error:not([hidden])");
  assert.match(await text(page, ".dialog-error"), /Файл не створено.*«Перший».*не ділиться на частини/);
});

test("аварійний файл стає чернеткою, а розрахунком — лише після збереження в калькуляторі", async () => {
  const page = await open();
  await choose(page, data("zrazok-v1.vk-recovery.json"));
  await said(page, "Чернетку відновлено в новому проєкті «Відновлена чернетка»");
  assert.match(await text(page, ".project-note.draft"), /«В1, незбережений розрахунок»/);
  assert.equal(await page.locator(".calcs").count(), 0);
  await page.getByRole("link", { name: "Продовжити" }).click();
  await page.waitForSelector("#projectBar h2");
  await page.locator("#projectBar").getByRole("button", { name: "Зберегти в проєкт" }).click();
  await page.waitForFunction(() => !document.getElementById("saveProject").disabled);
  // У зразку є ще незавершена ділянка у формі: вносимо її, інакше вона справедливо лишилася б чернеткою.
  await page.click("#savePendingAdd");
  await page.click("#saveSubmit");
  await page.waitForFunction(() => document.getElementById("projectBar").textContent.includes("Редакція 1"));
  await page.click("#projectBar h2 >> xpath=../p/a");
  await page.waitForSelector(".calcs");
  assert.deepEqual(await titles(page), ["В1, незбережений розрахунок"]);
  assert.equal(await page.locator(".project-note.draft").count(), 0);
});

test("шлях інженера: калькулятор, проєкт, «Відкрити», назад до того самого проєкту", async () => {
  const { page: first } = await prepare([{ name: "Інший" }]);
  await first.close();
  const page = await open(CALCULATOR);
  await page.fill("#segment", "В1–В2");
  await page.click("#addRecord");
  await page.click("#saveToProject");
  await page.waitForFunction(() => !document.getElementById("saveProject").disabled);
  await page.selectOption("#saveProject", "new");
  await page.fill("#saveProjectName", "Селище");
  await page.fill("#saveObject", "Мережі");
  await page.click("#saveSubmit");
  await page.click("#projectSaved a");
  await page.waitForSelector(".calcs");
  assert.equal(await text(page, "#projectTitle"), "Селище");
  assert.deepEqual(await page.locator(".strip .object-name").allTextContents(), ["Мережі"]);
  await page.locator(".calcs").getByRole("link", { name: /^Відкрити/ }).click();
  await page.waitForSelector("#projectBar h2");
  assert.equal(await page.inputValue("#segment"), "В1–В2");
  await page.click("#projectBar p a");
  await page.waitForSelector("#projectTitle");
  assert.equal(await text(page, "#projectTitle"), "Селище");
  // В адресах лише випадкові ID, без назв і чисел.
  for (const address of requests) assert.match(new URL(address).search, /^(\?v=[0-9a-f]{8})?$/);
  assert.match(page.url(), /#project=[0-9a-f-]{36}$/);
});

// Браузер без Web Locks: сторінка не може знати, чи чернетку відкрито деінде.
const withoutLocks = () => context.addInitScript(() => Object.defineProperty(Navigator.prototype, "locks", { value: undefined, configurable: true }));
const drafts = (page) => store(page, "async (s) => Promise.all((await s.listDrafts()).map((x) => s.getDraft(x.draftId)))");
async function editElsewhere(id) {
  const editor = await open(`${CALCULATOR}#calculation=${id}`);
  await editor.waitForSelector("#projectBar h2");
  await editor.fill("#flow", "11");
  await editor.waitForFunction(() => document.getElementById("projectBar").textContent.includes("Чернетку записано"));
  return editor;
}

/* ---------- Місце будівництва ---------- */

// Чекає, доки карта покаже картку місця.
const placeShown = (page, name) => page.waitForFunction((x) => document.querySelector("#place:not([hidden]) h2")?.textContent === x, name);
async function findPlace(page, query, name) {
  await page.fill("#search", query);
  await page.press("#search", "Enter");
  await placeShown(page, name);
}
const sites = (page, id) => store(page, `async (s, id) => { const { project } = await s.getProject(id); return { site: project.site, objectSites: project.objectSites }; }`, id);

test("місце будівництва: вибір на карті, місце об'єкта, повернення й перехід до водоспоживання", async () => {
  const { page, ids } = await prepare([{ name: "Таємний проєкт", place: "вул. Садова, 1", calculations: [{ object: "Котельня", title: "В1", snapshot: one }, { object: "Їдальня", title: "В2", snapshot: two }] }]);
  const id = ids["Таємний проєкт"], before = await store(page, `async (s, id) => { const { calculations } = await s.getProject(id); return calculations; }`, id);
  await page.goto(PAGE + "#project=" + id);
  await byKey(page, "site").click();
  await page.waitForURL("**/map.html#select");
  assert.match(await text(page, "#mode"), /для проєкту «Таємний проєкт»/);
  assert.equal(await page.isChecked("#tiles"), false, "під час вибору підкладку вимкнено");
  await findPlace(page, "Східниця, Львівська", "Східниця");
  // Точка будівництва зберігається окремо від точки населеного пункту.
  await page.locator("#map").scrollIntoViewIfNeeded();
  const box = await page.locator("#map").boundingBox();
  await page.mouse.click(box.x + box.width / 2 + 6, box.y + box.height / 2);
  await page.waitForFunction(() => document.getElementById("place").textContent.includes("Точка будівництва:"));
  await page.getByRole("button", { name: "Вибрати це місце" }).click();
  await page.waitForURL("**/projects.html#project=*");
  await said(page, "Місце будівництва: Східниця");
  assert.match(await text(page, ".site"), /Східниця, селище, .*Львівська область\s+Точка будівництва: 49,\d{4}; 23,\d{4}/);
  const { site, objectSites } = await sites(page, id);
  assert.equal(objectSites, undefined);
  assert.ok(site.lat !== null && site.point && (site.lat !== site.point.lat || site.lon !== site.point.lon), "два різні значення координат");
  assert.equal(await page.evaluate(() => sessionStorage.length), 0, "запит після повернення прибрано");

  // Окреме місце об'єкта не змінює місця проєкту.
  const strip = page.locator("tr.strip", { hasText: "Котельня" });
  assert.match(await strip.innerText(), /Місце: як у проєкті/);
  await byKey(page, "site:Котельня").click();
  await page.waitForURL("**/map.html#select");
  assert.match(await text(page, "#mode"), /об’єкта «Котельня» у проєкті «Таємний проєкт»/);
  await findPlace(page, "Ужгород", "Ужгород");
  await page.getByRole("button", { name: "Вибрати це місце" }).click();
  await said(page, "Місце об’єкта «Котельня»: Ужгород");
  assert.match(await strip.innerText(), /Місце: Ужгород/);
  assert.match(await page.locator("tr.strip", { hasText: "Їдальня" }).innerText(), /Місце: як у проєкті/);
  assert.deepEqual((await sites(page, id)).site, site);
  await byKey(page, "site-remove:Котельня").click();
  await said(page, "діє місце проєкту");
  assert.equal((await sites(page, id)).objectSites, undefined);
  await page.locator("#notice").getByRole("button", { name: "Повернути" }).click();
  await said(page, "Ужгород");
  assert.equal((await sites(page, id)).objectSites[0].site.name, "Ужгород");

  // Вихід без вибору нічого не записує.
  await byKey(page, "site").click();
  await page.waitForURL("**/map.html#select");
  await placeShown(page, "Східниця");
  await page.click("#cancel");
  await page.waitForURL("**/projects.html#project=*");
  await ready(page);
  assert.deepEqual((await sites(page, id)).site, site);
  // Розрахунки не змінено: ні вмісту, ні редакцій, ні часу.
  assert.deepEqual(await store(page, `async (s, id) => { const { calculations } = await s.getProject(id); return calculations; }`, id), before);
  // Назва проєкту й місце не потрапляють до жодного запиту.
  assert.deepEqual(requests.filter((x) => /place=|point=|UA\d{17}|%D0%A2%D0%B0%D1%94|Таєм/.test(x.split("#")[0])), []);

  await byKey(page, "site-water").click();
  await page.waitForFunction(() => document.getElementById("siteNow")?.textContent.includes("район"));
  assert.match(await text(page, "#siteNow"), /Східниця, район IIIА/);
  assert.equal(await page.inputValue("#climate"), "3");
});

test("місце біля межі районів: рішення інженера зберігається з місцем і показується в картці", async () => {
  const { page, ids } = await prepare([{ name: "Межа" }]);
  await page.goto(PAGE + "#project=" + ids["Межа"]);
  await byKey(page, "site").click();
  await page.waitForURL("**/map.html#select");
  await findPlace(page, "Знам’янка, Кіровоградська", "Знам’янка");
  const trait = page.locator('[data-trait="arch-climate"]');
  assert.equal(await trait.locator("input:checked").count(), 0, "жоден район не позначено наперед");
  await trait.getByLabel("Район II", { exact: true }).check();
  await page.getByRole("button", { name: "Вибрати це місце" }).click();
  await said(page, "Знам’янка");
  assert.match(await text(page, ".site"), /Вибрано інженером: Район II \(варіанти: II, I; за точкою населеного пункту\)/);
  assert.deepEqual((await sites(page, ids["Межа"])).site.decisions, [{ id: "arch-climate", value: "II", text: "Район II (варіанти: II, I; за точкою населеного пункту)" }]);
  // Повторне відкриття: проєкт у новій вкладці, потім карта зі збереженим рішенням; повторний вибір нічого не губить.
  const saved = (await sites(page, ids["Межа"])).site, again = await open(PAGE + "#project=" + ids["Межа"]);
  assert.match(await text(again, ".site"), /Вибрано інженером: Район II \(/);
  await byKey(again, "site").click();
  await again.waitForURL("**/map.html#select");
  await placeShown(again, "Знам’янка");
  assert.equal(await again.locator('[data-trait="arch-climate"] input:checked').getAttribute("value"), "II");
  await again.getByRole("button", { name: "Вибрати це місце" }).click();
  await said(again, "Знам’янка");
  assert.deepEqual((await sites(again, ids["Межа"])).site, saved);
  await again.close();
  await page.reload();
  await ready(page);
  await byKey(page, "site-remove").click();
  await said(page, "Місце будівництва прибрано");
  assert.match(await text(page, ".site"), /Не вибрано/);
});

test("район IIIБ, район V і суперечність із рисунком норми: з картки проєкту до водоспоживання", async () => {
  const { page, ids } = await prepare([{ name: "Райони" }]), id = ids["Райони"];
  const map = async () => { await page.goto(PAGE + "#project=" + id); await ready(page); await byKey(page, "site").click(); await page.waitForURL("**/map.html#select"); };
  const take = async () => { await page.getByRole("button", { name: "Вибрати це місце" }).click(); await page.waitForURL("**/projects.html#project=*"); await said(page, "Місце будівництва:"); };
  const water = async (now) => { await byKey(page, "site-water").click(); await page.waitForFunction((x) => document.getElementById("siteNow")?.textContent === x, now); return page.inputValue("#climate"); };
  await map(); await findPlace(page, "Ужгород", "Ужгород"); await take();
  assert.equal(await water("Ужгород, район IIIБ"), "3");
  await map(); await findPlace(page, "Сімферополь", "Сімферополь");
  await page.locator('[data-trait="arch-climate"]').getByLabel("Район V", { exact: true }).check();
  await take();
  assert.equal(await water("Сімферополь, район V"), "2", "район V не змінює поля");
  // Місце зі збереженою точкою, яка суперечить району міста: рішення бере інженер, центр пункту точку не замінює.
  const base = { code: "UA80000000000093317", name: "Київ", category: "місто", region: "", raion: "", hromada: "", lat: 50.45, lon: 30.52, point: { lat: 47, lon: 33 }, dataset: "GEO-KATOTTG", verified: "2026-12-28", decisions: [] };
  await page.goto(PAGE + "#project=" + id); await ready(page);
  await store(page, `async (s, [id, site]) => { const { project } = await s.getProject(id); await s.setSite(id, project.metaVersion, { site }); }`, [id, base]);
  await page.reload();
  await map();
  await placeShown(page, "Київ");
  const trait = page.locator('[data-trait="arch-climate"]');
  assert.match(await trait.innerText(), /Суперечність: за координатами точки будівництва II, а для міста Київ на рисунку норми I\./);
  assert.equal(await trait.locator("input:checked").count(), 0);
  await trait.getByLabel("Район II", { exact: true }).check();
  await take();
  const { site } = await sites(page, id);
  assert.deepEqual([site.point, site.decisions], [base.point, [{ id: "arch-climate", value: "II", text: "Район II (варіанти: II, I; за координатами точки будівництва)" }]]);
  assert.notDeepEqual([site.lat, site.lon], [site.point.lat, site.point.lon]);
  assert.equal(await water("Київ, район II"), "2");
  // Прибрана точка скасовує рішення, яке стосувалося її координат.
  await map(); await placeShown(page, "Київ");
  await page.getByRole("button", { name: "Прибрати точку, лишити пункт" }).click();
  await page.waitForFunction(() => document.querySelector('[data-trait="arch-climate"]').textContent.includes("прочитано з рисунка норми для міста"));
  await take();
  assert.deepEqual([(await sites(page, id)).site.point, (await sites(page, id)).site.decisions], [null, []]);
  assert.equal(await water("Київ, район I"), "1");
});

test("чужа або зіпсована відповідь карти не записується", async () => {
  const { page, ids } = await prepare([{ name: "Відповідь" }]);
  await page.evaluate(([projectId, name]) => sessionStorage.setItem("vk-site-result", JSON.stringify({ projectId, object: null, site: { code: "UA1", name } })), [ids["Відповідь"], PAYLOAD]);
  await page.reload();
  await ready(page);
  await page.waitForFunction(() => document.getElementById("noticeText").textContent);
  assert.equal((await sites(page, ids["Відповідь"])).site, undefined);
  assert.equal(await page.evaluate(() => window.hacked), undefined);
});

test("чернетку, відкриту в іншій вкладці, не можна забрати, відкинути чи видалити з розрахунком", async () => {
  const { page, ids } = await prepare([{ name: "Селище", calculations: [calc("Вулиця")] }]), id = ids["Вулиця"];
  const editor = await editElsewhere(id);
  await page.reload();
  await page.waitForSelector(".project-note.draft");
  assert.match(await text(page, ".project-note.draft"), /зараз відкрито в іншій вкладці/);
  assert.equal(await page.locator(".project-note.draft .btn").count(), 0);
  const before = await drafts(page);
  // Пряме посилання на чужу чернетку теж її не забирає.
  const direct = await open(`${CALCULATOR}#draft=${before[0].draftId}`);
  await direct.waitForFunction(() => document.getElementById("projectBar").textContent.includes("зараз відкрито в іншій вкладці"));
  await direct.close();
  await byKey(page, `trash:${id}`).click();
  await byKey(page, `forever:${id}`).click();
  await said(page, "Чернетку зараз відкрито в іншій вкладці, тому нічого не змінено");
  assert.equal(await page.locator("#dialog[open]").count(), 0);
  assert.deepEqual(await drafts(page), before);
  // Вкладку закрито: звичайні дії знову доступні, без додаткової згоди.
  await editor.close({ runBeforeUnload: false });
  await page.waitForFunction(async () => !(await VKProjects.activeDrafts()).size);
  await byKey(page, `restore:${id}`).click();
  await page.locator('[data-key^="discard:"]').click();
  assert.equal(await page.locator("#ask-agree").count(), 0);
  await page.click("#dialog [type=submit]");
  await closed(page);
  assert.deepEqual(await drafts(page), []);
});

test("без Web Locks чернетку не відкинуто й не видалено, доки людина не підтвердить закриття інших вкладок", async () => {
  await withoutLocks();
  const { page, ids } = await prepare([{ name: "Селище", calculations: [calc("Вулиця")] }]), id = ids["Вулиця"];
  await editElsewhere(id);
  await page.reload();
  await page.waitForSelector(".project-note.draft");
  assert.equal(await page.evaluate(() => VKProjects.activeDrafts()), null);
  assert.match(await text(page, ".project-note.draft"), /не дає перевірити, чи чернетку відкрито в іншій вкладці\. Спершу закрийте інші вкладки/);
  const before = await drafts(page), refuse = async () => {
    await page.click("#dialog [type=submit]");
    await page.waitForSelector(".dialog-error:not([hidden])");
    assert.match(await text(page, ".dialog-error"), /Спершу підтвердьте: «Інші вкладки цього проєкту закрито»/);
    assert.deepEqual(await drafts(page), before);
    await inDialog(page, "Скасувати").click();
    await closed(page);
    assert.deepEqual(await drafts(page), before);
  };
  assert.equal(before.length, 1);
  await page.locator('[data-key^="discard:"]').click();
  await refuse();
  await byKey(page, `trash:${id}`).click();
  await byKey(page, `forever:${id}`).click();
  await refuse();
  await byKey(page, "trash-project").click();
  await byKey(page, `forever:${ids["Селище"]}`).click();
  await refuse();
  await byKey(page, `restore:${ids["Селище"]}`).click();
  await byKey(page, `restore:${id}`).click();
  await page.locator('[data-key^="discard:"]').click();
  await page.check("#ask-agree");
  await page.click("#dialog [type=submit]");
  await closed(page);
  assert.deepEqual(await drafts(page), []);
});

test("без Web Locks «Продовжити» забирає чернетку лише після підтвердження в калькуляторі", async () => {
  await withoutLocks();
  const { page, ids } = await prepare([{ name: "Селище", calculations: [calc("Вулиця")] }]);
  const editor = await editElsewhere(ids["Вулиця"]);
  await page.reload();
  const before = await drafts(page), ask = async () => {
    await page.getByRole("link", { name: "Продовжити" }).click();
    await page.getByRole("button", { name: "Інші вкладки закрито, продовжити" }).waitFor();
    assert.match(await text(page, "#projectBar"), /не дає перевірити[\s\S]*Доти чернетку не буде змінено/);
    assert.deepEqual(await drafts(page), before);
  };
  await ask();
  await page.goBack();
  await page.waitForSelector(".project-note.draft");
  assert.deepEqual(await drafts(page), before);
  await editor.close({ runBeforeUnload: false });
  await ask();
  await page.getByRole("button", { name: "Інші вкладки закрито, продовжити" }).click();
  await page.waitForSelector("#projectBar h2");
  assert.equal(await page.inputValue("#flow"), "11");
  const [after] = await drafts(page);
  assert.notEqual(after.draftId, before[0].draftId);
  assert.deepEqual([after.items, after.editing], [before[0].items, before[0].editing]);
});

test("дві вкладки: чужа зміна поля не затирається, застаріле видалення не виконується", async () => {
  const { page, ids } = await prepare([{ name: "Селище", calculations: [calc("Вулиця")] }]);
  const second = await open(`${PAGE}#project=${ids["Селище"]}`);
  await second.fill("#project-code", "Друга вкладка");
  // Після запису сторінка перемальовується. Чекаємо на це, щоб далі друга вкладка справді показувала старий стан.
  await second.evaluate(() => { document.getElementById("fieldState").dataset.old = "1"; });
  await second.keyboard.press("Tab");
  await second.waitForFunction(() => { const x = document.getElementById("fieldState"); return !x.dataset.old && x.textContent === "Зміни збережено."; });
  await page.evaluate(() => { const x = document.getElementById("project-code"); x.value = "Перша вкладка"; x.dispatchEvent(new Event("change")); });
  await page.waitForSelector("#project-code[aria-invalid]");
  assert.match(await text(page, "#project-code-error"), /змінено в іншій вкладці.*«Друга вкладка»/);
  assert.equal(await page.inputValue("#project-code"), "Перша вкладка");
  const code = (id) => store(page, "async (s, id) => (await s.getProject(id)).project.code", id);
  assert.equal(await code(ids["Селище"]), "Друга вкладка");
  await page.getByRole("button", { name: "Повторити запис" }).click();
  await page.waitForFunction(() => document.getElementById("fieldState").textContent === "Зміни збережено.");
  assert.equal(await code(ids["Селище"]), "Перша вкладка");
  // Друга вкладка ще показує старий стан.
  await second.evaluate(() => document.querySelector('[data-key="trash-project"]').click());
  await said(second, "вже змінено в іншій вкладці".replace("вже", "уже"));
  assert.equal((await everything(page))[0][1], false);
  assert.equal(await second.inputValue("#project-code"), "Перша вкладка", "показано актуальні дані");
});

test("код у назвах, коментарях і файлі показується як текст", async () => {
  const bad = structuredClone(one), item = bad.items[0];
  item.title = item.status = item.notes = item.adopted.pipe = PAYLOAD;
  item.warnings = [{ cls: "bad", text: PAYLOAD }];
  item.infos = item.sources = [PAYLOAD];
  item.rows = [[PAYLOAD, PAYLOAD]];
  item.checks = item.checks.map((x) => ({ ...x, label: PAYLOAD, title: PAYLOAD, detail: PAYLOAD, source: PAYLOAD }));
  bad.table.rows[0] = bad.table.rows[0].map(() => PAYLOAD);
  bad.table.columns[0].title = PAYLOAD;
  bad.summary.values = [{ key: "H", label: PAYLOAD, text: PAYLOAD, unit: PAYLOAD }];
  bad.datasets[0].id = PAYLOAD;
  const { page, ids } = await prepare([{ name: PAYLOAD, code: PAYLOAD, note: PAYLOAD, calculations: [calc(PAYLOAD, bad, { object: PAYLOAD, system: PAYLOAD, comment: PAYLOAD })] }]);
  const id = await store(page, "async (s) => (await s.getProject((await s.listProjects())[0].id)).calculations[0].id");
  assert.ok(ids[PAYLOAD]);
  const visit = async () => {
    assert.ok((await text(page, "main")).includes("<img src=x"));
    await byKey(page, `labels:${id}`).click();
    await inDialog(page, "Скасувати").click();
    await byKey(page, `history:${id}`).click();
    await inDialog(page, "Переглянути").click();
    await page.waitForSelector("#dialog .sheet");
    assert.ok((await page.textContent("#dialog")).split("<img src=x").length > 10);
    await inDialog(page, "Закрити").click();
  };
  await visit();
  await byKey(page, "export").click();
  const file = await save(page, () => page.click("#dialog [type=submit]"));
  await byKey(page, `trash:${id}`).click();
  await said(page, "перенесено в кошик");
  await byKey(page, "trash-project").click();
  await page.waitForFunction(() => document.getElementById("project").hidden);
  await choose(page, file.path);
  await said(page, "З файла додано 1 проєкт");
  assert.equal(await page.evaluate(() => window.hacked), undefined);
  assert.equal(await page.locator("main img, main script, #dialog img, #dialog script").count(), 0);
});

test("сховище недоступне або закрите: сторінка пояснює й не вдає збереження", async () => {
  const blocked = await context.newPage();
  blocked.on("pageerror", (e) => errors.push(e.message));
  await blocked.addInitScript(() => { Object.defineProperty(window, "indexedDB", { value: { open() { throw new DOMException("ні", "SecurityError"); } } }); });
  await blocked.goto(PAGE);
  await said(blocked, "Браузер не дозволяє зберігати проєкти");
  for (const id of ["newProject", "openFile", "saveAll"]) assert.ok(await blocked.isDisabled("#" + id));
  await blocked.close();
  // Новіша версія сайту в іншій вкладці просить звільнити базу; введене поле спершу записується.
  const { page, ids } = await prepare([{ name: "Селище" }]), other = await open(ORIGIN + "/about.html");
  await page.fill("#project-code", "Щойно введено");
  const saved = await other.evaluate((id) => new Promise((resolve, reject) => {
    const request = indexedDB.open("vk-projects", 2);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => { const get = request.result.transaction("projects").objectStore("projects").get(id); get.onsuccess = () => resolve(get.result.code); };
  }), ids["Селище"]);
  assert.equal(saved, "Щойно введено");
  await said(page, "Оновіть сторінку");
  assert.ok(await page.isDisabled("#newProject"));
});

test("помилка запису: текст лишається в полі, «збережено» не з'являється", async () => {
  const { page, ids } = await prepare([{ name: "Селище", calculations: [calc("Вулиця")] }]);
  await page.evaluate(() => { const put = IDBObjectStore.prototype.put; window.repair = () => { IDBObjectStore.prototype.put = put; }; IDBObjectStore.prototype.put = () => { throw new DOMException("немає місця", "QuotaExceededError"); }; });
  await page.fill("#project-code", "Нове");
  await page.keyboard.press("Tab");
  await page.waitForSelector("#project-code[aria-invalid]");
  assert.match(await text(page, "#project-code-error"), /не вистачає місця/);
  assert.equal(await page.inputValue("#project-code"), "Нове");
  assert.match(await text(page, "#fieldState"), /Не все збережено/);
  await page.evaluate(() => window.repair());
  await page.getByRole("button", { name: "Повторити запис" }).click();
  await page.waitForFunction(() => document.getElementById("fieldState").textContent === "Зміни збережено.");
  assert.equal(await store(page, "async (s, id) => (await s.getProject(id)).project.code", ids["Селище"]), "Нове");
});

for (const width of [390, 768, 1024, 1366]) test(`сторінка вміщується на ширині ${width}, кнопки й вікна доступні`, async () => {
  const long = "Дуже-довга-назва-без-пробілів-".repeat(8);
  const { page, ids } = await prepare([{ name: long, calculations: [calc(long.slice(0, 200), two, { object: long, system: long, more: [{ snapshot: one }] }), calc("Коротка")] }]);
  await page.setViewportSize({ width, height: 844 });
  const fits = async (where) => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), where);
  await fits("список");
  for (const x of await page.locator(".calcs .btn").all()) { const box = await x.boundingBox(); assert.ok(box.x >= 0 && box.x + box.width <= width, "кнопка в межах екрана"); }
  await byKey(page, `history:${ids[long.slice(0, 200)]}`).click();
  await page.waitForSelector("#dialog .revisions li");
  const inside = () => page.evaluate(() => { const x = document.getElementById("dialog"); return x.scrollWidth <= x.clientWidth && x.getBoundingClientRect().right <= innerWidth; });
  assert.ok(await inside(), "історія");
  await page.locator("#dialog").getByRole("button", { name: "Переглянути" }).last().click();
  await page.waitForSelector("#dialog .sheet");
  assert.ok(await inside(), "перегляд редакції");
  await page.keyboard.press("Escape");
  await closed(page);
  await fits("після вікна");
});
