// Сторінка «Моя бібліотека» (library.html, assets/library.js): каталог із файла, пошук, фільтри, порядок, статуси, посилання,
// зіпсовані файли, резервний файл, стирання даних, кілька вкладок, мережева ізоляція.
// Усі назви вигадані або загальновідомі. Потрібен Playwright. Запуск: node --test tests/library-page.test.mjs
// Інший браузер: BROWSER=firefox або BROWSER=webkit перед командою.
import test, { after, afterEach, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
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
  item("1", "ДБН В.2.5-74:2013 Водопостачання", { section: "Нормативні документи", topics: ["Водопостачання"], year: "2013", validity: "valid", validityCheckedAt: "2026-12-28", edition: "Без Зміни № 1", editionStatus: "discrepancies", editionCheckedAt: "2026-12-27", officialUrl: "https://e-construction.gov.ua/umovna", access: "public", pages: 120, sizeBytes: 4200000, driveUrl: FILE }),
  item("2", "Таблицы для гидравлического расчета водопроводных труб", { author: "Шевелев Ф. А., Шевелев А. Ф.", topics: ["Водопостачання", "Гідравліка"] }),
  item("3", "Об'єднані \"умовні\" мережі", { author: "Ткачук О. А.", year: "2010", topics: ["Каналізація"], keywords: ["дощоприймач"] }),
  item("4", "СНиП 2.04.02-84", { section: "Архівні редакції", year: "1984", validity: "replaced", replacedBy: "ДБН В.2.5-74:2013" }),
  item("5", "ГОСТ умовний", { section: "Нормативні документи", validity: "unknown", editionStatus: "unverified" }),
];
const catalog = (rest = {}) => ({ format: "vk-library", version: 1, libraryId: "umovna-biblioteka", createdAt: "2026-12-28T10:00:00Z", folderUrl: FOLDER, items: ITEMS, ...rest });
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
  const links = await page.locator("#docs li > a").evaluateAll((all) => all.map((a) => [a.href, a.target, a.rel]));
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

test("чинність і перевірка редакції показані окремо, решта відомостей у розкривному блоці", async () => {
  const page = await open();
  await load(page, catalog());
  const states = await page.locator("#docs .state").evaluateAll((all) => all.map((x) => [...x.children].map((c) => c.textContent)));
  assert.deepEqual(states, [["Чинний", "перевірено 28.12.2026", "У редакції є розбіжності"], [], [], ["Замінено: ДБН В.2.5-74:2013"], ["Чинність невідома", "Редакцію файла не перевірено"]]);
  await page.locator("#docs summary").first().click();
  const facts = await page.locator("#docs dl").first().evaluate((dl) => Object.fromEntries([...dl.querySelectorAll("dt")].map((dt) => [dt.textContent, dt.nextElementSibling.textContent])));
  assert.deepEqual(facts, { "Редакція": "Без Зміни № 1", "Редакцію перевірено": "27.12.2026", "Теми": "Водопостачання", "Файл": "ДБН В.2.5-74:2013 Водопостачання.pdf · 120 с. · 4,2 МБ", "Доступ": "Публічний", "Офіційне джерело": "e-construction.gov.ua" });
  assert.equal(await page.locator("#docs dd a").first().getAttribute("rel"), "noopener noreferrer");
  await load(page, catalog({ items: [item("1", "Без дати", { validity: "valid" })] }));
  assert.match(await page.textContent("#docs .state"), /дату перевірки не вказано/);
});

test("порядок: назва, автор, рік, чинність; без значення в кінці", async () => {
  const page = await open();
  await load(page, catalog());
  const order = async (value) => { await page.selectOption("#sort", value); return (await titles(page)).map((t) => ITEMS.find((x) => x.title === t).id).join(""); };
  assert.equal(await order("title"), "51342"); // ГОСТ, ДБН, Об'єднані, СНиП, Таблицы
  assert.equal((await order("author")).slice(0, 2), "32");
  assert.equal((await order("newest")).slice(0, 3), "134");
  assert.equal((await order("oldest")).slice(0, 3), "431");
  assert.equal((await order("validity")).slice(0, 3), "154");
  assert.equal(await order(""), "12345");
  // Порядок діє разом із пошуком.
  await page.selectOption("#sort", "oldest");
  assert.deepEqual(await find(page, "74 2.0"), []);
  assert.deepEqual((await find(page, "2")).slice(0, 2), ["4", "3"]);
});

test("зіпсований файл відхилено з поясненням, попередній каталог лишився", async () => {
  const page = await open();
  await load(page, catalog());
  const broken = (x) => catalog({ items: [ITEMS[0], x] });
  for (const [content, expected] of [
    ["{", /пошкоджений/], ["null", /не файл каталогу/], [{ format: "vk-project" }, /не файл каталогу/], [catalog({ version: 2 }), /іншу версію/],
    [catalog({ libraryId: undefined }), /libraryId/], [catalog({ createdAt: "учора" }), /дати створення/], [catalog({ createdAt: "2026-02-31" }), /дати створення/], [catalog({ items: [] }), /жодного документа/], [catalog({ items: {} }), /жодного документа/],
    [broken(null), /№ 2 .*пошкоджено/], [broken(item("1", "Повтор")), /№ 2 .*повторюється id/], [broken(item("6", " ")), /порожнє поле title/],
    [broken(item("6", "А", { author: 5 })), /поле author/], [broken(item("6", "А", { topics: "вода" })), /поле topics/], [broken(item("6", "А", { validity: "ok" })), /невідоме значення validity/], [broken(item("6", "А", { editionStatus: "valid" })), /невідоме значення editionStatus/], [broken(item("6", "А", { access: "всім" })), /access/], [broken(item("6", "А", { year: "близько 1980" })), /рік/], [broken(item("6", "А", { pages: -1 })), /число pages/],
    [broken(item("6", "А", { validityCheckedAt: "28.12.2026" })), /validityCheckedAt/], [broken(item("6", "А".repeat(1001))), /поле title/], [" ".repeat(5 * 1024 * 1024 + 1), /більший за 5 МБ/],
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
  const text = await load(page, catalog({ folderUrl: "https://evil.test/", items: bad.map((driveUrl, i) => item(String(i), PAYLOAD, { author: PAYLOAD, topics: [PAYLOAD], section: PAYLOAD, validity: "replaced", replacedBy: PAYLOAD, edition: PAYLOAD, note: PAYLOAD, officialUrl: ["https://gov.ua.evil.test/", "https://evilgov.ua/", "javascript:1"][i % 3], driveUrl })) }));
  assert.match(text, /недозволених посилань: 13\./);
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
  assert.equal(await page.evaluate(() => VKLibrary.storage.load()), undefined, "у сховищі нічого не лишилося");
  assert.doesNotMatch(await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }])), /ДБН|drive/);
  assert.ok(await page.isHidden("#catalog"));
  assert.ok(await page.isVisible("#folderForm"));
});

test("резервний файл: нічого не губиться, його можна відкрити знову", async () => {
  const page = await open();
  await page.fill("#folder", FOLDER);
  await page.click("#folderForm button");
  await page.waitForSelector("#folderSaved:not([hidden])");
  // Поле, якого сторінка не знає, теж має лишитися.
  const source = catalog({ folderUrl: undefined, items: [...ITEMS, item("6", "З майбутнім полем", { cabinet: { role: "x" } })] });
  await load(page, source);
  await page.reload();
  await page.waitForSelector("#docs li");
  const [download] = await Promise.all([page.waitForEvent("download"), page.click("#saveFile")]);
  assert.equal(download.suggestedFilename(), "biblioteka-2026-12-28.vk-library.json");
  const text = readFileSync(await download.path(), "utf8");
  assert.deepEqual(JSON.parse(text), JSON.parse(JSON.stringify({ ...source, folderUrl: FOLDER })));
  await page.click("#remove");
  await page.click("#dialog button:has-text('Прибрати')");
  await page.waitForSelector("#start:not([hidden])");
  assert.equal(await load(page, text), "Каталог відкрито: 6 документів.");
  assert.equal(await page.getAttribute("#catalogHead [data-folder]", "href"), FOLDER);
});

test("дві вкладки показують той самий каталог, а каталог іншої бібліотеки названо окремо", async () => {
  const first = await open(), second = await open();
  await load(first, catalog());
  await second.waitForFunction(() => document.querySelectorAll("#docs li").length === 5);
  assert.match(await load(second, catalog({ libraryId: "insha", items: ITEMS.slice(0, 1) })), /іншої бібліотеки, попередній замінено: 1 документ\./);
  await first.waitForFunction(() => document.querySelectorAll("#docs li").length === 1);
  await first.click("#remove");
  await first.click("#dialog button:has-text('Прибрати')");
  await second.waitForSelector("#start:not([hidden])");
  assert.equal(await second.locator("#docs li").count(), 0);
});

test("умовний каталог для перегляду читається, у репозиторії немає справжніх посилань на файли", async () => {
  const text = readFileSync(new URL("tests/data/library/demo.vk-library.json", root), "utf8");
  assert.doesNotMatch(text, /\/d\/|folders\//);
  const page = await open();
  assert.equal(await load(page, text), "Каталог відкрито: 13 документів.");
});

test("сторінка бере поточну версію assets/library.js", () => {
  const hash = createHash("sha256").update(readFileSync(new URL("assets/library.js", root))).digest("hex").slice(0, 8);
  assert.ok(readFileSync(new URL("library.html", root), "utf8").includes(`assets/library.js?v=${hash}"`), `оновіть ?v= на ${hash}`);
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
  await load(page, catalog({ items: [...ITEMS, item("6", "Дужедовгеслово".repeat(12), { author: "Ш".repeat(120), validity: "replaced", editionStatus: "needs-review", edition: "Р".repeat(90), note: "П".repeat(200), replacedBy: "Я".repeat(60) })] }));
  await fits();
  await page.locator("#docs summary").last().click();
  await fits();
  await narrow.close();
});
