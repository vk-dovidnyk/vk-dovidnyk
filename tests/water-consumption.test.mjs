// Водоспоживання в браузері: застереження на межах таблиць А.5–А.9 і незмінність чисел.
// Сторінка завантажує таблиці через fetch, тому тест піднімає маленький локальний сервер.
// Запуск: node --test tests/water-consumption.test.mjs
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { extname } from "node:path";

const { chromium } = createRequire(import.meta.url)("playwright");
const root = new URL("../", import.meta.url);
const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".woff2": "font/woff2" };
let browser, server, base;

before(async () => {
  server = createServer(async (req, res) => {
    try {
      const path = new URL(req.url, "http://localhost").pathname;
      const body = await readFile(new URL("." + path, root));
      res.writeHead(200, { "content-type": types[extname(path)] ?? "application/octet-stream" }).end(body);
    } catch { res.writeHead(404).end(); }
  });
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  base = `http://127.0.0.1:${server.address().port}/`;
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); server?.close(); });

async function open() {
  const page = await browser.newPage({ viewport: { width: 1366, height: 900 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(base + "calculators/water-consumption-dbn-64.html");
  await page.waitForFunction(() => document.querySelector("#a5Doubts table"));
  // Рахує один споживач заново: код, кількість, тривалість, кліматичний район.
  const add = async (code, quantity, hours = "", climate = "2") => {
    await page.click("#clear");
    await page.selectOption("#climate", climate);
    await page.selectOption("#consumer", String(code));
    await page.fill("#qty", String(quantity));
    await page.fill("#duration", String(hours));
    await page.click("#add");
    return { notes: await page.evaluate(() => document.getElementById("edgeNote").textContent + " " + document.getElementById("tableNotes").textContent), method: await page.textContent("#peakRows td:nth-child(2)"), hour: await page.textContent("#peakTotalM3h"), second: await page.textContent("#peakTotalLs") };
  };
  return { page, errors, add };
}

test("таблиця А.5: менше 4 і понад 80 л/год видно, рівно 4 і 80 без застереження", async () => {
  const { page, errors, add } = await open();
  const marked = () => page.locator(".flows .edge").evaluateAll((all) => all.map((x) => x.id));
  let r = await add(26, 100, 5); // 20 л / 5 год = 4 рівно; гаряча 8 / 5 = 1,6
  assert.match(r.notes, /менша за 4 л\/год/);
  assert.doesNotMatch(r.notes, /загальна 4 л\/год/);
  assert.match(r.notes, /гаряча 1,6 л\/год/);
  assert.match(r.method, /крайній стовпець/);
  assert.match(await page.textContent("#edgeNote strong"), /нормою не підтверджено/);
  assert.deepEqual(await marked(), ["peakHotLs", "peakColdLs", "peakHotM3h", "peakColdM3h", "minHotM3h", "minColdM3h"]); // загальна рівно 4
  await page.selectOption("#sumMethod", "ordinary");
  r = await add(48, 10); // 360 / 3 = 120; гаряча 240 / 3 = 80 рівно
  assert.match(r.notes, /більша за 80 л\/год.*загальна 120 л\/год/);
  assert.deepEqual(await marked(), ["peakTotalLs", "peakTotalM3h", "minTotalM3h"]);
  assert.doesNotMatch(r.notes, /гаряча/);
  assert.match(await page.textContent("#quick"), /Поза межами А\.5/);
  r = await add(48, 10, 6); // 60, 40 і 20 л/год: усе в межах таблиці
  assert.doesNotMatch(r.notes, /менша за 4|більша за 80/);
  assert.equal(r.method, "А.5");
  assert.deepEqual(await marked(), []);
  assert.equal(await page.textContent("#edgeNote"), "");
  await page.selectOption("#sumMethod", "dbn");
  await add(48, 10);
  assert.match(await page.textContent("#edgeNote"), /Уся група разом, загальна 120 л\/год/);
  assert.deepEqual(errors, []);
  await page.close();
});

test("житло: таблиці ДБН, інтерпольовані набори й норми до 150 л/добу підписано по-різному", async () => {
  const { page, add } = await open();
  // [код, район, норма, підпис]
  for (const [code, climate, norm, method] of [[3, "1", 150, "А.6"], [3, "2", 170, "інтерполяція А.6–А.7 (170 л/добу)"], [4, "1", 210, "А.7"], [4, "2", 235, "інтерполяція А.7–А.8 (235 л/добу)"],
    [5, "1", 230, "інтерполяція А.7–А.8 (230 л/добу)"], [5, "2", 260, "інтерполяція А.8–А.9 (260 л/добу)"], [6, "1", 250, "А.8"], [6, "2", 285, "А.9"], [1, "2", 110, "А.6 (150 л/добу)"]]) {
    const r = await add(code, 100, "", climate);
    assert.equal(r.method, method, `норма ${norm}`);
    assert.equal(/Проміжний набір, а не таблиця ДБН/.test(r.notes), method.startsWith("і"), `норма ${norm}`);
    assert.equal(/Норма менша за 150/.test(r.notes), norm < 150, `норма ${norm}`);
  }
  await page.close();
});

test("А.8 для одного мешканця: надруковане 9,35 із застереженням", async () => {
  const { page, add } = await open();
  let r = await add(6, 1, "", "1");
  assert.equal(r.hour, "9,35");
  assert.match(r.notes, /надруковано 9,35/);
  r = await add(6, 4, "", "1");
  assert.equal(r.hour, "0,37"); // друкована таблиця А.8, U = 4
  assert.doesNotMatch(r.notes, /9,35/);
  await page.close();
});

test("клітинки А.5, що потребують уточнення, позначено", async () => {
  const { page, add } = await open();
  let r = await add(20, 5000, 1); // 60 л/год, N = 5000
  assert.equal(r.hour, "393");
  assert.match(r.notes, /у калькуляторі 393, у ДБН надруковано 395, розбіжність джерел не вирішено/);
  r = await add(22, 100, 1); // 40 л/год, N = 100
  assert.equal(r.second, "3,34");
  assert.match(r.notes, /число 3,34 менше за сусіднє 3,37/);
  assert.equal(await page.locator("#a5Doubts tbody tr").count(), 8);
  await page.close();
});

test("T = 24 год для житла позначено як припущення, його можна змінити", async () => {
  const { page, add } = await open();
  const t = () => page.textContent("#rows td:nth-child(11)");
  let r = await add(6, 100);
  assert.match(r.notes, /T = 24 год для житла є припущенням/);
  assert.equal(await t(), "24*");
  r = await add(6, 100, 20);
  assert.doesNotMatch(r.notes, /припущенням/);
  assert.equal(await t(), "20");
  await page.close();
});

/* ---------- Кліматичний район за місцем ---------- */

const PLACE = { uzhhorod: "UA21100230010016545" };
const flows = (page) => page.locator("#peakRows, .flows, #rows").allInnerTexts();
async function pick(page, query, name) {
  await page.evaluate(() => { document.getElementById("siteMore").open = true; });
  await page.fill("#siteSearch", query);
  const found = page.locator("#siteList button", { hasText: name }).first();
  await found.click();
  await page.waitForFunction((x) => document.getElementById("siteNow").textContent.startsWith(x), name);
}

test("район за місцем: I, II, IIIА, IIIБ потрапляють у потрібний стовпець, вихідний район не змінюється сам", async () => {
  const { page, errors } = await open();
  assert.equal(await page.inputValue("#climate"), "2");
  assert.equal(await page.textContent("#siteNow"), "не вибрано");
  // Райони з рисунка норми, стовпці з таблиць А.1 і А.2.
  for (const [query, name, zone, row] of [["Київ", "Київ", "I", "1"], ["Одеса", "Одеса", "II", "2"], ["Івано-Франківськ", "Івано-Франківськ", "IIIА", "3"], ["Ужгород", "Ужгород", "IIIБ", "3"]]) {
    await pick(page, query, name);
    assert.equal(await page.textContent("#siteNow"), `${name}, район ${zone}`);
    assert.equal(await page.inputValue("#climate"), row, name);
    assert.match(await page.textContent("#siteStatus"), /Визначено за схематичною картою/);
    assert.match(await page.textContent("#siteSource"), /ДСТУ-Н Б В\.1\.1-27:2010.*GEO-ARCH-CLIMATE, дані частково перевірено/);
  }
  assert.match(await page.textContent("#siteStatus"), /це стовпець району III\./);
  await page.close();
  assert.deepEqual(errors, []);
});

test("район за місцем дає ті самі витрати, що й той самий район, вибраний у полі", async () => {
  const { page, add } = await open();
  await add(8, 100, "", "3");
  const manual = await flows(page);
  // Таблиця А.2: 140 л/добу × 1,15 для III району × 100 мешканців = 16,1 м³ за середню добу.
  assert.match(manual.join(" "), /\s16,1\s/);
  await page.reload();
  await page.waitForFunction(() => document.querySelector("#a5Doubts table"));
  await page.click("#clear");
  await page.selectOption("#consumer", "8");
  await page.fill("#qty", "100");
  await page.click("#add");
  const second = await flows(page);
  await pick(page, "Ужгород", "Ужгород");
  assert.deepEqual(await flows(page), manual);
  assert.notDeepEqual(second, manual);
  assert.match(await page.textContent("#conditions"), /Кліматичний район III за місцем: Ужгород, район IIIБ, за схематичною картою/);
  // Ручна зміна видна, повернути район можна однією кнопкою.
  await page.selectOption("#climate", "1");
  assert.match(await page.textContent("#conditions"), /Кліматичний район I, змінено вручну/);
  assert.match(await page.textContent("#siteStatus"), /У полі стоїть район I: змінено вручну/);
  await page.getByRole("button", { name: "Повернути район III" }).click();
  assert.deepEqual(await flows(page), manual);
  await page.close();
});

test("біля межі район вибирає інженер, для району V норм немає", async () => {
  const { page, errors } = await open();
  await pick(page, "Галич, Івано", "Галич");
  assert.equal(await page.textContent("#siteNow"), "Галич: виберіть район");
  assert.equal(await page.inputValue("#climate"), "2", "без рішення інженера поле не змінюється");
  assert.match(await page.textContent("#siteStatus"), /До межі районів приблизно/);
  await page.getByRole("button", { name: "Район IIIА" }).click();
  assert.equal(await page.inputValue("#climate"), "3");
  assert.match(await page.textContent("#conditions"), /район IIIА, вибрано інженером/);
  await pick(page, "Сімферополь", "Сімферополь");
  await page.getByRole("button", { name: "Район V", exact: true }).click();
  assert.equal(await page.inputValue("#climate"), "3", "для району V стовпця немає, тому поле не змінено");
  assert.match(await page.textContent("#siteStatus"), /Для району V у таблицях А\.1 і А\.2 норм немає/);
  await page.close();
  assert.deepEqual(errors, []);
});

test("місце з адреси: пункт, точка й рішення; на сервер нічого з цього не надсилається", async () => {
  const context = await browser.newContext(), page = await context.newPage(), asked = [];
  page.on("request", (x) => asked.push(x.url().split("#")[0]));
  const go = async (hash) => { await page.goto("about:blank"); await page.goto(base + "calculators/water-consumption-dbn-64.html" + hash); };
  await go(`#place=${PLACE.uzhhorod}`);
  await page.waitForFunction(() => document.getElementById("siteNow").textContent === "Ужгород, район IIIБ");
  // Точка біля лінії I–II важливіша за район, прочитаний для міста; рішення взято лише з наявних варіантів.
  // Район IIIБ самого Ужгорода лишається серед варіантів, бо координати йому суперечать.
  await go(`#place=${PLACE.uzhhorod}&point=48.45,32.26&set=arch-climate:I`);
  await page.waitForFunction(() => document.getElementById("siteNow").textContent === "Ужгород, район I");
  assert.equal(await page.inputValue("#climate"), "1");
  await go(`#place=${PLACE.uzhhorod}&point=48.45,32.26&set=arch-climate:IV`);
  await page.waitForFunction(() => document.getElementById("siteNow").textContent === "Ужгород: виберіть район");
  assert.equal(await page.inputValue("#climate"), "2");
  await go("#place=<img src=x onerror=alert(1)>");
  await page.waitForFunction(() => document.getElementById("siteStatus").textContent.includes("немає в довіднику"));
  assert.ok(asked.every((x) => !/UA21|48\.45|place=/.test(x)));
  await context.close();
});

test("місто з рисунка норми й точка в іншому районі: обидва райони, без рішення поле не змінюється", async () => {
  const context = await browser.newContext(), page = await context.newPage(), errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const address = base + "calculators/water-consumption-dbn-64.html", now = (text) => page.waitForFunction((x) => document.getElementById("siteNow").textContent === x, text);
  const choices = () => page.locator("#siteChoice button").allTextContents(), move = (hash) => page.evaluate((x) => { location.hash = x; }, hash);
  // Ужгород на рисунку в IIIБ. Точка в районі II, далеко від меж.
  await page.goto(`${address}#place=${PLACE.uzhhorod}&point=47,33`);
  await now("Ужгород: виберіть район");
  assert.equal(await page.inputValue("#climate"), "2");
  assert.deepEqual(await choices(), ["Район II", "Район IIIБ"]);
  assert.match(await page.textContent("#siteStatus"), /Суперечність: за координатами точки будівництва II, а для міста Ужгород на рисунку норми IIIБ\..*Точка будівництва: 47,0000; 33,0000\..*У полі лишився район II, для цього місця його не визначено/);
  assert.match(await page.textContent("#conditions"), /для місця Ужгород район не визначено/);
  await page.getByRole("button", { name: "Район IIIБ" }).click();
  assert.equal(await page.inputValue("#climate"), "3");
  assert.match(await page.textContent("#conditions"), /район IIIБ, вибрано інженером, за координатами точки будівництва/);
  // Зміна координат скасовує попереднє рішення: воно стосувалося іншої точки.
  await move(`#place=${PLACE.uzhhorod}&point=48.62,22.3`);
  await now("Ужгород, район IIIБ");
  assert.deepEqual(await choices(), []);
  assert.match(await page.textContent("#siteStatus"), /Визначено за схематичною картою, за координатами точки будівництва/);
  await move(`#place=${PLACE.uzhhorod}`);
  await page.waitForFunction(() => document.getElementById("siteStatus").textContent.includes("прочитано з рисунка норми для міста"));
  assert.equal(await page.inputValue("#climate"), "3");
  assert.deepEqual(errors, []);
  await context.close();
});

test("район V: з адреси, вручну та після зміни координат поле не змінюється", async () => {
  const context = await browser.newContext(), page = await context.newPage(), errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const address = base + "calculators/water-consumption-dbn-64.html", crimea = "UA01160330010074014", now = (text) => page.waitForFunction((x) => document.getElementById("siteNow").textContent === x, text);
  const move = (hash) => page.evaluate((x) => { location.hash = x; }, hash), status = () => page.textContent("#siteStatus");
  await page.goto(`${address}#place=${crimea}&point=44.75,34.35&set=arch-climate:V`);
  await now("Сімферополь, район V");
  assert.equal(await page.inputValue("#climate"), "2");
  assert.match(await status(), /Для району V у таблицях А\.1 і А\.2 норм немає, тому поле не змінено.*У полі лишився район II, для цього місця його не визначено/);
  assert.match(await page.textContent("#conditions"), /Кліматичний район II; для місця Сімферополь район V, норм для нього немає/);
  assert.equal(await page.getByRole("button", { name: /^Повернути/ }).count(), 0, "повертати немає до чого");
  // Ручний вибір можливий, район V його не перезаписує.
  await page.selectOption("#climate", "4");
  assert.match(await status(), /У полі лишився район IV/);
  // Інша точка, район II: звичайне визначення. Потім знову V: у полі те, що було, з поясненням.
  await move(`#place=${crimea}&point=45.6,34.0`);
  await now("Сімферополь, район II");
  assert.equal(await page.inputValue("#climate"), "2");
  await page.selectOption("#climate", "1");
  await page.getByRole("button", { name: "Повернути район II" }).click();
  assert.equal(await page.inputValue("#climate"), "2");
  await move(`#place=${crimea}&point=44.75,34.35&set=arch-climate:V`);
  await now("Сімферополь, район V");
  assert.equal(await page.inputValue("#climate"), "2");
  // Для тієї самої точки можна вибрати IV: поле отримує стовпець IV.
  await page.getByRole("button", { name: "Район IV", exact: true }).click();
  assert.equal(await page.inputValue("#climate"), "4");
  assert.deepEqual(errors, []);
  await context.close();
});
