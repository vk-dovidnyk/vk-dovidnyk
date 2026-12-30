// Водоспоживання в браузері: застереження на межах таблиць А.5–А.9, введення змін, душових, поливу й басейну, місце, звіт PDF.
// Сторінка завантажує таблиці через fetch, тому тест піднімає маленький локальний сервер.
// Запуск: node --test tests/water-consumption.test.mjs; інший браузер: BROWSER=firefox або BROWSER=webkit.
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { extname } from "node:path";

const engine = createRequire(import.meta.url)("playwright")[process.env.BROWSER || "chromium"];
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
  browser = await engine.launch();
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
    return { notes: await page.evaluate(() => ["edgeNote", "tableNotes", "infoNotes"].map((id) => document.getElementById(id).textContent).join(" ")), method: await page.textContent("#peakRows td:nth-child(2)"), hour: await page.textContent("#peakTotalM3h"), second: await page.textContent("#peakTotalLs") };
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
  assert.match(r.method, /поза межами/);
  assert.match(await page.textContent("#edgeNote strong"), /нормою не підтверджено/);
  assert.deepEqual(await marked(), ["peakHotLs", "peakColdLs", "peakHotM3h", "peakColdM3h", "minHotM3h", "minColdM3h"]); // загальна рівно 4
  // Рішення Р4: число крайнього стовпця (1,1 л/с) є лише в довідковій частині застереження, а не в результаті.
  assert.equal(r.second, "1,1");
  assert.equal(await page.textContent("#peakHotLs"), "не визначено");
  assert.match(await page.textContent("#edgeNote"), /у підсумок не включено\. Лише довідково, за крайнім стовпцем 4 л\/год \(може бути завищено\): гаряча 1,1 л\/с і 2,38 м³\/год; холодна 0,85 л\/с/);
  r = await add(48, 10); // 360 / 3 = 120; гаряча 240 / 3 = 80 рівно
  assert.match(r.notes, /більша за 80 л\/год.*загальна 120 л\/год/);
  assert.deepEqual(await marked(), ["peakTotalLs", "peakTotalM3h", "minTotalM3h"]);
  assert.doesNotMatch(await page.textContent("#edgeNote"), /гаряча/);
  assert.equal(r.second, "не визначено");
  assert.match(await page.textContent("#quick"), /Поза межами А\.5/);
  r = await add(48, 10, 6); // 60, 40 і 20 л/год: усе в межах таблиці
  assert.doesNotMatch(r.notes, /менша за 4|більша за 80/);
  assert.equal(r.method, "А.5");
  assert.deepEqual(await marked(), []);
  assert.equal(await page.textContent("#edgeNote"), "");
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

test("про житло сказано лише тоді, коли воно вибране або є в розрахунку", async () => {
  const { page, add } = await open();
  const rules = () => page.evaluate(() => { document.getElementById("rulesMore").open = true; const seen = (id) => document.getElementById(id).checkVisibility(); return [seen("rulesMore") && document.getElementById("rulesNow").textContent, seen("residentialTable"), seen("rulesHint"), document.getElementById("conditions").textContent.replace(/^.*?II\.\s*/, "")]; });
  const printed = () => page.evaluate(() => { const t = document.createElement("div"); t.innerHTML = R.html(shot, "full", ""); return /Житло/.test(t.textContent); });
  await page.selectOption("#climate", "2");
  assert.deepEqual(await rules(), ["житло за А.6–А.9", true, false, ""], "у формі стоїть житловий будинок, але нічого ще не введено");
  await page.selectOption("#consumer", "52");
  assert.deepEqual(await rules(), ["максимальні витрати за таблицею А.5", false, true, "Максимальні витрати споживачів за таблицею А.5."], "у формі вибрано цех");
  await page.click('[data-kind="showers"]');
  assert.equal((await rules())[0], false, "для самих душових таблиці А.5–А.9 не діють");
  await page.click('[data-kind="consumer"]');
  await add(52, 100, "", "2");
  assert.deepEqual(await rules(), ["максимальні витрати за таблицею А.5", false, true, "Максимальні витрати споживачів за таблицею А.5."]);
  assert.equal(await printed(), false, "у звіті цеху житла немає");
  await page.selectOption("#consumer", "6"); await page.click("#add"); await page.selectOption("#consumer", "52");
  assert.deepEqual(await rules(), ["житло за А.6–А.9", true, false, "Житло за таблицями А.6–А.9, якщо споживачі лише мешканці з однією нормою."], "житло є в переліку");
  assert.equal(await printed(), true);
  await page.selectOption("#residentialTable", "A5");
  assert.deepEqual((await rules()).filter((x) => typeof x === "string"), ["житло за А.5", "Житло за таблицею А.5."]);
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
  assert.equal(await page.locator("#a5Doubts tbody tr").count(), 29); // п'ять розбіжностей, 21 підозріла клітинка А.5 і по одній в А.7, А.8, А.9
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
  assert.equal(await page.inputValue("#climate"), "2", "після оновлення сторінка чиста: Firefox сам не повертає старий вибір");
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

/* ---------- Методика 1.0: зміни, душові, полив, басейн, звіт ---------- */

const text = (page, id) => page.evaluate((x) => document.querySelector(x).textContent.replace(/\s+/g, " ").trim(), id);
const cells = (page, ids) => page.evaluate((all) => all.map((id) => document.getElementById(id).textContent), ids);
// Дві зміни цеху: 100 і 80 працівників, кожна 8 год.
async function twoShifts(page, first, second, devices = "") {
  await page.click('[data-kind="consumer"]');
  await page.selectOption("#consumer", "52");
  await page.click('[data-shifts="2x8"]');
  const rows = page.locator("#shifts .shift");
  await rows.nth(0).locator("[data-field=people]").fill("100"); await rows.nth(0).locator("[data-field=start]").fill(first);
  await rows.nth(1).locator("[data-field=people]").fill("80"); await rows.nth(1).locator("[data-field=start]").fill(second);
  if (devices) { await page.evaluate(() => { document.getElementById("devicesMore").open = true; }); await page.fill("#devices", devices); }
  await page.click("#add");
}
const SECOND = ["peakTotalLs", "peakHotLs", "peakColdLs"], DAY = ["qday", "qhday", "qcday"], MEAN = ["meanTotal", "meanHot", "meanCold"], HOUR = ["peakTotalM3h", "peakHotM3h", "peakColdM3h"];

test("сценарії 2, 3 і 12: зміни на сторінці, редагування запису без видалення", async () => {
  const { page, errors } = await open();
  await twoShifts(page, "06:00", "14:00");
  assert.deepEqual(await cells(page, DAY), ["4,5", "1,98", "2,52"]);
  assert.equal(await page.textContent("#qmax"), "6,885");
  assert.deepEqual(await cells(page, SECOND), ["не визначено", "не визначено", "не визначено"]);
  await page.getByRole("button", { name: "Змінити: Виробничі цехи звичайні" }).click();
  assert.equal(await page.textContent("#add"), "Зберегти зміни");
  assert.equal(await page.locator("#shifts .shift").count(), 2);
  await page.locator("#shifts [data-field=start]").nth(1).fill("13:00");
  await page.click("#add");
  assert.equal(await page.locator("#entries li").count(), 1);
  assert.deepEqual(await cells(page, [...DAY, ...MEAN]), ["4,5", "1,98", "2,52", "0,563", "0,248", "0,315"]);
  assert.match(await text(page, "#otherFlows"), /0,563 ?13:00–14:00/);
  await page.getByRole("button", { name: "Змінити: Виробничі цехи звичайні" }).click();
  await page.locator("#shifts [data-field=start]").nth(1).fill("06:00");
  await page.click("#devicesMore summary");
  await page.fill("#devices", "10");
  await page.click("#add");
  assert.deepEqual(await cells(page, [SECOND[0], HOUR[0]]), ["1,4", "1,98"]);
  assert.match(await text(page, "#peakRows"), /N: 10; 10; 10/);
  assert.deepEqual(errors, []);
  await page.close();
});

test("сценарії 5, 6 і 13: душові за довідником, частковий результат без крайнього стовпця", async () => {
  const { page, errors } = await open();
  await page.click('[data-kind="showers"]');
  await page.click("#add");
  assert.deepEqual(await cells(page, [...DAY, "qmax", ...HOUR, ...SECOND]), ["5", "2,7", "2,3", "5,5", "5", "2,7", "2,3", "2", "1,4", "1,4"]);
  const table = await text(page, "#showerTable");
  for (const part of [/за зміну, л\/сітку ?500 ?270 ?230/, /за найбільшу годину, л\/сітку ?500 ?270 ?230/, /за 45 хв, л\/год на сітку ?666,7 ?360 ?306,7/, /секундна, л\/с на сітку ?0,2 ?0,14 ?0,14/, /м³\/год ?6,667 ?3,6 ?3,067/, /роботи, л\/с ?1,852/, /таблиця А\.2, рядок 20/, /1990; не вимога ДБН/]) assert.match(table, part);
  assert.match(await text(page, "#heatTable"), /за об’ємом у найбільшій годині.*?156,6.*Теплова потужність за середньою інтенсивністю водорозбору протягом душового періоду \(довідкова оцінка\).*?208,8/);
  assert.match(await text(page, "#heatTable"), /За середньою годинною.*?лише споживачі; душові наведено окремо ?—/); // не 0 кВт
  assert.match(await text(page, "#tableNotes"), /п\. 15\.2/);
  await page.getByRole("button", { name: "Змінити: Групові душові" }).click();
  await page.locator("#cycles [data-field=minutes]").fill("60");
  await page.click("#add");
  assert.match(await text(page, "#showerTable"), /за зміну, л\/сітку ?500.*за 60 хв, л\/год на сітку ?500 ?270 ?230/);
  assert.deepEqual(await cells(page, [...DAY, ...SECOND]), ["5", "2,7", "2,3", "2", "1,4", "1,4"]);
  // Сценарій 13.
  await page.click("#clear");
  await twoShifts(page, "06:00", "14:00");
  await page.click('[data-kind="showers"]');
  await page.click("#cycleAuto");
  assert.deepEqual(await page.locator("#cycles [data-field=start]").evaluateAll((all) => all.map((x) => x.value)), ["14:00", "22:00"]);
  await page.click("#add");
  assert.deepEqual(await cells(page, [DAY[0], ...SECOND]), ["14,5", "2", "1,4", "1,4"]);
  assert.match(await text(page, "#peakFlows"), /Максимальна секундна ?q, л\/с ?2 ?частково ?14:00–14:45/);
  assert.match(await text(page, "#edgeNote"), /Виробничі цехи звичайні.*не включено/);
  assert.doesNotMatch(await page.evaluate(() => document.body.textContent), /2,95/);
  assert.match(await text(page, "#spans"), /14:00–14:45.*?6,917/);
  assert.deepEqual(errors, []);
  await page.close();
});

test("сценарії 7 і 8: власний споживач із джерелом, полив і басейн із двома перемикачами", async () => {
  const { page, errors } = await open();
  await page.selectOption("#consumer", "own");
  await page.fill("#ownName", '<img src=x onerror="window.hacked=1">'); await page.fill("#ownTotal", "60"); await page.fill("#ownHot", "24"); await page.fill("#qty", "50"); await page.fill("#duration", "10");
  await page.click("#add");
  assert.match(await page.textContent("#addState"), /Вкажіть джерело норми/);
  assert.equal(await page.getAttribute("#ownSource", "aria-invalid"), "true");
  await page.fill("#ownSource", "Технологічне завдання");
  await page.click("#add");
  assert.deepEqual(await cells(page, DAY), ["3", "1,2", "1,8"]);
  assert.match(await text(page, "#entries"), /норму введено користувачем/);
  const alone = await cells(page, [...SECOND, ...HOUR]);
  await page.click('[data-kind="watering"]');
  await page.fill("#waterArea", "1000"); await page.fill("#waterTimes", "2"); await page.uncheck("#waterPeak");
  await page.click("#add");
  await page.click('[data-kind="pool"]');
  await page.fill("#poolVolume", "500"); await page.uncheck("#poolPeak");
  await page.click("#add");
  assert.deepEqual(await cells(page, DAY), ["59", "1,2", "57,8"]); // 3 + 6 + 50
  assert.deepEqual(await cells(page, [...SECOND, ...HOUR]), alone, "без участі в піку максимуми не змінились");
  assert.match(await text(page, "#fillNote"), /500 м³\. У добовий баланс не входить/);
  await page.getByRole("button", { name: "Змінити: Поповнення басейну" }).click();
  await page.check("#poolPeak"); await page.uncheck("#poolDaily");
  await page.click("#add");
  assert.deepEqual(await cells(page, [DAY[0], HOUR[0]]), ["9", "7,82"]); // 1,57 + 6,25
  assert.equal(await page.evaluate(() => window.hacked), undefined);
  assert.deepEqual(errors, []);
  await page.close();
});

test("сценарій 9: тепло з тепловтратами; сценарій 19: одній групі бракує T", async () => {
  const { page, add } = await open();
  await add(52, 100);
  await page.getByRole("button", { name: /^Змінити/ }).click();
  await page.click("#devicesMore summary"); await page.fill("#devices", "10"); await page.click("#add");
  assert.match(await text(page, "#heatTable"), /tc = 5 °С ?За середньою.*7,975.*53,795/);
  await page.evaluate(() => { for (const x of document.querySelectorAll(".input-panel details")) x.open = true; });
  await page.fill("#lengthK", "200"); await page.fill("#lengthS", "300");
  assert.match(await text(page, "#heatTable"), /12,275.*58,095.*4,3/);
  assert.doesNotMatch(await text(page, "#heatTable"), /опалювальн/);
  assert.equal(await page.textContent("#heatShort"), "58,1 кВт за максимальною годинною");
  await page.fill("#tcWinter", "15");
  assert.match(await text(page, "#heatTable"), /tc = 15 °С.*10,68.*47,336/); // 1,16 × 0,1375 × 40 + 4,3; 1,16 × 0,9275 × 40 + 4,3
  await page.selectOption("#consumer", "own"); await page.fill("#ownName", "Лабораторія"); await page.fill("#ownTotal", "60"); await page.fill("#ownSource", "Аналог"); await page.fill("#devices", ""); await page.fill("#duration", "");
  await page.click("#add");
  assert.match(await text(page, "#peakFlows"), /л\/с ?1,16 ?частково/);
  assert.match(await text(page, "#tableNotes"), /Лабораторія: не задано тривалість T/);
  await page.close();
});

test("сценарій 17: для району V і невизначеного району розрахунок зупинено, поки не вирішить інженер", async () => {
  const { page, errors, add } = await open();
  await add(52, 100);
  assert.equal(await page.textContent("#qday"), "2,5");
  await pick(page, "Галич, Івано", "Галич");
  assert.equal(await page.textContent("#qday"), "—");
  assert.match(await text(page, "#stoppedText"), /район не визначено або норм для нього немає.*не підставляється/);
  await page.getByRole("button", { name: "Район IIIА" }).click();
  assert.equal(await page.textContent("#qday"), "2,875"); // сценарій 16: 25 × 1,15 × 100
  assert.ok(await page.isHidden("#stopped"));
  await pick(page, "Сімферополь", "Сімферополь");
  await page.getByRole("button", { name: "Район V", exact: true }).click();
  assert.equal(await page.textContent("#qday"), "—");
  await page.click("#useClimate");
  assert.equal(await page.textContent("#qday"), "2,875");
  assert.match(await page.textContent("#conditions"), /норм для нього немає; розрахувати за цим районом вирішив інженер/);
  assert.deepEqual(errors, []);
  await page.close();
});

test("звіт PDF: три режими, ті самі числа й застереження, що на екрані", async () => {
  const { page, errors } = await open();
  await page.evaluate(() => { window.print = () => { window.printed = 1; }; });
  await page.fill("#objectName", "Цех <1>");
  await twoShifts(page, "06:00", "14:00");
  await page.click('[data-kind="showers"]'); await page.click("#cycleAuto"); await page.click("#add");
  const screen = await cells(page, [...DAY, "qmax", "qhmax", "qcmax", ...HOUR, ...SECOND]), notes = await page.locator("#tableNotes .status, #infoNotes p").count() + await page.locator("#edgeNote details p").count();
  await page.emulateMedia({ media: "print" });
  const report = async (id) => {
    await page.evaluate((x) => document.getElementById(x).click(), id);
    await page.waitForFunction(() => window.printed);
    const found = { text: await text(page, "#printReportRoot"), wide: await page.locator("#printReportRoot .page").evaluateAll((all) => all.map((x) => x.classList.contains("landscape"))), notes: await page.locator("#printReportRoot .page:last-child li:has(.state)").count(),
      rows: await page.evaluate(() => document.getElementById("printReportRoot").innerText) };
    if (engine.name() === "chromium") found.boxes = [...(await page.pdf({ preferCSSPageSize: true, printBackground: true })).toString("latin1").matchAll(/\/MediaBox\s*\[\s*0 0 ([\d.]+) ([\d.]+)/g)].map((m) => +m[1] > +m[2]);
    await page.evaluate(() => { window.printed = 0; dispatchEvent(new Event("afterprint")); });
    return found;
  };
  const only = await report("printTable"), note = await report("printNote"), full = await report("printReport");
  assert.deepEqual([only.wide, note.wide, full.wide], [[true], [false], [true, false]]);
  if (engine.name() === "chromium") { // справжній PDF: таблиця лише альбомна, записка лише книжкова, повний звіт має обидві частини
    assert.ok(only.boxes.length && only.boxes.every(Boolean)); assert.ok(note.boxes.length && !note.boxes.some(Boolean));
    assert.deepEqual(full.boxes, [...only.boxes, ...note.boxes]);
  }
  for (const x of [only, note, full]) {
    assert.match(x.text, /Об’єкт: Цех <1>/); assert.match(x.text, /версія 0\.3\.0/); assert.match(x.text, /Методика: 1\.1, набір даних: 1/);
    for (const value of screen) assert.ok(x.rows.includes(value), `${value} є у звіті`);
    assert.equal(x.notes, notes, "усі застереження екрана");
  }
  for (const part of [/Методика та розрахункові залежності/, /4,5 × 1,53 = 6,885/, /500 × 10 \/ 1000 = 5 м³/, /0,2 × 10 = 2 л\/с/, /Староверов И\. Г\., Шиллер Ю\. И\./, /табл\. 2\.1, с\. 6, і табл\. 2\.2, рядок 33, с\. 10 .*с\. 15 \(45 хв/, /Висновок.*Максимальна годинна: загальна 5 \(частково\).*Результат частковий\. Не всі введені групи мають визначені максимальні витрати\. Не враховано: Виробничі цехи звичайні: питома витрата/, /Об’єм за найбільшу рухому годину, за середніми витратами.*?5,266.*?2,817.*?2,449/, /Теплова потужність за середньою інтенсивністю водорозбору протягом душового періоду \(довідкова оцінка\)/, /не довше за годину, тому за найбільшу годину проходить увесь об’єм/]) assert.match(note.text, part);
  // Літери, індекси й знаки формул (1)–(7) такі, як у розділі 5 ДБН: без риски зверху, k з індексом d, «hr min» без коми.
  const printed = await page.evaluate(() => { const t = document.createElement("div"); t.innerHTML = R.html(shot, "note", printBook); const show = (x) => ({ msubsup: (c) => `${show(c[0])}^${c[2].textContent}_${c[1].textContent}`, msub: (c) => `${show(c[0])}_${c[1].textContent}`, msup: (c) => `${show(c[0])}^${c[1].textContent}`, mfrac: (c) => `${show(c[0])}/${show(c[1])}`, mtable: (c) => c.map(show).join("; "), mspace: () => " " }[x.localName]?.([...x.children]) ?? (x.children.length ? [...x.children].map(show).join("") : x.textContent)); return { text: t.textContent, list: [...t.querySelectorAll(".book .eq")].map((x) => `${x.querySelector(".no").textContent} ${show(x.querySelector("math"))}`) }; });
  assert.deepEqual(printed.list, ["(1) Q^tot_max=Q^tot_T×k_d; Q^h_max=Q^h_T×k_d; Q^c_max=Q^c_T×k_d", "(2) q^tot_T=Q^tot_T/T; q^h_T=Q^h_T/T; q^c_T=Q^c_T/T", "(3) q_hr min=q_T×k_min", "(4) k_max=q_hr/q_T",
    "(5) Q^h_T=1,16 q^h_T (55−t^c)+Q^ht", "(6) Q^h_hr=1,16 q^h_hr (55−t^c)+Q^ht", "(7) Q^ht=q_w,k ℓ_w,k+q_w,s ℓ_w,s"]);
  assert.doesNotMatch(printed.text, /[\u0304¯]|K_?d|hr,min/);
  assert.doesNotMatch(full.text, /undefined|NaN|\[object/); assert.doesNotMatch(full.text, /Витрати визначено для всього|для всіх введених груп/);
  assert.deepEqual(errors, []);
  await page.close();
});

test("висновок про повноту: повний, частковий і невизначений; на екрані й у звіті однаковий", async () => {
  const { page, errors } = await open(), verdict = () => text(page, "#verdict");
  await page.evaluate(() => { window.print = () => { window.printed = 1; }; });
  const printed = async () => { await page.evaluate(() => { window.printed = 0; document.getElementById("printNote").click(); }); await page.waitForFunction(() => window.printed); const x = await page.locator("#printReportRoot .outcome").evaluate((e) => e.textContent.replace(/\s+/g, " ")); await page.evaluate(() => dispatchEvent(new Event("afterprint"))); return x; };
  assert.ok(await page.locator("#verdict").isHidden());
  // Лише душові, 90 хв: повний результат, за годину проходить дві третини об'єму.
  await page.click('[data-kind="showers"]'); await page.locator("#cycles [data-field=minutes]").fill("90"); await page.click("#add");
  assert.equal(await verdict(), "Витрати визначено для всіх введених груп у межах реалізованих методик.");
  assert.match(await printed(), /Витрати визначено для всіх введених груп у межах реалізованих методик\./);
  const table = await text(page, "#showerTable");
  for (const part of [/найбільшу годину, л\/сітку ?333,3\d* ?180 ?153,3/, /за 90 хв, л\/год на сітку ?333,3 ?180 ?153,3/, /за найбільшу годину проходить 60\/90 об’єму/, /припущенням, а не вимогою ДБН/]) assert.match(table, part);
  assert.match(await text(page, "#steps"), /5 × 60 \/ 90 = 3,333 м³/);
  // Цех поза таблицею А.5 і душові: частковий; лише цех: невизначений.
  await twoShifts(page, "06:00", "14:00");
  assert.match(await verdict(), /^Результат частковий\. Не всі введені групи мають визначені максимальні витрати\. Не враховано: Виробничі цехи звичайні\./);
  await page.getByRole("button", { name: "Видалити: Групові душові" }).click();
  assert.match(await verdict(), /^Максимальну витрату не визначено через нестачу вихідних даних або межі таблиць\. Не враховано: Виробничі цехи звичайні\./);
  assert.match(await printed(), /Максимальну витрату не визначено через нестачу вихідних даних або межі таблиць\. Не враховано: Виробничі цехи звичайні: питома витрата/);
  // 10 приладів, зміни перетинаються на 30 хв: табличне число не ділиться, оцінка лише в застереженні.
  await page.click("#clear"); await twoShifts(page, "06:00", "13:30");
  await page.getByRole("button", { name: "Змінити: Виробничі цехи звичайні" }).click(); await page.click("#devicesMore summary"); await page.fill("#devices", "10"); await page.click("#add");
  assert.match(await text(page, "#peakFlows"), /Максимальна годинна ?qhr, м³\/год ?1,57 ?частково/);
  assert.match(await text(page, "#tableNotes"), /Година, коли змінюється склад споживачів\. .*загальна 1,98 м³\/год близько 13:30 \(визначено 1,57\)/);
  assert.match(await verdict(), /Не враховано: Година зі зміною складу споживачів/);
  assert.deepEqual(errors, []);
  await page.close();
});

test("ширина 390 пікселів: сторінка не виходить за екран з усіма видами записів", async () => {
  const { page, errors } = await open();
  await page.setViewportSize({ width: 390, height: 844 });
  await twoShifts(page, "06:00", "14:00", "10");
  for (const kind of ["showers", "watering", "pool", "fixtures", "consumer"]) {
    await page.click(`[data-kind="${kind}"]`);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), kind);
  }
  // Довга назва у списку: Safari рахує її за ширину сторінки.
  await page.selectOption("#consumer", "25");
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "довга назва споживача");
  await page.click('[data-kind="showers"]'); await page.click("#cycleAuto"); await page.click("#add");
  for (const table of ["#dailyFlows", "#peakFlows"]) assert.ok(await page.evaluate((x) => { const t = document.querySelector(x).closest("table"), p = document.getElementById("result"); return t.getBoundingClientRect().right <= p.getBoundingClientRect().right; }, table), table);
  assert.deepEqual(errors, []);
  await page.close();
});

test("результат видно під час введення: без кнопки «Додати», без подвоєння після неї, зі змінами відкритого запису", async () => {
  const { page, errors } = await open(), note = () => text(page, "#draftText"), hidden = (id) => page.locator(id).isHidden(), list = () => page.locator("#entries li").count();
  assert.ok(await hidden("#draftNote"));
  assert.equal(await page.textContent("#qday"), "—", "доки нічого не введено, чисел немає");
  await page.selectOption("#consumer", "52");
  await page.fill("#qty", "100"); await page.fill("#devices", "10");
  assert.deepEqual(await cells(page, [DAY[0], HOUR[0], SECOND[0]]), ["2,5", "1,57", "1,16"]);
  assert.match(await note(), /^Попередній результат для «Виробничі цехи звичайні»\. Запис ще не додано до переліку\.$/);
  assert.equal(await list(), 0);
  // Незаповнене або хибне числа не дає, а каже, чого бракує.
  await page.fill("#qty", "");
  assert.equal(await page.textContent("#qday"), "—");
  assert.match(await note(), /^Щоб побачити результат для запису «Виробничі цехи звичайні», заповніть форму\. ./);
  await page.fill("#qty", "100");
  await page.click("#add");
  assert.ok(await hidden("#draftNote"));
  assert.deepEqual([await list(), await page.textContent("#qday")], [1, "2,5"], "після додавання запис не враховано двічі");
  // Другий запис додається до переліку лише на екрані, доки його не внесено.
  await page.fill("#qty", "200");
  assert.deepEqual([await page.textContent("#qday"), await list()], ["7,5", 1]);
  assert.match(await note(), /перелік і разом із ним/);
  await page.click("#draftOff");
  assert.deepEqual([await page.textContent("#qday"), await hidden("#draftNote")], ["2,5", true]);
  // Зміна відкритого запису видна одразу, «Скасувати зміни» повертає попередні числа.
  await page.getByRole("button", { name: /^Змінити/ }).click();
  assert.ok(await hidden("#draftNote"));
  await page.fill("#qty", "300");
  assert.deepEqual([await page.textContent("#qday"), await note()], ["7,5", "Показано зі змінами, які ще не збережено в переліку."]);
  await page.click("#cancel");
  assert.equal(await page.textContent("#qday"), "2,5");
  // Друк вносить те, що видно, у перелік: у звіті ті самі числа, що на екрані.
  await page.evaluate(() => { window.print = () => { window.printed = 1; }; });
  await page.fill("#qty", "200");
  await page.click("#printTable"); await page.waitForFunction(() => window.printed);
  assert.equal(await list(), 2);
  assert.match(await text(page, "#printReportRoot"), /7,5/);
  assert.deepEqual(errors, []);
  await page.close();
});

test("початок і зміни є лише у виробничих цехів; до іншого споживача години не переходять", async () => {
  const { page, errors } = await open(), seen = () => page.evaluate(() => ["startField", "shiftLinks", "shiftBox"].map((id) => document.getElementById(id).checkVisibility()));
  assert.deepEqual(await seen(), [false, false, false]);
  for (const code of ["52", "53"]) { await page.selectOption("#consumer", code); assert.deepEqual(await seen(), [true, true, false], code); }
  for (const code of ["6", "22", "25", "own"]) { await page.selectOption("#consumer", code); assert.deepEqual(await seen(), [false, false, false], code); }
  await page.selectOption("#consumer", "52"); await page.click('[data-shifts="3x8"]');
  assert.deepEqual(await seen(), [false, true, true]);
  await page.selectOption("#consumer", "22"); await page.fill("#qty", "50"); await page.click("#add");
  assert.deepEqual(await page.evaluate(() => [items[0].shifts, items[0].start, items[0].qty]), [[], null, 50]);
  // Раніше збережений запис іншого споживача з годинами: їх видно, щоб можна було змінити.
  await page.evaluate(() => { items[0].start = "08:00"; render(); });
  await page.getByRole("button", { name: /^Змінити/ }).click();
  assert.deepEqual(await seen(), [true, true, false]);
  await page.click("#cancel");
  assert.deepEqual(await seen(), [false, false, false]);
  assert.deepEqual(errors, []);
  await page.close();
});

test("вікно результатів: головне видно без прокручування, решта згорнута; тепло стоїть у кінці форми", async () => {
  const { page, errors } = await open();
  await page.selectOption("#consumer", "52"); await page.fill("#devices", "10");
  const box = await page.locator("#result").boundingBox();
  assert.ok(box.y + box.height <= 900, `вікно результатів закінчується на ${Math.round(box.y + box.height)} px`);
  assert.deepEqual(await page.locator("#result details").evaluateAll((all) => all.filter((x) => x.open).length), 0);
  assert.deepEqual(await page.evaluate(() => ["peakTotalLs", "peakTotalM3h", "qday", "qmax"].map((id) => document.getElementById(id).checkVisibility())), [true, true, true, true]);
  assert.equal(await page.evaluate(() => Boolean(document.getElementById("add").compareDocumentPosition(document.getElementById("heatInput")) & Node.DOCUMENT_POSITION_FOLLOWING)), true);
  assert.equal(await page.locator("#tcSummer").count(), 0);
  assert.deepEqual(errors, []);
  await page.close();
});
