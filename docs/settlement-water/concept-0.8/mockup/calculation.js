// Розрахунок концептуального макета за ТЗ 0.8. НЕ розрахункове ядро: методику ще не затверджено (розділ 14 ТЗ).
// Норми: ДБН В.2.5-74:2013 і ДБН В.2.5-64:2012 зі Змінами № 1. Графіки, яких ДБН не дає: Белан, Хоружий (1981), табл. 14, 15; Хоружий, Ткачук (1993), табл. 2.16–2.19.
const Core = (() => {
  const GRAPHS = [[3.5, 3.45, 3.45, 3.4, 3.4, 3.55, 4.0, 4.4, 5.0, 4.8, 4.7, 4.55, 4.55, 4.45, 4.6, 4.6, 4.6, 4.3, 4.35, 4.25, 4.25, 4.15, 3.9, 3.8], [3.35, 3.25, 3.3, 3.2, 3.25, 3.4, 3.85, 4.45, 5.2, 5.05, 4.85, 4.6, 4.6, 4.55, 4.75, 4.7, 4.65, 4.35, 4.4, 4.3, 4.3, 4.2, 3.75, 3.7], [3.2, 3.25, 2.9, 2.9, 3.35, 3.75, 4.15, 4.65, 5.05, 5.4, 4.85, 4.6, 4.5, 4.3, 4.4, 4.55, 4.5, 4.25, 4.45, 4.4, 4.4, 4.5, 4.2, 3.5], [3.0, 3.2, 2.5, 2.6, 3.5, 4.1, 4.5, 4.9, 4.9, 5.6, 4.9, 4.7, 4.4, 4.1, 4.1, 4.4, 4.3, 4.1, 4.5, 4.5, 4.5, 4.8, 4.6, 3.3], [2.5, 2.65, 2.2, 2.25, 3.2, 3.9, 4.5, 5.1, 5.35, 5.85, 5.35, 5.25, 4.6, 4.4, 4.6, 4.6, 4.9, 4.6, 4.7, 4.5, 4.4, 4.2, 3.7, 2.7], [2.0, 2.1, 1.85, 1.9, 2.85, 3.7, 4.5, 5.3, 5.8, 6.05, 5.8, 5.7, 4.8, 4.7, 5.05, 5.3, 5.45, 5.05, 4.85, 4.5, 4.2, 3.6, 2.85, 2.1], [1.5, 1.5, 1.5, 1.5, 2.5, 3.5, 4.5, 5.5, 6.25, 6.25, 6.25, 6.25, 5.0, 5.0, 5.5, 6.0, 6.0, 5.5, 5.0, 4.5, 4.0, 3.0, 2.0, 1.5], [1.0, 1.0, 1.0, 1.0, 2.0, 3.0, 5.0, 6.5, 6.5, 5.5, 4.5, 5.5, 7.0, 7.0, 5.5, 4.5, 5.0, 6.5, 6.5, 5.0, 4.5, 3.0, 2.0, 1.0], [0.9, 0.9, 0.9, 1.0, 1.35, 3.85, 5.2, 6.2, 5.5, 5.85, 5.0, 6.5, 7.5, 6.7, 5.35, 4.65, 4.5, 5.5, 6.3, 5.35, 5.0, 3.0, 2.0, 1.0], [0.85, 0.85, 0.85, 1.0, 2.7, 4.7, 5.35, 5.85, 4.5, 4.2, 5.5, 7.5, 7.9, 6.35, 5.2, 4.8, 4.0, 4.5, 6.2, 5.7, 5.5, 3.0, 2.0, 1.0], [0.75, 0.75, 1.0, 1.0, 3.0, 5.5, 5.5, 5.5, 3.5, 3.5, 6.0, 8.5, 8.5, 6.0, 5.0, 5.0, 3.5, 3.5, 6.0, 6.0, 6.0, 3.0, 2.0, 1.0], [0.6, 0.6, 1.2, 2.0, 3.5, 3.5, 4.5, 10.2, 8.8, 6.5, 4.1, 4.1, 3.5, 3.5, 4.7, 6.2, 10.4, 9.4, 7.3, 1.6, 1.6, 1.0, 0.6, 0.6]];
  const GRAPH_K = [1.2, 1.25, 1.3, 1.35, 1.4, 1.45, 1.5, 1.7, 1.8, 1.9, 2, 2.5];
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
  // Частки за годинами зміни, табл. 2.19 (вона ж 15 у Белана). Останнє число припадає на годину після восьмої (8–8,5) або на 7–7,5.
  const SHIFT = {
    8: { cold: [0, 6.25, 12.5, 12.5, 18.75, 6.25, 12.5, 12.5, 18.75], hot: [0, 12.05, 12.05, 12.05, 12.05, 12.05, 12.05, 12.05, 15.65] },
    7: { cold: [0, 5.8, 12, 21.4, 5.9, 12, 21.4, 21.5], hot: [0, 10, 13, 18, 10, 13, 18, 18] },
  };
  const BETA = [[0.1, 4.5], [0.15, 4], [0.2, 3.5], [0.3, 3], [0.5, 2.5], [0.75, 2.2], [1, 2], [1.5, 1.8], [2.5, 1.6], [4, 1.5], [6, 1.4], [10, 1.3], [20, 1.2], [50, 1.15], [100, 1.1], [300, 1.05], [1000, 1]];
  const BETA_MIN = [[0.1, 0.01], [0.15, 0.01], [0.2, 0.02], [0.3, 0.03], [0.5, 0.05], [0.75, 0.07], [1, 0.1], [1.5, 0.1], [2.5, 0.1], [4, 0.2], [6, 0.25], [10, 0.4], [20, 0.5], [50, 0.6], [100, 0.7], [300, 0.85], [1000, 1]];
  // Таблиця 3 ДБН-74: до скількох тисяч жителів, кількість пожеж, л/с для забудови до двох поверхів і від трьох.
  const FIRE = [[1, 1, 5, 10], [5, 1, 10, 10], [10, 1, 10, 15], [25, 2, 10, 15], [50, 2, 20, 25], [100, 2, 25, 35], [200, 3, null, 40], [300, 3, null, 55], [400, 3, null, 70], [500, 3, null, 80], [600, 3, null, 85], [700, 3, null, 90], [800, 3, null, 95], [1000, 3, null, 100]];
  const zeros = () => Array(24).fill(0), sum = (a) => a.reduce((x, y) => x + y, 0), H = (h) => ((h % 24) + 24) % 24, add = (a, b) => b.forEach((x, h) => { a[h] += x; });
  const isNum = (x) => typeof x === "number" && isFinite(x);

  // Сусідні рядки табл. 2: [тисяч жителів, β] знизу та згори.
  function bounds(people, table = BETA) {
    const n = people / 1000; if (n <= table[0][0]) return [table[0], table[0]];
    for (let i = 1; i < table.length; i++) if (n <= table[i][0]) return n === table[i][0] ? [table[i], table[i]] : [table[i - 1], table[i]];
    return [table.at(-1), table.at(-1)];
  }
  // Правила між рядками ДБН не дає. mid: лінійно (інженерний метод), low і high: табличне значення меншої чи більшої чисельності.
  function beta(people, table = BETA, how = "mid") { const [[a, x], [b, y]] = bounds(people, table); return how === "low" ? x : how === "high" ? y : a === b ? x : x + (y - x) * (people / 1000 - a) / (b - a); }
  const nearest = (k) => GRAPH_K.reduce((best, x) => Math.abs(x - k) < Math.abs(best - k) - 1e-9 ? x : best, GRAPH_K[0]);
  const profileK = (shares) => Math.max(...shares) * 24 / (sum(shares) || 1);
  const clock = (s) => { const m = /^(\d{1,2})[:.](\d{2})$/.exec(String(s ?? "").trim()); return m && +m[1] <= 24 && +m[2] < 60 && +m[1] * 60 + +m[2] <= 1440 ? +m[1] * 60 + +m[2] : null; };

  // Обсяг, поділений за годинами точно за перетином проміжку з кожною годиною (ТЗ 0.4, п. 7.3).
  function spread(hours, start, length, volume) { for (let m = start, end = start + length; m < end;) { const next = Math.min(end, (Math.floor(m / 60) + 1) * 60); hours[H(Math.floor(m / 60))] += volume * (next - m) / length; m = next; } }
  const minutes = ([a, b]) => { const x = clock(a), y = clock(b); return x === null || y === null ? null : [x % 1440, y > x ? y - x : y - x + 1440]; };
  function fromPeriods(list) { const hours = zeros(); for (const p of list) { const m = minutes(p); if (m) spread(hours, m[0], m[1], p[2] * m[1] / 60); } return hours; }
  const scaled = (shares, total) => { const t = sum(shares) || 1; return shares.map((x) => total * x / t); };

  /* ---------- Будівля з «Проєктів» ---------- */
  const GRAPH_OF = [[7, 8, "hostel"], [9, 19, "hospital"], [22, 25, "kinder"], [28, 30, "canteen"], [46, 51, "laundry"]];
  function readBuilding(b) {
    const { inputs, balance } = b, entries = balance.entries, codes = new Map(inputs.items.map((x) => [x.id, x.code])), parts = [], skipped = [];
    const take = (x) => { if (isNum(x.daily) && x.daily > 0 && x.events.every((e) => isNum(e.volume) && e.length > 0 && e.length <= 1440)) parts.push({ on: true, graph: "auto", ...x }); else skipped.push(String(x.name)); };
    for (const e of entries.consumers ?? []) {
      if (!e.Q) { skipped.push(String(e.name)); continue; }
      const code = codes.get(e.id) ?? null, home = e.house != null;
      take({ kind: "people", name: e.name, count: e.people, unit: e.unit, norm: e.per.tot, daily: e.Q.tot, residents: home ? e.people : 0, shop: code === 52 ? "cold" : code === 53 ? "hot" : null, object: GRAPH_OF.find(([a, z]) => code >= a && code <= z)?.[2] ?? null, events: e.events.map((v) => ({ start: v.start, length: v.length, volume: v.rate.tot * v.length / 60 })) });
    }
    for (const e of entries.showers ?? []) take({ kind: "shower", name: e.name, count: Math.max(...e.cycles.map((c) => c.used)), unit: "душові сітки", norm: null, daily: e.Q.tot, residents: 0, shop: null, object: null, events: e.cycles.map((c) => ({ start: clock(c.start), length: c.minutes ?? 60, volume: c.V.tot })) });
    for (const e of entries.steady ?? []) if (e.daily === false) skipped.push(String(e.name)); else take({ kind: e.kind === "watering" ? "water" : "other", name: e.name, count: null, unit: "", norm: null, daily: e.Q.tot, residents: 0, shop: null, object: null, events: (e.events ?? []).map((v) => ({ start: v.start ?? null, length: v.length, volume: e.Q.tot / e.events.length })) });
    const of = (x) => { const v = x?.tot?.value; return isNum(v) ? v : null; };
    return { parts, skipped, peaks: { QT: of(balance.daily?.average) ?? sum(parts.map((p) => p.daily)), Qmax: of(balance.daily?.maximum), hour: of(balance.peak?.hour), second: of(balance.peak?.second) } };
  }
  const hasTimes = (p) => p.events.length > 0 && p.events.every((e) => e.start !== null);
  const suggest = (p) => hasTimes(p) ? "times" : p.residents ? "k" : p.object ?? "even";
  function partHours(p, max, k) {
    const mode = p.graph === "auto" ? suggest(p) : p.graph, hours = zeros();
    if (mode === "times" && hasTimes(p)) {
      const scale = max / (sum(p.events.map((e) => e.volume)) || 1);
      for (const e of p.events) {
        const shares = p.shop && e.start % 60 === 0 && SHIFT[e.length / 60]?.[p.shop];
        if (shares) shares.forEach((x, i) => { hours[H(e.start / 60 + i)] += e.volume * scale * x / 100; }); else spread(hours, e.start, e.length, e.volume * scale);
      }
      return { mode, hours };
    }
    if (mode === "k") return { mode, k, hours: scaled(GRAPHS[GRAPH_K.indexOf(nearest(k))], max) };
    if (mode === "own") return { mode, hours: scaled(fromPeriods(p.periods), max) };
    return OBJECTS[mode] ? { mode, hours: scaled(OBJECTS[mode][1], max) } : { mode: "even", hours: hours.map(() => max / 24) };
  }

  /* ---------- Споживач → рядки балансу (середня, найбільша, найменша доба) і 24 години найбільшої доби ----------
     null означає «не визначено», а не нуль. sep: вода з окремого джерела, у спільний графік не входить. */
  function consumer(c, served, zones = true, how = "mid") {
    const hours = zeros(), excluded = zeros(), household = zeros(), lines = [], notes = [];
    const line = (name, avg, max, min, src, how, extra = {}) => lines.push({ name, avg, max, min, src, how, water: "питна", sep: false, ...extra });
    let info = {};
    if (c.type === "homes") {
      const base = c.people * c.norm / 1000, b = beta(c.betaBy === "own" ? c.people : served, BETA, how), k = c.amax * b;
      line("Населення", base, base * c.kmax, base * c.kmin, "dbn", `${c.people} · ${c.norm} / 1000, формули (1), (2)`);
      if (c.extra && zones) line("Невраховані витрати", base * c.extra / 100, base * c.kmax * c.extra / 100, base * c.kmin * c.extra / 100, "guess", `${c.extra} % від населення зони`, { key: "extra" });
      const auto = nearest(k), shares = c.graph === "own" ? c.own : GRAPHS[GRAPH_K.indexOf(c.graph === "auto" ? auto : c.graph)], max = sum(lines.map((l) => l.max));
      add(hours, scaled(shares, max));
      info = { beta: b, near: bounds(c.betaBy === "own" ? c.people : served), by: c.betaBy === "own" ? c.people : served, k, auto, real: profileK(shares), out: k > GRAPH_K.at(-1) * 1.0001, shareSum: sum(shares) };
      if (info.out && c.graph !== "own") notes.push(["warn", `K = ${k.toFixed(2).replace(".", ",")} більший за крайній типовий графік 2,5. Найбільша година занижена, задайте свій графік.`]);
    }
    if (c.type === "plant") {
      const n = c.shifts.length, t0 = clock(c.start) ?? 480, L = c.len, prof = SHIFT[L], own = c.mode === "own", S = (f) => sum(c.shifts.map(f)), kS = c.kSum, kW = c.kWin;
      const techShare = S((x) => x.tech) / (S((x) => x.tech + x.pot) || 1), given = own ? sum(fromPeriods(c.periods)) : null;
      const total = (q) => ({ avg: kS ? (own ? q / kS : q) : null, max: own ? q : q * (kS ?? 1), min: kS && kW ? (own ? q / kS : q) * kW : null });
      const parts = own ? [["Технологія за завданням", given, "питна", false]] : [["Технологія, технічна вода", S((x) => x.tech), "технічна", c.techOwn], ["Технологія, питна вода", S((x) => x.pot), "питна", false]];
      for (const [name, q, water, sep] of parts) if (q > 0) { const x = total(q); line(name, x.avg, x.max, x.min, own ? "input" : "input", own ? "Сума введених проміжків" : kS ? `${q} м³ · Kліт ${kS}` : "Введено як найбільшу добу", { water, sep }); }
      const cold = S((x) => x.cold), hot = S((x) => x.hot), nets = S((x) => x.nets), same = (name, q, how) => q > 0 && line(name, q, q, q, "dbn", how);
      same("Працівники, холодні цехи", cold * 0.025, `${cold} · 25 л, ДБН-64, табл. А.2, поз. 19`);
      same("Працівники, гарячі цехи", hot * 0.045, `${hot} · 45 л, ДБН-64, табл. А.2, поз. 19`);
      same("Душові", nets * c.netNorm / 1000, `${nets} сіток · ${c.netNorm} л, ${c.netNorm === 500 ? "ДБН-64, табл. А.2, поз. 20" : "число з книги, чинна норма 500 л"}`);
      if (own) { add(hours, fromPeriods(c.periods)); } else notes.push(["guess", "Технологічну воду поділено рівномірно в межах зміни, бо технологічного графіка немає."]);
      if (!prof && cold + hot > 0) notes.push(["guess", `Для зміни ${L} год книга не має профілю працівників. Узято рівномірно.`]);
      if (hot > 0) notes.push(c.hotBy === "six" ? ["guess", "Гарячі цехи: 45 л і 6 год водорозбору з ДБН-64. Які саме 6 годин зміни, норма не каже, узято середні."] : ["book", "Гарячі цехи: обсяг 45 л з ДБН-64, а розподіл за годинами з книги, довідковий. ДБН-64 дає 6 год водорозбору, книга ділить на всю зміну."]);
      if (!kS) notes.push(["miss", "Середню й найменшу добу технології не визначено: немає Kліт і Kзим."]);
      c.shifts.forEach((x, s) => {
        const start = t0 + s * L * 60, mine = zeros();
        if (!own) spread(hours, start, L * 60, ((c.techOwn ? 0 : x.tech) + x.pot) * (kS ?? 1));
        for (const [kind, liters] of [["cold", 25], ["hot", 45]]) { const q = x[kind] * liters / 1000; if (kind === "hot" && c.hotBy === "six" && L > 6) spread(mine, start + (L - 6) * 30, 360, q); else if (prof) prof[kind].forEach((p, i) => spread(mine, start + i * 60, 60, q * p / 100)); else spread(mine, start, L * 60, q); }
        add(hours, mine); add(household, mine);
        const w = zeros(); spread(w, start + L * 60, 60, x.nets * c.netNorm / 1000); add(hours, w); add(excluded, w);
      });
      info = { n, given, techShare };
    }
    if (c.type === "building") {
      const k = c.amax * beta(served || 1, BETA, how), all = sum(c.parts.map((p) => p.daily)), ratio = c.base === "Qmax" && c.peaks.Qmax ? c.peaks.Qmax / (c.peaks.QT || all) : 1;
      const parts = c.parts.map((p) => {
        const day = !p.on ? 0 : p.daily * (c.base === "QTK" && p.residents ? c.kmax : ratio), x = partHours(p, day, k);
        add(hours, x.hours); if (p.kind === "shower" || p.kind === "water") add(excluded, x.hours); else if (!p.residents) add(household, x.hours);
        if (p.on) line(p.name, p.daily, day, null, "import", c.base === "Qmax" ? "Qmax будівлі, з kd" : c.base === "QTK" && p.residents ? `QT · Kдоб.max ${c.kmax}` : "QT будівлі, ДБН-74, п. 6.1.8");
        return { ...x, max: day };
      });
      if (parts.some((x, i) => x.mode === "even" && c.parts[i].on && c.parts[i].graph === "auto")) notes.push(["miss", "Є споживач без годин роботи. Воду поділено рівномірно, задайте графік."]);
      if (c.skipped?.length) notes.push(["miss", `Без добової витрати, тому не ввійшло: ${c.skipped.join(", ")}.`]);
      info = { parts, k, residents: sum(c.parts.map((p) => p.on ? p.residents : 0)) };
    }
    if (c.type === "water") {
      const q = c.area * c.norm * c.times / 1000, w = zeros(), list = c.spans.map(minutes).filter(Boolean), T = sum(list.map((m) => m[1])) || 1;
      list.forEach(([a, l]) => spread(w, a, l, q * l / T));
      line(c.name, q, q, 0, "dbn", `${c.area} м² · ${c.norm} л · ${c.times}, найменша доба без поливу`, { water: c.local ? "технічна" : "питна", sep: c.local });
      if (!c.local) { add(hours, w); add(excluded, w); }
      info = { q, w };
    }
    if (c.type === "object") { const shares = c.kind === "own" ? fromPeriods(c.periods) : OBJECTS[c.kind][1]; line(c.name, null, c.volume, null, "input", "Введено добову витрату"); add(hours, scaled(shares, c.volume)); }
    const total = (k) => { const l = lines.filter((x) => !x.sep); return { value: sum(l.map((x) => x[k] ?? 0)), full: l.every((x) => x[k] !== null) }; };
    return { c, hours, excluded, household, lines, notes, avg: total("avg"), max: total("max"), min: total("min"), sepMax: sum(lines.filter((x) => x.sep).map((x) => x.max)), ...info };
  }

  function storage(inflow, outflow) {
    let v = 0; const raw = [0];
    inflow.forEach((x, h) => { v += x - outflow[h]; raw.push(v); });
    const low = Math.min(...raw), high = Math.max(...raw);
    return { volume: high - low, surplus: high, deficit: -low, raw, level: raw.map((x) => x - low), closed: Math.abs(v) < 1e-6 };
  }
  const inHours = (h, from, to) => from === to ? true : from < to ? h >= from && h < to : h >= from || h < to;
  const DAY = [...Array(24).keys()];

  /* ---------- Подача насосів ----------
     Ступінь = проміжок із постійною подачею. steps: [{from: година, share: % доби за годину}], діє до початку наступного, доба замкнена. */
  function plan(steps) { const a = [...steps].sort((x, y) => x.from - y.from); return a.map((x, i) => ({ from: x.from, share: x.share, len: H(a[(i + 1) % a.length].from - x.from) || 24 })); }
  const planHours = (list, total) => { const out = zeros(); list.forEach((x) => { for (let i = 0; i < x.len; i++) out[H(x.from + i)] = total * x.share / 100; }); return out; };
  const planSum = (list) => sum(list.map((x) => x.share * x.len));
  // Сусідні однакові години → проміжки. Для показу будь-якого режиму таблицею ступенів.
  function pieces(hours) {
    const starts = DAY.filter((h) => Math.abs(hours[h] - hours[H(h - 1)]) > 1e-6); if (!starts.length) return [{ from: 0, len: 24, q: hours[0] }];
    return starts.map((h, i) => ({ from: h, len: H(starts[(i + 1) % starts.length] - h) || 24, q: hours[h] }));
  }
  const cumulative = (use) => { const U = [0]; for (let i = 0; i < 48; i++) U.push(U.at(-1) + use[i % 24]); return U; };

  // Згладжений графік, критерій «найближче до споживання»: n проміжків, рівень кожного дорівнює середньому споживанню в ньому,
  // сума квадратів погодинних різниць найменша. Перебір точний (динамічне програмування). Добовий обсяг зберігається сам собою.
  function fitClose(use, n, min, cap, floor = 0) {
    const U = cumulative(use), P = cumulative(use.map((q) => q * q)), cost = (a, b) => { const q = U[b] - U[a], l = b - a; return q / l > cap + 1e-9 || q / l < floor - 1e-9 ? Infinity : P[b] - P[a] - q * q / l; };
    let best = null;
    for (let s = 0; s < 24; s++) {
      let row = Array(25).fill(Infinity); row[0] = 0; const back = [];
      for (let k = 1; k <= n; k++) { const next = Array(25).fill(Infinity), from = []; for (let b = k * min; b <= 24 - (n - k) * min; b++) for (let a = (k - 1) * min; a <= b - min; a++) { const c = row[a] + cost(s + a, s + b); if (c < next[b] - 1e-9) { next[b] = c; from[b] = a; } } back.push(from); row = next; }
      if (row[24] < Infinity && (!best || row[24] < best.c - 1e-9)) { const cuts = []; let b = 24; for (let k = n - 1; k >= 0; k--) { b = back[k][b]; cuts.unshift(s + b); } best = { c: row[24], cuts }; }
    }
    return best && toSteps(best.cuts, best.cuts.map((a, i) => { const b = best.cuts[i + 1] ?? best.cuts[0] + 24; return (U[b] - U[a]) / (b - a); }), sum(use));
  }
  const toSteps = (cuts, q, total) => cuts.map((a, i) => ({ from: H(a), share: total ? q[i] / total * 100 : 0 })).sort((x, y) => x.from - y.from);

  // Критерій «найменша башта»: для заданих меж рівні шукаються так, щоб розмах накопиченої різниці був найменший
  // (рівномірне наближення, алгоритм Лоусона), межі поліпшуються зсувом на годину й поділом довшого проміжку.
  function levelsFor(cuts, U, total) {
    const n = cuts.length, rows = [];
    cuts.forEach((a, i) => { const b = cuts[i + 1] ?? cuts[0] + 24, j = (i + 1) % n; for (let t = a; t < b; t++) { const l = (t - a) / (b - a); rows.push({ i, j, l, z: U[t] - (1 - l) * U[a] - l * U[b] }); } });
    let w = rows.map(() => 1 / rows.length), best = null;
    for (let it = 0; it < 80; it++) {
      const A = Array.from({ length: n }, () => Array(n + 1).fill(0));
      rows.forEach((r, k) => { for (const [x, c] of [[r.i, 1 - r.l], [r.j, r.l]]) { A[x][r.i] += w[k] * c * (1 - r.l); A[x][r.j] += w[k] * c * r.l; A[x][n] += w[k] * c * r.z; } });
      for (let p = 0; p < n; p++) A[p][p] += 1e-12;
      for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) { const f = A[q][p] / A[p][p]; if (f) for (let c = p; c <= n; c++) A[q][c] -= f * A[p][c]; }
      const d = Array(n).fill(0); for (let p = n - 1; p >= 0; p--) { let x = A[p][n]; for (let c = p + 1; c < n; c++) x -= A[p][c] * d[c]; d[p] = x / A[p][p]; }
      const e = rows.map((r) => (1 - r.l) * d[r.i] + r.l * d[r.j] - r.z), range = Math.max(...e) - Math.min(...e);
      if (!best || range < best.range) best = { range, d };
      const m = Math.max(...e.map(Math.abs)); if (m < 1e-9) break;
      w = w.map((x, k) => x * Math.abs(e[k])); const s = sum(w); if (!(s > 0)) break; w = w.map((x) => x / s);
    }
    return { range: best.range, q: cuts.map((a, i) => { const b = cuts[i + 1] ?? cuts[0] + 24; return (U[b] + best.d[(i + 1) % n] - U[a] - best.d[i]) / (b - a); }) };
  }
  function fitTower(use, n, min, cap, floor, keep) {
    const U = cumulative(use), total = sum(use), seen = new Map(); let best = null;
    const norm = (c) => { const a = c.map(H).sort((x, y) => x - y); return a; }, okay = (a) => new Set(a).size === a.length && a.every((x, i) => (a[i + 1] ?? a[0] + 24) - x >= min);
    const score = (c) => { const a = norm(c), key = a.join(); if (!seen.has(key)) { let v = null; if (okay(a)) { const x = levelsFor(a, U, total); if (x.q.every((q) => q >= floor - 1e-9 && q <= cap + 1e-9)) v = { ...x, cuts: a }; } seen.set(key, v); } return seen.get(key); };
    const climb = (c) => { let cur = score(c); if (!cur) return null; for (let go = true; go;) { go = false; let top = cur; cur.cuts.forEach((x, i) => { for (const s of [-1, 1, -2, 2]) { const y = score(cur.cuts.map((z, k) => k === i ? z + s : z)); if (y && y.range < top.range - 1e-6) top = y; } }); if (top !== cur) { cur = top; go = true; } } return cur; };
    for (let k = 2; k <= n; k++) {
      let top = null; const take = (c) => { const x = c && climb(c); if (x && (!top || x.range < top.range - 1e-9)) top = x; };
      if (k === 2) { for (let a = 0; a < 24; a += 2) for (let l = 4; l <= 12; l += 4) take([a, a + l]); }
      else { const close = fitClose(use, k, min, cap, floor); if (close) take(close.map((x) => x.from)); if (best) best.cuts.forEach((a, i) => { const b = best.cuts[i + 1] ?? best.cuts[0] + 24; for (let c = a + min; c <= b - min; c += 2) take([...best.cuts, c]); }); }
      if (top) best = top;
      if (best) keep(k, toSteps(best.cuts, best.q.map((q) => Math.max(0, q)), total), seen.size);
    }
    return best && toSteps(best.cuts, best.q.map((q) => Math.max(0, q)), total);
  }
  // Критерій «найменше максимальне недопостачання» D: подача ступеня не нижча за (найбільше споживання в ньому − D).
  // Для заданого D найменший добовий обсяг знаходить динамічне програмування, D зменшується діленням навпіл, доки обсяг не перевищує доби.
  function fitLack(use, n, min, cap, floor = 0) {
    const total = sum(use), top = cumTop(use), need = (a, b, D) => { const q = Math.max(floor, top[a % 24][b - a] - D); return q > cap + 1e-9 ? Infinity : q; };
    const run = (D) => {
      let best = null;
      for (let s = 0; s < 24; s++) {
        let row = Array(25).fill(Infinity); row[0] = 0; const back = [];
        for (let k = 1; k <= n; k++) { const next = Array(25).fill(Infinity), from = []; for (let b = k * min; b <= 24 - (n - k) * min; b++) for (let a = (k - 1) * min; a <= b - min; a++) { const c = row[a] + need(s + a, s + b, D) * (b - a); if (c < next[b] - 1e-9) { next[b] = c; from[b] = a; } } back.push(from); row = next; }
        if (row[24] < Infinity && (!best || row[24] < best.c - 1e-9)) { const cuts = []; let b = 24; for (let k = n - 1; k >= 0; k--) { b = back[k][b]; cuts.unshift(s + b); } best = { c: row[24], cuts }; }
      }
      return best;
    };
    let lo = 0, hi = Math.max(...use), good = run(hi); if (!good || good.c > total + 1e-9) return null;
    for (let i = 0; i < 34; i++) { const D = (lo + hi) / 2, x = run(D); if (x && x.c <= total) { hi = D; good = x; } else lo = D; }
    const len = good.cuts.map((a, i) => (good.cuts[i + 1] ?? good.cuts[0] + 24) - a), q = good.cuts.map((a, i) => need(a, a + len[i], hi)); let rest = total - q.reduce((s, x, i) => s + x * len[i], 0);
    for (let k = 0; k < 8 && rest > 1e-9; k++) { const open = q.map((x) => x < cap - 1e-9), L = sum(len.filter((_, i) => open[i])); if (!L) break; const d = rest / L; q.forEach((x, i) => { if (open[i]) { const y = Math.min(cap, x + d); rest -= (y - x) * len[i]; q[i] = y; } }); }
    return toSteps(good.cuts, q, total);
  }
  const cumTop = (use) => use.map((_, s) => { const o = [0]; for (let l = 1; l <= 24; l++) o.push(Math.max(o.at(-1), use[H(s + l - 1)])); return o; });
  // Скільки всього є наборів цілих годин перемикання для n ступенів не коротших за min.
  const choose = (a, b) => { let x = 1; for (let i = 1; i <= b; i++) x = x * (a - b + i) / i; return Math.round(x); };
  const allPlans = (n, min) => n * min > 24 ? 0 : Math.round(24 / n * choose(24 - n * (min - 1) - 1, n - 1));
  const memo = new Map(), tried = new Map();
  function smooth(use, n, min = 2, cap = null, goal = "tower", low = null) {
    const name = (k) => JSON.stringify([use, k, min, cap, goal, low]), key = name(n); if (memo.has(key)) return memo.get(key);
    if (memo.size > 90) { memo.clear(); tried.clear(); }
    const limit = cap ?? Infinity, floor = low ?? 0, mean = sum(use) / 24, ok = n * min <= 24 && mean > 0 && limit >= mean - 1e-9 && floor <= mean + 1e-9;
    const x = !ok ? null : goal === "tower" ? fitTower(use, n, min, limit, floor, (k, y, count) => { memo.set(name(k), y); tried.set(name(k), count); }) : (goal === "lack" ? fitLack : fitClose)(use, n, min, limit, floor);
    memo.set(key, x); return x;
  }
  // Межі пошуку для звіту. full: переглянуто всі набори цілих годин; для «найменшої башти» пошук частковий.
  const search = (use, m, goal) => { const all = allPlans(m.n, m.min), part = tried.get(JSON.stringify([use, m.n, m.min, m.cap, goal, m.low ?? null])); return goal === "tower" ? { all, checked: part ?? 0, full: false } : { all, checked: all, full: true }; };

  // Конфігурація споруд і режими насосів незалежні. system: both РЧВ і башта, tank РЧВ без башти, tower башта без РЧВ, none без обох.
  const hasTankIn = (s) => s === "both" || s === "tank", hasTowerIn = (s) => s === "both" || s === "tower";
  // «Найменша башта» має зміст лише з баштою, «найменше недопостачання» лише без неї.
  const goalFor = (g, tower) => tower ? (g === "lack" ? "tower" : g) : (g === "tower" ? "close" : g);
  // Qmin у м³/год. lowBy: "pct" — частка середньогодинної подачі. null — не задано, тоді нуль лише математична межа пошуку.
  const floorOf = (m, total) => m.low == null ? null : m.lowBy === "pct" ? total / 24 * m.low / 100 : m.low;
  function mode(use, m, tower) {
    const total = sum(use), within = () => { const on = DAY.map((h) => inHours(h, m.on, m.off)), n = on.filter(Boolean).length; return on.map((x) => x ? total / n : 0); };
    if (m.mode === "hours") return { hours: within() };
    if (m.mode === "two") { const len = H(m.to - m.from) || 24, big = len === 24 ? 0 : (100 - m.share * len) / (24 - len), list = plan([{ from: m.from, share: m.share }, { from: m.to, share: big }]); return { hours: planHours(list, total), list }; }
    if (m.mode === "multi") { const list = plan(m.steps), s = planSum(list); const open = Math.abs(s - 100) > 0.05; return { hours: planHours(list, open ? total : total * 100 / s), list, sum: s, open }; }
    if (m.mode === "own") return { hours: scaled(fromPeriods(m.periods), total) };
    if (m.mode === "follow") return { hours: [...use] };
    if (m.mode === "smooth") { const goal = goalFor(m.goal, tower), low = floorOf(m, total), x = smooth(use, m.n, m.min, m.cap, goal, low); return x ? { hours: planHours(plan(x), total), list: plan(x), goal, low, search: search(use, { ...m, low }, goal) } : { hours: DAY.map(() => total / 24), failed: true }; }
    return { hours: DAY.map(() => total / 24) };
  }
  function supply(use, p) {
    const hasTank = hasTankIn(p.system), hasTower = hasTowerIn(p.system), direct = !hasTank, first = mode(use, p.first, hasTower), second = direct ? first : mode(use, p.second, hasTower);
    const pump1 = first.hours, pump2 = second.hours, gap = pump2.map((q, h) => q - use[h]), net = storage(pump2, use), lack = gap.map((q) => Math.max(0, -q)), spare = gap.map((q) => Math.max(0, q));
    return { system: p.system, hasTank, hasTower, direct, first, second, pump1, pump2, hours1: pump1.filter((q) => q > 1e-9).length, gap, net, lack: { sum: sum(lack), max: Math.max(...lack), hour: lack.indexOf(Math.max(...lack)) }, spare: { sum: sum(spare), max: Math.max(...spare), hour: spare.indexOf(Math.max(...spare)) }, matched: gap.every((q) => Math.abs(q) < 1e-6), tower: net, tank: storage(pump1, pump2) };
  }

  /* ---------- Пікова перевірка, ДБН-74, п. 13.1.2 ----------
     Для споживачів без власних регулювальних ємностей. Ті, хто має свою ємність, перевіряються окремо. */
  function peakCheck(items, use, sup) {
    const own = zeros(), marked = items.filter((x) => x.c.ownTank).map((x) => { const t = x.c.ownInfo ?? {}, need = storage(zeros().map(() => x.max.value / 24), x.hours).volume; return { x, name: x.c.name, need, volume: t.volume ?? null, ok: t.role === "reg" && t.volume != null && t.volume >= need - 1e-9 }; }), kept = marked.filter((m) => m.ok).map((m) => m.x); kept.forEach((x) => add(own, x.hours));
    const mine = use.map((q, h) => q - own[h]), need = Math.max(...mine), hour = mine.indexOf(need), give = sup.pump2[hour] - own[hour], diff = give - need, tol = Math.max(need * 0.005, 1e-6);
    return { need, hour, give, top: Math.max(...sup.pump2), diff, own: kept.map((x) => x.c.name), marked: marked.map(({ x, ...m }) => m), status: sup.hasTower ? "tower" : sup.second.open ? "open" : need < 1e-9 ? "none" : Math.abs(diff) <= tol ? "ok" : diff < 0 ? "less" : "more" };
  }

  /* ---------- Пожежа ----------
     Кількість пожеж і витрата: табл. 3, примітка 5, пп. 6.2.11, 6.2.12. Повертає правило словами, щоб його було видно у звіті. */
  function fireDemand(f, people, high, plants) {
    const need = [], parts = [], row = people ? FIRE.find(([n]) => people / 1000 <= n) ?? null : null, name = (p) => `«${p.name}»`;
    if (people && !row) need.push("витрата за технічними умовами: понад 1 млн жителів"); if (people && high === null) need.push("поверховість забудови");
    if (f.inner === null && people) need.push("витрата на внутрішнє гасіння в забудові"); if (f.time === null) need.push("тривалість гасіння, 2 або 3 год");
    const town = people && row && high !== null && f.inner !== null ? (high ? row[3] : row[2] ?? row[3]) + f.inner : null, outerT = town === null ? null : town - f.inner;
    for (const p of plants) { const w = p.fire ?? {}; if (people && !w.place) need.push(`${name(p)}: у межах пункту чи поза ними`); if (w.outer == null) need.push(`${name(p)}: зовнішнє гасіння, табл. 5 або 6`); if (w.inner == null) need.push(`${name(p)}: внутрішнє гасіння`); if (w.area == null && (!people || w.place === "out")) need.push(`${name(p)}: площа, га`); }
    if (!people && !plants.length) need.push("забудова або підприємство з витратою на гасіння");
    const bad = () => ({ ok: false, need, rule: "", count: null, q: null, q1: null, parts }); if (need.length) return bad();
    const inside = people ? plants.filter((p) => p.fire.place === "in") : [], outside = people ? plants.filter((p) => p.fire.place === "out") : plants;
    // Підприємство в межах пункту: не менше за табл. 3 (примітка 5).
    const fires = (p, k, least = 0) => { const a = Math.max(p.fire.outer, least) + p.fire.inner; return k === 1 ? [a] : [a, p.fire.twin ?? a]; };
    const town1 = (k) => [...Array(k).fill(["у населеному пункті", town]), ...inside.map((p) => [`на підприємстві ${name(p)}`, fires(p, 1, outerT)[0]])].sort((a, b) => b[1] - a[1]).slice(0, k), total = (l) => sum(l.map((x) => x[1]));
    let list = [], q = 0, rule = "";
    if (outside.length > 1) { if (f.custom == null) { need.push("кілька підприємств: витрата на всі пожежі за технічними умовами (п. 6.2.12)"); return bad(); } list = [["за технічними умовами", f.custom]]; q = f.custom; rule = "Кілька підприємств: кількість пожеж за технічними або містобудівними умовами, п. 6.2.12."; }
    else if (!outside.length) { list = town1(row[1]); q = total(list); rule = `Населений пункт: ${row[1]} ${row[1] === 1 ? "пожежа" : "пожежі"}, табл. 3${inside.length ? " з приміткою 5" : ""}.`; }
    else {
      const p = outside[0], big = p.fire.area > 150, site = fires(p, big ? 2 : 1).map((x) => [`на підприємстві ${name(p)}`, x]);
      if (!people) { list = site; q = total(list); rule = `Підприємство ${big ? "понад 150 га: дві пожежі" : "до 150 га: одна пожежа"}, п. 6.2.11.`; }
      else if (people <= 25000 && big) { const a = town1(2); list = total(site) >= total(a) ? site : a; q = total(list); rule = "П. 6.2.12: підприємство понад 150 га, до 25 тис. жителів. Дві пожежі, обидві там, де витрата більша."; }
      else if (people <= 10000) { const a = town1(1); list = site[0][1] >= a[0][1] ? site : a; q = total(list); rule = "П. 6.2.12: до 150 га, до 10 тис. жителів. Одна пожежа там, де витрата більша."; }
      else if (people <= 25000) { list = [site[0], town1(1)[0]]; q = total(list); rule = "П. 6.2.12: до 150 га, від 10 до 25 тис. жителів. Дві пожежі: одна на підприємстві й одна в населеному пункті."; }
      else { const a = town1(row[1]), A = total(a), B = total(site); list = A >= B ? [...a, ...site.map(([t, x]) => [`${t}, 50 %`, x / 2])] : [...site, ...a.map(([t, x]) => [`${t}, 50 %`, x / 2])]; q = Math.max(A, B) + Math.min(A, B) / 2; rule = "П. 6.2.12: понад 25 тис. жителів. Більша витрата повністю й 50 % меншої."; }
    }
    const single = [...(town === null ? [] : [town]), ...plants.map((p) => fires(p, 1, p.fire.place === "in" ? outerT : 0)[0])];
    return { ok: true, need, rule, parts: list, count: list.length, q, q1: Math.max(...single) };
  }
  // Категорія за населенням, п. 8.4. Для підприємства без населеного пункту автоматично не визначається.
  const categoryOf = (people) => people ? people > 50000 ? 1 : people >= 5000 ? 2 : 3 : null;
  // Елементи тракту, що поповнює РЧВ. Категорію визначають для кожного окремо: п. 8.4, табл. 9, примітка 4.
  const PATH = { source: "Джерело й водозабір", treat: "Водопідготовка", pump: "НС I", pipe: "Водовід до РЧВ", tank: "РЧВ" };
  // Де елемент: in — споруда в самому населеному пункті (прим. 4), out — поза ним (табл. 9 за населенням системи), line — одна нитка групового водоводу (прим. 4), none — у схемі немає, 1–3 — вручну з підставою.
  function elementOf(where, people, basis) {
    if (where === "none") return { skip: true, category: null, by: "немає в схемі" };
    if ([1, 2, 3].includes(where)) return basis ? { category: where, by: `вручну: ${basis}` } : { category: null, by: "вручну, підстави немає", lack: "підстава для категорії, введеної вручну" };
    if (!people) return { category: null, by: "для підприємства за галузевими нормами, прим. 2", lack: "категорія за галузевими нормами (вручну з підставою)" };
    if (where === "in") return { category: people > 50000 ? 1 : 2, by: `споруда в населеному пункті, прим. 4` };
    if (where === "out") return { category: categoryOf(people), by: "поза пунктом, табл. 9 за населенням" };
    if (where === "line") return { category: 3, by: "груповий водовід в одну нитку, прим. 4" };
    return { category: null, by: "не вказано, де елемент", lack: "розташування елемента" };
  }
  function refillOf(f, people) {
    const basis = String(f.source ?? "").trim(), auto = categoryOf(people), why = [];
    const parts = Object.entries(PATH).map(([key, name]) => ({ key, name, where: f.path?.[key] ?? "", ...elementOf(f.path?.[key] ?? "", people, basis) })), live = parts.filter((x) => !x.skip), known = live.length > 0 && live.every((x) => x.category);
    const category = known ? Math.max(...live.map((x) => x.category)) : null, low = live.filter((x) => x.category === 3).map((x) => x.name);
    for (const x of new Set(live.filter((x) => x.lack).map((x) => x.lack))) why.push(`${x}: ${live.filter((y) => y.lack === x).map((y) => y.name).join(", ")}`);
    if (low.length) why.push(`I або II категорія, тут III: ${low.join(", ")}`);
    // П. 13.1.4 говорить про СИСТЕМИ I та II категорій. Для малого пункту табл. 9 дає системі III, хоч споруди за прим. 4 мають II.
    const doubt = known && category < 3 && auto === 3 && !basis; if (doubt) why.push("підстава вважати всю систему II категорією: за табл. 9 вона III, а п. 13.1.4 говорить про системи");
    const allowed = known && category < 3 && !doubt;
    if (!(f.supply > 0)) why.push("гарантована подача в РЧВ під час пожежі");
    if (!f.okSource) why.push("підтвердження джерела, водопідготовки й насосів"); if (!f.okPipes) why.push("підтвердження водоводів і арматури до РЧВ"); if (!f.okTime) why.push("підтвердження подачі на весь час пожежі");
    return { auto, category, parts, doubt, allowed, why, possible: !why.length, used: Boolean(f.refill) && !why.length };
  }
  const window3 = (use, ex, hoursLong) => { let from = 0, best = -1; for (let h = 0; h < 24; h++) { let v = 0; for (let i = 0; i < hoursLong; i++) v += use[H(h + i)] - ex[H(h + i)]; if (v > best + 1e-9) { best = v; from = h; } } return { from, best }; };

  /* ---------- Один водовід, п. 13.1.6 ----------
     Три окремі величини: питний аварійний об'єм, виробничий за аварійним графіком, додатковий пожежний. null — даних немає. */
  const windowMax = (hours, T) => { const full = Math.floor(T / 24), rest = T - full * 24; let best = 0; for (let h = 0; h < 24; h++) { let v = 0; for (let i = 0; i < Math.ceil(rest); i++) v += hours[H(h + i)] * Math.min(1, rest - i); best = Math.max(best, v); } return full * sum(hours) + best; };
  // Примітка 2: до 500 м і до 5 тис. жителів, а для підприємства зовнішня витрата до 40 л/с. У змішаній системі мають виконуватися обидві умови.
  function shortLine(length, people, plants) {
    if (length == null) return { exempt: null, why: "не введено довжину лінії водоводу" };
    if (length > 500) return { exempt: false, why: "лінія довша за 500 м" };
    if (people > 5000) return { exempt: false, why: "жителів понад 5 тис." };
    if (plants.some((p) => p.fire?.outer == null)) return { exempt: null, why: "не введено зовнішню витрату підприємства" };
    if (plants.some((p) => p.fire.outer > 40)) return { exempt: false, why: "зовнішня витрата підприємства понад 40 л/с" };
    return people || plants.length ? { exempt: true, why: [`лінія ${length} м`, people ? `${people} жителів` : "", plants.length ? "зовнішня витрата до 40 л/с" : ""].filter(Boolean).join(", ") } : { exempt: null, why: "немає споживачів" };
  }
  function oneLine(s, items, total, people, whole) {
    const t = s.tank, plants = items.filter((x) => x.c.type === "plant"); if (t.single === null) return { lineBreak: null, addFire: 0, drink: null, work: null }; if (!t.single) return { lineBreak: 0, addFire: 0, drink: 0, work: 0 };
    // Технологія підприємств іде за аварійним графіком, решта водоспоживання належить до питних потреб (припущення).
    const tech = sum(plants.map((x) => sum(x.lines.filter((l) => !l.sep && l.name.startsWith("Технологія")).map((l) => l.max)))), base = (total - tech) / 24, T = t.repair, drink = T ? 0.7 * base * T : null;
    const users = plants.filter((x) => x.lines.some((l) => !l.sep && l.name.startsWith("Технологія"))), missing = users.filter((x) => !["zero", "own"].includes(x.c.crash?.mode)).map((x) => x.c.name), hours = zeros();
    users.forEach((x) => { if (x.c.crash?.mode === "own") add(hours, fromPeriods(x.c.crash.periods)); });
    const work = T && !missing.length ? windowMax(hours, T) : null, rule = shortLine(t.length, people, plants.map((x) => x.c));
    return { base, tech, drink, work, hours, missing, users: users.length, lineBreak: drink === null || work === null ? null : drink + work, rule, addFire: rule.exempt ? 0 : whole, back: drink === null || work === null ? null : [(drink + work) / 48, (drink + work) / 36] };
  }
  /* ---------- Контакт, водообмін, сейсмічність: окремі позиції, до суми не входять ---------- */
  function special(s, x) {
    const t = s.tank, top = Math.max(...x.pump2), contact = t.contact == null ? null : top * t.contact / 60, stock = x.whole === null || x.line.lineBreak === null ? null : x.whole + x.line.lineBreak;
    // П. 13.1.8: контактний об'єм можна зменшити на пожежний та аварійний.
    const rest = contact === null || stock === null ? null : Math.max(0, contact - stock), low = x.day.min.full ? x.day.min.value : null, day = low ?? x.day.max.value, turn = stock === null || !day ? null : (stock + x.tank.volume) / day * 24;
    // П. 18.1.1.3: 8 і 9 балів, одне джерело: пожежний об'єм удвічі більший, аварійний питний не менше ніж на 8 або 12 год.
    const q = t.quake ?? null, strict = q >= 8 && t.oneSource === true, T = Math.max(t.single ? t.repair ?? 0 : 0, q === 9 ? 12 : 8), plants = x.line.base ?? null;
    return { top, contact, stock, rest, turn, turnBy: low === null ? "max" : "min", quake: q, strict, unknown: q >= 8 && t.oneSource == null, double: strict && x.whole !== null ? 2 * x.whole : null, hours: T, drink: strict ? 0.7 * (plants ?? x.day.max.value / 24) * T : null };
  }

  /* ---------- Уся система. scope: null — разом, число — одна зона водопостачання ----------
     Зони мають спільні НС I і РЧВ, але кожна свою НС II і свою башту. β береться за населенням своєї зони. */
  function calculate(s, scope = null) {
    const on = s.consumers.filter((c) => c.on !== false), zoneOf = (c) => s.zones[c.zone] ? c.zone : 0, live = (c) => c.type === "homes" ? c.people : c.type === "building" ? sum(c.parts.map((p) => p.on ? p.residents : 0)) : 0;
    const count = s.zones.map((_, z) => sum(on.filter((c) => zoneOf(c) === z).map(live))), people = sum(count), f = s.fire;
    const items = on.map((c) => consumer(c, count[zoneOf(c)], s.extra.base === "zones", s.beta)), direct = !s.reservoir;
    const build = (list, folk) => {
      const use = zeros(), ex = zeros(), all = (k) => ({ value: sum(list.map((x) => x[k].value)), full: list.every((x) => x[k].full) });
      // П. 6.2.10: господарсько-побутові потреби, душі й полив не враховують лише в системах самих підприємств.
      list.forEach((x) => { add(use, x.hours); if (!people) { add(ex, x.excluded); add(ex, x.household); } });
      const day = { avg: all("avg"), max: all("max"), min: all("min") }; let extra = null;
      // Примітка 3 до табл. 1 ДБН-74: відсоток від загального водоспоживання, один рядок.
      if (s.extra.base === "all") { const p = s.extra.pct / 100; extra = { base: day.max.value, hours: use.map((q) => q * p), avg: day.avg.value * p, max: day.max.value * p, min: day.min.value * p }; add(use, extra.hours); for (const k in day) day[k].value += extra[k]; }
      const total = sum(use), max = Math.max(...use), min = Math.min(...use);
      const homes = list.filter((x) => x.c.type === "homes"), least = homes.length ? sum(homes.map((x) => x.min.value / 24 * x.c.amin * beta(x.c.betaBy === "own" ? x.c.people : folk, BETA_MIN, s.beta))) : null;
      return { items: list, use, ex, total, day, extra, max, min, maxHour: use.indexOf(max), minHour: use.indexOf(min), avg: total / 24, k: total ? max / (total / 24) : 0, people: folk, least };
    };
    const zones = s.zones.map((z, i) => {
      const b = build(items.filter((x) => zoneOf(x.c) === i), count[i]), sup = supply(b.use, { system: s.reservoir ? z.tower ? "both" : "tank" : z.tower ? "tower" : "none", first: s.first, second: z.second });
      const plants = b.items.filter((x) => x.c.type === "plant").map((x) => x.c), d = fireDemand(f, count[i], z.high, plants), t = window3(b.use, b.ex, f.time ?? 3), water = d.ok ? 3.6 * d.q * f.time : null, whole = d.ok ? water + t.best : null;
      // Повний об'єм у башті лише за технічними умовами (п. 13.1.5). Він замінює 10-хвилинний, а не додається до нього.
      const full = Boolean(z.full && String(z.why ?? "").trim()), short = d.ok ? 0.6 * (b.max / 3.6 + d.q1) : null;
      return { ...b, ...sup, name: z.name, index: i, plants: plants.length, peak: peakCheck(b.items, b.use, sup), fire: { ...d, ...t, water, whole, short, full, tower: !sup.hasTower || !d.ok ? null : full ? whole : short } };
    });
    const many = zones.length > 1, W = many ? build(items, people) : zones[0], first = mode(W.use, s.first, false), pump1 = direct ? zones.reduce((a, z) => { add(a, z.pump1); return a; }, zeros()) : first.hours, pump2 = zones.reduce((a, z) => { add(a, z.pump2); return a; }, zeros());
    // Пожежний запас РЧВ: для зон, де його не тримає башта. Кількість пожеж за населенням усіх цих зон разом.
    const plantsIn = (list) => list.filter((x) => x.c.type === "plant").map((x) => x.c), highOf = (list) => { const h = list.filter((z) => z.people).map((z) => s.zones[z.index].high); return !h.length || h.includes(null) ? null : h.includes(true); };
    const kept = zones.filter((z) => !(z.fire.full && z.hasTower)), left = kept.length ? kept : zones, rest = build(left.flatMap((z) => z.items), sum(left.map((z) => z.people)));
    const d = fireDemand(f, rest.people, highOf(left), plantsIn(rest.items)), net = many && left.length < zones.length ? fireDemand(f, people, highOf(zones), plantsIn(items)) : d;
    const t = window3(rest.use, rest.ex, f.time ?? 3), back = refillOf(f, people), split = left.filter((z) => z.people || z.plants), each = split.every((z) => z.fire.ok), qEach = each ? sum(split.map((z) => z.fire.q)) : null;
    // Прим. 2 до табл. 3 говорить про кожну зону, а не про спільний резервуар. Тому два сценарії, жоден не є підтвердженим за нормою.
    const shared = many && s.reservoir && d.ok && each ? { all: { q: d.q, count: d.count, rule: d.rule, people: rest.people }, zones: { q: qEach, count: sum(split.map((z) => z.fire.count)), list: split.map((z) => ({ name: z.name, people: z.people, q: z.fire.q, count: z.fire.count, rule: z.fire.rule })) } } : null;
    if (shared) for (const k of ["all", "zones"]) shared[k].whole = 3.6 * shared[k].q * f.time + t.best;
    const taken = !shared ? "all" : f.share === "all" || f.share === "zones" ? f.share : shared.zones.q > shared.all.q + 1e-9 ? "zones" : "all", qTank = shared ? shared[taken].q : d.q;
    const water = d.ok && f.time ? 3.6 * qTank * f.time : null, whole = d.ok ? water + t.best : null, amount = back.possible ? f.supply * f.time : null;
    const used = s.reservoir && back.used ? Math.min(amount, whole ?? 0) : 0, volume = whole === null ? null : kept.length ? whole - used : 0;
    const fire = { ...d, ...t, q: qTank, shared, taken, water, whole, amount, back, used, volume, withRefill: amount !== null && whole !== null ? Math.max(0, whole - amount) : null, qNet: net.ok ? net.q : null, inTower: !kept.length, partly: kept.length > 0 && kept.length < zones.length };
    const line = oneLine(s, items, W.total, people, whole), { lineBreak, addFire } = line;
    const common = { zones, all: items, everyone: people, many, system: s.reservoir ? "both" : "tower", hasTank: s.reservoir, direct, first, tank: storage(pump1, pump2), lineBreak, addFire, line, special: special(s, { whole, water, line, tank: storage(pump1, pump2), pump2, day: W.day }), fire, hours1: pump1.filter((q) => q > 1e-9).length };
    if (scope !== null && many) { const z = zones[scope]; return { ...common, ...z, zones, all: items, part: true, whole: false, zone: scope, tank: common.tank, first, fire: z.fire, hasTank: s.reservoir }; }
    if (!many) return { ...zones[0], ...common, system: zones[0].system, first: direct ? zones[0].first : first, pump1, part: false, whole: false, zone: 0, fire: { ...fire, tower: zones[0].fire.tower, full: zones[0].fire.full, short: zones[0].fire.short, zone: zones[0].fire } };
    return { ...common, ...W, pump1, pump2, second: { hours: pump2, open: zones.some((z) => z.second.open) }, hasTower: false, gap: pump2.map((q, h) => q - W.use[h]), net: storage(pump2, W.use), lack: { max: 0, hour: 0, sum: 0 }, spare: { max: 0, hour: 0, sum: 0 }, matched: true, whole: true, part: false, zone: null, fire: { ...fire, tower: null } };
  }

  /* ---------- Рік за календарем ----------
     Перебираються всі дні вибраного року (365 або 366). cal: місяці роботи (from–to, можна через новий рік), week — скільки днів тижня від понеділка, stops — свята й зупинки «01.01; 10.07–24.07». null — не визначено. */
  const inMonths = (m, a, b) => a <= b ? m >= a && m <= b : m >= a || m <= b, monthDays = (y) => [...Array(12).keys()].map((i) => new Date(Date.UTC(y, i + 1, 0)).getUTCDate());
  function readStops(text, y) {
    const len = monthDays(y), one = (t) => { const m = /^(\d{1,2})[.](\d{1,2})$/.exec(t.trim()); return m && +m[2] >= 1 && +m[2] <= 12 && +m[1] >= 1 && +m[1] <= (+m[2] === 2 ? 29 : len[+m[2] - 1]) ? +m[2] * 100 + +m[1] : null; }, list = [], bad = [];
    for (const t of String(text ?? "").split(/[;,]/).map((x) => x.trim()).filter(Boolean)) { const [a, b, c] = t.split(/[-–—]/), x = one(a), z = b === undefined ? x : one(b); if (x === null || z === null || c !== undefined) bad.push(t); else list.push([x, z]); }
    return { list, bad };
  }
  function workDays(cal, y) {
    const { list } = readStops(cal.stops, y), off = (d) => list.some(([a, b]) => a <= b ? d >= a && d <= b : d >= a || d <= b);
    return monthDays(y).map((len, i) => { let n = 0; if (inMonths(i + 1, cal.from, cal.to)) for (let d = 1; d <= len; d++) if ((new Date(Date.UTC(y, i, d)).getUTCDay() + 6) % 7 < cal.week && !off((i + 1) * 100 + d)) n++; return n; });
  }
  function year(s, items) {
    const Y = s.year.number ?? 2027, MONTH = monthDays(Y);
    const rows = items.map((x) => {
      const c = x.c, cal = c.cal ?? { from: 1, to: 12, week: 7 }, days = workDays(cal, Y), L = x.lines.filter((l) => !l.sep), sum2 = (k) => sum(L.map((l) => l[k] ?? 0));
      let months = null, why = "", how = "середня доба × дні роботи";
      if (c.type === "plant") {
        const tech = L.filter((l) => l.name.startsWith("Технологія")), rest = sum(L.filter((l) => !l.name.startsWith("Технологія")).map((l) => l.max));
        if (tech.length && !(c.kSum && c.kWin)) why = "немає Kліт і Kзим"; else { const base = sum(tech.map((l) => l.avg)); months = days.map((d, i) => d * (rest + base * (inMonths(i + 1, ...s.year.summer) ? c.kSum ?? 1 : inMonths(i + 1, ...s.year.winter) ? c.kWin ?? 1 : 1))); how = tech.length ? "технологія з K літнім і зимовим, люди й душі без них" : how; }
      } else if (c.type === "object") { if (c.avg == null) why = "немає середньої доби"; else months = days.map((d) => d * c.avg); }
      else if (c.type === "water") { if (c.local) return { c, sep: true, days: sum(days), months: days.map((d) => d * x.q), how: "окреме джерело, у суму не входить" }; months = days.map((d) => d * x.q); how = "полив за добу × дні поливу"; }
      else if (x.avg.full) months = days.map((d) => d * sum2("avg")); else why = "немає середньої доби";
      return { c, sep: false, days: sum(days), months, why, how };
    });
    const live = rows.filter((r) => !r.sep && r.months), add2 = s.extra.base === "all" ? s.extra.pct / 100 : 0, base = MONTH.map((_, i) => sum(live.map((r) => r.months[i]))), extra = base.map((q) => q * add2), months = base.map((q, i) => q + extra[i]);
    return { rows, extra, months, number: Y, length: sum(MONTH), missing: rows.filter((r) => !r.sep && !r.months).map((r) => [r.c.name, r.why]), total: sum(months), full: rows.every((r) => r.sep || r.months) };
  }
  return { PATH, planHours, year, workDays, readStops, shortLine, windowMax, floorOf, fireDemand, refillOf, categoryOf, peakCheck, bounds, allPlans, goalFor, GRAPH_K, GRAPHS, OBJECTS, SHIFT, readBuilding, suggest, hasTimes, fromPeriods, calculate, consumer, supply, smooth, plan, planSum, pieces, storage, nearest, profileK, beta, sum, clock, isNum };
})();
