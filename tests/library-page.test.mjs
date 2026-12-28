// Сторінка «Моя бібліотека» (library.html): каталог із файла, пошук, фільтри, посилання, зіпсовані файли, мережева ізоляція.
// Усі назви вигадані або загальновідомі. Потрібен Playwright. Запуск: node --test tests/library-page.test.mjs
// Інший браузер: BROWSER=firefox або BROWSER=webkit перед командою.
import test, { after, afterEach, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { extname } from "node:path";

const engine = createRequire(import.meta.url)("playwright")[process.env.BROWSER || "chromium"];
const root = new URL("../", import.meta.url);
const ORIGIN = "https://library.test", PAGE = ORIGIN + "/library.html";
const PAYLOAD = `"'><img src=x onerror="window.hacked=1"><script>window.hacked=1</script>`;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".woff2": "font/woff2" };
const FOLDER = "https://drive.google.com/drive/folders/umovna-teka", FILE = "https://drive.google.com/file/d/umovnyi-1/view";
const item = (id, title, rest = {}) => ({ id, title, section: "Книги та довідники", fileName: `${title}.pdf`, ...rest });
const ITEMS = [
  item("1", "ДБН В.2.5-74:2013 Водопостачання", { section: "Нормативні документи", topics: ["Водопостачання"], status: "valid", statusCheckedAt: "2026-12-28", driveUrl: FILE }),
  item("2", "Таблицы для гидравлического расчета водопроводных труб", { author: "Шевелев Ф. А., Шевелев А. Ф.", topics: ["Водопостачання", "Гідравліка"] }),
  item("3", "Об'єднані \"умовні\" мережі", { author: "Ткачук О. А.", year: "2010", topics: ["Каналізація"], keywords: ["дощоприймач"] }),
  item("4", "СНиП 2.04.02-84", { section: "Архівні редакції", status: "replaced", replacedBy: "ДБН В.2.5-74:2013" }),
  item("5", "ГОСТ умовний", { section: "Нормативні документи", status: "unknown" }),
];
const catalog = (rest = {}) => ({ format: "vk-library", version: 1, createdAt: "2026-12-28T10:00:00Z", folderUrl: FOLDER, items: ITEMS, ...rest });
let browser, context, requests, errors;

before(async () => { browser = await engine.launch(); });
after(async () => { await browser?.close(); });
async function newContext(options = {}) {
  const made = await browser.newContext({ viewport: { width: 1366, height: 900 }, locale: "uk-UA", timezoneId: "Europe/Kyiv", ...options });
  made.setDefaultTimeout(10000);
  made.on("request", (x) => requests.push(x.url()));
  await made.route("**/*", (route) => {
    const { origin, pathname } = new URL(route.request().url());
    if (origin !== ORIGIN) return route.abort();
    const file = new URL("." + pathname, root);
    return existsSync(file) ? route.fulfill({ contentType: TYPES[extname(pathname)] ?? "text/plain", body: readFileSync(file) }) : route.fulfill({ status: 404, body: "" });
  });
  return made;
}
beforeEach(async () => { requests = []; errors = []; context = await newContext(); });
afterEach(async () => {
  await context.close();
  assert.deepEqual(errors, []);
  assert.deepEqual(requests.filter((x) => !x.startsWith(ORIGIN + "/")), [], "запити на інші адреси");
});

async function open(from = context) {
  const page = await from.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(PAGE);
  await page.waitForFunction(() => !document.getElementById("start").hidden || !document.getElementById("catalog").hidden);
  return page;
}
async function load(page, content) {
  await page.evaluate(() => { document.getElementById("noticeText").textContent = ""; });
  await page.setInputFiles("#fileInput", { name: "umovnyi.vk-library.json", mimeType: "application/json", buffer: Buffer.from(typeof content === "string" ? content : JSON.stringify(content)) });
  await page.waitForFunction(() => document.getElementById("noticeText").textContent);
  return page.textContent("#noticeText");
}
const titles = (page) => page.locator("#docs strong").allTextContents();
const find = async (page, text) => { await page.fill("#q", text); return (await titles(page)).map((t) => ITEMS.find((x) => x.title === t)?.id ?? t); };

test("перше відкриття: каталогу немає, є запрошення й пункт меню", async () => {
  const page = await open();
  assert.ok(await page.isVisible("#start [data-open]"));
  for (const id of ["#catalog", "#catalogHead", "#removeRow", "#folderSaved", "#notice"]) assert.ok(await page.isHidden(id), id);
  assert.equal(await page.locator("#menu [aria-current=page]").textContent(), "Моя бібліотека");
});

test("каталог із файла лишається після оновлення сторінки, посилання ведуть на Диск", async () => {
  const page = await open();
  assert.equal(await load(page, catalog()), "Каталог відкрито: 5 документів.");
  await page.reload();
  await page.waitForSelector("#docs li");
  assert.deepEqual(await titles(page), ITEMS.map((x) => x.title));
  assert.equal(await page.textContent("#about"), "Каталог від 28.12.2026 · 5 документів");
  assert.equal(await page.getAttribute("#catalogHead [data-folder]", "href"), FOLDER);
  const links = await page.locator("#docs a").evaluateAll((all) => all.map((a) => [a.href, a.target, a.rel]));
  assert.deepEqual(links[0], [FILE, "_blank", "noopener noreferrer"]);
  // Без прямого посилання: пошук Диска за назвою файла, лапки в назві не ламають запит.
  assert.equal(new URL(links[2][0]).searchParams.get("q"), `title:"Об'єднані  умовні  мережі.pdf"`);
  assert.equal(new URL(links[2][0]).origin + new URL(links[2][0]).pathname, "https://drive.google.com/drive/search");
  assert.ok(await page.isHidden("#start"));
});

test("пошук: частина слова, автор, шифр, рік, ключові слова й різне написання", async () => {
  const page = await open();
  await load(page, catalog());
  for (const [text, ids] of [
    ["шевел", ["2"]], ["Шевельов", ["2"]], ["ШЕВЕЛЁВ таблиц", ["2"]], ["гідравл", ["2"]], ["ткачук 2010", ["3"]],
    ["обєднані", ["3"]], ["об’єдн", ["3"]], ["дощоприймач", ["3"]], ["2.5-74", ["1"]], ["B.2.5–74", ["1"]], ["немає такого", []],
  ]) assert.deepEqual(await find(page, text), ids, text);
  assert.match(await page.textContent("#found"), /Нічого не знайдено/);
  await page.fill("#q", "Шевельов");
  assert.deepEqual(await page.locator("#docs mark").allTextContents(), ["Шевелев", "Шевелев"], "підсвічено саме прізвище");
  await page.fill("#q", "");
  assert.equal((await titles(page)).length, 5);
});

test("фільтри: розділ, тема, нечинні й архівні", async () => {
  const page = await open();
  await load(page, catalog());
  await page.selectOption("#section", "Нормативні документи");
  assert.deepEqual(await titles(page), [ITEMS[0].title, ITEMS[4].title]);
  await page.selectOption("#topic", "Водопостачання");
  assert.deepEqual(await titles(page), [ITEMS[0].title]);
  await page.selectOption("#section", "");
  assert.deepEqual(await titles(page), [ITEMS[0].title, ITEMS[1].title]);
  await page.selectOption("#topic", "");
  await page.uncheck("#old");
  assert.equal((await titles(page)).includes("СНиП 2.04.02-84"), false);
  assert.equal(await page.textContent("#found"), "Знайдено: 4");
});

test("чинність: показано статус і дату звірки, а для книг нічого", async () => {
  const page = await open();
  await load(page, catalog());
  assert.deepEqual(await page.locator("#docs .state").allTextContents(), ["Чиннийперевірено 28.12.2026", "", "", "Замінено: ДБН В.2.5-74:2013", "Чинність не перевірено"]);
});

test("зіпсований файл відхилено з поясненням, попередній каталог лишився", async () => {
  const page = await open();
  await load(page, catalog());
  const broken = (x) => catalog({ items: [ITEMS[0], x] });
  for (const [content, expected] of [
    ["{", /пошкоджений/], ["null", /не файл каталогу/], [{ format: "vk-project" }, /не файл каталогу/], [catalog({ version: 2 }), /іншу версію/],
    [catalog({ createdAt: "учора" }), /дати створення/], [catalog({ items: [] }), /жодного документа/], [catalog({ items: {} }), /жодного документа/],
    [broken(null), /№ 2 .*пошкоджено/], [broken(item("1", "Повтор")), /№ 2 .*повторюється id/], [broken(item("6", " ")), /порожнє поле title/],
    [broken(item("6", "А", { author: 5 })), /поле author/], [broken(item("6", "А", { topics: "вода" })), /поле topics/], [broken(item("6", "А", { status: "ok" })), /невідомий status/],
    [broken(item("6", "А", { statusCheckedAt: "28.12.2026" })), /statusCheckedAt/], [broken(item("6", "А".repeat(1001))), /поле title/], [" ".repeat(5 * 1024 * 1024 + 1), /більший за 5 МБ/],
  ]) {
    const text = await load(page, content);
    assert.match(text, expected);
    assert.match(text, /Попередній каталог лишився без змін/);
  }
  await page.reload();
  await page.waitForSelector("#docs li");
  assert.equal((await titles(page)).length, 5);
});

test("чужі посилання відкинуто, код у назвах показано як текст", async () => {
  const page = await open();
  const bad = ["javascript:window.hacked=1", "http://drive.google.com/x", "https://drive.google.com.evil.test/x", "https://evil.test/", "https://a:b@drive.google.com/x", 5];
  const text = await load(page, catalog({ folderUrl: "https://evil.test/", items: bad.map((driveUrl, i) => item(String(i), PAYLOAD, { author: PAYLOAD, topics: [PAYLOAD], section: PAYLOAD, status: "replaced", replacedBy: PAYLOAD, driveUrl })) }));
  assert.match(text, /не на Google Диск: 7\./);
  assert.ok((await page.locator("#docs a").evaluateAll((all) => all.map((a) => a.href))).every((x) => x.startsWith("https://drive.google.com/drive/search?q=")));
  assert.ok(await page.isHidden("#catalogHead [data-folder]"));
  await page.fill("#q", "onerror");
  assert.equal((await titles(page))[0], PAYLOAD);
  assert.equal(await page.locator("#docs img, #docs script").count(), 0);
  assert.equal(await page.evaluate(() => window.hacked), undefined);
});

test("оновлення каталогу замінює попередній і не губить посилання на теку", async () => {
  const page = await open();
  await page.fill("#folder", "https://example.com/");
  await page.click("#folderForm button");
  assert.match(await page.textContent("#folderError"), /https:\/\/drive\.google\.com/);
  await page.fill("#folder", FOLDER);
  await page.click("#folderForm button");
  await page.waitForSelector("#notice:not([hidden])");
  await page.reload();
  await page.waitForSelector("#folderSaved:not([hidden])");
  assert.equal(await page.getAttribute("#folderSaved [data-folder]", "href"), FOLDER);
  await load(page, catalog({ folderUrl: undefined }));
  assert.equal(await load(page, catalog({ folderUrl: undefined, items: ITEMS.slice(0, 2) })), "Каталог оновлено: 2 документи.");
  assert.equal(await page.getAttribute("#catalogHead [data-folder]", "href"), FOLDER);
  assert.equal((await titles(page)).length, 2);
});

test("каталог можна прибрати з браузера", async () => {
  const page = await open();
  await load(page, catalog());
  await page.click("#remove");
  await page.click("#dialog button:has-text('Скасувати')");
  assert.ok(await page.isVisible("#catalog"));
  await page.click("#remove");
  await page.click("#dialog button:has-text('Прибрати')");
  await page.waitForFunction(() => /прибрано/.test(document.getElementById("noticeText").textContent));
  await page.reload();
  await page.waitForSelector("#start:not([hidden])");
  assert.ok(await page.isHidden("#catalog"));
  assert.ok(await page.isVisible("#folderForm"));
});

test("20 000 документів: показ частинами, фокус переходить до наступної частини", async () => {
  const page = await open();
  await load(page, catalog({ items: Array.from({ length: 20000 }, (_, i) => item(String(i), `Том ${i}`)) }));
  assert.equal((await titles(page)).length, 100);
  await page.click("#more");
  assert.equal((await titles(page)).length, 200);
  assert.equal(await page.evaluate(() => document.activeElement.querySelector("strong")?.textContent), "Том 100");
  await page.fill("#q", "том 19999");
  assert.deepEqual(await titles(page), ["Том 19999"]);
  assert.ok(await page.isHidden("#more"));
  assert.match(await load(page, catalog({ items: Array.from({ length: 20001 }, (_, i) => item(String(i), "А")) })), /понад 20000/);
});

test("недоступне сховище: каталог працює, а сторінка про це попереджає", async () => {
  await context.addInitScript(() => { Object.defineProperty(window, "indexedDB", { value: { open() { throw new Error("немає"); } } }); });
  const page = await open();
  assert.match(await page.textContent("#noticeText"), /не дає прочитати/);
  assert.match(await load(page, catalog()), /5 документів\. Браузер не дозволив це зберегти/);
  assert.equal((await titles(page)).length, 5);
});

for (const width of [390, 768, 1366]) test(`ширина екрана ${width}: нічого не виходить за край`, async () => {
  const narrow = await newContext({ viewport: { width, height: 800 } });
  const page = await open(narrow);
  const fits = async () => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await fits();
  await load(page, catalog({ items: [...ITEMS, item("6", "Дужедовгеслово".repeat(12), { author: "Ш".repeat(120), status: "replaced", replacedBy: "Я".repeat(60) })] }));
  await fits();
  await narrow.close();
});
