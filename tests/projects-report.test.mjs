// PDF-звіт проєкту (assets/projects-report.js): повнота трьох видів звіту для водопроводу, каналізації та змішаного проєкту,
// підстановки, старі й неповні записи, конкретна редакція, чужий текст, робота без мережі, компонування сторінок, 2000 ділянок.
// Потрібен Playwright. Запуск: node --test tests/projects-report.test.mjs
// Інший браузер: BROWSER=firefox або BROWSER=webkit перед командою. Файл PDF уміє створювати лише Chromium,
// тому в інших браузерах той самий звіт перевіряється у режимі друку без створення файла.
import test, { after, afterEach, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { extname } from "node:path";

const ENGINE = process.env.BROWSER || "chromium", engine = createRequire(import.meta.url)("playwright")[ENGINE];
const root = new URL("../", import.meta.url);
const read = (path) => readFileSync(new URL(path, root), "utf8");
const ORIGIN = "https://projects.test", PAGE = ORIGIN + "/projects.html";
const PAYLOAD = `"'><img src=x onerror="window.hacked=1"><script>window.hacked=1</script>`;
const LONG = "Щ".repeat(120);
const snapshots = (name) => JSON.parse(read(`tests/data/projects/${name}.vk-project.json`)).payload.revisions.map((x) => x.snapshot);
const [one, two] = snapshots("zrazok-v1"), [sewer] = snapshots("zrazok-kanalizatsiia-v1"), [roof] = snapshots("zrazok-pokrivlia-v1"), waters = snapshots("zrazok-vodospozhyvannia-v1");
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".woff2": "font/woff2" };
let browser, context, requests, errors;

before(async () => { browser = await engine.launch(); });
after(async () => { await browser?.close(); });
beforeEach(async () => {
  requests = []; errors = [];
  context = await browser.newContext({ viewport: { width: 1366, height: 900 }, locale: "uk-UA", timezoneId: "Europe/Kyiv" });
  context.setDefaultTimeout(10000);
  context.on("request", (x) => requests.push(x.url()));
  await context.route("**/*", (route) => {
    const { origin, pathname } = new URL(route.request().url());
    if (origin !== ORIGIN) return route.abort();
    try { return route.fulfill({ contentType: TYPES[extname(pathname)] ?? "text/plain", body: readFileSync(new URL("." + pathname, root)) }); } catch { return route.fulfill({ status: 404, body: "" }); }
  });
  // Справжнє вікно друку зупинило б тест, тому лише рахуємо його виклики.
  await context.addInitScript(() => { window.printed = 0; window.print = () => { window.printed++; }; });
});
afterEach(async () => {
  await context.close();
  assert.deepEqual(errors, []);
  assert.deepEqual(requests.filter((x) => !x.startsWith(ORIGIN + "/") && !x.startsWith("data:") && !x.startsWith("blob:")), [], "запити на інші адреси");
});

const calc = (title, snapshot, fields = {}) => ({ title, snapshot, ...fields });
// Створює проєкт просто в сховищі й відкриває його на сторінці.
async function project(calculations, fields = {}) {
  const page = await context.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(PAGE);
  const id = await page.evaluate(async ([fields, list]) => {
    const s = await VKProjects.open();
    try {
      const { project } = await s.createProject({ name: "Мережі селища", ...fields });
      for (const { more = [], ...x } of list) {
        let { calculation, revision } = await s.createCalculation({ projectId: project.id, ...x });
        for (const y of more) ({ revision } = await s.saveRevision({ calculationId: calculation.id, baseRevisionId: revision.id, ...y }));
      }
      return project.id;
    } finally { s.close(); }
  }, [fields, calculations]);
  await page.goto(`${PAGE}#project=${id}`);
  await page.reload();
  await page.waitForSelector('[data-key="report"]');
  return page;
}
const go = (page) => page.locator("#dialog").getByRole("button", { name: "Сформувати звіт", exact: true }).click();
const ready = (page, times = 1) => page.waitForFunction((n) => window.printed === n && document.getElementById("projectReport"), times);
async function report(page, mode = "full", times = 1) {
  await page.click('[data-key="report"]');
  await page.check(`#dialog input[value="${mode}"]`);
  await go(page);
  await ready(page, times);
}
// Увесь видимий текст звіту. Нерозривні пробіли зведено до звичайних.
const plain = (text) => text.replace(/[\s\u00a0]+/g, " ").trim();
const textOf = async (page, selector = "#projectReport .vkr-page") => plain((await page.locator(selector).evaluateAll((all) => all.map((x) => x.textContent))).join(" "));
const cells = (page, selector) => page.locator(selector).evaluateAll((all) => all.map((table) => [...table.rows].slice(1).map((row) => [...row.cells].map((x) => x.textContent.replace(/[\s\u00a0]+/g, " ").trim()))));
const kinds = (page) => page.locator("#projectReport .vkr-page").evaluateAll((all) => all.map((x) => [x.classList.contains("vkr-wide-page") ? "альбомна" : "книжкова", x.querySelector("h1").textContent]));
const has = (text, part, what = "") => assert.ok(text.includes(plain(String(part))), `${what} немає у звіті: ${part}`);
const done = (page) => page.evaluate(() => dispatchEvent(new Event("afterprint")));
// Як у браузерному показі: до 5 чи 6 значущих цифр, пробіли між тисячами й кома.
const shown = (x, digits) => plain(Number(x.toPrecision(digits)).toLocaleString("uk-UA", { maximumFractionDigits: 10 }).replace("-", "−"));

test("модуль звіту підключено з номером, що відповідає вмісту файла; калькулятора й мережі він не використовує", async () => {
  const code = read("assets/projects-report.js"), hash = createHash("sha256").update(code).digest("hex").slice(0, 8), html = read("projects.html");
  assert.ok(html.includes(`src="assets/projects-report.js?v=${hash}"`), `У projects.html вкажіть ?v=${hash}`);
  assert.doesNotMatch(code, /fetch\(|XMLHttpRequest|WebSocket|sendBeacon|localStorage|indexedDB|innerHTML|insertAdjacentHTML|eval\(|VKWaterPressure|VKSewerHydraulics|VKProjectCalculator/);
  assert.doesNotMatch(html, /calculators\/[\w-]+\.js|projects-water-pressure\.js|projects-sewer-hydraulics\.js|data\/library/);
});

test("напірний водопровід: звіт містить усі збережені дані кожної ділянки", async () => {
  const page = await project([calc("Вулиця Садова", two, { object: "Мережі майданчика", system: "В1", comment: "Додано ділянку" })], { code: "ЗР-7", client: "Замовник", place: "Місто", author: "Автор", note: "Примітка до проєкту" });
  await report(page);
  const text = await textOf(page);
  assert.deepEqual(await kinds(page), [["книжкова", "Звіт проєкту: Мережі селища"], ["альбомна", "1. Вулиця Садова: зведена відомість"], ["книжкова", "1. Вулиця Садова: пояснювальна записка"]]);
  for (const x of ["ЗР-7", "Замовник", "Місто", "Автор", "Примітка до проєкту", "Мережі майданчика", "Система: В1", "Додано ділянку", `версія ${two.calcVersion}`, `версія ${two.methodVersion}`, "Редакція: 1 від"]) has(text, x);
  const [sheet] = await cells(page, ".vkr-sheet");
  assert.deepEqual(sheet, two.table.rows.map((x, i) => [String(i + 1), ...x.map((y) => plain(y) || "—")]));
  assert.equal(await page.locator(".vkr-item").count(), two.items.length);
  const covered = /^(Re|Режим течії|λ|Метод|Гідравлічний ухил i|Втрати на тертя|Місцеві втрати|Сумарні втрати|Розрахунковий надлишковий тиск у кінці ділянки|Швидкість: .*)$/;
  for (const [i, item] of two.items.entries()) {
    const block = await textOf(page, `.vkr-item >> nth=${i}`), inputs = (await cells(page, `.vkr-item >> nth=${i} >> .vkr-twin`))[0].flatMap((x) => [x.slice(0, 2), x.slice(2)]);
    has(block, item.title);
    // Поля показано в таблиці вихідних даних, решту рядків — у ході розрахунку, перевірках чи результаті.
    for (const [name, value] of item.rows.filter(([name]) => !covered.test(name))) assert.ok(inputs.some((x) => x[0] === plain(name) && x[1] === plain(value)), `${name}: ${value}`);
    for (const x of item.checks) for (const y of [x.label, x.title, x.detail, x.source]) has(block, y, "перевірки");
    for (const x of [...item.warnings.map((y) => y.text), ...item.infos, item.status]) has(block, x, "застереження");
    for (const key of ["Q", "v", "i", "H", "Hf", "Hl"]) has(block, item.display[key], key);
    has(block, item.display.endPressure ? `${item.display.endPressure} м вод. ст.` : "тиск у кінці не визначався");
  }
  for (const x of [...two.items.flatMap((y) => y.sources), ...two.datasets.map((y) => y.id)]) has(text, x);
  for (const x of ["(К.1)", "(К.2)", "λ — коефіцієнт гідравлічного опору", "Не охоплює внутрішніх мереж", "остаточне рішення приймає проєктувальник"]) has(text, x);
  assert.doesNotMatch(text, /відповідає нормам|undefined|null|NaN|\[object/);
});

test("місце будівництва на титулі: пункт, окрема точка, рішення інженера, місце об'єкта; без місця рядків немає", async () => {
  const site = { code: "UA46020110010055555", name: "Східниця" + PAYLOAD, category: "селище", region: "Львівська область", raion: "", hromada: "", lat: 49.2243, lon: 23.3548, point: { lat: 49.22, lon: 23.36 }, dataset: "GEO-KATOTTG", verified: "2026-12-28", decisions: [{ id: "arch-climate", value: "IIIА", text: "Район IIIА" }] };
  const page = await project([calc("В1", one, { object: "Котельня" }), calc("В2", one, { object: "Їдальня" })], { place: "вул. Садова, 1" });
  await report(page);
  assert.doesNotMatch(await textOf(page), /Місце будівництва|Місце об’єкта/);
  await done(page);
  await page.evaluate(async (site) => {
    const s = await VKProjects.open();
    try {
      const [{ id }] = await s.listProjects();
      await s.setSite(id, 1, { site });
      await s.setSite(id, 2, { object: "Котельня", site: { ...site, name: "Ужгород", point: null, decisions: [] } });
      await s.setSite(id, 3, { object: "Об'єкт без розрахунків", site });
    } finally { s.close(); }
  }, site);
  await page.reload();
  await page.waitForSelector('[data-key="report"]');
  await report(page);
  const cover = await textOf(page, "#projectReport .vkr-page >> nth=0");
  for (const x of ["Місце будівництва", site.name + ", селище, Львівська область; точка будівництва 49,2200; 23,3600; вибрано інженером: Район IIIА", "Місце об’єкта «Котельня»", "Ужгород, селище, Львівська область", "Адреса чи ділянка", "вул. Садова, 1"]) has(cover, x);
  assert.doesNotMatch(cover, /Об'єкт без розрахунків|Місце об’єкта «Їдальня»/);
  assert.equal(await page.evaluate(() => window.hacked), undefined);
});

test("самопливна каналізація: параметри з походженням, кроки, перевірки з межами, методика й джерела", async () => {
  const page = await project([calc("Побутова мережа", sewer)]);
  await report(page);
  const text = await textOf(page);
  assert.deepEqual((await cells(page, ".vkr-sheet"))[0], sewer.table.rows.map((x, i) => [String(i + 1), ...x.map((y) => plain(y) || "—")]));
  for (const [i, item] of sewer.items.entries()) {
    const at = `.vkr-item >> nth=${i}`, block = await textOf(page, at);
    for (const x of [item.title, item.adopted.network, item.adopted.site, item.adopted.material, item.adopted.pipe, item.adopted.method, item.status, ...item.infos, ...item.warnings.map((y) => y.text)]) has(block, x);
    const [inputs] = await cells(page, `${at} >> .vkr-inputs`), [steps] = await cells(page, `${at} >> .vkr-steps`), [checks] = await cells(page, `${at} >> .vkr-checks`);
    assert.equal(inputs.length, item.parameters.length);
    item.parameters.forEach((x, k) => {
      const [symbol, name, value, origin] = inputs[k], source = sewer.references.find((y) => y.id === x.reference);
      assert.deepEqual([symbol, name], [x.symbol, plain(x.note ? `${x.name}. ${x.note}` : x.name)]);
      if (x.value >= 1e-4 && x.unit !== "років") assert.equal(value, plain(`${shown(x.value, 6)} ${x.unit}`));
      if (x.origin === "input") assert.equal(origin, "введено користувачем");
      if (x.origin === "table" || x.origin === "computed") { has(origin, source.title); has(origin, source.clause); }
      assert.equal(origin.startsWith("обчислено за розмірами"), x.origin === "computed");
    });
    assert.deepEqual(steps, item.steps.map((x) => [plain(x.title), plain(x.substitution), plain(`${shown(x.value, 5)} ${x.unit}`)]));
    assert.equal(checks.length, item.checks.length);
    item.checks.forEach((x, k) => {
      const [label, actual, limits, result, detail, source] = checks[k];
      assert.deepEqual([label, result, source], [plain(x.label), plain(x.title), plain(x.source)]);
      if (x.actual) assert.equal(actual, plain(`${x.actual.name}: ${shown(x.actual.value, 6)} ${x.actual.unit}`)); else assert.equal(actual, "—");
      for (const y of x.limits) has(limits, `${y.name}: ${y.op} ${shown(y.value, 6)} ${y.unit}`);
      has(detail, x.detail);
      if (x.reason) has(detail, x.reason);
    });
  }
  const [method] = sewer.methods;
  for (const x of [`Методика ${method.version}`, method.scope, ...method.limitations, ...method.formulas.flatMap((y) => [y.text, y.number]), ...method.symbols.flatMap((y) => [y.symbol, y.meaning, y.unit])]) has(text, x);
  for (const x of sewer.references.filter((y) => y.kind !== "user")) for (const y of [x.title, x.edition, x.clause, x.url]) has(text, y, "джерела");
  has(text, "Значення з позначкою «введено користувачем» задав виконавець розрахунку.");
  for (const x of sewer.datasets) has(text, x.id);
  has(text, "не виконано вимоги: 1; перевірити вручну: 1; є застереження: 1");
  has(text, "Потребують зміни рішення або обґрунтування: Д1–Д2.");
  has(text, "Частину вимог треба перевірити вручну: К2–К3.");
  assert.doesNotMatch(text, /відповідає нормам|undefined|null|NaN|\[object/);
});

test("підстановки: якщо порахувати записаний вираз, виходить записаний результат", async () => {
  const page = await project([calc("Вода", two), calc("Стоки", sewer), calc("Дощ", roof)]);
  await report(page, "note");
  // Незалежний обчислювач записаного тексту: степені, корені, логарифм і десяткові коми.
  const digits = "⁰¹²³⁴⁵⁶⁷⁸⁹", value = (text) => {
    const code = plain(text).replace(/(\d) (?=\d{3})/g, "$1").replace(/,/g, ".").replace(/−/g, "-").replace(/⁻?[⁰¹²³⁴⁵⁶⁷⁸⁹]+/g, (x) => `**(${[...x].map((c) => c === "⁻" ? "-" : digits.indexOf(c)).join("")})`)
      .replace(/\^/g, "**").replace(/√(\d[\d.]*)/g, "Math.sqrt($1)").replace(/√\(/g, "Math.sqrt(").replace(/lg\(/g, "Math.log10(").replace(/arccos\(/g, "Math.acos(").replace(/sin (\d[\d.]*)/g, "Math.sin($1)").replace(/π/g, "Math.PI").replace(/·/g, "*");
    assert.match(code, /^[-+*/().\d\s]*(?:(?:Math\.(?:sqrt|log10|acos|sin|PI))[-+*/().\d\s]*)*$/, text);
    return Function(`return ${code}`)();
  };
  const rows = await page.locator(".vkr-steps tbody tr").evaluateAll((all) => all.map((row) => {
    row = row.cloneNode(true);
    row.querySelectorAll("sup").forEach((x) => x.replaceWith(`^(${x.textContent})`));
    return [...row.cells].map((x) => x.textContent.replace(/[\s\u00a0]+/g, " ").trim());
  }));
  let checked = 0;
  for (const [name, substitution, result] of rows) {
    // Без обчислення: перша витрата лише переводиться в м³/с, а нижче — «не визначено» й «не враховано».
    if (/ л\/с$|^не |ізолініями/.test(substitution)) continue;
    const parts = substitution.split(" = "), written = value(parts.at(-1)), expected = value(result.match(/^[−\d][\d ]*(?:,\d+)?(?:·10⁻?[⁰¹²³⁴⁵⁶⁷⁸⁹]+)?/)[0]);
    const inverse = parts[0].startsWith("1/√"), actual = inverse ? 1 / written ** 2 : written;
    assert.ok(Math.abs(actual - expected) <= Math.abs(expected) * 2e-3 + 1.1e-3 * (/ м( вод\. ст\.)?$/.test(result) && !/діаметр|радіус/.test(name)) + 5.1e-3 * /^Витрата Q, формула \(21\)/.test(name), `${name}: ${substitution} → ${actual}, записано ${result}`);
    checked++;
  }
  assert.ok(checked > 35, `перевірено підстановок: ${checked}`);
});

test("дощовий стік з покрівлі: зони, дощ, хід розрахунку й застереження зі знімка, без загального висновку про водостік", async () => {
  const page = await project([calc("Дах", roof, { object: "Будинок 1" }), calc("Вода", one), calc("Стоки", sewer)]);
  await report(page);
  const pages = page.locator("#projectReport .vkr-page"), note = plain(await pages.nth(2).textContent()), sheet = plain(await pages.nth(1).textContent()), cover = plain(await pages.nth(0).textContent());
  assert.deepEqual((await kinds(page)).map(([x]) => x), ["книжкова", "альбомна", "книжкова", "альбомна", "книжкова", "альбомна", "книжкова"]);
  has(cover, "5 зон"); has(cover, "Q лише 4 з 5 зон = 91 л/с"); has(cover, "витрату не визначено: 1; не виконано вимоги: 1; перевірити вручну: 1; є застереження: 1");
  has(sheet, "Параметри дощу: Київ, Північні області, таблиця А.1 ДБН В.2.5-75:2013; q₂₀ = 104 л/(с·га), n₃ = 0,69, P = 1 рік."); has(sheet, "Це не повна витрата з покрівлі."); has(sheet, "У відомості наведено всі зони редакції: 5.");
  assert.doesNotMatch(note + sheet, /ділян/i);
  roof.items.forEach((item, i) => {
    has(note, `Зона ${i + 1} «${item.title}»`);
    for (const x of item.parameters) { has(note, x.text, x.name); if (x.note) has(note, x.note); }
    for (const x of item.steps) { has(note, x.title.replace(/[_^]\{(.*?)\}/g, "$1")); has(note, x.substitution.replace(/[_^]\{(.*?)\}/g, "$1")); has(note, x.result); }
    for (const x of item.checks) for (const part of [x.label, x.title, x.detail, x.source]) has(note, part);
    has(note, item.status);
  });
  has(note, roof.items[4].reading.text);
  has(note, "Для 3 з 5 зон пропускну здатність воронок не перевірено"); has(note, "Це розрахункова витрата, а не перевірка всього внутрішнього водостоку."); has(note, "DBN64-FIG1");
  has(note, "Потребують зміни рішення або обґрунтування: Навіс, Довгий скат."); has(note, "Частину вимог треба перевірити вручну: Прибудова.");
  // Чого розрахунок не перевіряє, сказано і в записці, і під таблицею.
  for (const x of ["геометрію водозбірної площі та фактичні напрямки стоку", "розташування й фактичне навантаження кожної воронки", "гідравліку жолобів", "пропускну здатність стояків і відвідних трубопроводів", "роботу водостоку при засміченні", "аварійне водовідведення як повноцінну систему"]) { has(note, x); has(sheet, x); }
  has(note, "Порівняння з паспортною продуктивністю воронок не підтверджує працездатності всієї системи.");
  has(note, "Паспортна продуктивність за прийнятим розподілом — достатня"); has(note, "за умови рівномірного розподілу витрати");
  has(sheet, "Не виявлено зауважень у межах реалізованих перевірок"); has(note, "Витрату пораховано. Не виявлено зауважень у межах реалізованих перевірок.");
  assert.doesNotMatch(note + sheet + cover, /[Зз]ауважень немає|Застережень до даних|У межах паспорта/);
  assert.doesNotMatch(note, /вимоги ДБН виконано|відповідає (нормам|ДБН)|\bnull\b|undefined|NaN/);
  await done(page);

  // Окремо таблиця й записка: ті самі числа.
  const short = await project([calc("Дах", roof)], { name: "Види" });
  for (const [mode, count, expected] of [["table", 1, "альбомна"], ["note", 2, "книжкова"]]) {
    await report(short, mode, count);
    assert.deepEqual((await kinds(short)).map(([x]) => x), ["книжкова", expected]);
    const text = plain(await short.locator("#projectReport").textContent());
    for (const item of roof.items) if (item.display.Q) for (const key of ["F", "K", "Q"]) has(text, item.display[key]);
    await done(short);
  }

  // Після збереження місце проєкту змінили: титул називає обидва місця, числа лишаються.
  const at = (code, name) => ({ code, name, category: "", region: "", raion: "", hromada: "", lat: 48.6191, lon: 22.2716, point: null, dataset: "GEO-KATOTTG", verified: "2026-12-28", decisions: [] }), rainAt = { ...roof.items[0].inputs.rain, origin: { name: "Ужгород", code: "UA21100230010016545", point: null, place: "project", choice: "confirmed" } };
  const own = { ...roof, items: roof.items.map((x) => ({ ...x, inputs: { ...x.inputs, rain: rainAt }, rows: [...x.rows, ["Місце, для якого взято дощ", "Ужгород, код КАТОТТГ UA21100230010016545, з картки проєкту"], ["Як визначено параметри дощу", "запис таблиці А.1 однозначно відповідає місцю будівництва"]] })) }, warning = "Місце змінилося. «Дах»: параметри дощу взято для «Ужгород», а в картці проєкту тепер вказано «Бровари». Числа розрахунку відповідають попередньому місцю.";
  for (const [code, name, expected] of [["UA21100230010016545", "Ужгород", false], ["UA32060050010081797", "Бровари", true]]) {
    const placed = await project([calc("Дах", own)], { name });
    await placed.evaluate(async ([name, site]) => { const s = await VKProjects.open(); const { id } = (await s.listProjects()).find((x) => x.name === name), { project } = await s.getProject(id); await s.setSite(id, project.metaVersion, { site }); s.close(); }, [name, at(code, name)]);
    await placed.reload();
    await report(placed);
    assert.equal(plain(await placed.locator("#projectReport .vkr-page").first().textContent()).includes(warning), expected, name);
    await done(placed);
  }

  // 24 зони, ручний дощ, однакові зони: дивимося, що нічого не губиться й не виходить за край аркуша.
  // Редакцію складає сам калькулятор: вигадані тексти сховище не прийняло б.
  const rain = { ...roof.items[0].inputs.rain, mode: "manual", name: "Селище", currentName: "", region: "", dataset: "", verified: "", source: "Лист гідрометеоцентру", q20Text: "104", nText: "0,69", gamma: null, mr: null, n1: null, n2: null, n4: null };
  await context.route("**/calculators/roof-runoff.html", (route) => route.fulfill({ contentType: "text/html", body: readFileSync(new URL("calculators/roof-runoff.html", root), "utf8").replace("VKRoofRunoff.connect({", "window.adapter = VKRoofRunoff.connect(window.host = {") }));
  const maker = await context.newPage();
  await maker.goto(ORIGIN + "/calculators/roof-runoff.html");
  const many = await maker.evaluate((list) => { host.setRecords(list); return adapter.createSnapshot(); }, Array.from({ length: 24 }, (_, i) => ({ itemId: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`, inputs: { ...roof.items[0].inputs, name: `Зона ${i} ${LONG}`.trim(), rain } }))), { items } = many;
  await maker.close();
  assert.ok(many.notices.length);
  const big = await project([calc("Великий дах", many)], { name: "Великий" });
  await report(big);
  const text = await textOf(big);
  for (const x of items) has(text, x.title);
  has(text, "Селище, введено вручну"); has(text, "Лист гідрометеоцентру"); for (const x of many.notices) has(text, x);
  assert.doesNotMatch(text, /таблиця А\.1 ДБН В\.2\.5-75:2013; q₂₀/);
  await big.emulateMedia({ media: "print" });
  const outside = await big.locator("#projectReport .vkr-page").evaluateAll((all) => all.flatMap((x) => { const edge = x.getBoundingClientRect().right + 1; return [...x.querySelectorAll("*")].filter((y) => y.getBoundingClientRect().right > edge).map((y) => y.textContent.slice(0, 60)); }));
  assert.deepEqual(outside, []);
});

test("водоспоживання: увесь баланс зі знімка, неповний результат названо неповним", async () => {
  const page = await project([calc("Баланс", waters[2], { object: "Корпус 1", system: "В1" })], { name: "Комплекс" }), [item] = waters[2].items;
  await report(page);
  assert.deepEqual(await kinds(page), [["книжкова", "Звіт проєкту: Комплекс"], ["альбомна", "1. Баланс: зведена відомість"], ["книжкова", "1. Баланс: пояснювальна записка"]]);
  const [cover, sheet, note] = await Promise.all([0, 1, 2].map((i) => textOf(page, `#projectReport .vkr-page >> nth=${i}`)));
  has(cover, "результат частковий"); has(cover, "Qmax, неповна = ");
  for (const [name, text] of [["відомість", sheet], ["записка", note]]) {
    for (const x of item.balance.entries.consumers.concat(item.balance.entries.showers, item.balance.entries.steady)) has(text, x.name, name);
    for (const key of ["QT", "Qmax", "q", "qhr", "qT", "qmin"]) for (const x of item.display[key].match(/\d+(?:,\d+)?/g)) has(text, x, `${name}, ${key}`);
    for (const x of item.checks.filter((y) => y.cls !== "info")) has(text, x.detail, name);
    has(text, "Результат частковий"); has(text, "Калькулятор не рахує окремих ділянок мережі, діаметрів, втрат тиску, циркуляції, баків і водонагрівачів.");
    has(text, "06:00–14:00"); has(text, "душова сітка", name);
    assert.doesNotMatch(text, /undefined|\bnull\b|NaN|\[object|відповідає нормам|вимоги ДБН виконано|у межах реалізованих перевірок/);
  }
  for (const x of [...item.checks.map((y) => y.detail), ...item.sources, ...waters[2].datasets.map((y) => y.id), "Методика 1.0", "(1)", "(7)", "0,2 × 10 = 2 л/с", "не вимога ДБН"]) has(note, x, "записка");
  // Паспорт формул: позначення розділу 5 ДБН.
  assert.deepEqual(waters[2].methods[0].formulas.filter((x) => x.number).map((x) => x.text), ["Q^{tot}_{max} = Q^{tot}_{T} × k_{d}; Q^{h}_{max} = Q^{h}_{T} × k_{d}; Q^{c}_{max} = Q^{c}_{T} × k_{d}", "q^{tot}_{T} = Q^{tot}_{T}/T; q^{h}_{T} = Q^{h}_{T}/T; q^{c}_{T} = Q^{c}_{T}/T",
    "q_{hr min} = q_{T} × k_{min}", "k_{max} = q_{hr}/q_{T}", "Q^{h}_{T} = 1,16 q^{h}_{T} (55 − t^{c}) + Q^{ht}", "Q^{h}_{hr} = 1,16 q^{h}_{hr} (55 − t^{c}) + Q^{ht}", "Q^{ht} = q_{w,k} ℓ_{w,k} + q_{w,s} ℓ_{w,s}"]);
  assert.doesNotMatch(note, /[\u0304¯]|Kd|hr,min/);
  // Сторінки довідника Староверова і Шиллера: у паспорті джерел і в переліку джерел запису.
  // Житло згадується лише там, де воно є, навіть якщо в давнішому записі збережено рядок про нього.
  for (const text of [cover, sheet, note]) assert.doesNotMatch(text, /Житло:/);
  has(note, "Максимальні витрати споживачів: за таблицею А.5");
  for (const x of ["табл. 2.1, с. 6; табл. 2.2, рядок 33, с. 10; с. 15: тривалість 45 хв після зміни", "табл. 2.1, с. 6, і табл. 2.2, рядок 33, с. 10"]) has(note, x, "джерело душових");
  await done(page);
  // Два інші види й дві інші редакції: без неповноти слова «неповний» немає.
  const short = await project([calc("Баланс", waters[1])], { name: "Види" });
  for (const [mode, count, expected] of [["table", 1, "альбомна"], ["note", 2, "книжкова"]]) {
    await report(short, mode, count);
    assert.deepEqual((await kinds(short)).map(([x]) => x), ["книжкова", expected]);
    const text = await textOf(short);
    for (const x of waters[1].items[0].display.Qmax.match(/\d+(?:,\d+)?/g)) has(text, x);
    assert.doesNotMatch(text, /[Нн]еповн/);
    has(text, "не виявлено зауважень у межах реалізованих перевірок");
    await done(short);
  }
  // Місце проєкту змінили після збереження: титул називає обидва, числа лишаються.
  const site = { code: "UA21100230010016545", name: "Ужгород", zone: "IIIБ", row: "3", engineer: true, manual: false, point: null, basis: "карта", standard: "ДСТУ-Н Б В.1.1-27:2010", dataset: "CLIM", from: "project" };
  const at = (code, name) => ({ code, name, category: "", region: "", raion: "", hromada: "", lat: 48.6191, lon: 22.2716, point: null, dataset: "GEO-KATOTTG", verified: "2026-12-28", decisions: [] });
  const { itemOf, snapshotOf } = await import("./lib/projects-water.mjs"), own = snapshotOf(itemOf(waters[1].items[0].inputs.items, { climate: "3", site }));
  for (const [code, name, moved] of [["UA21100230010016545", "Ужгород", false], ["UA32060050010081797", "Бровари", true]]) {
    const placed = await project([calc("Баланс", own)], { name });
    await placed.evaluate(async ([name, site]) => { const s = await VKProjects.open(); const { id } = (await s.listProjects()).find((x) => x.name === name), { project } = await s.getProject(id); await s.setSite(id, project.metaVersion, { site }); s.close(); }, [name, at(code, name)]);
    await placed.reload();
    await report(placed);
    const text = await textOf(placed, "#projectReport .vkr-page >> nth=0");
    assert.equal(/Місце змінилося\. «Баланс»: норми взято для «Ужгород», район IIIБ, а в картці проєкту тепер вказано «Бровари»\. Числа розрахунку відповідають попередньому місцю\./.test(text), moved, `${name}: ${text}`);
    await done(placed);
  }
});

test("три види звіту й вибір розрахунків у змішаному проєкті", async () => {
  const page = await project([calc("Вода", one, { object: "Квартал 1", system: "В1" }), calc("Стоки", sewer, { object: "Квартал 1", system: "К1" })]);
  await report(page, "full");
  assert.equal(await page.title(), "Мережі селища. Повний звіт");
  assert.deepEqual(await kinds(page), [["книжкова", "Звіт проєкту: Мережі селища"], ["альбомна", "1. Вода: зведена відомість"], ["книжкова", "1. Вода: пояснювальна записка"], ["альбомна", "2. Стоки: зведена відомість"], ["книжкова", "2. Стоки: пояснювальна записка"]]);
  const contents = (await cells(page, ".vkr-contents"))[0];
  assert.deepEqual(contents.map((x) => [x[0], x[2], x[3]]), [["1", "Квартал 1", "Вода"], ["2", "Квартал 1", "Стоки"]]);
  assert.match(contents[0][1], /^Напірний водопровід/); assert.match(contents[1][1], /^Самопливна каналізація/);
  await done(page);
  // Після друку сторінка така, як була.
  assert.equal(await page.locator("#projectReport").count(), 0);
  assert.equal(await page.title(), "Проєкти — ВК / ЗВК Довідник");
  await report(page, "note", 2);
  assert.ok((await kinds(page)).every(([x]) => x === "книжкова"));
  assert.equal(await page.locator(".vkr-sheet").count(), 0);
  await done(page);
  await report(page, "table", 3);
  assert.equal(await page.locator(".vkr-item").count(), 0);
  assert.equal(await page.locator(".vkr-sheet").count(), 2);
  await done(page);
  await page.click('[data-key="report"]');
  const boxes = page.locator('#dialog input[type="checkbox"]');
  await boxes.nth(0).uncheck(); await boxes.nth(1).uncheck();
  await go(page);
  await page.waitForFunction(() => document.getElementById("dialog").textContent.includes("Виберіть хоча б один розрахунок."));
  await boxes.nth(1).check();
  await go(page);
  await ready(page, 4);
  assert.deepEqual((await kinds(page)).map(([, x]) => x), ["Звіт проєкту: Мережі селища", "1. Стоки: зведена відомість", "1. Стоки: пояснювальна записка"]);
});

test("без мережі: звіт із заздалегідь збереженого знімка, жодного запиту, дані не змінено", async () => {
  const page = await project([calc("Вода", two), calc("Стоки", sewer)]);
  const state = () => page.evaluate(async () => {
    const s = await VKProjects.open();
    try {
      const out = [];
      for (const { id } of await s.listProjects()) { const found = await s.getProject(id); out.push(found); for (const x of found.calculations) out.push(await s.listRevisions(x.id), await s.getSnapshot(x.currentRevisionId)); }
      return JSON.stringify(out);
    } finally { s.close(); }
  });
  const saved = await state();
  assert.deepEqual(await page.evaluate(() => ["VKWaterPressure", "VKSewerHydraulics", "VKProjectCalculator", "calculate"].filter((x) => { try { return eval(`typeof ${x}`) !== "undefined"; } catch { return true; } })), []);
  await context.setOffline(true);
  await context.unroute("**/*");
  requests.length = 0;
  await report(page);
  has(await textOf(page), "2. Стоки: пояснювальна записка");
  // Логотип сторінка вже показувала, тож браузер бере його зі своєї пам'яті.
  assert.deepEqual(requests.filter((x) => !x.endsWith("/assets/brand-mark.svg") && !x.endsWith(".woff2")), []);
  await done(page);
  assert.equal(await state(), saved);
});

const counters = (items) => ({ warningCount: items.filter((x) => x.state !== "passed").length, failedCount: items.filter((x) => x.state === "failed").length, manualCheckCount: items.filter((x) => x.state === "manual").length });
test("старі й неповні записи: показано збережене, про брак сказано прямо й до друку", async () => {
  // Водопровід: перша ділянка без введених полів, друга ще й без чисел. Каналізація: ділянка з версії до 0.8.0.
  const water = structuredClone(two), drain = structuredClone(sewer);
  Object.assign(water.items[0], { complete: false, missing: ["inputs"], inputs: null });
  Object.assign(water.items[1], { complete: false, missing: ["inputs"], inputs: null, results: null, checks: [], velocity: { bad: false, note: "", cls: null, title: null, detail: null, source: null }, rows: [["Труба", "Стара труба"], ["Втрати", "1,25 м"]], infos: [], warnings: [], notes: "Збережена примітка" });
  Object.assign(drain.items[0], { complete: false, missing: ["inputs", "results", "parameters", "steps", "versions", "limits"], inputs: null, results: null, solution: null, parameters: [], steps: [], calcVersion: null, methodVersion: null, normsCheckedAt: null, calculatedAt: null, state: "manual", rows: [["Труба", "DN 300"], ["Метод", "Маннінг"]], checks: [{ id: "legacy", label: "Перевірка", cls: "warn", title: "Перевірте вручну", detail: "Перевірте метод.", source: "", result: "manual", actual: null, limits: [], reason: "", references: [] }] });
  Object.assign(drain.summary, counters(drain.items));
  const page = await project([calc("Стара вода", water), calc("Старі стоки", drain)]);
  await page.click('[data-key="report"]');
  await go(page);
  // Перше натискання лише попереджає, друге друкує.
  await page.waitForFunction(() => !document.querySelector("#dialog .dialog-note").hidden);
  const warning = plain(await page.textContent("#dialog .dialog-note"));
  has(warning, "«Стара вода», ділянки 2: збережено старішою версією"); has(warning, "«Старі стоки», ділянки 1: збережено старішою версією");
  assert.equal(await page.evaluate(() => window.printed), 0);
  await go(page);
  await ready(page);
  const text = await textOf(page), at = (n) => textOf(page, `.vkr-item >> nth=${n}`);
  has(text, "Звіт неповний. «Стара вода», ділянки 2"); has(text, "Звіт неповний. «Старі стоки», ділянки 1");
  const [first, second, third] = [await at(0), await at(1), await at(2)];
  has(first, "без введених полів. Нижче прийняті значення з самого запису"); has(first, "Число Рейнольдса Re");
  for (const x of ["Запис неповний", "без введених полів, повних чисел", "Стара труба", "1,25 м", "Збережена примітка", "Збережених перевірок немає.", "Не збережено, тому не наводиться."]) has(second, x);
  for (const x of ["Версію калькулятора для цієї ділянки не збережено.", "Запис неповний", "ходу розрахунку", "DN 300", "Перевірте метод."]) has(third, x);
  assert.doesNotMatch(text, /undefined|null|NaN|\[object/);
  await done(page);
  // Зведеним таблицям цих даних не треба, тож і попередження немає.
  await report(page, "table", 2);
});

test("звіт конкретної редакції з історії; чернетка до звіту не входить", async () => {
  const page = await project([calc("Вода", one, { comment: "Перша", more: [{ snapshot: two, comment: "Друга" }] })]);
  await page.evaluate(async (item) => {
    const s = await VKProjects.open();
    try {
      const [{ id: projectId }] = await s.listProjects(), [{ id }] = (await s.getProject(projectId)).calculations, { revision } = await s.getCalculation(id);
      await s.saveDraft({ draftId: VKProjects.newId(), calculationId: id, projectId, calculatorId: "water-pressure", calculationTitle: "Вода", object: "", system: "", baseRevisionId: revision.id, items: [{ ...item, title: "ЧЕРНЕТКА" }], editing: { itemId: null, inputs: item.inputs, changed: true } });
    } finally { s.close(); }
  }, one.items[0]);
  await page.reload();
  await page.click('[data-key="report"]');
  assert.match(await page.textContent("#dialog"), /Незбережені чернетки до звіту не входять/);
  await page.keyboard.press("Escape");
  await report(page);
  assert.doesNotMatch(await textOf(page), /ЧЕРНЕТКА/);
  assert.equal(await page.locator(".vkr-item").count(), 2);
  await done(page);
  await page.getByRole("button", { name: /Історія/ }).first().click();
  await page.locator("#dialog").getByRole("button", { name: "Переглянути" }).last().click();
  await page.locator("#dialog").getByRole("button", { name: "Звіт PDF" }).click();
  await page.waitForFunction(() => document.getElementById("dialog").textContent.includes("редакція 1"));
  await go(page);
  await ready(page, 2);
  const text = await textOf(page);
  has(text, "Редакція: 1 від"); has(text, "Коментар до редакції: Перша");
  assert.equal(await page.locator(".vkr-item").count(), 1);
});

test("чужий текст у назвах і записах лишається текстом", async () => {
  const water = structuredClone(one), drain = structuredClone(sewer);
  Object.assign(water.items[0], { title: PAYLOAD, status: PAYLOAD, infos: [PAYLOAD], sources: [PAYLOAD] });
  water.items[0].rows.push([PAYLOAD, PAYLOAD]); water.items[0].checks[0].detail = PAYLOAD;
  drain.items[0].title = PAYLOAD; drain.items[0].steps[0].substitution = PAYLOAD; drain.items[0].parameters[0].name = PAYLOAD; drain.references[0].url = PAYLOAD; drain.methods[0].scope = PAYLOAD;
  const page = await project([calc(PAYLOAD, water, { object: PAYLOAD, system: PAYLOAD }), calc("Стоки", drain)], { name: PAYLOAD, client: PAYLOAD });
  await report(page);
  assert.ok((await textOf(page)).split(plain(PAYLOAD)).length > 12);
  assert.equal(await page.locator("#projectReport script, #projectReport a, #projectReport img:not(.vkr-logo)").count(), 0);
  assert.equal(await page.evaluate(() => window.hacked), undefined);
});

test("режим друку: на аркуші лише звіт, ніщо не виходить за край, довга назва переноситься", async () => {
  const water = structuredClone(two), drain = structuredClone(sewer);
  water.items[0].title = drain.items[0].title = LONG;
  water.table.rows[0][0] = drain.table.rows[0][0] = LONG;
  const page = await project([calc(LONG, water, { object: LONG, system: LONG }), calc("Стоки", drain), calc("Баланс", waters[2])], { name: LONG, client: LONG, note: LONG });
  await report(page);
  await page.emulateMedia({ media: "print" });
  // Ширина поля друку: 178 мм для книжкових сторінок і 273 мм для альбомних.
  for (const [selector, millimetres] of [[".vkr-note-page", 178], [".vkr-wide-page", 273]]) {
    await page.evaluate(([selector, width]) => { document.querySelectorAll(`#projectReport ${selector}`).forEach((x) => { x.style.width = `${width}mm`; }); }, [selector, millimetres]);
    const outside = await page.locator(`#projectReport ${selector}`).evaluateAll((all) => all.flatMap((x) => { const edge = x.getBoundingClientRect().right + 1; return [...x.querySelectorAll("*")].filter((y) => y.getBoundingClientRect().right > edge || (/^T[DH]$/.test(y.tagName) && y.scrollWidth > y.clientWidth + 1)).map((y) => y.outerHTML.slice(0, 160)); }));
    assert.deepEqual(outside, [], selector);
  }
  assert.deepEqual(await page.evaluate(() => [...document.body.children].filter((x) => getComputedStyle(x).display !== "none").map((x) => x.id)), ["projectReport"]);
  // Слова в заголовках таблиць не ламаються посередині: рядків не більше, ніж слів. Індекси вище й нижче рядка окремими рядками не є.
  assert.deepEqual(await page.locator("#projectReport th").evaluateAll((all) => all.filter((x) => { const range = document.createRange(), tops = [...x.childNodes].filter((y) => !/^SU[BP]$/.test(y.nodeName)).flatMap((y) => { range.selectNodeContents(y); return [...range.getClientRects()]; }).map((r) => Math.round(r.top)); return new Set(tops).size > x.textContent.split(/[\s\u00a0,]+/).length; }).map((x) => x.textContent)), []);
});

// Розміри сторінок записано в PDF відкрито, тому окремої бібліотеки для читання не треба.
const sheets = (pdf) => [...pdf.toString("latin1").matchAll(/\/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)\s*\]/g)].map(([, w, h]) => [Math.round(w), Math.round(h)].join("×"));
test("справжній PDF: А4, таблиці альбомні, записка книжкова, без порожніх сторінок", { skip: ENGINE !== "chromium" && "PDF-файл створює лише Chromium" }, async () => {
  const page = await project([calc("Вода", two), calc("Стоки", sewer)]);
  const make = async (mode, times) => { await report(page, mode, times); const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true }); await done(page); return sheets(pdf); };
  const portrait = "595×842", landscape = "842×595", full = await make("full", 1), note = await make("note", 2), table = await make("table", 3);
  assert.deepEqual(table, [portrait, landscape, landscape]);
  assert.ok(note.length >= 3 && note.every((x) => x === portrait), note.join());
  assert.equal(full.filter((x) => x === landscape).length, 2);
  // Кожна сторінка повного звіту є в одному з двох інших видів, титул спільний. Зайва порожня сторінка порушила б рівність.
  assert.equal(full.length, note.length + 2);
});

test("вузький екран: вікно звіту вміщається, клавіатура повертається на кнопку", async () => {
  const page = await project([calc("Вода", one), calc("Стоки", sewer)]);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.click('[data-key="report"]');
  assert.ok(await page.evaluate(() => { const d = document.getElementById("dialog"); return d.scrollWidth <= d.clientWidth && document.documentElement.scrollWidth <= 390; }));
  assert.ok(await page.locator("#dialog .choice .agree").evaluateAll((all) => all.every((x) => x.getBoundingClientRect().height >= 44)));
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => document.activeElement?.dataset.key === "report");
});

test("2000 ділянок: попередження, повний звіт і зведена відомість із кожною ділянкою", { timeout: 180000 }, async (t) => {
  const big = structuredClone(sewer), id = (i) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`;
  big.items = Array.from({ length: 2000 }, (_, i) => ({ ...sewer.items[i % 4], itemId: id(i), title: `Д${i + 1}` }));
  big.table.rows = big.items.map((x, i) => [x.title, ...sewer.table.rows[i % 4].slice(1)]);
  Object.assign(big.summary, { itemCount: 2000, ...counters(big.items) });
  const page = await project([calc("Велика мережа", big)]);
  let start = Date.now();
  await report(page, "table");
  assert.equal((await cells(page, ".vkr-sheet"))[0].length, 2000);
  const table = Date.now() - start;
  await done(page);
  start = Date.now();
  await page.click('[data-key="report"]');
  await go(page);
  await page.waitForFunction(() => /2000 ділянок, це сотні сторінок/.test(document.querySelector("#dialog .dialog-note").textContent));
  await go(page);
  await page.waitForFunction(() => window.printed === 2, null, { timeout: 60000 });
  assert.equal(await page.locator(".vkr-item").count(), 2000);
  t.diagnostic(`2000 ділянок: таблиця ${(table / 1000).toFixed(1)} с, повний звіт ${((Date.now() - start) / 1000).toFixed(1)} с до вікна друку`);
});
