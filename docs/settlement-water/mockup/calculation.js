// Розрахунок. Норми: ДБН В.2.5-74:2013 і ДБН В.2.5-64:2012 зі Змінами № 1. Лише там, де норми не дають способу: Хоружий, Ткачук «Водопровідні системи і споруди»; Белан, Хоружий (1981), табл. 14, 15.
const Core = (() => {
  const GRAPH_K = [1.2, 1.25, 1.3, 1.35, 1.4, 1.45, 1.5, 1.7, 1.8, 1.9, 2, 2.5];
  const GRAPHS = [[3.5, 3.45, 3.45, 3.4, 3.4, 3.55, 4.0, 4.4, 5.0, 4.8, 4.7, 4.55, 4.55, 4.45, 4.6, 4.6, 4.6, 4.3, 4.35, 4.25, 4.25, 4.15, 3.9, 3.8], [3.35, 3.25, 3.3, 3.2, 3.25, 3.4, 3.85, 4.45, 5.2, 5.05, 4.85, 4.6, 4.6, 4.55, 4.75, 4.7, 4.65, 4.35, 4.4, 4.3, 4.3, 4.2, 3.75, 3.7], [3.2, 3.25, 2.9, 2.9, 3.35, 3.75, 4.15, 4.65, 5.05, 5.4, 4.85, 4.6, 4.5, 4.3, 4.4, 4.55, 4.5, 4.25, 4.45, 4.4, 4.4, 4.5, 4.2, 3.5], [3.0, 3.2, 2.5, 2.6, 3.5, 4.1, 4.5, 4.9, 4.9, 5.6, 4.9, 4.7, 4.4, 4.1, 4.1, 4.4, 4.3, 4.1, 4.5, 4.5, 4.5, 4.8, 4.6, 3.3], [2.5, 2.65, 2.2, 2.25, 3.2, 3.9, 4.5, 5.1, 5.35, 5.85, 5.35, 5.25, 4.6, 4.4, 4.6, 4.6, 4.9, 4.6, 4.7, 4.5, 4.4, 4.2, 3.7, 2.7], [2.0, 2.1, 1.85, 1.9, 2.85, 3.7, 4.5, 5.3, 5.8, 6.05, 5.8, 5.7, 4.8, 4.7, 5.05, 5.3, 5.45, 5.05, 4.85, 4.5, 4.2, 3.6, 2.85, 2.1], [1.5, 1.5, 1.5, 1.5, 2.5, 3.5, 4.5, 5.5, 6.25, 6.25, 6.25, 6.25, 5.0, 5.0, 5.5, 6.0, 6.0, 5.5, 5.0, 4.5, 4.0, 3.0, 2.0, 1.5], [1.0, 1.0, 1.0, 1.0, 2.0, 3.0, 5.0, 6.5, 6.5, 5.5, 4.5, 5.5, 7.0, 7.0, 5.5, 4.5, 5.0, 6.5, 6.5, 5.0, 4.5, 3.0, 2.0, 1.0], [0.9, 0.9, 0.9, 1.0, 1.35, 3.85, 5.2, 6.2, 5.5, 5.85, 5.0, 6.5, 7.5, 6.7, 5.35, 4.65, 4.5, 5.5, 6.3, 5.35, 5.0, 3.0, 2.0, 1.0], [0.85, 0.85, 0.85, 1.0, 2.7, 4.7, 5.35, 5.85, 4.5, 4.2, 5.5, 7.5, 7.9, 6.35, 5.2, 4.8, 4.0, 4.5, 6.2, 5.7, 5.5, 3.0, 2.0, 1.0], [0.75, 0.75, 1.0, 1.0, 3.0, 5.5, 5.5, 5.5, 3.5, 3.5, 6.0, 8.5, 8.5, 6.0, 5.0, 5.0, 3.5, 3.5, 6.0, 6.0, 6.0, 3.0, 2.0, 1.0], [0.6, 0.6, 1.2, 2.0, 3.5, 3.5, 4.5, 10.2, 8.8, 6.5, 4.1, 4.1, 3.5, 3.5, 4.7, 6.2, 10.4, 9.4, 7.3, 1.6, 1.6, 1.0, 0.6, 0.6]];
  const row = (s) => s.split(" ").map(Number);
  const OBJECTS = {
    hospital: ["Лікарня, готель", row("0.2 0.2 0.2 0.2 0.5 0.5 3 5 8 10 6 10 10 6 5 8.5 5.5 5 5 5 2 0.7 3 0.5")],
    hostel: ["Гуртожиток, інтернат", row("0.15 0.15 0.15 0.15 0.15 0.25 0.3 30 6.8 4.6 3.6 2 3 3 3 3 4 3.6 3.3 5 2.6 18.6 1.6 1")],
    laundry: ["Лазня, пральня", row("0 0 0 0 0 0 0 0 6.25 6.25 6.25 6.25 6.25 6.25 6.25 6.25 6.25 6.25 6.25 6.25 6.25 6.25 6.25 6.25")],
    canteen: ["Їдальня", row("0 0 0 0 0 0 12 3 1 18 18 2 1 1 4 4 4 6 3 6 7 10 0 0")],
    kinder: ["Дитячий садок", row("0 0 0 0 0 0 5 3 15 5.5 3.4 7.4 21 2.8 2.4 4.5 4 16 3 2 2 3 0 0")],
    dairy: ["Молочна ферма", row("0.5 1 0.5 0.5 2.2 2.2 4.7 4.7 10.2 5.4 7.2 6.1 4.2 9.1 6.6 2 4.2 3.6 8.2 7.2 3.5 4.6 0.8 0.8")],
    pigs: ["Свиноферма", row("0.9 0.5 0.5 0.5 10.2 9.5 6.5 3.2 3.2 2 3.3 3.3 7.4 5.3 3.4 3.4 5.2 6.9 9.2 7.4 4.3 1.3 1.3 1.3")],
  };
  // Частки за годинами 8-годинної зміни; останнє число припадає на пів години після неї.
  const SHIFT = { hot: [0, 12.05, 12.05, 12.05, 12.05, 12.05, 12.05, 12.05, 15.65], cold: [0, 6.25, 12.5, 12.5, 18.75, 6.25, 12.5, 12.5, 18.75] };
  const BETA = [[0.1, 4.5], [0.15, 4], [0.2, 3.5], [0.3, 3], [0.5, 2.5], [0.75, 2.2], [1, 2], [1.5, 1.8], [2.5, 1.6], [4, 1.5], [6, 1.4], [10, 1.3], [20, 1.2], [50, 1.15], [100, 1.1], [300, 1.05], [1000, 1]];
  // Таблиця 3 ДБН: до скількох тисяч жителів, кількість пожеж, л/с для забудови до двох поверхів і від трьох.
  const FIRE = [[1, 1, 5, 10], [5, 1, 10, 10], [10, 1, 10, 15], [25, 2, 10, 15], [50, 2, 20, 25], [100, 2, 25, 35], [200, 3, null, 40], [300, 3, null, 55], [400, 3, null, 70], [500, 3, null, 80], [600, 3, null, 85], [700, 3, null, 90], [800, 3, null, 95], [1000, 3, null, 100]];
  const BETA_MIN = [[0.1, 0.01], [0.15, 0.01], [0.2, 0.02], [0.3, 0.03], [0.5, 0.05], [0.75, 0.07], [1, 0.1], [1.5, 0.1], [2.5, 0.1], [4, 0.2], [6, 0.25], [10, 0.4], [20, 0.5], [50, 0.6], [100, 0.7], [300, 0.85], [1000, 1]];
  // Таблиця 5 ДБН: будівлі виробничого або складського призначення завширшки до 60 м. Об'єм, тис. м³, і л/с на пожежу.
  const FIRE5_VOLUME = [3, 5, 20, 50, 200, 400, 600];
  const FIRE5 = { a: ["I, II ступінь; категорії Г, Д", [10, 10, 10, 10, 15, 20, 25]], b: ["I, II ступінь; категорії А, Б, В", [10, 10, 15, 20, 30, 35, 40]], c: ["III ступінь; категорії Г, Д", [10, 10, 15, 25, 35]], d: ["III ступінь; категорія В", [10, 15, 20, 30, 40]],
    e: ["IIIа ступінь; категорії Г, Д", [10, 10, 15, 15, 20]], f: ["IIIа ступінь; категорії А, Б, В", [15, 15, 20, 25, 35]], g: ["IIIб ступінь; категорії Г, Д", [15, 20, 25, 35]], h: ["IIIб ступінь; категорія В", [20, 25, 30, 45]],
    i: ["IV ступінь; категорії Г, Д", [10, 15, 20, 30]], j: ["IV, V ступінь; категорії В, Д", [15, 20, 25, 40]], k: ["IVа ступінь; категорії Г, Д", [20, 25, 30, 40]], l: ["IVа ступінь; категорія В", [25, 30, 35, 50]] };
  const zeros = () => Array(24).fill(0), sum = (a) => a.reduce((x, y) => x + y, 0), H = (h) => ((h % 24) + 24) % 24;

  function beta(people, table = BETA) {
    const n = people / 1000;
    if (n <= table[0][0]) return table[0][1];
    for (let i = 1; i < table.length; i++) if (n <= table[i][0]) { const [a, x] = table[i - 1], [b, y] = table[i]; return x + (y - x) * (n - a) / (b - a); }
    return 1;
  }
  const nearest = (k) => GRAPH_K.reduce((best, x) => Math.abs(x - k) < Math.abs(best - k) - 1e-9 ? x : best, GRAPH_K[0]);
  const inHours = (h, from, to) => from === to ? true : from < to ? h >= from && h < to : h >= from || h < to;

  // Свій графік проміжками: скільки води йде за кожну годину. Проміжки, що збігаються, додаються.
  const fromPeriods = (list) => zeros().map((_, h) => sum(list.filter(([a, b]) => inHours(h, a, b)).map(([, , q]) => q)));

  /* ---------- Будівля з калькулятора «Водоспоживання будівлі» ---------- */
  // Графік для споживача без годин: за кодом рядка таблиць А.1, А.2 ДБН В.2.5-64. Де книга графіка не має, береться рівномірно.
  const GRAPH_OF = [[7, 8, "hostel"], [9, 19, "hospital"], [22, 25, "kinder"], [28, 30, "canteen"], [46, 51, "laundry"]];
  const clock = (s) => { const m = /^(\d{1,2}):(\d{2})$/.exec(s ?? ""); return m ? +m[1] * 60 + +m[2] : null; };
  const okNumber = (x) => typeof x === "number" && isFinite(x) && x >= 0;
  // item — збережений розрахунок: inputs.items і balance.entries. Повертає складові будівлі, кожна зі своєю витратою й годинами.
  function readBuilding(inputs, entries) {
    const codes = new Map(inputs.items.map((x) => [x.id, x.code])), parts = [], skipped = [];
    const add = (x) => { if (okNumber(x.daily) && x.daily > 0 && x.events.every((e) => okNumber(e.volume) && e.length > 0 && e.length <= 1440)) parts.push({ on: true, graph: "auto", ...x }); else skipped.push(x.name); };
    for (const e of entries.consumers ?? []) {
      if (!e.Q) { skipped.push(e.name); continue; }
      const code = codes.get(e.id) ?? null, home = e.house != null;
      add({ kind: "people", name: e.name, count: e.people, unit: e.unit, norm: e.per.tot, daily: e.Q.tot, residents: home ? e.people : 0, shop: code === 52 ? "cold" : code === 53 ? "hot" : null, own: e.kind === "custom",
        object: GRAPH_OF.find(([a, b]) => code >= a && code <= b)?.[2] ?? null, events: e.events.map((v) => ({ start: v.start, length: v.length, volume: v.rate.tot * v.length / 60 })) });
    }
    for (const e of entries.showers ?? []) add({ kind: "shower", name: e.name, count: Math.max(...e.cycles.map((c) => c.used)), unit: "душові сітки", norm: null, daily: e.Q.tot, residents: 0, shop: null, object: null, events: e.cycles.map((c) => ({ start: clock(c.start), length: c.minutes ?? 60, volume: c.V.tot })) });
    for (const e of entries.steady ?? []) if (e.daily === false) skipped.push(e.name); else add({ kind: e.kind === "watering" ? "water" : "other", name: e.name, count: null, unit: "", norm: null, daily: e.Q.tot, residents: 0, shop: null, object: null, events: (e.events ?? []).map((v) => ({ start: v.start ?? null, length: v.length, volume: e.Q.tot / e.events.length })) });
    return { parts, skipped };
  }
  const hasTimes = (p) => p.events.length > 0 && p.events.every((e) => e.start !== null);
  // Який графік пропонується: години зі збереженого розрахунку, далі графік за K для мешканців, далі графік такої будівлі з книги.
  const suggest = (p) => hasTimes(p) ? "times" : p.residents ? "k" : p.object ?? "even";
  function partHours(p, max, served, alpha) {
    const mode = p.graph === "auto" ? suggest(p) : p.graph, hours = zeros(), spread = (shares) => { const t = sum(shares) || 1; return shares.map((x) => max * x / t); };
    const k = p.residents ? alpha * beta(served) : null;
    if (mode === "times" && hasTimes(p)) {
      const scale = max / (sum(p.events.map((e) => e.volume)) || 1);
      for (const e of p.events) {
        // Цех із 8-годинною зміною: частки за таблицею 15. Решта рівномірно від початку до кінця, з точністю до хвилини.
        if (p.shop && e.length === 480 && e.start % 60 === 0) SHIFT[p.shop].forEach((x, i) => { hours[H(e.start / 60 + i)] += e.volume * scale * x / 100; });
        else for (let m = e.start, end = e.start + e.length; m < end;) { const next = Math.min(end, (Math.floor(m / 60) + 1) * 60); hours[H(Math.floor(m / 60))] += e.volume * scale * (next - m) / e.length; m = next; }
      }
      return { mode, k, hours };
    }
    if (mode === "k") return { mode, k, auto: nearest(k ?? 1.2), hours: spread(GRAPHS[GRAPH_K.indexOf(nearest(k ?? 1.2))]) };
    if (mode === "own") return { mode, k, hours: spread(fromPeriods(p.periods)), given: sum(fromPeriods(p.periods)) };
    if (OBJECTS[mode]) return { mode, k, hours: spread(OBJECTS[mode][1]) };
    return { mode: "even", k, hours: hours.map(() => max / 24) };
  }

  function consumer(c, served = 0) {
    const hours = zeros(), excluded = zeros(), household = zeros();
    if (c.type === "homes") {
      const avg = c.people * c.norm / 1000 * (1 + c.extra / 100), max = avg * c.kd, b = beta(c.people), k = c.alpha * b;
      const auto = nearest(k), shares = c.graph === "own" ? c.own : GRAPHS[GRAPH_K.indexOf(c.graph === "auto" ? auto : c.graph)], total = sum(shares) || 1;
      shares.forEach((p, h) => { hours[h] = max * p / total; });
      return { c, hours, excluded, avg, max, beta: b, k, auto, shares, shareSum: sum(shares) };
    }
    if (c.type === "plant") for (let s = 0; s < c.shifts.length; s++) {
      const x = c.shifts[s], start = c.start + 8 * s;
      if (c.techMode !== "own") for (let i = 0; i < 8; i++) hours[H(start + i)] += x.tech / 8;
      for (const [kind, liters] of [["cold", 25], ["hot", 45]]) SHIFT[kind].forEach((p, i) => { const q = x[kind] * liters / 1000 * p / 100; hours[H(start + i)] += q; household[H(start + i)] += q; });
      const shower = x.nets * c.netNorm / 1000; hours[H(start + 8)] += shower; excluded[H(start + 8)] += shower;
    }
    if (c.type === "plant" && c.techMode === "own") fromPeriods(c.periods).forEach((q, h) => { hours[h] += q; });
    if (c.type === "building") {
      const avg = zeros(), people = sum(c.parts.map((p) => p.on ? p.residents : 0));
      const parts = c.parts.map((p) => {
        const max = p.on ? p.daily * (p.residents ? c.kd : 1) : 0, x = partHours(p, max, served, c.alpha);
        x.hours.forEach((q, h) => { hours[h] += q; if (p.kind === "shower" || p.kind === "water") excluded[h] += q; else if (!p.residents && !p.own) household[h] += q; });
        return { ...x, max };
      });
      return { c, hours, excluded, household, parts, residents: people, avg: sum(c.parts.map((p) => p.on && p.residents ? p.daily : 0)), max: sum(hours) };
    }
    if (c.type === "water") {
      const list = [...Array(24).keys()].filter((h) => c.spans.some(([a, b]) => inHours(h, a, b)));
      list.forEach((h) => { hours[h] = excluded[h] = c.volume / list.length; });
    }
    if (c.type === "object") { const shares = c.kind === "own" ? fromPeriods(c.periods) : OBJECTS[c.kind][1], t = sum(shares) || 1; shares.forEach((p, h) => { hours[h] = c.volume * p / (c.kind === "own" ? t : 100); }); }
    return { c, hours, excluded, household, max: sum(hours) };
  }

  // Скільки води має вміщати ємність: розмах накопиченої різниці «надійшло мінус забрали».
  function storage(inflow, outflow) {
    let v = 0; const level = [0];
    inflow.forEach((x, h) => { v += x - outflow[h]; level.push(v); });
    const low = Math.min(...level);
    return { volume: Math.max(...level) - low, level: level.map((x) => x - low) };
  }
  function twoSteps(total, from, to, share) {
    const t1 = [...Array(24).keys()].filter((h) => inHours(h, from, to)).length, p2 = t1 === 24 ? 0 : (100 - share * t1) / (24 - t1);
    return { t1, p2, hours: [...Array(24).keys()].map((h) => total * (inHours(h, from, to) ? share : p2) / 100) };
  }
  // Найменша башта: перебір початку й тривалості нічного ступеня та його подачі.
  function bestSteps(use) {
    const total = sum(use); let best = null;
    for (let t = 5; t <= 10; t++) for (let from = 20; from < 27; from++) for (let share = 0.5; share <= 4.1; share += 0.05) {
      const s = twoSteps(total, H(from), H(from + t), share), w = storage(s.hours, use).volume;
      if (!best || w < best.w - 1e-6) best = { w, from: H(from), to: H(from + t), share: Math.round(share * 100) / 100 };
    }
    return best;
  }

  function calculate(s) {
    const people = sum(s.consumers.map((c) => c.type === "homes" ? c.people : c.type === "building" ? sum(c.parts.map((p) => p.on ? p.residents : 0)) : 0));
    const items = s.consumers.map((c) => consumer(c, people)), use = zeros(), ex = zeros();
    items.forEach((x) => x.hours.forEach((v, h) => { use[h] += v; ex[h] += x.excluded[h]; }));
    const total = sum(use), avg = total / 24, max = Math.max(...use), min = Math.min(...use);
    const maxHour = use.indexOf(max), minHour = use.indexOf(min);
    const homes = items.filter((x) => x.c.type === "homes" || x.residents > 0);
    // П. 6.2.10 ДБН: для пожежі на підприємстві не враховують побутових потреб працівників, миття й поливу.
    if (!homes.length) items.forEach((x) => x.household.forEach((v, h) => { ex[h] += v; }));
    // Режими п. 8.10 ДБН: середня доба і найменша година найменшої доби, лише для забудови.
    const meanDay = sum(homes.map((x) => x.avg)) / 24, leastHour = sum(homes.map((x) => x.avg * s.least.kd / 24 * s.least.alpha * beta(x.residents ? people : x.c.people, BETA_MIN)));
    // Схеми: steps і even — НС I, резервуар, НС II, мережа з баштою; follow — те саме без башти; direct — НС I подає одразу в мережу з баштою.
    const p = s.pumps, on = zeros().map((_, h) => p.first === "hours" ? inHours(h, p.on, p.off) : true), hours1 = on.filter(Boolean).length, pump1 = on.map((x) => x ? total / hours1 : 0), direct = p.mode === "direct";
    let steps = null, pump2;
    if (direct) pump2 = [...pump1];
    else if (p.mode === "follow") pump2 = [...use];
    else if (p.mode === "even") pump2 = zeros().map(() => avg);
    else { steps = twoSteps(total, p.from, p.to, p.share); pump2 = steps.hours; }
    const tower = storage(pump2, use), tank = storage(pump1, pump2);
    // Пожежа
    // Є жителі: таблиця 3. Лише підприємство: таблиця 5 і кількість пожеж за площею, п. 6.2.11.
    const f = s.fire, line = homes.length ? FIRE.find(([n]) => people / 1000 <= n) ?? null : null;
    const count = homes.length ? line?.[1] ?? null : f.area > 150 ? 2 : 1, outer = homes.length ? (line ? (f.high ? line[3] : line[2] ?? line[3]) : null) : FIRE5[f.building][1][FIRE5_VOLUME.findIndex((x) => f.volume <= x)] ?? null;
    const known = count !== null && outer !== null, q1 = known ? outer + f.inner : 0, qFire = q1 * (count ?? 0);
    let window3 = 0, best = -1;
    for (let h = 0; h < 24; h++) { let v = 0; for (let i = 0; i < f.time; i++) v += use[H(h + i)] - ex[H(h + i)]; if (v > best + 1e-9) { best = v; window3 = h; } }
    const refill = f.refill ? sum(Array.from({ length: f.time }, (_, i) => pump1[H(window3 + i)])) : 0, fireWater = 3.6 * qFire * f.time;
    // Без резервуара чистої води запас тримають в окремих пожежних резервуарах: лише вода на гасіння.
    const wFire = direct ? fireWater : Math.max(0, fireWater + best - refill);
    const wBreak = s.tank.single && !direct ? 0.7 * avg * s.tank.repair : 0;
    const single = s.tank.single && !direct ? wFire : 0;
    const fireUse = homes.length ? max : Math.max(...use.map((v, h) => v - ex[h]));
    const hasTower = p.mode !== "follow", towerFire = hasTower ? 0.6 * (fireUse / 3.6 + q1) : 0;
    const flow = pump2.map((x, h) => x - use[h]);
    const transit = Math.max(...flow), transitHour = flow.indexOf(transit);
    return { items, use, total, avg, max, min, maxHour, minHour, k: max / avg, people, onlyPlants: !homes.length, meanDay, leastHour, fireUse, pump1, pump2, hours1, direct, steps, tower, tank, hasTower,
      fire: { count, outer, q1, q: qFire, known, from: window3, need: best, refill, water: fireWater, volume: wFire, line },
      tankTotal: direct ? wFire : tank.volume + wFire + single + wBreak + s.tank.other, single, wBreak, towerFire, towerTotal: tower.volume + towerFire, transit, transitHour };
  }
  return { readBuilding, suggest, hasTimes, fromPeriods, FIRE5, GRAPH_K, GRAPHS, OBJECTS, calculate, consumer, bestSteps, twoSteps, storage, nearest, beta, sum, inHours };
})();
