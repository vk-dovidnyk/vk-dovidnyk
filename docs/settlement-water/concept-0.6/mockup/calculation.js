// Розрахунок концептуального макета за ТЗ 0.6. НЕ розрахункове ядро: методику ще не затверджено (розділ 14 ТЗ).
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

  function beta(people, table = BETA) {
    const n = people / 1000;
    if (n <= table[0][0]) return table[0][1];
    for (let i = 1; i < table.length; i++) if (n <= table[i][0]) { const [a, x] = table[i - 1], [b, y] = table[i]; return x + (y - x) * (n - a) / (b - a); }
    return 1;
  }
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
  function consumer(c, served, zones = true) {
    const hours = zeros(), excluded = zeros(), household = zeros(), lines = [], notes = [];
    const line = (name, avg, max, min, src, how, extra = {}) => lines.push({ name, avg, max, min, src, how, water: "питна", sep: false, ...extra });
    let info = {};
    if (c.type === "homes") {
      const base = c.people * c.norm / 1000, b = beta(c.betaBy === "own" ? c.people : served), k = c.amax * b;
      line("Населення", base, base * c.kmax, base * c.kmin, "dbn", `${c.people} · ${c.norm} / 1000, формули (1), (2)`);
      if (c.extra && zones) line("Невраховані витрати", base * c.extra / 100, base * c.kmax * c.extra / 100, base * c.kmin * c.extra / 100, "guess", `${c.extra} % від населення зони`, { key: "extra" });
      const auto = nearest(k), shares = c.graph === "own" ? c.own : GRAPHS[GRAPH_K.indexOf(c.graph === "auto" ? auto : c.graph)], max = sum(lines.map((l) => l.max));
      add(hours, scaled(shares, max));
      info = { beta: b, k, auto, real: profileK(shares), out: k > GRAPH_K.at(-1) * 1.0001, shareSum: sum(shares) };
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
      if (prof && hot > 0) notes.push(["book", "Для гарячих цехів ДБН-64 дає 6 год водорозбору, а профіль книги займає всю зміну. Це ще треба узгодити."]);
      if (!kS) notes.push(["miss", "Середню й найменшу добу технології не визначено: немає Kліт і Kзим."]);
      c.shifts.forEach((x, s) => {
        const start = t0 + s * L * 60, mine = zeros();
        if (!own) spread(hours, start, L * 60, ((c.techOwn ? 0 : x.tech) + x.pot) * (kS ?? 1));
        for (const [kind, liters] of [["cold", 25], ["hot", 45]]) { const q = x[kind] * liters / 1000; if (prof) prof[kind].forEach((p, i) => spread(mine, start + i * 60, 60, q * p / 100)); else spread(mine, start, L * 60, q); }
        add(hours, mine); add(household, mine);
        const w = zeros(); spread(w, start + L * 60, 60, x.nets * c.netNorm / 1000); add(hours, w); add(excluded, w);
      });
      info = { n, given, techShare };
    }
    if (c.type === "building") {
      const k = c.amax * beta(served || 1), all = sum(c.parts.map((p) => p.daily)), ratio = c.base === "Qmax" && c.peaks.Qmax ? c.peaks.Qmax / (c.peaks.QT || all) : 1;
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
  function fitClose(use, n, min, cap) {
    const U = cumulative(use), P = cumulative(use.map((q) => q * q)), cost = (a, b) => { const q = U[b] - U[a], l = b - a; return q / l > cap + 1e-9 ? Infinity : P[b] - P[a] - q * q / l; };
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
  function fitTower(use, n, min, cap, keep) {
    const U = cumulative(use), total = sum(use), seen = new Map(); let best = null;
    const norm = (c) => { const a = c.map(H).sort((x, y) => x - y); return a; }, okay = (a) => new Set(a).size === a.length && a.every((x, i) => (a[i + 1] ?? a[0] + 24) - x >= min);
    const score = (c) => { const a = norm(c), key = a.join(); if (!seen.has(key)) { let v = null; if (okay(a)) { const x = levelsFor(a, U, total); if (x.q.every((q) => q >= -1e-9 && q <= cap + 1e-9)) v = { ...x, cuts: a }; } seen.set(key, v); } return seen.get(key); };
    const climb = (c) => { let cur = score(c); if (!cur) return null; for (let go = true; go;) { go = false; let top = cur; cur.cuts.forEach((x, i) => { for (const s of [-1, 1, -2, 2]) { const y = score(cur.cuts.map((z, k) => k === i ? z + s : z)); if (y && y.range < top.range - 1e-6) top = y; } }); if (top !== cur) { cur = top; go = true; } } return cur; };
    for (let k = 2; k <= n; k++) {
      let top = null; const take = (c) => { const x = c && climb(c); if (x && (!top || x.range < top.range - 1e-9)) top = x; };
      if (k === 2) { for (let a = 0; a < 24; a += 2) for (let l = 4; l <= 12; l += 4) take([a, a + l]); }
      else { const close = fitClose(use, k, min, cap); if (close) take(close.map((x) => x.from)); if (best) best.cuts.forEach((a, i) => { const b = best.cuts[i + 1] ?? best.cuts[0] + 24; for (let c = a + min; c <= b - min; c += 2) take([...best.cuts, c]); }); }
      if (top) best = top;
      if (best) keep(k, toSteps(best.cuts, best.q.map((q) => Math.max(0, q)), total));
    }
    return best && toSteps(best.cuts, best.q.map((q) => Math.max(0, q)), total);
  }
  const memo = new Map();
  function smooth(use, n, min = 2, cap = null, goal = "tower") {
    const name = (k) => JSON.stringify([use, k, min, cap, goal]), key = name(n); if (memo.has(key)) return memo.get(key);
    if (memo.size > 60) memo.clear();
    const limit = cap ?? Infinity, ok = n * min <= 24 && sum(use) > 0 && limit >= sum(use) / 24 - 1e-9, x = ok ? (goal === "tower" ? fitTower : fitClose)(use, n, min, limit, (k, y) => memo.set(name(k), y)) : null;
    memo.set(key, x); return x;
  }

  // Конфігурація споруд і режими насосів незалежні. system: both РЧВ і башта, tank РЧВ без башти, tower башта без РЧВ, none без обох.
  const hasTankIn = (s) => s === "both" || s === "tank", hasTowerIn = (s) => s === "both" || s === "tower";
  function mode(use, m, tower) {
    const total = sum(use), within = () => { const on = DAY.map((h) => inHours(h, m.on, m.off)), n = on.filter(Boolean).length; return on.map((x) => x ? total / n : 0); };
    if (m.mode === "hours") return { hours: within() };
    if (m.mode === "two") { const len = H(m.to - m.from) || 24, big = len === 24 ? 0 : (100 - m.share * len) / (24 - len), list = plan([{ from: m.from, share: m.share }, { from: m.to, share: big }]); return { hours: planHours(list, total), list }; }
    if (m.mode === "multi") { const list = plan(m.steps), s = planSum(list); const open = Math.abs(s - 100) > 0.05; return { hours: planHours(list, open ? total : total * 100 / s), list, sum: s, open }; }
    if (m.mode === "own") return { hours: scaled(fromPeriods(m.periods), total) };
    if (m.mode === "follow") return { hours: [...use] };
    if (m.mode === "smooth") { const x = smooth(use, m.n, m.min, m.cap, tower ? m.goal : "close"); return x ? { hours: planHours(plan(x), total), list: plan(x) } : { hours: DAY.map(() => total / 24), failed: true }; }
    return { hours: DAY.map(() => total / 24) };
  }
  function supply(use, p) {
    const hasTank = hasTankIn(p.system), hasTower = hasTowerIn(p.system), direct = !hasTank, first = mode(use, p.first, hasTower), second = direct ? first : mode(use, p.second, hasTower);
    const pump1 = first.hours, pump2 = second.hours, gap = pump2.map((q, h) => q - use[h]), net = storage(pump2, use), lack = gap.map((q) => Math.max(0, -q)), spare = gap.map((q) => Math.max(0, q));
    return { system: p.system, hasTank, hasTower, direct, first, second, pump1, pump2, hours1: pump1.filter((q) => q > 1e-9).length, gap, net, lack: { sum: sum(lack), max: Math.max(...lack), hour: lack.indexOf(Math.max(...lack)) }, spare: { sum: sum(spare), max: Math.max(...spare), hour: spare.indexOf(Math.max(...spare)) }, matched: gap.every((q) => Math.abs(q) < 1e-6), tower: net, tank: storage(pump1, pump2) };
  }

  function calculate(s) {
    const on = s.consumers.filter((c) => c.on !== false), people = sum(on.map((c) => c.type === "homes" ? c.people : c.type === "building" ? sum(c.parts.map((p) => p.on ? p.residents : 0)) : 0));
    const items = on.map((c) => consumer(c, people, s.extra.base === "zones")), use = zeros(), ex = zeros(), all = (k) => ({ value: sum(items.map((x) => x[k].value)), full: items.every((x) => x[k].full) });
    items.forEach((x) => { add(use, x.hours); add(ex, x.excluded); if (!people) add(ex, x.household); });
    const day = { avg: all("avg"), max: all("max"), min: all("min") };
    // Примітка 3 до табл. 1 ДБН-74 читається і так: відсоток від загального водоспоживання. Тоді один рядок на всю систему.
    let extra = null;
    if (s.extra.base === "all") { const f = s.extra.pct / 100; extra = { base: day.max.value, hours: use.map((q) => q * f), avg: day.avg.value * f, max: day.max.value * f, min: day.min.value * f }; add(use, extra.hours); for (const k in day) day[k].value += extra[k]; }
    const total = sum(use), max = Math.max(...use), min = Math.min(...use), maxHour = use.indexOf(max), minHour = use.indexOf(min), sup = supply(use, s.pumps);
    const homes = items.filter((x) => x.c.type === "homes"), least = homes.length ? sum(homes.map((x) => x.min.value / 24 * x.c.amin * beta(x.c.betaBy === "own" ? x.c.people : people, BETA_MIN))) : null;
    // Пожежа й аварія: рахується лише тоді, коли введено все потрібне. Алгоритм попередній.
    const f = s.fire, need = [], plants = on.filter((c) => c.type === "plant");
    const line = people ? FIRE.find(([n]) => people / 1000 <= n) ?? null : null;
    if (people && f.high === null) need.push("поверховість забудови"); if (people && !line) need.push("витрата за технічними умовами: понад 1 млн жителів");
    if (!people && f.outer === null) need.push("витрата на зовнішнє гасіння за таблицею 5 або 6"); if (!people && f.area === null) need.push("площа підприємства, га");
    if (f.inner === null) need.push("витрата на внутрішнє гасіння"); if (f.time === null) need.push("тривалість гасіння, 2 або 3 год");
    if (people && plants.length && !f.place) need.push("де підприємство: у межах населеного пункту чи поза ними");
    const ok = !need.length, count = ok ? people ? line[1] : f.area > 150 ? 2 : 1 : null, outer = ok ? people ? (f.high ? line[3] : line[2] ?? line[3]) : f.outer : null, q1 = ok ? outer + f.inner : null, q = ok ? q1 * count : null;
    let from = 0, best = -1; if (ok) for (let h = 0; h < 24; h++) { let v = 0; for (let i = 0; i < f.time; i++) v += use[H(h + i)] - ex[H(h + i)]; if (v > best + 1e-9) { best = v; from = h; } }
    const refill = ok && f.refill ? sum(Array.from({ length: f.time }, (_, i) => sup.pump1[H(from + i)])) : 0, water = ok ? 3.6 * q * f.time : null;
    const fire = { need, ok, count, outer, q1, q, from, best, refill, water, volume: ok ? (sup.direct ? water : Math.max(0, water + best - refill)) : null, tower: ok && sup.hasTower ? 0.6 * (max / 3.6 + q1) : null };
    const lineBreak = s.tank.single === true ? (s.tank.repair ? 0.7 * total / 24 * s.tank.repair : null) : 0;
    return { items, use, total, day, extra, max, min, maxHour, minHour, avg: total / 24, k: total ? max / (total / 24) : 0, people, least, ...sup, fire, lineBreak, plants: plants.length };
  }
  return { GRAPH_K, GRAPHS, OBJECTS, SHIFT, readBuilding, suggest, hasTimes, fromPeriods, calculate, consumer, supply, smooth, plan, planSum, pieces, storage, nearest, profileK, beta, sum, clock, isNum };
})();
