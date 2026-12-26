// Перевірка розрахункового ядра калькулятора напірного водопроводу без браузера.
// Запуск: node --test tests/water-pressure-core.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const root = new URL("../", import.meta.url);
const read = (path) => readFileSync(new URL(path, root), "utf8").replace(/^\uFEFF/, "");

const page = read("calculators/water-pressure.html");
const source = page.match(/\/\/ ЯДРО: початок[\s\S]*?\/\/ ЯДРО: кінець\./);
assert.ok(source, "У сторінці немає позначок розрахункового ядра");
const names = "PE_DATA,DBN,WATER_NU,dbnRowFor,calcK12,flowRegime,TABLE_36,table36Check,outsideUsualVelocity,g";
const core = vm.runInNewContext(`${source[0]}\n({${names}})`);

const csv = (path) => {
  const [head, ...lines] = read(path).trim().split(/\r?\n/).map((line) => line.split(","));
  return lines.map((cells) => Object.fromEntries(head.map((name, i) => [name, cells[i]])));
};
const near = (actual, expected, tolerance, message) =>
  assert.ok(Math.abs(actual - expected) <= tolerance * Math.abs(expected), `${message}: ${actual}, очікувалося ${expected}`);

test("коефіцієнти таблиці К.1 не змінено", () => {
  // m, A0, 1000·A1, C. ДБН В.2.5-74:2013 зі Зміною №1, додаток К.
  const expected = {
    plastic: [0.226, 0, 13.44, 1],
    new_steel: [0.226, 1, 15.9, 0.684],
    used_metal_low: [0.3, 1, 17.9, 0.867],
    used_metal_high: [0.3, 1, 21, 0],
    polycoat: [0.19, 1, 11, 3.51],
    cement_spray: [0.19, 1, 15.74, 3.51],
    cement_centrif: [0.19, 1, 13.85, 3.51],
  };
  for (const [id, [m, A0, A1, C]] of Object.entries(expected)) {
    const row = core.DBN[id];
    assert.deepEqual([row.m, row.A0, Number((row.A1 * 1000).toFixed(6)), row.C], [m, A0, A1, C], id);
  }
});

test("192 контрольні випадки збігаються з окремою програмою", () => {
  const rows = csv("docs/water-pressure-0.3.0-control.csv");
  assert.equal(rows.length, 192);
  const ids = { lo: "used_metal_low", hi: "used_metal_high" };
  for (const x of rows) {
    const d = x.ID_mm / 1000;
    const v = x.Q_l_s / 1000 / ((Math.PI * d * d) / 4);
    const rowId = ids[x.riadok_K1] ?? x.riadok_K1;
    const state = rowId.startsWith("used_metal") ? "used_metal" : rowId;
    const row = core.dbnRowFor(x.material, state, v);
    assert.equal(row.id, rowId);
    const r = core.calcK12(v, d, core.WATER_NU[x.t_C], row, Number(x.koef_K3));
    const name = Object.values(x).slice(0, 8).join(" ");
    near(r.lambda, Number(x.lambda_nezalezhno), 2e-5, `λ, ${name}`);
    near(r.i * 1000, Number(x.i_nezalezhno_m_km), 1e-5, `i, ${name}`);
  }
});

test("межа 1,2 м/с і межі режимів течії збігаються з еталоном", () => {
  const ids = { used_low: "used_metal_low", used_high: "used_metal_high" };
  for (const x of csv("tests/data/water-pressure-boundaries.csv")) {
    const v = Number(x.v_m_s);
    const row = core.dbnRowFor(x.material, x.state, v);
    assert.equal(row.id, ids[x.row] ?? x.row, x.id);
    const r = core.calcK12(v, x.ID_mm / 1000, core.WATER_NU[x.t_C], row, Number(x.k));
    near(r.Re, Number(x.Re), 1e-6, `Re, ${x.id}`);
    near(r.lambda, Number(x.lambda), 1e-6, `λ, ${x.id}`);
    near(r.i * 1000, Number(x.i_m_per_km), 1e-6, `i, ${x.id}`);
    assert.equal(core.flowRegime(r.Re).id, x.regime, x.id);
  }
});

test("режим течії точно на межах 2320 і 4000", () => {
  const at = (Re) => [core.flowRegime(Re).id, core.flowRegime(Re).confirmed];
  assert.deepEqual(at(2319.99), ["laminar", false]);
  assert.deepEqual(at(2320), ["transitional", false]);
  assert.deepEqual(at(3999.99), ["transitional", false]);
  assert.deepEqual(at(4000), ["turbulent", true]);
});

test("таблиця 36: сусідні з межами DN і межі швидкості", () => {
  // DN, лінія, нижня й верхня межа, м/с. ДБН В.2.5-74:2013 зі Зміною №1, п. 11.8.
  const cases = [
    [249, "pumpSuction", 0.6, 1.0], [249, "pumpDischarge", 0.8, 2.0],
    [251, "pumpSuction", 0.8, 1.5], [251, "pumpDischarge", 1.0, 3.0],
    [800, "pumpSuction", 0.8, 1.5], [800, "pumpDischarge", 1.0, 3.0],
    [801, "pumpSuction", 1.2, 2.0], [801, "pumpDischarge", 1.5, 4.0],
  ];
  for (const [dn, use, lo, hi] of cases) {
    const status = (v) => core.table36Check(use, dn, v).status;
    assert.equal(core.table36Check(use, dn, lo).variants.length, 1, `${use} DN ${dn}`);
    assert.deepEqual([status(lo - 0.001), status(lo), status(hi), status(hi + 0.001)], ["fail", "pass", "pass", "fail"], `${use} DN ${dn}`);
  }
});

test("таблиця 36: для DN 250 перевіряються обидва рядки", () => {
  // Швидкість, м/с, і висновок. Рядки: 0,6–1,0 та 0,8–1,5 (всмоктувальна); 0,8–2,0 та 1,0–3,0 (напірна).
  const cases = {
    pumpSuction: [[0.599, "fail"], [0.6, "ambiguous"], [0.799, "ambiguous"], [0.8, "pass"], [1, "pass"], [1.001, "ambiguous"], [1.5, "ambiguous"], [1.501, "fail"]],
    pumpDischarge: [[0.799, "fail"], [0.8, "ambiguous"], [0.999, "ambiguous"], [1, "pass"], [2, "pass"], [2.001, "ambiguous"], [3, "ambiguous"], [3.001, "fail"]],
  };
  for (const [use, list] of Object.entries(cases)) {
    for (const [v, status] of list) assert.equal(core.table36Check(use, 250, v).status, status, `${use} ${v} м/с`);
    assert.equal(core.table36Check(use, 250, 1).variants.length, 2);
  }
});

test("версія однакова в заголовку вкладки, на сторінці та в README", () => {
  const shown = page.match(/<span id="calcVersion">([^<]+)<\/span>/)[1];
  assert.match(shown, /^\d+\.\d+\.\d+$/);
  assert.equal(page.match(/<title>[^<]* v(\S+) [^<]*<\/title>/)?.[1], shown);
  assert.equal(read("calculators/data/water-pressure/README.txt").match(/^Версія (\d+\.\d+\.\d+)/m)?.[1], shown);
  assert.match(page, /CALC_VERSION=\$\("calcVersion"\)\.textContent/);
});

test("рекомендація 0,6–3 м/с: обидві межі включно", () => {
  assert.deepEqual([0.599, 0.6, 3, 3.001].map(core.outsideUsualVelocity), [true, false, false, true]);
});
