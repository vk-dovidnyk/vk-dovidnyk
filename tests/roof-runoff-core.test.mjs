// Розрахункове ядро дощового стоку з покрівлі: формули, графік K і його межі.
// Очікувані числа пораховано окремою програмою reference/roof_runoff_reference.py або вручну. Запуск: node --test tests/roof-runoff-core.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const source = read("assets/roof-runoff-core.js");
const R = vm.runInNewContext(`${source}\nRoofRunoff`);
const csv = (path) => { const [head, ...rows] = read(path).trim().split("\n").map((x) => x.split(",")); return rows.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i]]))); };
const close = (a, b, message, tolerance = 1e-9) => assert.ok(Math.abs(a - b) <= tolerance * Math.max(1, Math.abs(b)), `${message}: ${a}, очікувано ${b}`);
const plain = (x) => JSON.parse(JSON.stringify(x));

test("ядро змінюється лише разом із версією методики", () => {
  const core = source.slice(source.indexOf("// ЯДРО: початок"), source.indexOf("// ЯДРО: кінець"));
  const print = createHash("sha256").update(core).digest("hex").slice(0, 16);
  assert.deepEqual([R.METHOD_VERSION, print], ["1.0", "c0f8364de676b0f0"], "змінено формулу, таблицю або графік: потрібні нова версія методики, її паспорт і новий відбиток");
});

test("арифметика формул (21)–(23) на прикладі з Excel, K = 2,9 задано примусово", () => {
  // 100·20²/(2·104^1,5) = 20000/1060,5960588…; 2,9·104/10000; 1·17600·0,03016
  close(R.parameterB(20, 2, 104), 18.8573206864, "B", 1e-10);
  close(R.intensity(2.9, 104), 0.03016, "r");
  close(R.runoff(1, R.catchment(17600, 0), 0.03016), 530.816, "Q");
});

test("30 % площі стін: 1000 + 0,30·200 = 1060 м²", () => assert.equal(R.catchment(1000, 200), 1060));

test("приклади зон збігаються з окремою програмою", () => {
  const rows = csv("calculators/data/roof-runoff/calculation-tests.csv");
  assert.equal(rows.length, 14);
  for (const x of rows) {
    const z = R.calculate({ roofArea: +x.roof_area_m2, wallArea: +x.wall_area_m2, length: +x.length_m, slope: +x.slope_percent, kr: +x.kr, q20: +x.q20_l_s_ha, n: +x.n3 });
    close(z.F, +x.F_m2, `${x.name}, F`);
    close(z.B, +x.B, `${x.name}, B`);
    if (x.K === "") assert.deepEqual([z.k.value, z.r, z.Q], [null, null, null], x.name);
    else { assert.equal(z.k.value, +x.K, `${x.name}, K`); close(z.r, +x.r_l_s_m2, `${x.name}, r`, 1e-8); close(z.Q, +x.Q_l_s, `${x.name}, Q`); }
  }
});

test("K на сітці 22 × 31 збігається з окремою програмою", () => {
  const rows = csv("tests/data/roof-runoff-k.csv");
  assert.equal(rows.length, 22 * 31);
  for (const { n, B, K } of rows) {
    const k = R.findK(+B, +n);
    if (K === "") assert.equal(k.exact, null, `n ${n}, B ${B}`);
    else close(k.exact, +K, `n ${n}, B ${B}`, 1e-8);
  }
});

test("K збігається з 16 точками, прочитаними з рисунка на око, до 0,02", () => {
  const rows = csv("tests/data/roof-runoff-k-by-eye.csv");
  assert.equal(rows.length, 16);
  for (const x of rows) assert.ok(Math.abs(R.findK(+x.B_eye, +x.n).exact - x.K_isoline) <= 0.02, `n ${x.n}, B ${x.B_eye}`);
});

// Ці чотири значення зчитано з рисунка ДБН незалежно від набору DBN64-FIG1. Не перераховувати їх із набору.
test("неокруглений K збігається з чотирма незалежними точками до 0,02", () => {
  const rows = csv("tests/data/roof-runoff-k-independent.csv");
  assert.deepEqual(rows.map((x) => [+x.n, +x.B, +x.K]), [[0.69, 300, 1.92], [0.7, 50, 2.6], [0.72, 100, 2.43], [0.75, 150, 2.4]]);
  for (const x of rows) assert.ok(Math.abs(R.findK(+x.B, +x.n).exact - x.K) <= 0.02, `n ${x.n}, B ${x.B}`);
});

test("на самих ізолініях і вертикалях K дорівнює підписаному", () => {
  for (const c of R.CURVES) for (const [n, B] of c.points) close(R.findK(B, n).exact, c.k, `K ${c.k}, n ${n}`);
  for (const v of R.VERTICALS) close(R.findK(5, v.n).exact, v.k, `вертикаль ${v.k}`);
});

test("зі зростанням B значення K ніде не зростає і не стрибає", () => {
  for (let i = 0; i <= 91; i++) {
    const n = Math.min(0.76, 0.6688 + i / 1000);
    let last = R.findK(0, n).exact;
    for (let B = 0.5; B <= 4500; B += B < 220 ? 0.5 : 10) {
      const { exact } = R.findK(B, n);
      assert.ok(exact <= last + 1e-9 && last - exact < 0.06, `n ${n}, B ${B}: ${last} → ${exact}`);
      last = exact;
    }
  }
});

test("поза межами графіка K не визначено", () => {
  const why = (B, n) => { const k = R.findK(B, n); assert.deepEqual([k.value, k.exact], [null, null]); return k.reason; };
  assert.equal(why(100, 0.65), "n-low");
  assert.equal(why(100, 0.7601), "n-high");
  assert.equal(why(4500.01, 0.7), "b-high");
  assert.equal(why(10, 0.66), "corner");
  assert.equal(why(25.6, 0.66), "corner");
  for (const [B, n] of [[NaN, 0.7], [Infinity, 0.7], [-1, 0.7], [10, NaN]]) assert.equal(why(B, n), "input");
  assert.equal(R.findK(25.7, 0.66).value, 2.6);
  assert.equal(R.findK(4500, 0.7).value, 1);
});

test("таблиці 17 і 18", () => {
  // Набрано вручну з актуалізованого тексту ДБН В.2.5-64:2012 зі Зміною № 1, с. 48–49.
  assert.deepEqual(plain(R.RISERS), [[85, 10], [100, 20], [150, 50], [200, 80]]);
  assert.deepEqual(plain(R.RISK.map((x) => [x.category, x.kr])), [["I", 1], ["I", 1], ["II", 1.5], ["II", 1.5], ["II", 1.5], ["II", 1.5], ["III", 2], ["IV", 3]]);
  const Q = (kr) => R.calculate({ roofArea: 700, wallArea: 90, length: 15, slope: 2, kr, q20: 97.7, n: 0.69 }).Q;
  for (const kr of [1.5, 2, 3]) close(Q(kr) / Q(1), kr, `kR ${kr}`);
});

test("воронки: без паспорта висновку немає, розподіл рівномірний", () => {
  const f = (...x) => plain(R.checkInlets(...x));
  assert.deepEqual(f(30, null, null), { state: "none" });
  assert.deepEqual(f(30, 3, null), { state: "no-passport", load: 10, needed: null });
  assert.deepEqual(f(30, 3, 10), { state: "ok", load: 10, needed: 3 });
  assert.deepEqual(f(30, 2, 10), { state: "bad", load: 15, needed: 3 });
  assert.deepEqual(f(30.1, null, 10), { state: "no-count", load: null, needed: 4 });
  assert.deepEqual(f(null, 2, 10), { state: "no-flow" });
  assert.equal(f(530.816, 37, 14.6).state, "ok"); // 530,816 / 14,6 = 36,357…
  assert.equal(f(530.816, 36, 14.6).needed, 37);
});

test("застереження зони", () => {
  const notes = (change, more = {}) => {
    const input = { roofArea: 500, wallArea: 0, length: 20, slope: 2, kr: 1, q20: 104, n: 0.69, count: null, capacity: null, ...change }, z = R.calculate(input);
    return R.notesOf({ input, result: { ...z, inlets: R.checkInlets(z.Q, input.count, input.capacity) }, risk: R.RISK[1], inlets: "", manual: false, ...more }).map((x) => `${x.state}: ${x.text}`).join("\n");
  };
  assert.match(notes({}), /^info: B = 18,9 .*не впливають\.$/);
  assert.equal(notes({ length: 40 }), "");
  assert.match(notes({ length: 40, slope: 12 }), /warn: Вибрано плоску покрівлю, а ухил 12 %/);
  assert.doesNotMatch(notes({ length: 40, slope: 10 }), /плоску/);
  assert.match(notes({ slope: 0.02, length: 3 }), /warn: Ухил 0,02 % дуже малий/);
  assert.match(notes({ n: 0.65 }), /bad: Поза межами графіка: K не визначено/);
  assert.match(notes({}, { manual: true }), /warn: Параметри дощу введено вручну/);
  assert.match(notes({ count: 1 }), /22\.1\.5[\s\S]*warn: Воронки не перевірено: потрібні паспортні дані/);
  assert.match(notes({ count: 2, capacity: 20 }), /ok: Порівняно лише розрахункове навантаження з уведеною паспортною продуктивністю[\s\S]*warn: Не вказано тип воронки/);
  assert.match(notes({ count: 2, capacity: 2 }), /bad: На одну воронку припадає 7,36 л\/с .* до 2 л\/с\. Потрібно щонайменше 8/); // 500·2,83·104/10000 = 14,716
});

test("шкала графіка: точка й обернений перерахунок збігаються", () => {
  for (const kind of ["full", "small"]) {
    const g = R.layout(kind);
    for (const B of [0, 18.9, 200, 640, 1000, 3300, 4500]) close(g.B(g.y(B)), B, `B ${B}`, 1e-9);
    for (const n of [0.66, 0.69, 0.76]) close(g.n(g.x(n)), n, `n ${n}`);
  }
  assert.doesNotMatch(R.graph("full", [{ n: 0.65, B: 10 }]), /class="point"/, "точка поза графіком не малюється");
});
