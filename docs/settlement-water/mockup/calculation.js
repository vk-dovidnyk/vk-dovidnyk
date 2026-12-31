// Розрахунок. Джерела: ДБН В.2.5-74:2013; Хоружий, Ткачук «Водопровідні системи і споруди»; Белан, Хоружий (1981), табл. 14, 15.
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
  const zeros = () => Array(24).fill(0), sum = (a) => a.reduce((x, y) => x + y, 0), H = (h) => ((h % 24) + 24) % 24;

  function beta(people) {
    const n = people / 1000;
    if (n <= BETA[0][0]) return BETA[0][1];
    for (let i = 1; i < BETA.length; i++) if (n <= BETA[i][0]) { const [a, x] = BETA[i - 1], [b, y] = BETA[i]; return x + (y - x) * (n - a) / (b - a); }
    return 1;
  }
  const nearest = (k) => GRAPH_K.reduce((best, x) => Math.abs(x - k) < Math.abs(best - k) - 1e-9 ? x : best, GRAPH_K[0]);
  const inHours = (h, from, to) => from === to ? true : from < to ? h >= from && h < to : h >= from || h < to;

  function consumer(c) {
    const hours = zeros(), excluded = zeros();
    if (c.type === "homes") {
      const avg = c.people * c.norm / 1000 * (1 + c.extra / 100), max = avg * c.kd, b = beta(c.people), k = c.alpha * b;
      const auto = nearest(k), shares = c.graph === "own" ? c.own : GRAPHS[GRAPH_K.indexOf(c.graph === "auto" ? auto : c.graph)], total = sum(shares) || 1;
      shares.forEach((p, h) => { hours[h] = max * p / total; });
      return { c, hours, excluded, avg, max, beta: b, k, auto, shares, shareSum: sum(shares) };
    }
    if (c.type === "plant") for (let s = 0; s < c.shifts.length; s++) {
      const x = c.shifts[s], start = c.start + 8 * s;
      for (let i = 0; i < 8; i++) hours[H(start + i)] += x.tech / 8;
      for (const [kind, liters] of [["cold", 25], ["hot", 45]]) SHIFT[kind].forEach((p, i) => { hours[H(start + i)] += x[kind] * liters / 1000 * p / 100; });
      hours[H(start + 8)] += x.shower; excluded[H(start + 8)] += x.shower;
    }
    if (c.type === "water") {
      const list = [...Array(24).keys()].filter((h) => c.spans.some(([a, b]) => inHours(h, a, b)));
      list.forEach((h) => { hours[h] = excluded[h] = c.volume / list.length; });
    }
    if (c.type === "object") OBJECTS[c.kind][1].forEach((p, h) => { hours[h] = c.volume * p / 100; });
    return { c, hours, excluded, max: sum(hours) };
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
    const items = s.consumers.map(consumer), use = zeros(), ex = zeros();
    items.forEach((x) => x.hours.forEach((v, h) => { use[h] += v; ex[h] += x.excluded[h]; }));
    const total = sum(use), avg = total / 24, max = Math.max(...use), min = Math.min(...use);
    const maxHour = use.indexOf(max), minHour = use.indexOf(min);
    const people = sum(items.filter((x) => x.c.type === "homes").map((x) => x.c.people));
    const p = s.pumps, pump1 = zeros().map(() => avg);
    let steps = null, pump2;
    if (p.mode === "follow") pump2 = [...use];
    else if (p.mode === "even") pump2 = zeros().map(() => avg);
    else { steps = twoSteps(total, p.from, p.to, p.share); pump2 = steps.hours; }
    const tower = storage(pump2, use), tank = storage(pump1, pump2);
    // Пожежа
    const f = s.fire, line = FIRE.find(([n]) => people / 1000 <= n) ?? null;
    const count = f.count ?? line?.[1] ?? null, outer = f.outer ?? (line ? (f.high ? line[3] : line[2] ?? line[3]) : null);
    const known = count !== null && outer !== null, q1 = known ? outer + f.inner : 0, qFire = q1 * (count ?? 0);
    let window3 = 0, best = -1;
    for (let h = 0; h < 24; h++) { let v = 0; for (let i = 0; i < f.time; i++) v += use[H(h + i)] - ex[H(h + i)]; if (v > best + 1e-9) { best = v; window3 = h; } }
    const refill = f.refill ? avg * f.time : 0, fireWater = 3.6 * qFire * f.time;
    let wFire = Math.max(0, fireWater + best - refill);
    const wBreak = s.tank.single ? 0.7 * avg * s.tank.repair : 0;
    const single = s.tank.single ? wFire : 0;
    const hasTower = p.mode !== "follow", towerFire = hasTower ? 0.6 * (max / 3.6 + q1) : 0;
    const flow = pump2.map((x, h) => x - use[h]);
    const transit = Math.max(...flow), transitHour = flow.indexOf(transit);
    return { items, use, total, avg, max, min, maxHour, minHour, k: max / avg, people, pump1, pump2, steps, tower, tank, hasTower,
      fire: { count, outer, q1, q: qFire, known, from: window3, need: best, refill, water: fireWater, volume: wFire, line },
      tankTotal: tank.volume + wFire + single + wBreak + s.tank.other, single, wBreak, towerFire, towerTotal: tower.volume + towerFire, transit, transitHour };
  }
  return { GRAPH_K, GRAPHS, OBJECTS, calculate, consumer, bestSteps, twoSteps, storage, nearest, beta, sum, inHours };
})();
