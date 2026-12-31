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
  const marked = () => page.locator(".flows .edge").evaluateAll((all) => all.map((x) => x.id)), under = (id) => page.evaluate((x) => document.getElementById(x).parentElement.querySelector("small")?.textContent ?? "", id);
  let r = await add(26, 100, 5); // 20 л / 5 год = 4 рівно; гаряча 8 / 5 = 1,6
  assert.match(r.notes, /менша за 4 л\/год: прийнято стовпець 4 л\/год; це прийняте правило калькулятора, не окреме значення ДБН/);
  assert.doesNotMatch(r.notes, /загальна 4 л\/год/);
  assert.match(r.notes, /гаряча 1,6 л\/год, холодна 2,4 л\/год/);
  assert.match(await page.textContent("#edgeNote strong"), /Оцінка поза межами таблиці А\.5/);
  assert.deepEqual(await marked(), ["peakHotLs", "peakColdLs", "peakHotM3h", "peakColdM3h", "minHotM3h", "minColdM3h"]); // загальна рівно 4
  // ТЗ 2.0, Р-1: число крайнього стовпця входить у результат і підписане як оцінка. Рядок 100, стовпець 4: 1,10 / 1,10 / 0,85 л/с; 2,38 / 2,38 / 1,83 м³/год.
  assert.equal(r.second, "1,1");
  assert.deepEqual(await page.evaluate(() => ["peakHotLs", "peakColdLs", "peakTotalM3h", "peakHotM3h", "peakColdM3h"].map((id) => document.getElementById(id).textContent)), ["1,1", "0,85", "2,38", "2,38", "1,83"]);
  assert.deepEqual([await under("peakTotalLs"), await under("peakHotLs")], ["", "оцінка поза А.5"]);
  assert.match(await page.textContent("#quick"), /Поза межами А\.5/);
  r = await add(48, 10); // 360 / 3 = 120; гаряча 240 / 3 = 80 рівно
  assert.match(r.notes, /більша за 80 л\/год: прийнято стовпець 80 л\/год; оцінка може бути меншою за фактичний максимум.*загальна 120 л\/год/);
  assert.deepEqual(await marked(), ["peakTotalLs", "peakTotalM3h", "minTotalM3h"]);
  assert.doesNotMatch(await page.textContent("#edgeNote"), /гаряча/);
  assert.deepEqual([r.second, r.hour], ["1,5", "2,24"]); // рядок 10, стовпець 80
  r = await add(48, 1); // 0,12 м³/год більше за табличне? ні: рядок 1, стовпець 80 дає 0,52
  assert.equal(r.hour, "0,52");
  r = await add(48, 10, 0.5); // 720 л/год: середня 7,2 м³/год більша за 2,24, тож прийнято середню
  assert.equal(r.hour, "7,2"); assert.match(r.notes, /прийнято середню/);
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
  const rules = () => page.evaluate(() => { const seen = (id) => document.getElementById(id).checkVisibility(); return [seen("rulesHome"), seen("residentialTable"), document.getElementById("conditions").textContent.replace(/^.*?II\.\s*/, "")]; });
  const printed = () => page.evaluate(() => { const t = document.createElement("div"); t.innerHTML = R.html(shot, "full", ""); return /Житло/.test(t.textContent); });
  // Слово «житло» в самій формі: без списку споживачів, де воно є назвою групи.
  const mentioned = () => page.evaluate(() => { const form = document.querySelector(".form").cloneNode(true), seen = [...document.querySelectorAll(".form *")]; [...form.querySelectorAll("*")].forEach((x, i) => { if (!seen[i].checkVisibility()) x.dataset.off = 1; }); form.querySelectorAll("[data-off], select").forEach((x) => x.remove()); return /житл/i.test(form.textContent); });
  await page.selectOption("#climate", "2");
  assert.deepEqual(await rules(), [true, true, ""], "у формі стоїть житловий будинок, але нічого ще не введено");
  await page.selectOption("#consumer", "52");
  assert.deepEqual(await rules(), [false, false, "Максимальні витрати споживачів за таблицею А.5. Питома витрата на споживача (U)."], "у формі вибрано цех");
  assert.equal(await mentioned(), false, "для цеху форма про житло не пише");
  await page.click('[data-kind="showers"]');
  assert.equal((await rules())[0], false, "для самих душових таблиці А.5–А.9 не діють");
  await page.click('[data-kind="consumer"]');
  await add(52, 100, "", "2");
  assert.deepEqual(await rules(), [false, false, "Максимальні витрати споживачів за таблицею А.5. Питома витрата на споживача (U)."]);
  assert.equal(await printed(), false, "у звіті цеху житла немає");
  await page.selectOption("#consumer", "6"); await page.click("#add"); await page.selectOption("#consumer", "52");
  assert.deepEqual(await rules(), [true, true, "Житло за таблицями А.6–А.9, якщо споживачі лише мешканці з однією нормою. Питома витрата на споживача (U)."], "житло є в переліку");
  assert.equal(await printed(), true);
  await page.selectOption("#residentialTable", "A5");
  assert.equal((await rules())[2], "Житло за таблицею А.5. Питома витрата на споживача (U).");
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
  assert.equal(r.hour, "395"); // ТЗ 2.0, Р-6: надруковане в ДБН число
  assert.doesNotMatch(r.notes, /393|розбіжність джерел/);
  r = await add(20, 60, 1); // 60 і 30 л/год: сусідні стовпці, число 5,58 сюди не входить
  assert.doesNotMatch(r.notes, /5,58/);
  r = await add(22, 100, 1); // 40 л/год, N = 100
  assert.equal(r.second, "3,34");
  assert.match(r.notes, /число 3,34 менше за сусіднє 3,37/);
  assert.equal(await page.locator("#a5Doubts tbody tr").count(), 28); // 25 підозрілих клітинок А.5, що збігаються з ДБН, і по одній в А.7, А.8, А.9
  assert.doesNotMatch(await page.textContent("#a5Doubts"), /4,58|35,4|62,4|72,8|393/)
  await page.close();
});

test("T = 24 год для житла позначено як припущення, його можна змінити", async () => {
  const { page, add } = await open();
  const t = () => page.textContent("#summary tbody tr:first-child td:nth-child(10)");
  let r = await add(6, 100);
  assert.match(r.notes, /T = 24 год для житла є припущенням/);
  assert.equal(await t(), "24");
  r = await add(6, 100, 20);
  assert.doesNotMatch(r.notes, /припущенням/);
  assert.equal(await t(), "20");
  await page.close();
});

/* ---------- Кліматичний район за місцем ---------- */

const PLACE = { uzhhorod: "UA21100230010016545" };
const flows = (page) => page.locator("#peakRows, .flows, #summary").allInnerTexts();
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
  if (devices) await page.fill("#devices", devices);
  await page.click("#add");
}
const SECOND = ["peakTotalLs", "peakHotLs", "peakColdLs"], DAY = ["qday", "qhday", "qcday"], MEAN = ["meanTotal", "meanHot", "meanCold"], HOUR = ["peakTotalM3h", "peakHotM3h", "peakColdM3h"];

test("сценарії 2, 3 і 12: зміни на сторінці, редагування запису без видалення", async () => {
  const { page, errors } = await open();
  await twoShifts(page, "06:00", "14:00");
  assert.deepEqual(await cells(page, DAY), ["4,5", "1,98", "2,52"]);
  assert.equal(await page.textContent("#qmax"), "6,885");
  assert.deepEqual(await cells(page, [...SECOND, ...HOUR]), ["1,1", "1,1", "0,85", "2,38", "2,38", "1,83"]); // стовпець 4, рядок 100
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
  await page.fill("#devices", "10");
  await page.click("#add");
  // На споживача 3,125 л/год: рядок 10 і стовпець 4. На прилад 56,25 л/год: ті самі прилади обох змін.
  assert.deepEqual(await cells(page, [SECOND[0], HOUR[0]]), ["0,34", "0,563"]);
  assert.match(await text(page, "#edgeNote"), /прийнято середню/);
  await page.click('#specific [data-value="N"]');
  assert.deepEqual(await cells(page, [SECOND[0], HOUR[0]]), ["1,398", "1,983"]);
  assert.match(await text(page, "#peakRows"), /N: 10; 10; 10/);
  assert.deepEqual(errors, []);
  await page.close();
});

test("сценарії 5, 6 і 13: душові за довідником без Kd, цех за крайнім стовпцем", async () => {
  const { page, errors } = await open();
  await page.click('[data-kind="showers"]');
  await page.click("#add");
  assert.deepEqual(await cells(page, [...DAY, "qmax", ...HOUR, ...SECOND]), ["5", "2,7", "2,3", "5", "5", "2,7", "2,3", "2", "1,4", "1,4"]);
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
  assert.deepEqual(await cells(page, [DAY[0], "qmax", ...SECOND, ...HOUR]), ["14,5", "16,885", "2,95", "2,35", "2,14", "6,99", "4,69", "3,83"]); // 4,5 × 1,53 + 10; рядок 80, стовпець 4, разом із душовими
  assert.match(await text(page, "#peakFlows"), /Максимальна секундна ?q, л\/с ?2,95 ?оцінка поза А\.5 ?14:00–14:45/);
  assert.match(await text(page, "#peakFlows"), /Максимальна годинна ?qhr, м³\/год ?6,99 ?частково ?14:00–15:00/);
  assert.match(await text(page, "#edgeNote"), /прийнято стовпець 4 л\/год.*Виробничі цехи звичайні: загальна 3,1/);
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
  await page.fill("#devices", "10"); await page.click("#add"); await page.click('#specific [data-value="N"]'); await page.evaluate(() => { document.getElementById("heatInput").open = true; }); await page.click('#lossMode [data-value="pipes"]');
  assert.match(await text(page, "#heatTable"), /tc = 5 °С, th = 55 °С ?За середньою.*7,975.*53,795/);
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
  if (engine.name() === "chromium") { // справжній PDF: таблиця лише альбомна; записка книжкова, а її зведена таблиця (ТЗ 2.0, В-3, В-4) на альбомних сторінках; у повному звіті зведена таблиця стоїть один раз, у табличній частині
    assert.ok(only.boxes.length && only.boxes.every(Boolean)); 
    const turns = (list) => list.filter((x, i) => x !== list[i - 1]);
    assert.deepEqual(turns(note.boxes), [false, true, false]); assert.deepEqual(turns(full.boxes), [true, false]);
  }
  for (const x of [only, note, full]) {
    assert.match(x.text, /Об’єкт: Цех <1>/); assert.match(x.text, /версія 0\.4\.0/); assert.match(x.text, /Методика: 1\.2, набір даних: 2/);
    for (const value of screen) assert.ok(x.rows.includes(value), `${value} є у звіті`);
    assert.equal(x.notes, notes, "усі застереження екрана");
  }
  for (const part of [/Формули ДБН В\.2\.5-64 і позначення/, /1\. Об’єкт, кліматичний район, головні результати.*2\. Вихідні дані.*3\. Середні добові витрати.*4\. Максимальні добові витрати й kd.*5\. Середні годинні та питомі витрати.*6\. Максимальні секундні та годинні витрати.*7\. Тепловий розрахунок.*8\. Оцінка стоків.*9\. Підсумок по об’єкту й зведена таблиця/, /= 4,5 × 1,53 ?= 6,885 м³\/добу/, /= 500 × \(10 \+ 10\) \/ 1000 ?= 10 м³/, /= 0,2 × 10 ?= 2 л\/с/, /Староверов И\. Г\., Шиллер Ю\. И\./, /табл\. 2\.1, с\. 6, і табл\. 2\.2, рядок 33, с\. 10 .*с\. 15 \(45 хв/, /Максимальна годинна: загальна 6,99 \(частково\).*Результат частковий/, /Об’єм за найбільшу рухому годину, за середніми витратами.*?5,266.*?2,817.*?2,449/, /Теплова потужність за середньою інтенсивністю водорозбору протягом душового періоду \(довідкова оцінка\)/, /не довше за годину, тому за найбільшу годину проходить увесь об’єм/]) assert.match(note.text, part);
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
  assert.match(await text(page, "#steps"), /= 5 × 60 \/ 90 ?= 3,333 м³/);
  // Цех поза таблицею А.5 і душові: усе визначено, але частину оцінено за крайнім стовпцем.
  await twoShifts(page, "06:00", "14:00");
  const rough = "Витрати визначено для всіх введених груп, частину оцінено за крайнім стовпцем таблиці А.5.";
  assert.equal(await verdict(), rough); assert.ok((await printed()).includes(rough));
  // Власний споживач без тривалості T і душові: частковий; лише він: невизначений.
  await page.click("#clear"); await page.click('[data-kind="consumer"]'); await page.selectOption("#consumer", "own"); await page.fill("#ownName", "Лабораторія"); await page.fill("#ownTotal", "60"); await page.fill("#ownHot", "20"); await page.fill("#ownSource", "Аналог"); await page.fill("#qty", "30"); await page.fill("#duration", ""); await page.click("#add");
  await page.click('[data-kind="showers"]'); await page.click("#add");
  assert.match(await verdict(), /^Результат частковий\. Не всі введені групи мають визначені максимальні витрати\. Не враховано: Лабораторія\./);
  assert.match(await printed(), /Результат частковий\. Не всі введені групи мають визначені максимальні витрати\. Не враховано: Лабораторія: не задано тривалість T/);
  await page.getByRole("button", { name: "Видалити: Групові душові" }).click();
  assert.match(await verdict(), /^Максимальну витрату не визначено через нестачу вихідних даних або межі таблиць\. Не враховано: Лабораторія\./);
  assert.match(await printed(), /Максимальну витрату не визначено через нестачу вихідних даних або межі таблиць\. Не враховано: Лабораторія: не задано тривалість T/);
  // 10 приладів, зміни перетинаються на 30 хв: табличне число не ділиться, оцінка лише в застереженні.
  await page.click("#clear"); await twoShifts(page, "06:00", "13:30");
  await page.getByRole("button", { name: "Змінити: Виробничі цехи звичайні" }).click(); await page.fill("#devices", "10"); await page.click("#add"); await page.click('#specific [data-value="N"]');
  assert.match(await text(page, "#peakFlows"), /Максимальна годинна ?qhr, м³\/год ?1,568 ?частково/);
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
  await page.click('#specific [data-value="N"]');
  await page.fill("#qty", "100"); await page.fill("#devices", "10");
  assert.deepEqual(await cells(page, [DAY[0], HOUR[0], SECOND[0]]), ["2,5", "1,568", "1,16"]);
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

test("доповнення до ТЗ: душові є у списку споживачів, спосіб розрахунку вибирають перемикачем, введене не губиться", async () => {
  const { page, errors } = await open(), now = () => page.evaluate(() => [document.querySelector('[data-kind][aria-pressed="true"]').dataset.kind, document.querySelector('#showerHow [aria-pressed="true"]').dataset.value, document.getElementById("showerHowField").checkVisibility()]);
  const result = () => cells(page, ["qday", "qmax", ...SECOND, ...HOUR]), how = (x) => page.click(`#showerHow [data-value="${x}"]`);
  assert.equal(await page.locator('#consumer option[value="54"]').count(), 1);
  assert.deepEqual(await now(), ["consumer", "book", false]);
  // Зі списку відкривається спосіб за довідником: він типовий.
  await page.selectOption("#consumer", "52"); await page.selectOption("#consumer", "54");
  assert.deepEqual(await now(), ["showers", "book", true]);
  await page.fill("#showerCount", "11");
  assert.deepEqual(await result(), ["5,5", "5,5", "2,2", "1,54", "1,54", "5,5", "2,97", "2,53"]);
  // За таблицями: рядки 10 і 12, стовпець 80: 1,555 і 1,255 л/с; kd 1,10; година не менша за об'єм 5,5 / 2,97 / 2,53 м³.
  await how("tables");
  assert.deepEqual(await now(), ["showers", "tables", true]); // душові лишаються душовими в обох способах
  assert.deepEqual(await page.evaluate(() => ["consumer", "qty", "duration"].map((id) => document.getElementById(id).value)), ["54", "11", "1"]);
  assert.deepEqual(await result(), ["5,5", "6,05", "1,555", "1,555", "1,255", "5,5", "2,97", "2,53"]);
  assert.match(await page.textContent("#edgeNote"), /більша за 80 л\/год.*загальна 500 л\/год.*прийнято середню/s);
  assert.match(await page.textContent("#infoNotes"), /спосіб вибрав інженер.*була б 2,2 \/ 1,54 \/ 1,54 л\/с/);
  assert.ok(await page.locator("#startField").isVisible()); assert.ok(await page.locator("#devicesRow").isHidden()); assert.ok(await page.locator('[data-shifts="2x8"]').isHidden());
  await page.fill("#duration", "0.5"); await page.click("#add");
  assert.match(await page.textContent("#addState"), /не менша за 1 год/);
  await page.fill("#duration", "1"); await page.click("#add");
  assert.match(await page.textContent("#entries"), /Душові в побутових приміщеннях.*за таблицями А\.4 і А\.5/);
  assert.match(await text(page, "#summary"), /Душові в побутових приміщеннях промислових підприємств/);
  // Відкритий запис переходить в інший спосіб і назад: сітки й початок лишаються.
  await page.getByRole("button", { name: /^Змінити: Душові/ }).click();
  await page.fill("#start", "16:00"); await how("book");
  assert.deepEqual(await page.evaluate(() => [document.getElementById("showerCount").value, ...[...document.querySelectorAll("#cycles input")].map((x) => x.value)]), ["11", "11", "", "16:00", "45"]);
  await page.click("#add");
  assert.deepEqual(await page.evaluate(() => items.map((x) => [x.kind, x.installed, x.cycles[0].start, x.cycles[0].minutes])), [["showers", 11, "16:00", 45]]);
  // Два періоди стають двома змінами.
  await page.getByRole("button", { name: "Змінити: Групові душові" }).click(); await page.click("#cycleAdd");
  await page.locator("#cycles .shift").nth(1).locator("[data-field=start]").fill("00:00"); await how("tables"); await page.click("#add");
  assert.deepEqual(await page.evaluate(() => items.map((x) => [x.kind, x.code, x.shifts])), [["consumer", 54, [{ people: 11, start: "16:00", hours: 1 }, { people: 11, start: "00:00", hours: 1 }]]]);
  assert.deepEqual((await result()).slice(0, 2), ["11", "12,1"]);
  // До іншого споживача години сіток не переходять.
  await page.selectOption("#consumer", "52");
  assert.deepEqual(await page.evaluate(() => [document.querySelectorAll("#shifts .shift").length, document.getElementById("duration").value, document.getElementById("showerHowField").checkVisibility()]), [0, "", false]);
  await page.setViewportSize({ width: 390, height: 800 }); await page.click('[data-kind="showers"]'); await how("tables");
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert.deepEqual(errors, []);
  await page.close();
});

const formOf = (page) => page.evaluate(() => [document.querySelector('[data-kind][aria-pressed="true"]').dataset.kind, [...document.querySelectorAll("[data-form]")].filter((x) => x.checkVisibility()).map((x) => x.dataset.form).join(), document.getElementById("consumer").value]);

test("попередній аудит 1: один список відкриває всі рядки А.1 і А.2, прилади А.3 та власний споживач; кнопки й список показують те саме", async () => {
  const { page, errors } = await open();
  const codes = (await readFile(new URL("data/library/normative/dbn-v2-5-64-tables-a1-a2.csv", root), "utf8")).trim().split("\n").slice(1).map((x) => x.split(",")[0]);
  const listed = await page.locator("#consumer option").evaluateAll((all) => all.map((x) => x.value));
  assert.equal(codes.length, 65);
  assert.deepEqual([...listed].sort(), [...codes, "own", "fixtures"].sort(), "кожен рядок норми є у списку один раз");
  assert.deepEqual(await page.locator("#consumer optgroup").evaluateAll((all) => all.map((x) => [x.label, x.children.length])), [["Житло, таблиця А.1", 6], ["Споживачі, таблиця А.2", 46], ["Душові, басейн і полив, таблиця А.2", 13], ["Інше", 2]]);
  // Кожен рядок відкриває свою форму, а список завжди видно й він показує вибране.
  const wanted = (x) => (x === "54" ? "showers" : x === "45" ? "pool" : x === "fixtures" ? "fixtures" : +x >= 55 ? "watering" : "consumer");
  for (const x of listed) { await page.selectOption("#consumer", x); assert.deepEqual(await formOf(page), [wanted(x), wanted(x), x], x); if (wanted(x) === "watering") assert.equal(await page.inputValue("#waterCode"), x); }
  // Кнопки ведуть туди ж. Вид поверхні можна змінити і в самій формі поливу.
  await page.click('[data-kind="watering"]'); await page.selectOption("#waterCode", "56"); assert.deepEqual(await formOf(page), ["watering", "watering", "56"]);
  for (const [kind, value] of [["showers", "54"], ["pool", "45"], ["fixtures", "fixtures"]]) { await page.click(`[data-kind="${kind}"]`); assert.deepEqual(await formOf(page), [kind, kind, value]); }
  await page.selectOption("#consumer", "22"); await page.click('[data-kind="pool"]'); await page.click('[data-kind="consumer"]');
  assert.deepEqual(await formOf(page), ["consumer", "consumer", "22"], "кнопка «Споживач» повертає попередній вибір");
  // Шість видів записів внесено лише через список.
  await page.selectOption("#consumer", "6"); await page.fill("#qty", "40"); await page.click("#add");
  await page.selectOption("#consumer", "54"); await page.click("#add");
  await page.selectOption("#consumer", "60"); await page.fill("#waterArea", "1000"); await page.click("#add");
  await page.selectOption("#consumer", "45"); await page.fill("#poolVolume", "500"); await page.click("#add");
  await page.selectOption("#consumer", "fixtures"); await page.locator("#a3rows input:enabled").first().fill("2"); await page.click("#add");
  await page.selectOption("#consumer", "own"); for (const [id, x] of [["ownName", "Лабораторія"], ["ownTotal", "60"], ["ownHot", "24"], ["ownSource", "Завдання"], ["qty", "50"], ["duration", "10"]]) await page.fill("#" + id, x); await page.click("#add");
  assert.deepEqual(await page.evaluate(() => items.map((x) => x.kind)), ["consumer", "showers", "watering", "pool", "fixtures", "custom"]);
  assert.equal(await page.textContent("#qday"), "72,4"); // 40 × 0,285 + 5 + 3 + 50 + 50 × 0,06
  // Відкритий для зміни запис показує у списку свій тип.
  for (const [name, form] of [["Групові душові", ["showers", "showers", "54"]], ["Поповнення басейну", ["pool", "pool", "45"]], ["Лабораторія", ["consumer", "consumer", "own"]], ["Санітарні прилади за А.3", ["fixtures", "fixtures", "fixtures"]]]) { await page.getByRole("button", { name: `Змінити: ${name}` }).click(); assert.deepEqual(await formOf(page), form); }
  assert.deepEqual(errors, []);
  await page.close();
});

test("попередній аудит 2: спосіб одного запису не змінює решти; власний споживач зберігає норму, одиницю, тривалість і джерело", async () => {
  const { page, errors } = await open(), row = (n) => page.evaluate((i) => JSON.stringify(shot.result.rows.find((x) => x.id === items[i].id)), n), same = async (before, but, why) => { for (const [i, x] of before.entries()) if (i !== but) assert.equal(await row(i), x, `${why}: рядок ${i + 1}`); };
  const all = async () => Promise.all([0, 1, 2, 3, 4, 5].map(row)), how = (x) => page.click(`#showerHow [data-value="${x}"]`), change = (name, n = 0) => page.getByRole("button", { name: `Змінити: ${name}` }).nth(n).click();
  await page.selectOption("#consumer", "52"); await page.fill("#qty", "100"); await page.fill("#devices", "10"); await page.click("#add");
  await page.selectOption("#consumer", "53"); await page.fill("#qty", "60"); await page.fill("#devices", "8"); await page.click("#add");
  await page.selectOption("#consumer", "54"); await page.click("#add");
  await page.selectOption("#consumer", "54"); await how("tables"); await page.click("#add");
  await page.selectOption("#consumer", "own"); const own = { ownName: "Мийка тари", ownUnit: "кг продукції", ownTotal: "12.5", ownHot: "4", ownSource: "Технологічне завдання, арк. 3", ownFactor: "1.2", qty: "300", duration: "7.5" };
  for (const [id, x] of Object.entries(own)) await page.fill("#" + id, x);
  await page.click("#add");
  await page.selectOption("#consumer", "45"); await page.fill("#poolVolume", "80"); await page.click("#add");
  assert.deepEqual(await page.evaluate(() => items.map((x) => [x.kind, x.code ?? null])), [["consumer", 52], ["consumer", 53], ["showers", null], ["consumer", 54], ["custom", null], ["pool", null]]);
  // Душові: перемкнуто лише третій запис, потім назад. Решта рядків ті самі до знака.
  const first = await all();
  await change("Групові душові"); await how("tables"); await page.click("#add"); await same(first, 2, "душові за таблицями"); assert.notEqual(await row(2), first[2]);
  await change("Душові в побутових", 0); await how("book"); await page.click("#add"); assert.deepEqual(await all(), first);
  // Питома витрата окремо для кожного: змінено лише другий цех.
  await page.click('#specific [data-value="each"]'); assert.deepEqual(await all(), first);
  await change("Виробничі цехи з тепло"); await page.click('#basisOwn [data-value="N"]'); await page.click("#add"); await same(first, 1, "основа N"); const mixed = await all(); assert.notEqual(mixed[1], first[1]);
  // Спільний вибір діє на всіх, а повернення до «окремо» відновлює вибір кожного запису.
  await page.click('#specific [data-value="U"]'); assert.deepEqual(await all(), first);
  await page.click('#specific [data-value="each"]'); assert.deepEqual(await all(), mixed);
  assert.deepEqual(await page.evaluate(() => items.slice(0, 2).map((x) => x.basis)), ["U", "N"]);
  // Власний споживач: інший тип у списку й назад введеного не губить; запис відкривається з тими самими полями.
  const values = () => page.evaluate((ids) => ids.map((id) => document.getElementById(id).value), Object.keys(own));
  await change("Мийка тари"); assert.deepEqual(await values(), Object.values(own));
  await page.selectOption("#consumer", "6"); await page.selectOption("#consumer", "45"); await page.selectOption("#consumer", "own"); assert.deepEqual(await values(), Object.values(own));
  await page.click("#add"); assert.deepEqual(await all(), mixed);
  assert.match(await text(page, "#summary"), /Мийка тари ?360|Мийка тари/); assert.match(await text(page, "#steps"), /Технологічне завдання, арк\. 3/);
  assert.deepEqual(errors, []);
  await page.close();
});

test("попередній аудит 3: перемикання способів душових в обидва боки не губить сіток, графіка й параметрів", async () => {
  const { page, errors } = await open(), how = (x) => page.click(`#showerHow [data-value="${x}"]`), change = () => page.locator("#entries button[aria-label^='Змінити']").first().click();
  // form — вибраний спосіб, second — параметри другого, які запис несе з собою.
  const form = () => page.evaluate(() => { const { id, book, tables, ...x } = readForm(); return x; }), second = () => page.evaluate(() => { const { book, tables } = readForm(); return { book, tables }; });
  const set = async (n, values) => { for (const [key, x] of Object.entries(values)) await page.locator("#cycles .shift").nth(n).locator(`[data-field=${key}]`).fill(x); };
  await page.selectOption("#consumer", "54"); await page.fill("#showerCount", "12"); await page.fill("#showerTitle", "Душові цеху"); await page.click("#cycleAdd");
  await set(0, { used: "11", together: "9", start: "16:00", minutes: "40" }); await set(1, { used: "8", start: "00:00", minutes: "60" }); await page.fill("#q0tot", "0.22"); await page.fill("#q0cold", "0.15");
  const book = await form();
  assert.deepEqual(book, { kind: "showers", title: "Душові цеху", installed: 12, cycles: [{ used: 11, together: 9, start: "16:00", minutes: 40 }, { used: 8, together: null, start: "00:00", minutes: 60 }], q0: { tot: 0.22, hot: 0.14, cold: 0.15 } });
  await how("tables");
  assert.deepEqual([await page.inputValue("#netTitle"), (await form()).shifts], ["Душові цеху", [{ people: 11, start: "16:00", hours: 1 }, { people: 8, start: "00:00", hours: 1 }]]);
  await page.locator("#shifts [data-field=hours]").nth(1).fill("2"); const tables = await form(), { installed, cycles, q0 } = book;
  assert.deepEqual(await second(), { book: { installed, cycles, q0 }, tables: undefined });
  await how("book"); assert.deepEqual(await form(), book); assert.deepEqual(await second(), { book: undefined, tables: { basis: "U", shifts: tables.shifts } }); await how("tables"); assert.deepEqual(await form(), tables);
  // Те саме після внесення в перелік: рахується вибраний спосіб, а повернення відновлює інший.
  await page.click("#add"); assert.match(await text(page, "#summary"), /Душові цеху/); await change(); assert.deepEqual(await form(), tables); await how("book"); assert.deepEqual(await form(), book); await page.click("#add"); await change(); assert.deepEqual(await form(), book);
  // Змінене в другому способі переходить: сіток 7 і новий початок, хвилини того самого періоду лишаються.
  await how("tables"); await page.locator("#shifts [data-field=people]").nth(0).fill("7"); await page.locator("#shifts [data-field=start]").nth(0).fill("15:30"); await how("book");
  assert.deepEqual((await form()).cycles, [{ used: 7, together: null, start: "15:30", minutes: 40 }, { used: 8, together: null, start: "00:00", minutes: 60 }]); assert.equal((await form()).installed, 12);
  await page.click("#cancel");
  // Кнопка «Душові» вибраного способу не міняє.
  await page.click('[data-kind="showers"]'); await how("tables"); await page.click('[data-kind="showers"]'); assert.deepEqual(await formOf(page), ["showers", "consumer", "54"]);
  // Набори не переходять між записами: новий запис починає з типових, а копія має обидва набори свого зразка.
  await how("book"); await page.fill("#showerCount", "6"); await page.locator("#cycles .mini").nth(1).click(); await set(0, { used: "6", together: "", start: "14:00", minutes: "45" }); await page.click("#q0reset"); await how("tables"); await page.fill("#netTitle", ""); await page.click("#add"); assert.deepEqual(await page.evaluate(() => items.map((x) => [x.kind, !!x.book, !!x.tables])), [["showers", false, true], ["consumer", false, false]]);
  await change(); assert.equal((await form()).q0.tot, 0.22); await page.getByRole("button", { name: "Змінити: Душові в побутових" }).click(); await how("book");
  assert.deepEqual(await form(), { kind: "showers", title: "", installed: 6, cycles: [{ used: 6, together: null, start: "14:00", minutes: 45 }], q0: { tot: 0.2, hot: 0.14, cold: 0.14 } });
  // Типове в запис не йде: погляд на другий спосіб запису не змінює, і витрати лишаються ті самі.
  await page.click("#cancel"); const flows = await cells(page, SECOND); await page.getByRole("button", { name: "Змінити: Душові в побутових" }).click(); await how("book"); await how("tables"); assert.equal(await page.locator("#draftNote").isHidden(), true); assert.deepEqual(await second(), { book: undefined, tables: undefined }); await page.click("#cancel"); assert.deepEqual(await cells(page, SECOND), flows);
  await page.locator("#entries button[aria-label^='Копіювати']").first().click(); await page.locator("#entries button[aria-label^='Змінити']").nth(1).click(); await how("tables"); assert.deepEqual(await form(), tables);
  assert.deepEqual(errors, []);
  await page.close();
});

test("фінальний аудит 3: «приладам» рахує прилади цеху й їдальні однією групою, а умовне N = U у ній названо", async () => {
  const { page, errors } = await open(), mix = /Частину приладів прийнято умовно/, seen = async () => mix.test(await text(page, "#tableNotes"));
  await page.click('#specific [data-value="N"]');
  for (const [code, qty] of [["52", "100"], ["29", "400"]]) { await page.selectOption("#consumer", code); if (code === "29") await page.click('#foodHow [data-value="known"]'); await page.fill("#qty", qty); await page.fill("#duration", "8"); await page.fill("#devices", code === "52" ? "10" : ""); await page.click("#add"); }
  assert.deepEqual(await cells(page, [SECOND[0], HOUR[0]]), ["3,056", "7,866"]); assert.equal(await seen(), true);
  assert.match(await page.evaluate(() => shot.notes.find((x) => x.key === "devicesMix").text), /N не введено, прийнято N = U = 400\. Це число стоїть в одній групі з установленими приладами \(Виробничі цехи звичайні: N = 10\)/);
  await page.getByRole("button", { name: "Змінити: Підприємства харчування" }).click(); await page.fill("#devices", "12"); await page.click("#add");
  assert.deepEqual(await cells(page, [...SECOND, ...HOUR]), ["1,711", "0,98", "1,103", "2,937", "1,611", "1,886"]); assert.equal(await seen(), false);
  // Споживачам умовне N стоїть лише у своєму рядку, спільної групи немає.
  await page.getByRole("button", { name: "Змінити: Підприємства харчування" }).click(); await page.fill("#devices", ""); await page.click("#add"); assert.equal(await seen(), true); await page.click('#specific [data-value="U"]'); assert.equal(await seen(), false);
  assert.deepEqual(errors, []); await page.close();
});

test("попередній аудит 4: полив і басейн у формі: витрати, одночасність, норма й час не губляться", async () => {
  const { page, errors } = await open(), main = () => cells(page, ["qday", "qmax", SECOND[0], HOUR[0]]);
  await page.selectOption("#consumer", "52"); await page.fill("#qty", "100"); await page.fill("#devices", "10"); await page.fill("#start", "8"); await page.fill("#duration", "8"); await page.click("#add");
  await page.selectOption("#consumer", "54"); await page.fill("#showerCount", "11"); await page.locator("#cycles [data-field=start]").fill("16:00"); await page.click("#add");
  await page.selectOption("#consumer", "60");
  // Норму можна стерти й набрати наново; стала норма іншої поверхні її не заступає.
  await page.fill("#waterNorm", ""); assert.equal(await page.inputValue("#waterNorm"), ""); await page.locator("#waterNorm").pressSequentially("4");
  await page.selectOption("#consumer", "61"); assert.deepEqual([await page.inputValue("#waterNorm"), await page.isDisabled("#waterNorm")], ["15", true]);
  await page.selectOption("#consumer", "60"); assert.deepEqual([await page.inputValue("#waterNorm"), await page.isDisabled("#waterNorm")], ["4", false]);
  await page.fill("#waterArea", "2000"); await page.fill("#waterTimes", "2"); await page.locator("#waterStarts input").nth(0).fill("5"); await page.locator("#waterStarts input").nth(1).fill("16"); await page.click("#add");
  await page.selectOption("#consumer", "45"); await page.fill("#poolVolume", "500"); await page.fill("#poolStart", "10"); await page.fill("#poolFill", "24"); await page.click("#add");
  // Ті самі ручні числа, що в tests/water-consumption-core.test.mjs.
  assert.deepEqual(await main(), ["74", "75,325", "6,158", "19,75"]);
  assert.match(await text(page, "#peakFlows"), /16:00–16:45/); assert.match(await text(page, "#fillNote"), /500 м³ за 24 год, 20,83 м³\/год\. У добовий баланс не входить/);
  await page.getByRole("button", { name: "Змінити: Поливання зелених" }).click();
  assert.deepEqual(await page.evaluate(() => { const { id, ...x } = readForm(); return x; }), { kind: "watering", title: "", code: 60, area: 2000, norm: 4, times: 2, minutes: 60, starts: ["05:00", "16:00"], daily: true, peak: true, ls: null });
  await page.uncheck("#waterPeak"); await page.click("#add"); assert.deepEqual(await main(), ["74", "75,325", "3,936", "11,75"]);
  await page.getByRole("button", { name: "Змінити: Поповнення басейну" }).click(); await page.uncheck("#poolDaily"); await page.click("#add"); assert.deepEqual(await main(), ["24", "25,325", "3,936", "11,75"]);
  // Неможливий графік названо одразу.
  await page.getByRole("button", { name: "Змінити: Поливання зелених" }).click(); await page.fill("#waterTimes", "24"); await page.fill("#waterMinutes", "90"); for (const x of await page.locator("#waterStarts input").all()) await x.fill(""); await page.click("#add");
  assert.match(await page.textContent("#addState"), /не вміщуються в добу: 24 по 90 хв/); assert.equal(await page.getAttribute("#waterMinutes", "aria-invalid"), "true");
  assert.deepEqual(errors, []);
  await page.close();
});

test("вікно результатів: головне видно без прокручування, решта згорнута; тепло стоїть у кінці форми", async () => {
  const { page, errors } = await open();
  await page.selectOption("#consumer", "52"); await page.fill("#devices", "10"); await page.click('#specific [data-value="N"]');
  const box = await page.locator("#result").boundingBox();
  assert.ok(box.y + box.height <= 900, `вікно результатів закінчується на ${Math.round(box.y + box.height)} px`);
  assert.deepEqual(await page.locator("#result details").evaluateAll((all) => all.filter((x) => x.open).length), 0);
  assert.deepEqual(await page.evaluate(() => ["peakTotalLs", "peakTotalM3h", "qday", "qmax"].map((id) => document.getElementById(id).checkVisibility())), [true, true, true, true]);
  assert.equal(await page.evaluate(() => Boolean(document.getElementById("add").compareDocumentPosition(document.getElementById("heatInput")) & Node.DOCUMENT_POSITION_FOLLOWING)), true);
  assert.equal(await page.locator("#tcSummer").count(), 0);
  assert.deepEqual(errors, []);
  await page.close();
});

/* ---------- ТЗ 2.0 від 31.12.2026: перемикачі, страви, тепло, стоки, зведена таблиця ---------- */

const QMAX = ["qmax", "qhmax", "qcmax"];
// Цех на дві зміни по 12 год (ТЗ 2.0, п. 5.3): люди в кожній зміні та прилади N, Nh, Nc.
async function shop(page, people, devices) {
  await page.selectOption("#consumer", "52");
  await page.click('[data-shifts="2x12"]');
  for (const [i, start] of ["8", "2000"].entries()) { const row = page.locator("#shifts .shift").nth(i); await row.locator("[data-field=people]").fill(String(people)); await row.locator("[data-field=start]").fill(start); }
  for (const [i, id] of ["devices", "devicesHot", "devicesCold"].entries()) await page.fill("#" + id, String(devices[i]));
}

test("ТЗ 5.3: «споживачам», «приладам» і «окремо для кожного» дають числа ТЗ; вибір показано біля результату", async () => {
  const { page, errors } = await open(), pressed = () => page.locator("#specific [aria-pressed=true]").textContent();
  await page.selectOption("#climate", "1");
  await shop(page, 17, [7, 3, 7]); await page.click("#add"); await shop(page, 69, [22, 15, 22]); await page.click("#add");
  assert.equal(await pressed(), "Споживачам", "типове положення погоджено в ТЗ, Р-3");
  assert.deepEqual(await cells(page, [...DAY, ...QMAX]), ["4,3", "1,892", "2,408", "6,579", "2,895", "3,684"]); // kd 1,53
  assert.deepEqual(await cells(page, [...HOUR, ...SECOND]), ["0,92", "0,66", "0,705", "0,53", "0,42", "0,41"]);
  assert.match(await text(page, "#conditions"), /Питома витрата на споживача \(U\)/);
  await page.click('#specific [data-value="N"]');
  assert.equal(await pressed(), "Приладам");
  assert.deepEqual(await cells(page, QMAX), ["7,611", "3,349", "4,262"]); // kd 1,77 за тими самими приладами обох змін
  assert.deepEqual(await cells(page, [...HOUR, ...SECOND]), ["1,081", "0,683", "0,705", "0,629", "0,435", "0,41"]);
  assert.match(await text(page, "#conditions"), /Питома витрата на прилад \(N\)/);
  // Окремо для кожного: цех А лишається за споживачами, цех Б переведено на прилади. Різні основи не об'єднуються в одну групу.
  await page.click('#specific [data-value="U"]'); await page.click('#specific [data-value="each"]');
  assert.deepEqual(await cells(page, [...HOUR, ...SECOND]), ["0,92", "0,66", "0,705", "0,53", "0,42", "0,41"], "перемикання саме чисел не змінює");
  assert.equal(await page.locator("#basisField").isVisible(), true);
  await page.getByRole("button", { name: /^Змінити/ }).nth(1).click();
  await page.click('#basisOwn [data-value="N"]'); await page.click("#add");
  assert.deepEqual(await cells(page, [...HOUR, ...SECOND]), ["1,287", "0,816", "0,86", "0,874", "0,649", "0,59"]); // 0,36 + 0,927; 0,22 + 0,596; 0,28 + 0,58; 0,3 + 0,574; 0,25 + 0,399; 0,23 + 0,36
  assert.deepEqual(await page.locator("#summary tbody tr td:nth-child(12)").evaluateAll((all) => all.slice(0, 2).map((x) => x.textContent)), ["U = 17 / 17 / 17", "N = 22 / 15 / 22"]);
  assert.deepEqual(errors, []);
  await page.close();
});

test("ТЗ В-3: зведена таблиця має рядок кожного споживача, суму рядків і спільний розрахунок, підписані окремо", async () => {
  const { page, errors } = await open();
  await page.selectOption("#climate", "1");
  await shop(page, 17, [7, 3, 7]); await page.click("#add"); await shop(page, 69, [22, 15, 22]); await page.click("#add");
  const heads = await page.locator("#summary thead").evaluateAll((all) => all.map((x) => x.textContent.replace(/\s+/g, " "))), rows = await page.locator("#summary tbody tr").evaluateAll((all) => all.map((x) => [...x.children].map((c) => c.textContent)));
  assert.match(heads.join(" "), /№.*Споживач.*Норма, л\/добу.*Прилади.*T, год.*Графік.*Питому віднесено до.*QT, м³\/добу.*kd.*Qmax, м³\/добу.*qT, м³\/год.*Питома, л\/год.*qhr, м³\/год.*q, л\/с.*kmin.*qhr min, м³\/год.*Тепло, кВт/);
  const labels = rows.map((x) => x.join(" ").trim().replace(/ +/g, " "));
  assert.equal(labels.filter((x) => /^1 ?Виробничі цехи звичайні/.test(x)).length, 1); assert.equal(labels.filter((x) => /^2 ?Виробничі цехи звичайні/.test(x)).length, 1);
  const sum = labels.find((x) => x.startsWith("Сума рядків")), joint = labels.find((x) => x.startsWith("По об’єкту, спільний розрахунок"));
  // Сума рядків: 0,36 + 0,76; 0,22 + 0,585; 0,28 + 0,58 м³/год; 0,3 + 0,47; 0,25 + 0,39; 0,23 + 0,36 л/с. Спільний розрахунок менший.
  assert.match(sum, /1,12 0,805 0,86 0,77 0,64 0,59/); assert.match(joint, /0,92 0,66 0,705 0,53 0,42 0,41/);
  assert.match(await text(page, "#summaryNotes"), /[Сс]ум.* рядків/);
  assert.ok(await page.locator("#summary").isVisible());
  // Те саме в аркуші друку й у записці.
  await page.evaluate(() => { window.print = () => { window.printed = 1; }; });
  for (const id of ["printTable", "printNote"]) { await page.evaluate((x) => { window.printed = 0; document.getElementById(x).click(); }, id); await page.waitForFunction(() => window.printed); const printed = await page.evaluate(() => document.getElementById("printReportRoot").textContent); assert.match(printed, /Сума рядків/); assert.match(printed, /По об’єкту, спільний розрахунок/); assert.match(printed, /1,120,8050,860,770,640,59/); assert.match(printed, /0,920,660,7050,530,420,41/); await page.evaluate(() => dispatchEvent(new Event("afterprint"))); }
  assert.deepEqual(errors, []);
  await page.close();
});

test("ТЗ Ф-6: кількість страв автоматично й власноруч (898 і 1150); час роботи й місця тоді не впливають", async () => {
  const { page, errors } = await open();
  await page.selectOption("#consumer", "29");
  await page.fill("#foodSeats", "100"); await page.selectOption("#foodMode", "canteen"); await page.fill("#foodHours", "8");
  assert.match(await text(page, "#foodFormula"), /2,2 × 100 × 3 × 8 × 0,45 = 2\s?376 страв/);
  await page.click("#add");
  assert.deepEqual(await cells(page, DAY), ["28,512", "9,504", "19,008"]); // 2376 × 12 / 1000; 4; 8
  assert.match(await text(page, "#entries"), /кількість страв розраховано автоматично/);
  for (const [qty, day] of [["898", ["10,776", "3,592", "7,184"]], ["1150", ["13,8", "4,6", "9,2"]]]) {
    await page.click("#clear"); await page.selectOption("#consumer", "29"); await page.click('#foodHow [data-value="known"]');
    assert.ok(await page.locator("#foodSeats").isHidden(), "поля формули сховано");
    await page.fill("#qty", qty); await page.fill("#duration", "8"); await page.click("#add");
    assert.deepEqual(await cells(page, DAY), day, qty);
    assert.match(await text(page, "#entries"), new RegExp(`${qty.replace(/^1/, "1\\s?")} × 8 год; страва.*кількість страв введено інженером`));
    // Редагування не повертає автоматичної кількості.
    await page.getByRole("button", { name: /^Змінити/ }).click();
    assert.equal(await page.locator("#foodHow [aria-pressed=true]").getAttribute("data-value"), "known"); assert.equal(await page.inputValue("#qty"), qty);
    await page.click("#cancel");
  }
  assert.deepEqual(errors, []);
  await page.close();
});

test("ТЗ Ф-1: час приймається як 8, 830, 8:30 і завжди показується на 24 год", async () => {
  const { page, errors } = await open();
  await page.selectOption("#consumer", "52");
  for (const [typed, shown] of [["8", "08:00"], ["830", "08:30"], ["8:30", "08:30"], ["8.30", "08:30"], ["2000", "20:00"], ["23:59", "23:59"], ["0", "00:00"]]) { await page.fill("#start", typed); await page.locator("#start").blur(); assert.equal(await page.inputValue("#start"), shown, typed); }
  assert.equal(await page.locator('input[type="time"]').count(), 0, "поля, яке браузер показує з AM/PM, немає");
  await page.fill("#start", "25"); await page.click("#add");
  assert.match(await text(page, "#addState"), /Час уведіть у вигляді 08:00/); assert.equal(await page.locator("#entries li").count(), 0);
  await page.fill("#start", "20"); await page.click("#add");
  assert.match(await text(page, "#entries"), /20:00/); assert.doesNotMatch(await page.evaluate(() => document.getElementById("main").textContent), /\b[AP]M\b/);
  assert.deepEqual(errors, []);
  await page.close();
});

test("ТЗ Р-7 і Р-9: тепловтрати відсотком або за довжинами, не разом; температура гарячої води змінює тепло, а не воду", async () => {
  const { page, errors, add } = await open(), heat = () => text(page, "#heatTable");
  await add(52, 100); await page.evaluate(() => { document.getElementById("heatInput").open = true; });
  const water = await cells(page, [...DAY, ...HOUR, ...SECOND]);
  assert.deepEqual([await page.inputValue("#lossPercent"), await page.inputValue("#thWater"), await page.inputValue("#tcWinter")], ["10", "55", "5"]);
  assert.match(await heat(), /8,773 ?без втрат 7,975|без втрат 7,975.*8,773/); assert.match(await heat(), /151,844/); // 1,16 × 0,1375 × 50 × 1,1; 1,16 × 2,38 × 50 × 1,1
  await page.fill("#thWater", "60");
  assert.match(await heat(), /th = 60 °С.*9,65.*167,028/); // 1,16 × 0,1375 × 55 × 1,1; 1,16 × 2,38 × 55 × 1,1
  assert.deepEqual(await cells(page, [...DAY, ...HOUR, ...SECOND]), water, "витрат води температура не змінює");
  assert.match(await text(page, "#infoNotes") + await text(page, "#tableNotes"), /температур.*60 °С/i, "сказано, що температуру змінив користувач");
  await page.fill("#thWater", "5"); assert.equal(await heat(), "Перевірте температуру й тепловтрати."); assert.match(await text(page, "#tableNotes"), /Теплове навантаження не пораховано/); // гаряча має бути гарячішою за холодну
  await page.fill("#thWater", "55"); await page.fill("#lossPercent", "0");
  assert.match(await heat(), /7,975.*138,04/);
  await page.fill("#lossPercent", "25");
  assert.equal(await heat(), "Перевірте температуру й тепловтрати."); assert.match(await text(page, "#tableNotes"), /відсоток тепловтрат від 0 до 20 %/); // понад 20 % не приймається й мовчки не обрізається
  await page.fill("#lossPercent", "10"); await page.click('#lossMode [data-value="pipes"]');
  assert.ok(await page.locator("#lossPercent").isHidden()); assert.match(await heat(), /7,975.*138,04/); // відсоток не додається
  await page.fill("#lengthK", "200"); await page.fill("#lengthS", "300");
  assert.match(await heat(), /12,275.*142,34.*4,3/);
  await page.click('#lossMode [data-value="percent"]');
  assert.ok(await page.locator("#lengthK").isHidden()); assert.match(await heat(), /151,844/); assert.doesNotMatch(await heat(), /4,3(?!\d)/); // втрати за довжинами не додаються
  assert.deepEqual(errors, []);
  await page.close();
});

test("ТЗ Р-8: стоки = вода + один прилад із найбільшим стоком, з незмінним застереженням і без межі 8 л/с", async () => {
  const { page, errors, add } = await open(), table = () => text(page, "#drainTable");
  await add(52, 100);
  assert.match(await table(), /1,1 \+ 1,6 = 2,7/); assert.match(await table(), /Унітаз/);
  assert.match(await table(), /Спрощена оцінка для об’єкта\. Не замінює розрахунок конкретного каналізаційного стояка за п\. 5\.4: потрібен перелік приладів, приєднаних саме до цього стояка/);
  assert.match(await table(), /балансова оцінка/);
  await page.evaluate(() => { document.getElementById("drainInput").open = true; });
  const other = await page.locator("#drainFixture option").evaluateAll((all) => all.map((x) => [x.value, x.textContent]).find(([, x]) => /^Раковина/.test(x) || /0,6 л\/с/.test(x)));
  await page.selectOption("#drainFixture", other[0]);
  const s = +other[1].match(/([\d,]+) л\/с/)[1].replace(",", ".");
  assert.match(await table(), new RegExp(`1,1 \\+ ${String(s).replace(".", ",")} = ${String(Math.round((1.1 + s) * 1000) / 1000).replace(".", ",")}`));
  // Велика витрата води: прилад додається так само, межі 8 л/с немає. Полив у стоки не входить.
  await add(52, 5000); const q = +(await page.textContent("#peakTotalLs")).replace(",", "."); assert.ok(q > 8);
  assert.match(await table(), new RegExp(`\\+ ${String(s).replace(".", ",")} = ${String(Math.round((q + s) * 1000) / 1000).replace(".", ",")}`));
  const before = await table(); await page.click('[data-kind="watering"]'); await page.fill("#waterArea", "1000"); await page.click("#add");
  assert.equal((await table()).match(/Середня добова ?([\d,\s]+ ?м³)/)[1], before.match(/Середня добова ?([\d,\s]+ ?м³)/)[1]); assert.match(await table(), /[Пп]олив/);
  assert.deepEqual(errors, []);
  await page.close();
});

test("ТЗ, розділ 6: порожня й нульова кількість не стають нулем у розрахунку, причину названо", async () => {
  const { page, errors, add } = await open();
  await add(52, 100); const clean = await cells(page, [...DAY, ...HOUR, ...SECOND]);
  for (const qty of ["", "0"]) {
    await page.fill("#qty", qty); await page.click("#add");
    assert.match(await text(page, "#addState"), /Кількість U має бути цілим числом, більшим за нуль/); assert.equal(await page.locator("#entries li").count(), 1);
    await page.fill("#qty", "100"); if (await page.locator("#draftOff").isVisible()) await page.click("#draftOff");
  }
  assert.deepEqual(await cells(page, [...DAY, ...HOUR, ...SECOND]), clean);
  assert.doesNotMatch(await page.evaluate(() => document.body.innerText), /NaN|undefined|#VALUE|Infinity/);
  assert.deepEqual(errors, []);
  await page.close();
});

test("1366 × 768: головні числа видно без прокручування в обох режимах; 390 px: нові перемикачі й таблиця не розширюють сторінки", async () => {
  const { page, errors } = await open();
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.selectOption("#climate", "1"); await shop(page, 17, [7, 3, 7]);
  for (const mode of ["U", "N", "each"]) {
    await page.click(`#specific [data-value="${mode}"]`); await page.evaluate(() => scrollTo(0, 0));
    const low = await page.evaluate((ids) => Math.max(...ids.map((id) => document.getElementById(id).getBoundingClientRect().bottom)), [...DAY, ...QMAX, ...HOUR, ...SECOND]);
    assert.ok(low <= 768, `${mode}: останнє число закінчується на ${Math.round(low)} px`);
  }
  await page.click("#add"); await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => { for (const x of document.querySelectorAll("details")) x.open = true; });
  for (const act of ['#lossMode [data-value="pipes"]', '#lossMode [data-value="percent"]', '#specific [data-value="U"]']) { await page.click(act); assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), act); }
  await page.selectOption("#consumer", "29"); await page.click('#foodHow [data-value="known"]'); assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "страви");
  assert.deepEqual(errors, []);
  await page.close();
});
