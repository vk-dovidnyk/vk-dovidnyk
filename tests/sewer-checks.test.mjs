// Нормативні висновки самопливної каналізації біля кожної межі: таблиця 6 ДБН В.2.5-75, виробничі стоки, дощова мережа.
// Очікувані висновки виписано вручну з тексту ДБН і паспорта методики docs/projects/SEWER_METHOD_1_0.md, а не з калькулятора.
// Потрібен Playwright. Запуск: node --test tests/sewer-checks.test.mjs
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const engine = createRequire(import.meta.url)("playwright")[process.env.BROWSER || "chromium"];
const PAGE = new URL("../calculators/sewer-hydraulics.html", import.meta.url).href;
let browser, page;
const errors = [];
before(async () => {
  browser = await engine.launch();
  page = await browser.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(PAGE);
});
after(async () => { await browser?.close(); assert.deepEqual(errors, []); });

const N = 0.013;
// Ухил, за якого швидкість за Маннінгом дорівнює v. Формулу записано тут окремо від калькулятора.
function slopeFor(v, D, fill) {
  const t = fill >= 1 ? 2 * Math.PI : 2 * Math.acos(1 - 2 * fill), R = D * (t - Math.sin(t)) / (4 * t);
  return (v * N / R ** (2 / 3)) ** 2;
}
// Рахує список випадків у режимі «Витрату» за Маннінгом і повертає вид та текст кожної перевірки.
const calculate = (cases) => page.evaluate(({ cases, N }) => {
  const $ = (id) => document.getElementById(id), set = (id, value, type = "input") => { $(id).value = String(value); if ($(id).value !== String(value)) throw new Error(`${id}: ${value}`); $(id).dispatchEvent(new Event(type, { bubbles: true })); };
  $("capacityMode").click();
  set("calcMethod", "manning", "change");
  return cases.map(({ network = "domestic", material = "concrete", site = "", D, fill, slope, P = 1 }) => {
    $(network === "storm" ? "stormTab" : "domesticTab").click();
    if ($("material").value !== material) set("material", material, "change");
    if ($("pipeSize").value !== "manual") set("pipeSize", "manual", "change");
    set("site", site, "change");
    $("manningN").value = N; $("returnPeriod").value = P; $("fill").value = fill; $("slope").value = slope;
    set("diameter", D);
    const checks = [...$("checks").children].map((x) => [x.className.replace("status ", ""), x.textContent]);
    const [first, second, vmax, diameter, incline] = checks;
    return { state: $("resultIntro").className.replace("status ", ""), fill: network === "storm" ? second : first, velocity: network === "storm" ? first : second, vmax, diameter, slope: incline };
  });
}, { cases, N });
const kinds = (list, part) => list.map((x) => x[part][0]);

// Таблиця 6: діаметри, найбільше H/D, найменша швидкість; plastic — примітка 1.
const TABLE_6 = [
  { from: 150, to: 250, fill: 0.6, v: 0.7 }, { from: 300, to: 400, fill: 0.7, v: 0.8 }, { from: 450, to: 500, fill: 0.75, v: 0.9 },
  { from: 600, to: 800, fill: 0.75, v: 1 }, { from: 900, to: 900, fill: 0.75, v: 1.15 }, { from: 1000, to: 1200, fill: 0.8, v: 1.2, plastic: 1.15 },
  { from: 1500, to: 1500, fill: 0.8, v: 1.3, plastic: 1.2 }, { from: 1500.001, to: 2000, fill: 0.8, v: 1.5, plastic: 1.2 }, { from: 2000.001, to: 2600, fill: 0.8, v: 1.5 }
];
const PLASTIC = ["pvc", "pe", "pp"], OTHER = ["concrete", "ceramic", "castiron", "steel", "corrugated", "other"];

test("таблиця 6: наповнення та швидкість перед межею, на ній і після неї в кожному рядку", async () => {
  const cases = [], expected = [];
  for (const row of TABLE_6) for (const D of new Set([row.from, (row.from + row.to) / 2, row.to])) for (const material of [...PLASTIC, ...OTHER]) {
    const v = (PLASTIC.includes(material) && row.plastic) || row.v;
    for (const [fill, kind] of [[row.fill - 0.001, "ok"], [row.fill, "ok"], [row.fill + 0.001, "bad"]]) for (const [speed, result] of [[v * (1 - 1e-9), "bad"], [v * (1 + 1e-9), "ok"]]) {
      cases.push({ material, D, fill, slope: slopeFor(speed, D / 1000, fill) });
      expected.push([kind, result]);
    }
  }
  const got = await calculate(cases);
  got.forEach((x, i) => {
    assert.deepEqual([x.fill[0], x.velocity[0]], expected[i], JSON.stringify(cases[i]));
    assert.match(x.fill[1], new RegExp(`таблицею 6 — ${Math.round(TABLE_6.find((r) => cases[i].D >= r.from && cases[i].D <= r.to).fill * 100)} %`));
  });
});

test("між рядками таблиці 6 висновку немає", async () => {
  const gaps = [149.999, 250.001, 275, 299.999, 400.001, 425, 449.999, 500.001, 550, 599.999, 900.001, 950, 999.999, 1200.001, 1300, 1399.999, 1400, 1450, 1499.999];
  const got = await calculate(gaps.map((D) => ({ D, fill: 0.5, slope: 0.01 })));
  got.forEach((x, i) => assert.deepEqual([x.fill[0], x.velocity[0]], ["warn", "warn"], String(gaps[i])));
  // 801–899 мм: H/D однакове в обох сусідніх рядках, швидкість різна.
  const between = await calculate([800.001, 850, 899.999].flatMap((D) => [0.75, 0.751].map((fill) => ({ D, fill, slope: 0.01 }))));
  assert.deepEqual(between.map((x) => [x.fill[0], x.velocity[0]]), [["ok", "warn"], ["bad", "warn"], ["ok", "warn"], ["bad", "warn"], ["ok", "warn"], ["bad", "warn"]]);
});

test("виробничі стоки: наповнення, найменша швидкість і діаметр завжди перевіряють вручну", async () => {
  const cases = [];
  for (const D of [100, 149, 150, 200, 250, 275, 300, 450, 600, 850, 900, 950, 1000, 1300, 1450, 1500, 1800, 2200]) for (const fill of [0.3, 0.599, 0.6, 0.601, 0.7, 0.75, 0.751, 0.8, 0.801, 1])
    for (const slope of [0.0005, 0.006, 0.02]) for (const material of ["concrete", "pvc", "steel", "corrugated"]) cases.push({ site: "industrial", D, fill, slope, material });
  const got = await calculate(cases);
  got.forEach((x, i) => {
    const place = JSON.stringify(cases[i]);
    assert.deepEqual([x.fill[0], x.velocity[0], x.diameter[0]], ["warn", "warn", "warn"], place);
    assert.notEqual(x.state, "ok", place);
    // «Не виконано» можливе лише через найбільшу швидкість або ухил.
    assert.equal(x.state === "bad", x.vmax[0] === "bad" || x.slope[0] === "bad", place);
  });
  const [inside] = await calculate([{ site: "industrial", D: 300, fill: 0.9, slope: 0.01 }]);
  assert.match(inside.fill[1], /Наповнення 90 %; .*70 %\. П\. 8\.4\.1 .*перевірте вручну/);
  // Та сама труба без «виробничої» має автоматичний висновок.
  assert.deepEqual(kinds(await calculate([{ D: 300, fill: 0.7, slope: 0.01 }, { D: 300, fill: 0.9, slope: 0.01 }]), "fill"), ["ok", "bad"]);
});

test("дощова мережа, пластмасові труби 1000–2000 мм: висновок лише там, де обидва прочитання примітки 1 збігаються", async () => {
  // [діаметри, за приміткою 1, за рядком таблиці]
  const rules = [[[1000, 1100, 1200], 1.15, 1.2], [[1400, 1450, 1499.999], 1.2, null], [[1500], 1.2, 1.3], [[1500.001, 1600, 2000], 1.2, 1.5]];
  const cases = [], expected = [];
  for (const [diameters, note, row] of rules) for (const D of diameters) for (const material of PLASTIC) {
    const list = row === null ? [[0.9, "warn"], [note, "warn"], [2, "warn"]]
      : [[note - 0.2, "bad"], [note * (1 - 1e-9), "bad"], [note * (1 + 1e-9), "warn"], [(note + row) / 2, "warn"], [row * (1 - 1e-9), "warn"], [row * (1 + 1e-9), "ok"], [row + 0.5, "ok"]];
    for (const [v, kind] of list) { cases.push({ network: "storm", site: "street", material, D, fill: 0.8, slope: slopeFor(v, D / 1000, 1) }); expected.push(kind); }
  }
  const got = await calculate(cases);
  got.forEach((x, i) => {
    assert.equal(x.velocity[0], expected[i], JSON.stringify(cases[i]));
    // Ухил понад 200 мм за п. 8.5.1 має ту саму межу, тому й той самий висновок.
    assert.equal(x.slope[0], expected[i], JSON.stringify(cases[i]));
    if (expected[i] === "warn") assert.match(x.velocity[1], /Примітка 1 .*H\/D = 0,80.*перевірте вручну/);
  });
});

test("дощова мережа: решту випадків правило для пластмасових труб не зачіпає", async () => {
  const cases = [], expected = [];
  const push = (fields, v, kind) => { cases.push({ network: "storm", site: "street", fill: 0.8, ...fields, slope: slopeFor(v, fields.D / 1000, 1) }); expected.push(kind); };
  // Непластмасові труби: рядок таблиці за повного перерізу.
  for (const row of TABLE_6) for (const D of new Set([row.from, row.to])) for (const material of OTHER) for (const [k, kind] of [[1 - 1e-9, "bad"], [1 + 1e-9, "ok"]]) push({ D, material }, row.v * k, kind);
  // Пластмасові поза 1000–2000 мм.
  for (const row of TABLE_6.filter((x) => !x.plastic)) for (const D of new Set([row.from, row.to])) for (const material of PLASTIC) for (const [k, kind] of [[1 - 1e-9, "bad"], [1 + 1e-9, "ok"]]) push({ D, material }, row.v * k, kind);
  // P = 0,33 року: 0,6 м/с для всіх діаметрів, зокрема між рядками й для пластмасових 1000–2000 мм.
  for (const D of [200, 275, 850, 1000, 1300, 1450, 1500, 2000]) for (const material of ["concrete", "pvc"]) for (const [k, kind] of [[1 - 1e-9, "bad"], [1 + 1e-9, "ok"]]) push({ D, material, P: 0.33 }, 0.6 * k, kind);
  // Інший P цього не отримує.
  for (const P of [0.32, 0.34, 1, 2]) push({ D: 300, P }, 0.7, "bad");
  // Між рядками висновку немає.
  for (const [D, material] of [[275, "concrete"], [1300, "pvc"], [1450, "concrete"], [950, "pe"]]) push({ D, material }, 2, "warn");
  const got = await calculate(cases);
  got.forEach((x, i) => {
    assert.equal(x.velocity[0], expected[i], JSON.stringify(cases[i]));
    assert.equal(x.fill[0], "warn", "наповнення дощової мережі перевіряють вручну");
  });
});

test("найбільша швидкість за п. 8.4.3: перед межею, на ній і після неї", async () => {
  // Метал 8, ПЕ 7, інші 4 м/с у побутовій мережі; метал 10, інші 7 м/с у дощовій.
  const limits = { domestic: { steel: 8, castiron: 8, pe: 7, concrete: 4, ceramic: 4, pvc: 4, pp: 4 }, storm: { steel: 10, castiron: 10, pe: 7, concrete: 7, ceramic: 7, pvc: 7, pp: 7 } };
  const cases = [], expected = [];
  for (const [network, list] of Object.entries(limits)) for (const [material, v] of Object.entries(list)) for (const [k, kind] of [[1 - 1e-9, "ok"], [1 + 1e-9, "bad"]]) { cases.push({ network, material, D: 400, fill: 0.5, slope: slopeFor(v * k, 0.4, 0.5) }); expected.push(kind); }
  assert.deepEqual(kinds(await calculate(cases), "vmax"), expected);
});

test("найменший діаметр за п. 8.3.1: кожне розташування перед межею, на ній і після неї", async () => {
  const cases = [], expected = [];
  for (const [network, site, need] of [["domestic", "street", 200], ["domestic", "block", 150], ["domestic", "lowrise", 150], ["storm", "street", 250], ["storm", "block", 200]])
    for (const [D, kind] of [[need - 0.1, "warn"], [need, "ok"], [need + 0.1, "ok"]]) { cases.push({ network, site, D, fill: 0.5, slope: 0.01 }); expected.push(kind); }
  // Розташування не вказано: висновок є лише тоді, коли виконано найбільшу з вимог. Приєднання дощоприймача межі не має.
  for (const [network, D, kind] of [["domestic", 199.9, "warn"], ["domestic", 200, "ok"], ["storm", 249.9, "warn"], ["storm", 250, "ok"]]) { cases.push({ network, D, fill: 0.5, slope: 0.01 }); expected.push(kind); }
  cases.push({ network: "storm", site: "inlet", D: 200, fill: 0.5, slope: 0.03 });
  expected.push("warn");
  assert.deepEqual(kinds(await calculate(cases), "diameter"), expected);
});

test("найменший ухил за п. 8.5.1: 150 і 200 мм з винятками, дощоприймач", async () => {
  const cases = [], expected = [];
  for (const [D, main, exception, plastic] of [[150, 0.008, 0.007, 0.006], [200, 0.007, 0.005, 0.004]]) for (const [material, low] of [["concrete", exception], ["pvc", plastic]])
    for (const [slope, kind] of [[main + 0.0001, "ok"], [main, "ok"], [main - 0.0001, "warn"], [low, "warn"], [low - 0.0001, "bad"]]) { cases.push({ site: "block", material, D, fill: 0.5, slope }); expected.push(kind); }
  for (const [slope, kind] of [[0.0199, "bad"], [0.02, "ok"], [0.0201, "ok"]]) { cases.push({ network: "storm", site: "inlet", D: 200, fill: 0.5, slope }); expected.push(kind); }
  const got = await calculate(cases);
  got.forEach((x, i) => assert.equal(x.slope[0], expected[i], `${JSON.stringify(cases[i])} ${x.slope[1]}`));
});

test("витрата біля граничної: вміщується, не вміщується, кілька розв'язків глибини", async () => {
  // Пропускна здатність за Маннінгом, порахована тут окремо.
  const flowAt = (D, fill, slope) => { const t = fill >= 1 ? 2 * Math.PI : 2 * Math.acos(1 - 2 * fill), A = D * D / 8 * (t - Math.sin(t)); return A * (A / (t * D / 2)) ** (2 / 3) * Math.sqrt(slope) / N * 1000; };
  const solve = (network, flow) => page.evaluate(({ network, flow }) => {
    const $ = (id) => document.getElementById(id), set = (id, value) => { $(id).value = value; $(id).dispatchEvent(new Event("input", { bubbles: true })); };
    $(network === "storm" ? "stormTab" : "domesticTab").click();
    $("solveMode").click();
    set("diameter", 300); set("slope", 0.005); set("flow", flow);
    return { text: $("resultIntro").textContent, fill: parseFloat($("metrics").textContent.replace(/^\D*/, "").replace(",", ".")), can: !$("addSegment").disabled, other: $("intermediate").textContent.includes("Інші корені") };
  }, { network, flow });
  await calculate([{ D: 300, fill: 0.5, slope: 0.005 }]);
  const limit = flowAt(0.3, 0.7, 0.005), full = flowAt(0.3, 1, 0.005);
  assert.deepEqual([(await solve("domestic", limit * (1 - 1e-6))).fill, (await solve("domestic", limit * (1 - 1e-6))).can], [70, true]);
  const over = await solve("domestic", limit * (1 + 1e-6));
  assert.equal(over.can, false);
  assert.match(over.text, /не має розв’язку в межах h\/D ≤ 0,7/);
  // Дощова мережа: понад витрату повної труби глибин дві, береться менша.
  assert.equal((await solve("storm", full * 0.99)).other, false);
  const several = await solve("storm", full * 1.03);
  assert.ok(several.can && several.other && several.fill < 94);
  assert.equal((await solve("storm", full * 1.08)).can, false);
});

test("посилання на ДБН ведуть на чинні картки реєстру", async () => {
  const { readFileSync, readdirSync } = await import("node:fs");
  const root = new URL("../", import.meta.url), files = ["calculators", "reference", "data/library", "data/library/normative"].flatMap((dir) => readdirSync(new URL(dir + "/", root)).filter((x) => /\.(html|md|txt|csv)$/.test(x)).map((x) => `${dir}/${x}`));
  // Картки В.2.5-75, В.2.5-64, В.2.5-74 і Б.2.2-12 зі статусом «Діючий» на 28.12.2026.
  const active = new Set(["3871703014750291581", "3874234926928758701", "3873908776213940176", "3874277768581612585"]);
  let count = 0;
  for (const file of files) for (const [, id] of readFileSync(new URL(file, root), "utf8").matchAll(/laws_detail\/(\d+)/g)) { count++; assert.ok(active.has(id), `${file}: ${id}`); }
  assert.ok(count >= 20);
});
