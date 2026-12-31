// Обчислення водоспоживання без браузера: контрольні сценарії ТЗ, межі таблиць, незалежна звірка й регресія зі старою версією.
// Очікувані числа лежать окремо: tests/data/water-consumption-scenarios.json (вручну) і water-consumption-reference.json
// (програма tests/reference/water_consumption_reference.py, інший метод). Запуск: node --test tests/water-consumption-core.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { calc, consumer, CORE, custom, cycle, data, files, fitted, fixtures, pool, read, shift, showers, water, watering } from "./lib/water-consumption.mjs";

const SCENARIOS = JSON.parse(read("tests/data/water-consumption-scenarios.json"));
const S = water.STREAMS, SHOP = 52, HOT_SHOP = 53;
const near = (a, b, text, tol = 6e-5) => (b === null ? assert.equal(a, null, text) : assert.ok(a !== null && Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)), `${text}: ${a}, а має бути ${b}`));
// Найважливіші числа результату під назвами з файла очікуваних значень.
const numbers = (r) => Object.fromEntries([["QT", r.daily.average], ["Qmax", r.daily.maximum], ["average", r.average], ["intensity", r.intensity], ["volume", r.volume], ["second", r.peak.second], ["hour", r.peak.hour], ["min", r.minimum]]
  .flatMap(([name, x]) => S.map((s) => [`${name}.${s}`, x[s].value])));
const same = (a, b, text) => { const x = numbers(a), y = numbers(b); for (const k in x) near(x[k], y[k], `${text}, ${k}`, 1e-10); };
function scenario(id, found) {
  for (const [key, value] of Object.entries(SCENARIOS[id].expected)) { assert.ok(key in found, `${id}: ${key}`); near(found[key], value, `сценарій ${id}, ${key}`); }
}
const group = (r, stream = "tot", part = 0) => ({ specific: r.daily.parts[part].max[stream].specific, kd: r.daily.parts[part].max[stream].kd });
const crew = (first, second, more = {}) => consumer(SHOP, null, { shifts: [shift(100, first, 8), shift(80, second, 8)], ...more });
const reasons = (cell) => cell.missing.map((m) => m.reason);

test("сценарії 1 і 11: розбиття однакової групи на рядки нічого не змінює", () => {
  const one = calc([consumer(6, 100)]);
  scenario("1", { ...numbers(one), "second.tot": Math.round(one.peak.second.tot.value * 100 + 1e-6) / 100, "hour.tot": Math.round(one.peak.hour.tot.value * 100 + 1e-6) / 100 });
  assert.equal(one.spans[0].groups[0].method, "А.9");
  same(one, calc(Array.from({ length: 10 }, () => consumer(6, 10))), "десять рядків житла");
  const shop = crew("06:00", "13:00"), split = [consumer(SHOP, 60, { start: "06:00", hours: 8 }), consumer(SHOP, 40, { start: "06:00" }), consumer(SHOP, 80, { start: "13:00" })];
  same(calc([shop]), calc(split), "цех трьома рядками");
  same(calc([custom(1000, 60, 24, 10)]), calc(Array.from({ length: 7 }, (_, i) => custom(i ? 150 : 100, 60, 24, 10))), "власний споживач");
  same(calc([consumer(HOT_SHOP, 100), consumer(13, 200)]), calc([consumer(13, 200), consumer(HOT_SHOP, 100)]), "порядок рядків");
});

test("сценарії 2, 3 і 14: дві зміни без перетину, з перетином і через північ", () => {
  const apart = calc([crew("06:00", "14:00")]), over = calc([crew("06:00", "13:00")]), night = calc([consumer(SHOP, null, { shifts: [shift(100, "22:00", 8), shift(80, "06:00", 8)] })]);
  scenario("2", { ...numbers(apart), ...group(apart) });
  scenario("3", numbers(over));
  for (const s of S) { assert.deepEqual(reasons(apart.peak.second[s]), ["low"]); assert.equal(apart.peak.second[s].state, "out"); assert.equal(apart.minimum[s].state, "out"); }
  assert.ok(apart.peak.hour.tot.missing[0].edge > 0, "довідкове число крайнього стовпця є лише в поясненні");
  assert.deepEqual([over.average.tot.span.from, over.average.tot.span.to], [13 * 60, 14 * 60]);
  same(apart, night, "зміна через північ");
  assert.deepEqual([night.average.tot.span.from, night.average.tot.span.to], [22 * 60, 30 * 60]);
  assert.equal(night.spans.length, 3);
});

test("сценарій 4: фактичні прилади N, гаряча й холодна за власними рядками А.5", () => {
  const r = calc([consumer(SHOP, 100, fitted(10))]);
  scenario("4", { ...numbers(r), ...group(r) });
  const cold = 1.4 * 1000 / 8 / 10, q = data.a5.cold_ls.q, row = data.a5.cold_ls.v[data.a5.cold_ls.n.indexOf(10)], j = q.findIndex((x) => x > cold);
  near(r.peak.second.cold.value, row[j - 1] + (row[j] - row[j - 1]) * (cold - q[j - 1]) / (q[j] - q[j - 1]), "холодна");
});

test("сценарії 5 і 6: душові, 45 і 60 хв", () => {
  const at = (minutes) => { const r = calc([showers(10, [cycle(10, null, minutes)])]); return { r, x: { ...numbers(r), "mean.tot": r.entries.showers[0].cycles[0].mean.tot } }; };
  scenario("5", at(45).x); scenario("6-45", at(45).x); scenario("6-60", at(60).x);
  const { r } = at(45);
  assert.equal(r.peak.second.tot.state, "assumed");
  assert.ok(r.peak.second.tot.flags.includes("shower-second"));
  assert.equal(r.tanks, true);
  assert.equal(calc([showers(9, [cycle(9)])]).tanks, false);
  // Гарячу й холодну не складають: 1,4 + 1,4 не дорівнює загальним 2,0.
  assert.notEqual(r.peak.second.hot.value + r.peak.second.cold.value, r.peak.second.tot.value);
  // За 90 хв за годину проходить лише дві третини об'єму, за добу той самий об'єм.
  near(at(90).r.peak.hour.tot.value, 5 / 1.5, "година за 90 хв"); near(at(90).r.daily.average.tot.value, 5, "об'єм за 90 хв");
  // Одночасно працює половина сіток: змінюється лише секундна.
  const half = calc([showers(10, [cycle(10, null, 45, 5)])]);
  near(half.peak.second.tot.value, 1, "п'ять сіток"); near(half.peak.hour.tot.value, 5, "об'єм не змінився");
  // Секундну не задано: число не вигадується, об'єм лишається.
  const none = calc([showers(10, [cycle(10)], { q0: { tot: null, hot: 0.14, cold: 0.14 } })]);
  assert.deepEqual([none.peak.second.tot.value, reasons(none.peak.second.tot)], [null, ["shower-second"]]);
  near(none.peak.second.hot.value, 1.4, "гаряча"); near(none.peak.hour.tot.value, 5, "година");
  // Без тривалості немає ні Kd, ні години, але є об'єм і секундна.
  const noTime = calc([showers(10, [cycle(10, null, null)])]);
  assert.deepEqual(["maximum", "average"].map((k) => noTime.daily[k].tot.value), [null, 5]);
  assert.deepEqual(reasons(noTime.peak.hour.tot), ["shower-T"]);
  near(noTime.peak.second.tot.value, 2, "секундна без тривалості");
});

test("секундні витрати підводок незалежні: кожну можна змінити, залишити порожньою, а суми не перевіряють", () => {
  const at = (q0) => { const r = calc([showers(10, [cycle(10)], { q0: { ...water.SHOWER.q0, ...q0 } })]); assert.equal(r.errors.length, 0, JSON.stringify(q0)); return r; };
  const second = (r) => S.map((s) => r.peak.second[s].value);
  assert.deepEqual(second(at({})), [2, 1.4, 1.4]);
  // Гаряча чи холодна більша за загальну; загальна більша за суму; загальна менша за обидві: усе це окремі числа користувача.
  for (const [q0, need] of [[{ tot: 0.3 }, [3, 1.4, 1.4]], [{ tot: 0.1 }, [1, 1.4, 1.4]], [{ hot: 0.25 }, [2, 2.5, 1.4]], [{ cold: 0.01 }, [2, 1.4, 0.1]], [{ tot: 0.5, hot: 0.05, cold: 0.05 }, [5, 0.5, 0.5]]]) {
    second(at(q0)).forEach((x, i) => near(x, need[i], `${JSON.stringify(q0)}, ${S[i]}`));
  }
  for (const s of S) { const r = at({ [s]: null }); for (const k of S) assert.deepEqual([r.peak.second[k].value === null, reasons(r.peak.second[k])], k === s ? [true, ["shower-second"]] : [false, []]); near(r.peak.hour.tot.value, 5, "об'єм не залежить від секундної"); }
  assert.equal(at({}).entries.showers[0].byBook, true); assert.equal(at({ tot: 0.21 }).entries.showers[0].byBook, false);
});

test("годинний об'єм душових: 30, 45 і 60 хв повний, 90 хв дві третини; інтенсивність окремо", () => {
  for (const [minutes, hour, rate] of [[30, 5, 10], [45, 5, 20 / 3], [60, 5, 5], [90, 10 / 3, 10 / 3], [120, 2.5, 2.5]]) {
    const r = calc([showers(10, [cycle(10, "14:00", minutes)])]), c = r.entries.showers[0].cycles[0];
    for (const x of [c.hourly.tot, r.baths.hour.tot.value, r.peak.hour.tot.value]) near(x, hour, `${minutes} хв, об'єм за годину`);
    for (const x of [c.rate.tot, r.baths.rate.tot, r.intensity.tot.value]) near(x, rate, `${minutes} хв, інтенсивність`);
    near(c.V.tot, 5, "об'єм за зміну");
  }
});

test("добовий баланс: басейн, полив, перемикачі й однаковий склад середньої та максимальної добової", () => {
  const lawn = watering(60, 1000, 2, { minutes: 120 }), basin = pool(500, { fillHours: 24 }), people = custom(50, 60, 24, 10);
  const alone = calc([basin]); near(alone.daily.average.tot.value, 50, "поповнення 10 %"); near(alone.daily.maximum.tot.value, 50, "без Kd"); near(alone.peak.hour.tot.value, 6.25, "50 м³ за 8 год");
  assert.deepEqual([alone.entries.steady[0].fill.volume, alone.daily.maximum.tot.parts.length], [500, 1]); // початкове заповнення 500 м³ лише поруч
  const grass = calc([lawn]); near(grass.daily.average.tot.value, 6, "1000 м² × 3 л/м² × 2"); near(grass.daily.maximum.tot.value, 6, "без Kd"); near(grass.entries.steady[0].one, 3, "одне поливання");
  near(calc([{ ...lawn, times: 1 }]).daily.average.tot.value, 3, "одне поливання за добу");
  for (const daily of [true, false]) for (const peak of [true, false]) {
    const r = calc([people, { ...basin, daily, peak }, { ...lawn, daily, peak }]), sum = daily ? 56 : 0;
    near(r.daily.average.tot.value, 3 + sum, `середня, ${daily}`); near(r.daily.maximum.tot.value, 4.59 + sum, `максимальна, ${daily}`); near(r.volume.tot.value, 0.3 + (peak ? 6.25 + 1.5 : 0), `об'єм за годину, ${peak}`);
    assert.deepEqual(r.daily.average.tot.parts.map((p) => p.name), r.daily.maximum.tot.parts.map((p) => p.name));
  }
  for (const c of [...BOUNDARY, ...JSON.parse(read("tests/data/water-consumption-reference.json"))]) {
    const { daily } = solved(c);
    for (const s of S) {
      const lost = new Set(daily.maximum[s].missing.map((m) => m.name));
      if (!lost.size) assert.deepEqual(daily.average[s].parts.map((p) => p.name), daily.maximum[s].parts.map((p) => p.name));
      // Кожна стаття з Kd або без нього не менша за власну середню; стаття без числа названа.
      for (const p of daily.parts) if (p.max[s].value !== null) assert.ok(p.max[s].value >= p.max[s].Q - 1e-9); else assert.ok(p.max[s].missing.every((m) => lost.has(m.name)) && p.max[s].missing.length);
    }
  }
});

test("сценарій 7: власний споживач, джерело обов'язкове, коефіцієнт району сам не діє", () => {
  const r = calc([custom(50, 60, 24, 10)], { climate: "3" });
  scenario("7", { ...numbers(r), ...group(r) });
  assert.equal(r.daily.average.tot.state, "assumed");
  near(calc([custom(50, 60, 24, 10, { factor: 1.2 })]).daily.average.tot.value, 3.6, "ручний коефіцієнт");
  for (const [field, more] of [["source", { source: " " }], ["hot", { hot: 61 }], ["hot", { hot: -1 }], ["qty", { qty: 1.5 }], ["hours", { hours: 25 }], ["unit", { unit: "" }], ["total", { total: 0 }]]) {
    const bad = calc([custom(50, 60, 24, 10, more), consumer(SHOP, 100, fitted(10))]);
    assert.equal(bad.errors[0].problems[0].field, field);
    near(bad.daily.average.tot.value, 2.5, "решта порахована"); assert.equal(bad.daily.average.tot.state, "partial");
  }
});

test("сценарій 8: полив і басейн не чіпають решти об'єкта", () => {
  const lawn = watering(60, 1000, 2, { minutes: 120 }), basin = pool(500, { fillHours: 24 }), r = calc([lawn, basin]);
  scenario("8", numbers(r));
  near(r.entries.steady[0].Q.tot, 6, "полив"); near(r.entries.steady[1].Q.tot, 50, "поповнення"); near(r.entries.steady[1].rate.tot, 6.25, "басейн за годину");
  assert.equal(r.entries.steady[1].fill.volume, 500);
  for (const p of r.daily.parts) assert.equal(p.max.tot.kd, null);
  const shop = consumer(SHOP, 100, fitted(10)), alone = calc([shop]), off = { daily: false, peak: false };
  same(alone, calc([shop, { ...lawn, ...off }, { ...basin, ...off }]), "вимкнені полив і басейн");
  // Лише добовий баланс: піки ті самі; лише пік: доба та сама.
  const daily = calc([shop, { ...basin, peak: false }]), peak = calc([shop, { ...basin, daily: false }]);
  near(daily.peak.hour.tot.value, alone.peak.hour.tot.value, "пік"); near(daily.daily.average.tot.value, 52.5, "доба");
  near(peak.daily.average.tot.value, 2.5, "доба без басейну"); near(peak.peak.hour.tot.value, alone.peak.hour.tot.value + 6.25, "пік із басейном");
  // Полив уночі не збільшує денний пік цеху.
  const day = { ...shop, start: "08:00" }, night = calc([day, { ...lawn, times: 1, starts: ["23:00"], minutes: 60 }]);
  near(night.peak.second.tot.value, alone.peak.second.tot.value, "секундна"); assert.equal(night.peak.second.tot.span.from, 480);
  near(calc([watering(59, 1000, 1)], { climate: "3" }).daily.average.tot.value, 0.6, "коефіцієнт 1,20");
});

test("сценарії 9 і 18: тепло у кВт, втрати з Вт переведено", () => {
  const { heat } = calc([consumer(SHOP, 100, fitted(10))], { heat: { lengthK: 200, lengthS: 300 } });
  scenario("9", { "average.bare": heat.average.bare.winter, "hour.q": heat.hour.q, "hour.bare": heat.hour.bare.winter, loss: heat.kw, "average.full": heat.average.full.winter, "hour.full": heat.hour.full.winter });
  // Методика 1.1: температура холодної води одна, її можна змінити; неопалювального періоду немає.
  assert.deepEqual([heat.t, heat.average.full.summer, heat.hour.bare.summer], [{ winter: 5, summer: null }, null, null]);
  near(calc([consumer(SHOP, 100, fitted(10))], { heat: { winter: 15, summer: 8 } }).heat.average.bare.winter, 1.16 * 0.1375 * 40, "15 °С");
  assert.equal(calc([consumer(SHOP, 100)]).heat.withLoss, false);
  const wet = (m) => calc([showers(10, [cycle(10, null, m)])]).heat.showers;
  scenario("18", { byVolume: wet(45).byVolume.winter, byRate: wet(45).byRate.winter, rate60: wet(60).rate });
  assert.equal(calc([], { heat: { winter: 55 } }).heat.valid, false);
});

test("сценарій 12: повний перетин змін, кількість приладів не подвоюється", () => {
  const r = calc([crew("06:00", "06:00", fitted(10))]);
  scenario("12", { ...numbers(r), ...group(r) });
  assert.equal(r.spans.find((x) => x.groups.length).groups[0].count.tot, 10);
});

test("сценарій 13: об'єм у фіксованій годині, об'єм у рухомій годині й максимальна годинна є трьома різними числами", () => {
  const r = calc([crew("06:00", "14:00"), showers(10, [cycle(10, "14:00"), cycle(10, "22:00")])]), fixed = r.windows.find((w) => w.from === 14 * 60).volume;
  scenario("13", { ...numbers(r), ...Object.fromEntries(S.map((s) => [`volume14.${s}`, fixed[s].value])), volumeFrom: r.volume.tot.span.from });
  // 1. Фіксоване вікно 14:00–15:00: 5,0 + 0,25. 2. Рухома година 13:45–14:45 захоплює ще 15 хв першої зміни: 5,0 + 0,75 × 0,25 + 0,25 × 0,3125.
  assert.deepEqual([fixed.tot.span.from, fixed.tot.span.to, r.volume.tot.span.from, r.volume.tot.span.to], [840, 900, 825, 885]);
  // 3. Максимальна годинна: лише душові, бо питома витрата цеху менша за 4 л/год. Об'єм за середніми витратами за неї не видається.
  assert.notEqual(r.peak.hour.tot.value, r.volume.tot.value); assert.notEqual(r.peak.hour.tot.value, fixed.tot.value);
  assert.deepEqual([r.peak.second.tot.span.from, r.peak.second.tot.span.to], [840, 885]);
  for (const c of [r.peak.second.tot, r.peak.hour.tot]) { assert.equal(c.state, "partial"); assert.deepEqual(c.missing.map((m) => [m.name, m.reason]), [["Виробничі цехи звичайні", "low"]]); }
  near(r.daily.maximum.tot.value, 4.5 * 1.53 + 10 * 1.1, "сума максимальних добових груп");
});

const BOUNDARY = JSON.parse(read("tests/data/water-consumption-boundary.json"));
const solved = (c) => water.calculate({ climate: { row: c.climate }, residential: c.residential, heat: null, items: c.items }, data);
const mixedOf = (cell) => cell.missing.find((m) => m.reason === "mixed");

test("граничні приклади: ядро, ручний розрахунок і незалежна програма дають ті самі числа", () => {
  assert.equal(BOUNDARY.length, 14);
  for (const c of BOUNDARY) {
    const r = solved(c), found = { mean: r.daily.average, max: r.daily.maximum, average: r.average, intensity: r.intensity, volume: r.volume, second: r.peak.second, hour: r.peak.hour, min: r.minimum, fixed: r.windows.find((w) => w.from === c.window)?.volume };
    assert.equal(r.errors.length, 0, c.name);
    for (const [key, value] of Object.entries(c.manual)) near(key === "upper" ? mixedOf(r.peak.hour.tot)?.upper ?? null : found[key].tot.value ?? 0, value, `${c.name}, вручну, ${key}`, 1e-9);
    for (const [key, streams] of Object.entries(c.expected)) for (const s of S) {
      if (key === "upper") { near(mixedOf(r.peak.hour[s])?.upper ?? null, streams[s][0], `${c.name}, оцінка, ${s}`, 1e-9); continue; }
      near(found[key][s].value ?? 0, streams[s][0] ?? 0, `${c.name}, ${key}, ${s}`, 1e-9); assert.deepEqual([...new Set(reasons(found[key][s]))].filter((x) => x !== "none").sort(), streams[s][1], `${c.name}, ${key}, ${s}`);
    }
  }
});

test("табличний максимум за часткою години не ділиться, а неповноту названо", () => {
  // Перетин 30 хв: повний табличний максимум спільного складу 1,9825, першої зміни 1,5675. Середнього між ними, 1,775, бути не може.
  const at = (second) => calc([crew("06:00", second, fitted(10))]).peak.hour.tot, half = at("13:30"), full = at("13:00");
  near(half.value, 1.5675, "визначене"); assert.equal(half.state, "partial"); assert.deepEqual(reasons(half), ["mixed"]);
  near(mixedOf(half).upper, 1.9825, "оцінка"); assert.equal(mixedOf(half).at, 13 * 60 + 30);
  near(full.value, 1.9825, "рівно година"); assert.deepEqual([full.missing.length, full.span.from, full.span.to], [0, 780, 840]);
  // Без перетину й без інших споживачів більшого числа бути не може: результат повний.
  const apart = at("14:00"); near(apart.value, 1.5675, "зміни підряд"); assert.equal(apart.missing.length, 0);
  // Та сама група двома рядками, один після одного: складу не змінено.
  const two = calc([consumer(SHOP, 100, { start: "06:00", hours: 8, ...fitted(10) }), consumer(SHOP, 100, { start: "14:00", hours: 8, ...fitted(10) })]).peak.hour.tot;
  assert.equal(two.missing.length, 0); near(two.value, 1.5675, "два рядки");
  // Менше години роботи: повної години немає, числа не вигадано.
  const short = calc([custom(100, 5, 2, 0.5, { start: "10:00" })]);
  assert.deepEqual([short.peak.hour.tot.value, short.peak.hour.tot.state], [null, "undefined"]); near(short.volume.tot.value, 0.5, "об'єм"); assert.ok(short.peak.second.tot.value > 0);
  // Тепло за максимальною годинною успадковує неповноту.
  assert.deepEqual(calc([crew("06:00", "13:30", fitted(10))]).heat.hour.missing.map((m) => m.reason), ["mixed"]);
});

test("перелік вікон достатній: перебір усієї доби з кроком 10 секунд більшого об'єму не знаходить", () => {
  const cover = (e, from) => (e.start === null ? Math.min(60, e.length) : [-1440, 0, 1440].reduce((sum, k) => sum + Math.max(0, Math.min(from + 60, e.start + k + e.length) - Math.max(from, e.start + k)), 0));
  for (const c of [...BOUNDARY, ...JSON.parse(read("tests/data/water-consumption-reference.json")).slice(0, 25)]) {
    const r = solved(c), { consumers, showers: baths, steady } = r.entries;
    // Кожна подія: рівномірна витрата, м³/год, і час. Іншого, ніж у ядрі, поділу на проміжки тут немає.
    const events = [...consumers.flatMap((e) => e.events.map((x) => [x, x.rate.tot])), ...baths.flatMap((e) => e.events.map((x, i) => [x, e.cycles[i].V.tot * 60 / x.length])), ...steady.filter((e) => e.peak).flatMap((e) => e.events.map((x) => [x, e.rate.tot]))];
    let best = 0; for (let i = 0; i < 8640; i++) best = Math.max(best, events.reduce((sum, [x, rate]) => sum + rate * cover(x, i / 6) / 60, 0));
    near(r.volume.tot.value, best, c.name ?? JSON.stringify(c.items.map((x) => x.kind)), 1e-9);
  }
});

test("сценарії 15–17: гарячий цех, коефіцієнт III району без округлення, район без норм", () => {
  const hot = calc([consumer(HOT_SHOP, 100)]);
  scenario("15", { ...numbers(hot), ...group(hot) });
  assert.equal(hot.peak.second.hot.state, "ok", "рівно 4 л/год ще в таблиці");
  near(calc([consumer(HOT_SHOP, 100)], { climate: "3" }).daily.average.tot.value, 4.5, "для гарячого цеху коефіцієнт 1,00");
  const cold = calc([consumer(SHOP, 100)], { climate: "3" });
  scenario("16", { ...numbers(cold), norm: cold.entries.consumers[0].norm.tot });
  near(calc([showers(10, [cycle(10)])], { climate: "4" }).daily.average.tot.value, 5.5, "душові 1,10");
  assert.equal(calc([consumer(SHOP, 100)], { climate: null }).stopped, "climate");
  assert.equal(calc([pool(100)], { climate: null }).stopped, null, "без кліматичних норм район не потрібен");
});

test("сценарії 19 і 20: одній групі бракує T; порожня клітинка А.5 має причину", () => {
  const r = calc([consumer(SHOP, 100, fitted(10)), custom(5, 60, 24, null)]);
  near(r.daily.average.tot.value, 2.8, "середня добова повна"); assert.equal(r.daily.average.tot.missing.length, 0);
  for (const c of [r.daily.maximum.tot, r.peak.second.tot, r.peak.hour.tot, r.minimum.tot, r.average.tot]) { assert.equal(c.state, "partial"); assert.deepEqual(reasons(c), ["T"]); }
  near(r.peak.second.tot.value, 1.16, "відома частина");
  const empty = calc([custom(8000, 31, 10, 1)]);
  assert.deepEqual([empty.peak.second.tot.value, empty.peak.second.tot.state, reasons(empty.peak.second.tot)], [null, "undefined", ["empty"]]);
  assert.deepEqual(reasons(empty.daily.maximum.tot), ["kd-empty"]);
});

test("сценарій 21: житло саме за А.6–А.9, разом з іншими за А.5", () => {
  const house = calc([consumer(6, 1000)]), mixed = calc([consumer(6, 1000), consumer(SHOP, 1)]);
  scenario("21", { "house.second": house.peak.second.tot.value, "house.Qmax": house.daily.maximum.tot.value, "mixed.second": mixed.peak.second.tot.value, "mixed.Qmax": mixed.daily.maximum.tot.value });
  assert.deepEqual([house, mixed].map((r) => r.spans[0].groups[0].method), ["А.9", "А.5"]);
  // Норми різні: спільної таблиці А.6–А.9 немає.
  assert.equal(calc([consumer(5, 300), consumer(6, 200)]).spans[0].groups[0].method, "А.5");
});

test("А.5: межі, порожні клітинки, інтерполяція без виходу за таблицю", () => {
  const t = data.a5.total_ls, at = (q, n, key = "total_ls") => water.a5(data, key, q, n);
  for (const key of Object.keys(data.a5)) data.a5[key].n.forEach((n, i) => data.a5[key].q.forEach((q, j) => assert.equal(at(q, n, key).value, data.a5[key].v[i][j], `${key} ${n} ${q}`)));
  assert.deepEqual([at(3.9999, 100).reason, at(4, 100).reason, at(80, 100).reason, at(80.001, 100).reason], ["low", null, null, "high"]);
  assert.deepEqual([at(3, 100).value, at(3, 100).edge], [null, t.v[t.n.indexOf(100)][0]]);
  assert.deepEqual([at(10, 18000).reason === "count-high", at(10, 18001).reason, at(10, 0).reason, at(10, 1.5).reason], [false, "count-high", "count", "count"]);
  // Середина між вузлами в обох напрямках.
  const v = (n, q) => t.v[t.n.indexOf(n)][t.q.indexOf(q)];
  near(at(7, 175).value, (v(150, 6) + v(150, 8) + v(200, 6) + v(200, 8)) / 4, "чотири вузли", 1e-10);
  const corner = data.a5.total_ls.v.at(-1).indexOf(null);
  if (corner > 0) assert.equal(at((t.q[corner - 1] + t.q[corner]) / 2, 18000).reason, "empty");
});

test("сумнівні клітинки А.5 і А.8: обидва числа видно, якщо клітинка справді використана", () => {
  const at = (q, n, key) => water.a5(data, key, q, n);
  for (const d of data.doubts.filter((x) => x.table === "А.5")) {
    const r = at(d.q, d.n, d.key);
    assert.equal(r.value, d.library); assert.equal(r.doubts.length, 1); assert.equal(r.doubts[0].other, d.dbn === d.library ? null : d.dbn);
  }
  assert.equal(data.doubts.length, 29);
  // А.7 і А.9: по одній клітинці, позначка лише біля того потоку й одиниці, де це число використано.
  const marked = (code, qty) => { const g = calc([consumer(code, qty)]).spans[0].groups[0]; return S.flatMap((s) => ["ls", "m3h"].filter((u) => g[u][s].doubts?.length).map((u) => `${g.method} ${s} ${u} ${g[u][s].value}`)); };
  assert.deepEqual(marked(6, 1200), ["А.9 tot m3h 23.4"]); assert.equal(marked(6, 1300).length, 1); assert.deepEqual(marked(6, 1400), []);
  assert.deepEqual([water.house(data, 210, 640).values[5], water.house(data, 210, 640).doubts[0].key, water.house(data, 210, 720).doubts.length], [8.36, "cold_m3h", 0]);
  // Рядок N = 16 000 холодної води, л/с, надруковано таким самим, як N = 14 000: число те саме, але із застереженням.
  assert.deepEqual([at(10, 16000, "cold_ls").value, at(10, 14000, "cold_ls").value, at(10, 14000, "cold_ls").doubts.length, at(10, 15000, "cold_ls").doubts.length], [67.2, 67.2, 0, 1]);
  assert.equal(at(35, 50, "cold_m3h").doubts.length, 0);
  const between = at(35, 65, "cold_m3h").doubts[0]; // між N = 60 і 70: половина різниці 5,58 − 4,58
  near(between.other - at(35, 65, "cold_m3h").value, 0.5, "вплив на результат", 1e-9);
  assert.deepEqual([water.house(data, 250, 1).values[3], water.house(data, 250, 1).doubts[0].other, water.house(data, 250, 4).doubts.length, water.house(data, 250, 2).doubts[0].inner], [9.35, 0.35, 0, true]);
});

test("Kd і kmin: межі рядків і стовпців", () => {
  const kd = (q, n) => water.kdFor(data, q, n).value;
  assert.deepEqual([kd(9.99, 49), kd(10, 49), kd(10, 50), kd(80, 200), kd(80.01, 200), kd(31, 5001), kd(5, 50001)], [1.77, 1.61, 1.44, 1.13, 1.1, null, null]);
  assert.equal(water.kdFor(data, 31, 5001).reason, "kd-empty"); assert.equal(water.kdFor(data, 5, 50001).reason, "kd-count");
  assert.equal(kd(0.1 + 0.2 + 9.7, 49), 1.61, "похибка двійкових дробів не зсуває межу");
  assert.deepEqual([1, 1.1, 3, 3.01, 0.99].map((x) => water.kminFor(data, x)), [1, 0.87, 0.04, 0.02, null]);
});

test("люди, страви й кілограми не потрапляють у спільний знаменник; прилади окремо від людей", () => {
  const r = calc([consumer(SHOP, 100), consumer(50, 1000), custom(5, 60, 24, 8, { unit: "зміна обладнання" }), consumer(HOT_SHOP, 50, fitted(10))]);
  assert.deepEqual(r.daily.parts.map((p) => p.key).sort(), ["N", "U:people", "U:зміна обладнання", "U:кг сухої білизни"].sort());
  assert.equal(r.daily.several, true);
  assert.ok(r.daily.maximum.tot.flags.includes("daily-sum"));
  // Людина з А.1 і людина з А.2 рахуються разом.
  assert.equal(calc([consumer(6, 100), consumer(SHOP, 100)]).daily.parts.length, 1);
});

test("прилади за А.3 беруть участь у піку, але добового об'єму не мають", () => {
  const r = calc([fixtures("residential", { 1: 10 })]);
  near(r.average.tot.value, 0.1, "10 мийок × (4 + 6) л/год"); near(r.average.hot.value, 0.06, "гаряча");
  assert.deepEqual(reasons(r.daily.average.tot), ["a3-daily"]);
  near(r.peak.second.tot.value, water.a5(data, "total_ls", 10, 10).value, "А.5 за N = 10 і 10 л/год", 1e-10);
});

test("помилки введення названі й не блокують інших", () => {
  const field = (x) => calc([x]).errors[0]?.problems.map((p) => p.field) ?? [];
  assert.deepEqual(field(consumer(SHOP, 10, { shifts: [shift(5), shift(5, "08:00")] })), ["shifts"]);
  assert.deepEqual(field(consumer(SHOP, 10, { start: "25:00" })), ["start"]);
  assert.deepEqual(field(consumer(SHOP, 10, fitted(0))), ["n"]);
  assert.deepEqual(field(consumer(SHOP, 10, fitted(5, 0))), ["n"], "гаряча вода без приладів гарячої");
  assert.deepEqual(field(showers(10, [cycle(11)])), ["cycles"]);
  assert.deepEqual(field(showers(10, [cycle(10, "14:00"), cycle(10, "14:30")])), ["cycles"], "ті самі сітки двічі одночасно");
  assert.deepEqual(field(showers(10, [cycle(5, "14:00"), cycle(5, "14:30")])), []);
  // Нуль, від'ємне й нечислове не приймаються; порожнє поле (null) означає «не визначено».
  for (const s of S) for (const wrong of [0, -0.1, NaN, Infinity, "0,2"]) assert.deepEqual(field(showers(10, [cycle(10)], { q0: { ...water.SHOWER.q0, [s]: wrong } })), ["q0"], `${s} = ${wrong}`);
  assert.deepEqual(field(showers(10, [cycle(10, null, 45, 11)])), ["cycles"], "одночасно більше, ніж установлено");
  assert.deepEqual(field(watering(60, 100, 1, { norm: 7 })), ["norm"]);
  assert.deepEqual(field(watering(59, 100, 2, { minutes: 60, starts: ["06:00", "06:30"] })), ["starts"]);
  assert.deepEqual(field(pool(0)), ["volume"]);
  assert.deepEqual(field(consumer(6, 40001)), ["qty"]);
});

test("незалежна програма: 160 випадкових об'єктів, усі числа й причини", () => {
  const cases = JSON.parse(read("tests/data/water-consumption-reference.json"));
  assert.equal(cases.length, 160);
  for (const [i, c] of cases.entries()) {
    const r = water.calculate({ climate: { row: c.climate }, residential: c.residential, heat: null, items: c.items }, data);
    assert.deepEqual([r.stopped, r.errors.length], [null, 0], `об'єкт ${i}`);
    const found = { mean: r.daily.average, max: r.daily.maximum, average: r.average, intensity: r.intensity, volume: r.volume, second: r.peak.second, hour: r.peak.hour, min: r.minimum };
    // Довідкова оцінка для години зі зміною складу: лише там, де через неї результат неповний.
    for (const s of S) near(r.peak.hour[s].missing.find((m) => m.reason === "mixed")?.upper ?? null, c.expected.upper[s][0], `об'єкт ${i}, оцінка, ${s}`, 1e-9);
    for (const [key, streams] of Object.entries(c.expected)) if (key !== "upper") for (const s of S) {
      const cell = found[key][s], [value, why] = streams[s], text = `об'єкт ${i}, ${key}, ${s}`;
      near(cell.value ?? 0, value ?? 0, text, 1e-9);
      assert.deepEqual([...new Set(reasons(cell))].filter((x) => x !== "none").sort(), why, text);
    }
  }
});

test("інваріанти: максимум не менший за середнє, загальна дорівнює гарячій і холодній за середнім", () => {
  for (const [i, c] of JSON.parse(read("tests/data/water-consumption-reference.json")).entries()) {
    const r = water.calculate({ climate: { row: c.climate }, residential: c.residential, heat: null, items: c.items }, data), d = r.daily.average;
    near(d.tot.value, d.hot.value + d.cold.value, `об'єкт ${i}: середня добова`, 1e-9);
    for (const s of S) {
      if (!r.daily.maximum[s].missing.length) assert.ok(r.daily.maximum[s].value >= d[s].value - 1e-9, `об'єкт ${i}: Qmax ${s}`);
      if (!r.peak.hour[s].missing.length) assert.ok(r.peak.hour[s].value >= r.volume[s].value - 1e-9, `об'єкт ${i}: година ${s}`);
      if (!r.peak.hour[s].missing.length && r.minimum[s].value !== null) assert.ok(r.minimum[s].value <= r.peak.hour[s].value + 1e-9, `об'єкт ${i}: мінімальна ${s}`);
    }
    // Порядок записів не впливає.
    same(r, water.calculate({ climate: { row: c.climate }, residential: c.residential, heat: null, items: [...c.items].reverse() }, data), `об'єкт ${i}, зворотний порядок`);
  }
});

test("регресія: де методика не змінилась, числа ті самі, що до цієї версії", () => {
  const names = ["second", "hour", "min", "Qmax"].flatMap((k) => S.map((s) => `${k}.${s}`)), num = (s) => (s === "—" ? null : Number(s.replace(/\s/g, "").replace(",", ".")));
  const count = { same: 0, outside: 0, min: 0, both: 0, devices: 0, units: 0, edge: 0, flows: 0 };
  for (const c of JSON.parse(read("tests/data/water-consumption-before.json"))) {
    if (c.sum !== "dbn") continue; // суму максимумів рядків прибрано рішенням Р1
    if (c.rows.some(([code]) => code === 54 || code === 45 || code >= 55)) { count.flows++; continue; } // душові, басейн і полив тепер окремі блоки
    const r = calc(c.rows.map(([code, u, T, n, nh, nc]) => consumer(code, u, { hours: T || null, ...(c.basis === "N" ? fitted(n, nh || null, nc || null) : {}) })), { climate: c.zone, residential: c.res });
    const now = numbers(r);
    names.forEach((name, i) => {
      const was = num(c.flows[i]), is = now[name], text = `${JSON.stringify(c.rows)}, район ${c.zone}, ${name}: було ${c.flows[i]}, стало ${is}`;
      // Стара версія округлювала табличні числа до сотих, а норму III і IV районів до сотих літра.
      if (was !== null && is !== null && Math.abs(was - is) <= (name.startsWith("Q") ? 0.004 * was + 0.001 : 0.0062 + 0.0051 * was)) { count.same++; return; }
      if (was === null && is === null) { count.both++; return; }
      const cell = { second: r.peak.second, hour: r.peak.hour, min: r.minimum, Qmax: r.daily.maximum }[name.split(".")[0]][name.split(".")[1]];
      if (is === null) { assert.ok(["low", "high"].includes(cell.missing[0].reason), text); count.outside++; return; } // рішення Р4
      if (name.startsWith("min")) { assert.equal(was, null, text); count.min++; return; } // раніше для одного рядка не показувалась
      if (c.basis === "N" && c.rows.some((x) => !x[4] || !x[5])) { count.devices++; return; } // порожні Nh, Nc тепер дорівнюють N, а не U
      if (new Set(c.rows.map(([code]) => data.byCode.get(code).unit === "страва")).size > 1) { count.units++; return; } // страви й люди більше не змішуються
      if (name.startsWith("Qmax") && [46, 48].includes(c.rows[0][0])) { count.edge++; return; } // питома рівно 20 і 80 л/год: межу зсувала похибка дробів
      assert.fail(text);
    });
  }
  assert.ok(count.same > 1900, JSON.stringify(count));
  assert.deepEqual(count, { ...count, flows: 48, edge: 3 });
  console.log(`  регресія: ${JSON.stringify(count)}`);
});

test("таблиць у ядрі немає, а пошкоджені дані воно не приймає", () => {
  const core = read(CORE);
  assert.doesNotMatch(core, /document\.|window\.|localStorage|fetch\(/);
  const f = files();
  assert.throws(() => water.createData({ ...f, a4: f.a4.split("\n").slice(0, 5).join("\n") }), /Структура таблиць/);
  assert.throws(() => water.createData({ ...f, tables: { ...f.tables, a5: { ...f.tables.a5, cold_ls: undefined } } }), /Структура таблиць/);
});

test("ядро не змінилося без нової версії методики", () => {
  const core = read(CORE), from = core.indexOf("// ЯДРО: початок"), to = core.indexOf("// ЯДРО: кінець");
  assert.ok(from > 0 && to > from);
  assert.deepEqual([water.METHOD_VERSION, createHash("sha256").update(core.slice(from, to)).digest("hex").slice(0, 16)], ["1.1", "1cf0b616f6fa775f"]);
});
