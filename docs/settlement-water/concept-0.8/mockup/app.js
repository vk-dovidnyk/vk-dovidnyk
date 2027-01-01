{
const $ = (id) => document.getElementById(id), C = Core, sum = C.sum;
const esc = (x) => String(x).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
// Добавка 1e-9 прибирає похибку двійкових чисел: 292,05 не має ставати то 292,0, то 292,1.
const n = (x, d = 0) => (x + Math.sign(x) * 1e-9).toLocaleString("uk-UA", { minimumFractionDigits: d, maximumFractionDigits: d });
const v = (x) => Math.abs(x) < .005 ? "0" : n(x, Math.abs(x) < 10 ? 2 : Math.abs(x) < 1000 ? 1 : 0), v1 = (x) => n(x, 1), ed = (x) => x === null || x === undefined ? "" : String(x).replace(".", ",");
const hr = (h) => `${h}–${h + 1}`, peak = (a) => Math.max(...a), hh = (m) => `${Math.floor(m / 60) % 24}:${String(m % 60).padStart(2, "0")}`;
const TYPES = { homes: "Забудова", plant: "Підприємство", building: "Будівля з проєкту", water: "Полив", object: "Інший споживач", extra: "Невраховані витрати" };
const TABS = { use: "Витрати", pumps: "Насоси", tanks: "Резервуар і башта", fire: "Пожежа", net: "Для мережі", hours: "За годинами", year: "Рік" };
const SRC = { dbn: ["ДБН", "Норма або формула ДБН"], book: ["Книга", "Довідкові дані Хоружого, Ткачука або Белана, Хоружого"], input: ["Введено", "Число інженера"], eng: ["Інженерний метод", "Прийом розрахунку, прямого правила в ДБН немає"], import: ["З проєкту", "Збережений розрахунок будівлі"], guess: ["Припущення", "Прийнято без норми, треба підтвердити"], check: ["Перевірити", "Потрібна окрема перевірка"], miss: ["Бракує", "Даних немає"] };
const src = (k) => `<span class="src ${k}" title="${SRC[k][1]}">${SRC[k][0]}</span>`;
const col = (t) => `var(--${t})`, dot = (t) => `<i class="dot" style="background:${col(t)}"></i>`;
// Споживачі одного типу мають один колір, кожен наступний трохи світліший.
const hue = (c) => { const k = S.consumers.filter((x) => x.type === c.type).indexOf(c); return k ? `color-mix(in srgb, ${col(c.type)} ${Math.max(40, 100 - 28 * k)}%, #fff)` : col(c.type); }, dotOf = (c) => `<i class="dot" style="background:${hue(c)}"></i>`;
let S, R, U = { tab: "use", open: 0, more: ["system"], unit: "pct", view: "book", hide: [], zone: "all" }, hover = null, picker = false, fromFile = [], undo = null;

// Вибрана зона: "all" — уся система, число — одна зона водопостачання.
function recalc() { if (S.zones.length < 2 || !S.zones[U.zone]) U.zone = "all"; R = C.calculate(S, U.zone === "all" ? null : U.zone); }
const Z = () => R.zone ?? 0, second = () => S.zones[Z()].second, plan = (more = {}, system = R.system) => ({ system, first: S.first, second: { ...second(), ...more } }), showFirst = () => !R.part || R.direct, people = () => R.everyone;
const itemOf = (c) => R.all.find((x) => x.c === c) ?? null, KEY = "maket-vodospozhyvannia-0.8";
const save = () => { try { localStorage.setItem(KEY, JSON.stringify({ S, U })); } catch (e) { /* пам’ять браузера недоступна */ } };

/* ---------- Поля. data-path — місце в стані ---------- */
const get = (p) => p.split(".").reduce((o, k) => o[k], S);
const put = (p, x) => { const k = p.split("."), last = k.pop(); k.reduce((o, i) => o[i], S)[last] = x; };
const num = (p, label, min = 0, max = 1e7, more = "", cls = "") => `<div class="field ${cls}">${label ? `<label for="${p}">${label}</label>` : ""}<input id="${p}" data-path="${p}" data-min="${min}" data-max="${max}" ${more} inputmode="decimal" value="${ed(get(p))}"></div>`;
const cell = (p, label) => `<input id="${p}" data-path="${p}" data-min="0" data-max="1000000" inputmode="decimal" aria-label="${label}" value="${ed(get(p))}">`;
const more = (k, title, now, body) => `<details class="more" data-more-id="${k}"${U.more.includes(k) ? " open" : ""}><summary>${title} <span class="now" id="now-${k}">${now}</span></summary>${body}</details>`;
const pick = (p, label, options, cls = "") => `<div class="field ${cls}">${label ? `<label for="${p}">${label}</label>` : ""}<select id="${p}" data-path="${p}">${options.map(([a, b]) => `<option value="${a}"${String(get(p)) === String(a) ? " selected" : ""}>${b}</option>`).join("")}</select></div>`;
const check = (p, label) => `<label class="check"><input type="checkbox" id="${p}" data-path="${p}"${get(p) ? " checked" : ""}><span>${label}</span></label>`;
const time = (p, label) => `<input id="${p}" data-path="${p}" data-time aria-label="${label}" inputmode="numeric" maxlength="5" value="${esc(get(p))}">`;
const hours = (end) => [...Array(24).keys()].map((h) => end ? [(h + 1) % 24, `${h + 1}:00`] : [h, `${h}:00`]);
const periods = (p, third) => { const list = get(p); return `<div class="periods${third ? "" : " two"}"><div class="period cap"><span>З</span><span></span><span>До</span><span>${third}</span><span></span></div>${list.map((_, s) => `<div class="period">${time(`${p}.${s}.0`, "З")}<span>–</span>${time(`${p}.${s}.1`, "До")}${third ? cell(`${p}.${s}.2`, third) : "<span></span>"}${list.length > 1 ? `<button class="x" type="button" data-cut="${p}.${s}" aria-label="Прибрати проміжок">×</button>` : "<span></span>"}</div>`).join("")}<div><button class="mini" type="button" data-more="${p}">+ Проміжок</button></div></div>`; };

/* ---------- Графіки ---------- */
const UNIT = { pct: ["% добової", (q) => R.total ? q / R.total * 100 : 0], m3: ["м³/год", (q) => q], ls: ["л/с", (q) => q / 3.6] };
const nice = (m) => { const p = 10 ** Math.floor(Math.log10(m || 1)), f = m / p; return (f <= 1 ? 1 : f <= 1.5 ? 1.5 : f <= 2 ? 2 : f <= 3 ? 3 : f <= 4 ? 4 : f <= 5 ? 5 : f <= 6 ? 6 : f <= 8 ? 8 : 10) * p; };
const parts = (top) => { const f = Math.round(top / 10 ** Math.floor(Math.log10(top) + 1e-9) * 10) / 10; return { 1: 5, 1.5: 3, 2: 4, 3: 3, 4: 4, 5: 5, 6: 6, 8: 4, 10: 5 }[f] ?? 4; };
const stepPath = (list, x, y) => "M" + list.map((q, h) => `${x(h)} ${y(q)}H${x(h + 1)}`).join("L");
const spark = (list, color, w = 74, h = 30) => { const top = peak(list) || 1; return `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true"><path d="M0 ${h}L${stepPath(list, (i) => w * i / 24, (q) => h - 1 - (h - 4) * q / top).slice(1)}V${h}Z" fill="${color}" opacity=".2"/><path d="${stepPath(list, (i) => w * i / 24, (q) => h - 1 - (h - 4) * q / top)}" fill="none" stroke="${color}" stroke-width="1.6" vector-effect="non-scaling-stroke"/></svg>`; };
const PEN = { use: 'stroke="var(--ink)" stroke-width="3"', two: 'stroke="var(--accent)" stroke-width="2.5" stroke-dasharray="9 5"', one: 'stroke="#b93a0b" stroke-width="2.2" stroke-dasharray="12 4 2 4"' };
const lg = (pen, text) => `<span class="lg"><svg viewBox="0 0 30 10"><path d="M0 5H30" ${PEN[pen]}/></svg>${text}</span>`;

// Спільне поле графіка: сітка «міліметрівки», години, шкала. book — тонка сітка щогодини, як на рис. 2.1 Хоружого й Ткачука.
function axes(W, H, top, name, book, L = 48, T = 26, B = H - 26) {
  const x = (h) => L + (W - L - 6) * h / 24, y = (q) => B - (B - T) * q / top, k = parts(top); let o = `<text x="0" y="13">${name}</text>`;
  if (book) { for (let i = 0; i <= k * 2; i++) o += `<path d="M${L} ${y(top * i / k / 2)}H${x(24)}" stroke="${i % 2 ? "#e4eaed" : "#c3ced4"}"/>`; for (let h = 0; h <= 24; h++) o += `<path d="M${x(h)} ${T}V${B}" stroke="${h % 2 ? "#e4eaed" : "#c3ced4"}"/>`; o += `<rect x="${L}" y="${T}" width="${x(24) - L}" height="${B - T}" fill="none" stroke="#53646e"/>`; }
  for (let i = 0; i <= k; i++) { const q = top * i / k; if (!book) o += `<path d="M${L} ${y(q)}H${x(24)}" stroke="${i ? "#e3e9ed" : "#8a9aa4"}"/>`; o += `<text x="${L - 8}" y="${y(q) + 4}" text-anchor="end">${n(q, top / k % 1 ? top / k * 10 % 1 ? 2 : 1 : 0)}</text>`; }
  for (let h = 0; h <= 24; h += W < 480 ? 4 : 2) o += `<text x="${x(h)}" y="${H - 7}" text-anchor="${h === 24 ? "end" : "middle"}">${h}</text>`;
  return { x, y, o, L, T, B };
}
const layers = () => [...R.items.map((x) => ({ id: S.consumers.indexOf(x.c), type: x.c.type, name: x.c.name, color: hue(x.c), hours: x.hours })), ...(R.extra ? [{ id: "extra", type: "extra", name: "Невраховані витрати", color: col("extra"), hours: R.extra.hours }] : [])].filter((l) => sum(l.hours) > 0);
const order = ["homes", "extra", "plant", "building", "object", "water"];
function drawMain() {
  const svg = $("graph"); if (!svg) return; const W = svg.clientWidth, H = svg.clientHeight; if (W < 120) return;
  const [name, f] = UNIT[U.unit], book = U.view === "book", all = layers().sort((a, b) => order.indexOf(a.type) - order.indexOf(b.type)), shown = all.filter((l) => !U.hide.includes(l.id)), whole = shown.length === all.length;
  const use = whole ? R.use : R.use.map((_, h) => sum(shown.map((l) => l.hours[h]))), pumps = whole;
  if (U.view === "sum") return drawSum(svg, W, H); if (U.view === "bal") return drawBalance(svg, W, H);
  const top = nice(1.08 * f(peak([...use, ...(pumps ? [...R.pump2, ...(showFirst() ? R.pump1 : [])] : [])])) || 1), { x, y, o, L, T, B } = axes(W, H, top, name, book), Y = (q) => y(f(q)), bw = x(1) - x(0); let out = o;
  if (!book) use.forEach((_, h) => { let q = 0; for (const l of shown) if (l.hours[h] > 0) { const a = Y(q), b = Y(q + l.hours[h]); q += l.hours[h]; if (a - b > .6) out += `<rect x="${x(h) + .75}" y="${b}" width="${bw - 1.5}" height="${Math.max(.6, a - b - 1)}" fill="${l.color}" opacity="${hover === null || hover === h ? 1 : .5}"/>`; } });
  else if (hover !== null) out += `<rect x="${x(hover)}" y="${T}" width="${bw}" height="${B - T}" fill="var(--tint)" opacity=".7"/>`;
  if (pumps) out += `${showFirst() ? `<path d="${stepPath(R.pump1, x, Y)}" fill="none" ${PEN.one}/>` : ""}${R.direct ? "" : `<path d="${stepPath(R.pump2, x, Y)}" fill="none" ${PEN.two}/>`}`;
  const zero = use.findIndex((q) => q > 0) >= 0; if (zero) out += `<path d="${stepPath(use, x, Y)}" fill="none" ${book ? PEN.use : 'stroke="var(--ink)" stroke-width="1.6"'}/>`;
  const m = use.indexOf(peak(use));
  if (book && W > 480 && zero) {
    // Розмірні лінії з підписом уздовж, як у книзі.
    const dim = (h, q, text) => { const a = x(h + .5), b = Y(q); if (B - b < 70) return ""; return `<path d="M${a} ${B}V${b}M${a - 4} ${B - 8}L${a} ${B}L${a + 4} ${B - 8}M${a - 4} ${b + 8}L${a} ${b}L${a + 4} ${b + 8}" fill="none" stroke="var(--ink)" stroke-width="1.1"/><text class="s" transform="translate(${a - 6} ${B - 12}) rotate(-90)">${text}</text>`; };
    out += dim(m, use[m], `P max = ${v(f(use[m]))}`);
    const main = R.direct ? R.pump1 : R.pump2, seg = pumps ? C.pieces(main) : [], P = (i) => `P${["₁", "₂", "₃", "₄", "₅", "₆"][i]}`;
    if (seg.length === 1) out += dim(m > 12 ? 8 : 18, R.avg, `P сер = ${v(f(R.avg))}`);
    else if (seg.length === 2) [...seg].sort((a, b) => a.q - b.q).forEach((g, i) => { const own = Array.from({ length: g.len }, (_, k) => (g.from + k) % 24).filter((h) => h >= 1 && Math.abs(h - m) > 2); if (own.length) { const h = i ? own[Math.floor(own.length * .7)] : own.find((z) => z < 12) ?? own[0]; out += dim(h, g.q, `${P(i)} = ${v(f(g.q))}`); } });
    // Багато ступенів: підпис над лінією НС, бо розмірні лінії закрили б графік.
    else if (seg.length <= 6) seg.forEach((g, i) => {
      const end = g.from + g.len, a = end <= 24 ? g.from : 24 - g.from >= end - 24 ? g.from : 0, b = end <= 24 ? end : a ? 24 : end - 24, text = `${P(i)} = ${v(f(g.q))}`, w = text.length * 3.6 + 4, base = Y(g.q); if (x(b) - x(a) < 2 * w) return;
      // Місце, де підпис найменше закриває лінії: уздовж ступеня, над ним або під ним.
      let best = null; for (let c = x(a) + w; c <= x(b) - w + .5; c += bw / 4) for (const side of [-1, 1]) {
        const top = side < 0 ? base - 20 : base + 4, low = top + 16, hit = (l, r, y1, y2) => l < c + w && r > c - w && Math.min(y1, y2) < low && Math.max(y1, y2) > top; if (top < T || low > B) continue;
        let bad = side > 0 ? .2 : 0; for (let h = 0; h < 24; h++) { if (hit(x(h), x(h + 1), Y(use[h]) - 1, Y(use[h]) + 1)) bad += 2; if (h && hit(x(h), x(h) + .1, Y(use[h - 1]), Y(use[h]))) bad += 1; if (hit(x(h), x(h + 1), Y(R.pump1[h]) - 1, Y(R.pump1[h]) + 1)) bad += .5; } if (Math.abs(c - x(m + .5)) < w + 6) bad += 2;
        bad += Math.abs(c - (x(a) + x(b)) / 2) / 1000; if (!best || bad < best.bad) best = { bad, c, at: side < 0 ? base - 7 : base + 17 };
      }
      if (best) out += `<text class="s pump" x="${best.c}" y="${best.at}" text-anchor="middle">${text}</text>`;
    });
  } else if (zero) for (const [h, t] of [[m, "найбільша"]]) { const text = `${t} ${v(f(use[h]))}`, w = text.length * 3.8; out += `<text class="s" x="${Math.min(Math.max(x(h + .5), L + w), W - 6 - w)}" y="${Math.max(Y(pumps ? Math.max(use[h], R.pump2[h], R.pump1[h]) : use[h]) - 8, 12)}" text-anchor="middle">${text}</text>`; }
  svg.innerHTML = out; svg.setAttribute("aria-label", `Погодинний графік. Найбільша година ${hr(m)}: ${v(use[m])} м³.`);
  tipAt(x, W, (h) => `<strong>${hr(h)} год, ${name}</strong>${shown.filter((q) => q.hours[h] > 0).map((q) => `<div><span>${esc(q.name)}</span><span>${v(f(q.hours[h]))}</span></div>`).join("")}<div><b>Разом</b><b>${v(f(use[h]))}</b></div>${pumps ? `${R.direct ? "" : `<div><span>НС II</span><span>${v(f(R.pump2[h]))}</span></div>`}${showFirst() ? `<div><span>НС I</span><span>${v(f(R.pump1[h]))}</span></div>` : ""}${R.whole ? "" : `<div><span>${R.direct ? "НС I" : "НС II"} − споживання</span><span>${sign(f(R.gap[h]))}</span></div>`}` : ""}`);
}
function tipAt(x, W, html) { const t = $("tip"); if (!t) return; t.hidden = hover === null; if (hover === null) return; t.innerHTML = html(hover); t.style.left = `${x(hover + 1) + 240 > W ? Math.max(0, x(hover) - 238) : x(hover + 1) + 8}px`; }
const cumul = (a) => a.reduce((o, q) => [...o, o.at(-1) + q], [0]);
// Інтегральний графік: накопичене споживання й подача у відсотках доби, як на рис. 2.1, б.
function drawSum(svg, W, H) {
  const { x, y, o, B } = axes(W, H, 100, "% добової, накопичено", true), pc = (a) => cumul(a).map((q) => R.total ? q / R.total * 100 : 0), use = pc(R.use), p2 = pc(R.pump2), p1 = pc(R.pump1), line = (a, pen) => `<path d="M${a.map((q, h) => `${x(h)} ${y(q)}`).join("L")}" fill="none" ${PEN[pen]}/>`;
  let out = o + (showFirst() ? line(p1, "one") : "") + (R.direct ? "" : line(p2, "two")) + line(use, "use");
  const d = p2.map((q, h) => q - use[h]), hi = d.indexOf(peak(d)), lo = d.indexOf(Math.min(...d));
  if (!R.whole) for (const [h, t, side] of [[hi, "a₁", -1], [lo, "a₂", 1]]) if (Math.abs(d[h]) > .05) { const text = `${t} = ${n(Math.abs(d[h]), 2)} %`, X = x(h), a = y(use[h]), right = (side > 0 || X < 170) && X + 100 < W; out += `<circle cx="${X}" cy="${y((use[h] + p2[h]) / 2)}" r="9" fill="none" stroke="var(--loss)" stroke-width="2"/><text class="s" x="${right ? X + 16 : X - 14}" y="${right ? Math.min(a + 22, B - 6) : Math.max(a - 14, 40)}" text-anchor="${right ? "start" : "end"}">${text}</text>`; }
  svg.innerHTML = out; svg.setAttribute("aria-label", "Інтегральний графік споживання й подачі");
  tipAt(x, W, (h) => `<strong>На ${h + 1}:00, % добової</strong><div><span>Спожито</span><span>${v(use[h + 1])}</span></div>${R.direct ? "" : `<div><span>Подала НС II</span><span>${v(p2[h + 1])}</span></div>`}${showFirst() ? `<div><span>Подала НС I</span><span>${v(p1[h + 1])}</span></div>` : ""}`);
}
/* ---------- Подача, споживання й ємності на спільній осі часу ---------- */
const FIRE_C = "#d03b3b", LINE_C = "#a36a00", TANK_C = "#0c6a83", TOWER_C = "#4a3aa7";
// Запаси, що лежать під регулювальним об’ємом. value: null означає «не визначено», 0 — «не потрібен».
const reserves = (where) => {
  const F = R.fire, L = R.line, one = S.tank.single;
  if (where === "tower") return [{ key: "fire", name: F.full ? "Повний пожежний об’єм, п. 13.1.4, за технічними умовами" : "Пожежний запас, 10 хв, п. 13.1.5", short: F.full ? "повний пожежний" : "пожежний", value: F.ok ? F.tower : null, color: FIRE_C, go: "fire" }];
  return [{ key: "fire", name: "Пожежний запас, п. 13.1.4", short: "пожежний", value: F.ok ? F.volume : null, color: FIRE_C, go: "fire", zero: F.inTower ? "зберігає башта" : "0, покриває поповнення" }, { key: "drink", name: "Аварійний питний, 70 %, п. 13.1.6", short: "аварійний", value: one === null ? null : L.drink, color: LINE_C, go: "tank" }, ...(one && L.users ? [{ key: "work", name: "Аварійний виробничий, за графіком", short: "виробничий", value: L.work, color: "#6b6f1d", go: "tank", zero: "0, виробництво стоїть" }] : [])];
};
const HATCH = `<defs><pattern id="hatch" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><path d="M0 0V7" stroke="#fff" stroke-width="2.4" opacity=".55"/></pattern></defs>`;
// Одна смуга графіка з власною шкалою. Година 0–24 спільна для всіх смуг.
function strip({ W, T, B, lo = 0, hi, name, hoursRow, ticks = 3 }) {
  const L = 54, x = (h) => L + (W - L - 6) * h / 24, y = (q) => B - (B - T) * (q - lo) / (hi - lo || 1), step = nice((hi - lo) / ticks); let o = `<text x="0" y="${T - 10}">${name}</text>`;
  for (let h = 0; h <= 24; h++) o += `<path d="M${x(h)} ${T}V${B}" stroke="${h % 2 ? "#eef2f4" : "#dbe2e6"}"/>`;
  for (let q = Math.ceil(lo / step - 1e-9) * step || 0; q <= hi + 1e-9; q = Math.round(q / step + 1) * step) o += `<path d="M${L} ${y(q)}H${x(24)}" stroke="${Math.abs(q) < 1e-9 ? "#8a9aa4" : "#dbe2e6"}"/><text x="${L - 8}" y="${y(q) + 4}" text-anchor="end">${(Math.abs(q) < 1e-9 ? "0" : n(Math.abs(q), step < 1 ? 1 : 0)).replace(/^/, q < -1e-9 ? "−" : "")}</text>`;
  if (hoursRow) for (let h = 0; h <= 24; h += W < 480 ? 4 : 2) o += `<text x="${x(h)}" y="${B + 18}" text-anchor="${h === 24 ? "end" : "middle"}">${h}</text>`;
  return { x, y, o, L };
}
// Вода в ємності: знизу недоторканні запаси смугами, над ними крива регулювального об’єму.
function levelStrip({ W, T, B, st, color, where, name, hoursRow }) {
  const res = reserves(where).filter((r) => r.value > 0), base = sum(res.map((r) => r.value)), all = base + st.volume, s = strip({ W, T, B, hi: (all || 1) * 1.16, name, hoursRow }), { x, y, L } = s, a = st.level.map((q) => q + base); let o = HATCH + s.o, z = 0;
  const tag = (X, Y, t, mid = "middle") => { const w = t.length * 3.7; return `<text class="s" x="${mid === "middle" ? Math.min(Math.max(X, L + w), W - 8 - w) : X}" y="${Y}" text-anchor="${mid}">${t}</text>`; };
  res.forEach((r) => { const top = y(z + r.value), bot = y(z); o += `<rect x="${L}" y="${top}" width="${x(24) - L}" height="${Math.max(1.5, bot - top)}" fill="${r.color}" opacity=".5"/><rect x="${L}" y="${top}" width="${x(24) - L}" height="${Math.max(1.5, bot - top)}" fill="url(#hatch)"/><path d="M${L} ${top}H${x(24)}" stroke="${r.color}" stroke-width="2"/>`; z += r.value; });
  if (st.volume > 1e-6) { const m = a.indexOf(peak(a)); o += `<path d="M${x(0)} ${y(base)}L${a.map((q, h) => `${x(h)} ${y(q)}`).join("L")}V${y(base)}Z" fill="${color}" opacity=".2"/><path d="M${a.map((q, h) => `${x(h)} ${y(q)}`).join("L")}" fill="none" stroke="${color}" stroke-width="2.6"/>${tag(x(m), y(a[m]) - 6, `повна, ${v(a[m])}`)}`; }
  z = 0; res.forEach((r, i) => { const h = y(z) - y(z + r.value); if (h > 14 || (i === res.length - 1 && (i === 0 || !st.volume))) o += tag(L + 8, h > 14 ? y(z + r.value / 2) + 5 : y(z + r.value) - 5, `${r.short} запас ${v(r.value)}`, "start"); z += r.value; });
  return { ...s, o };
}
function drawBalance(svg, W, H) {
  const [name, f] = UNIT[U.unit], q = [...R.use, ...R.pump2, ...(showFirst() ? R.pump1 : [])].map(f), broken = isOpen(); let T = 24, o = "";
  const A = strip({ W, T, B: T + 176, hi: nice(peak(q) * 1.06 || 1), name, ticks: 4 }), Y = (z) => A.y(f(z)), x = A.x; o += A.o;
  // Розбіжність закрашено просто між лініями: бірюзове йде в башту, червоне бракує.
  if (!R.whole) R.gap.forEach((g, h) => { if (Math.abs(g) > R.total * 1e-5) o += `<rect x="${x(h)}" y="${Y(Math.max(R.use[h], R.pump2[h]))}" width="${x(1) - x(0)}" height="${Math.abs(Y(R.use[h]) - Y(R.pump2[h]))}" fill="${g > 0 ? TANK_C : FIRE_C}" opacity=".22"/>`; });
  o += `${showFirst() ? `<path d="${stepPath(R.pump1, x, Y)}" fill="none" ${PEN.one}/>` : ""}${R.direct ? "" : `<path d="${stepPath(R.pump2, x, Y)}" fill="none" ${PEN.two}/>`}<path d="${stepPath(R.use, x, Y)}" fill="none" ${PEN.use}/>`; T += 176 + 36;
  const tank = R.hasTank && !R.part;
  if (!R.whole) { const gap = R.gap.map(f), span2 = Math.max(peak(gap), 0) + Math.max(-Math.min(...gap), 0) || 1, D = strip({ W, T, B: T + 92, lo: Math.min(0, ...gap) - span2 * .12, hi: Math.max(0, ...gap) + span2 * .12, name: `${R.direct ? "НС I" : "НС II"} мінус споживання, ${name}` }); o += D.o;
  gap.forEach((g, h) => { const a = D.y(Math.max(g, 0)), b = D.y(Math.min(g, 0)); if (b - a > .5) o += `<rect x="${x(h) + 1.5}" y="${a}" width="${x(1) - x(0) - 3}" height="${b - a}" rx="1.5" fill="${g > 0 ? TANK_C : FIRE_C}" opacity=".8"/>`; }); T += 92 + 36; }
  const last = tank ? "tank" : "net";
  if (broken) o += `<text class="s" x="54" y="${T}">Ступені не дають 100 % доби, тому ємності не пораховано.</text>`;
  else {
    if (R.whole) { /* башти й різниця мають зміст лише в межах своєї зони */ }
    else if (R.hasTower) o += levelStrip({ W, T, B: T + 118, st: R.tower, color: TOWER_C, where: "tower", name: "Вода в башті, м³", hoursRow: last === "net" }).o;
    else { const a = R.net.raw, N = strip({ W, T, B: T + 100, lo: Math.min(...a) - (R.net.volume || 1) * .14, hi: Math.max(...a) + (R.net.volume || 1) * .14, name: W < 480 ? "Непокрита різниця (без башти), м³" : "Непокрита різниця з початку доби, м³. Башти немає", hoursRow: last === "net" }); o += N.o + (R.net.volume > 1e-6 ? `<path d="M${x(0)} ${N.y(0)}L${a.map((z, h) => `${x(h)} ${N.y(z)}`).join("L")}V${N.y(0)}Z" fill="${FIRE_C}" opacity=".16"/><path d="M${a.map((z, h) => `${x(h)} ${N.y(z)}`).join("L")}" fill="none" stroke="${FIRE_C}" stroke-width="2.4" stroke-dasharray="6 3"/>` : ""); T -= 18; }
    if (!R.whole) T += 118 + 36; if (tank) o += levelStrip({ W, T, B: T + 118, st: R.tank, color: TANK_C, where: "tank", name: "Вода в РЧВ, м³", hoursRow: true }).o;
  }
  if (hover !== null) o += `<path d="M${x(hover + .5)} 24V${H - 24}" stroke="var(--ink)" stroke-width="1" stroke-dasharray="3 3"/>`;
  svg.innerHTML = o; svg.setAttribute("aria-label", "Споживання, подача насосів, погодинна різниця й вода в ємностях на спільній осі часу");
  const full = (st, w) => st.level[hover + 1] + sum(reserves(w).map((r) => r.value ?? 0));
  tipAt(x, W, (h) => `<strong>${hr(h)} год</strong><div><span>Споживання, ${name}</span><span>${v(f(R.use[h]))}</span></div>${R.direct ? "" : `<div><span>НС II</span><span>${v(f(R.pump2[h]))}</span></div>`}${showFirst() ? `<div><span>НС I</span><span>${v(f(R.pump1[h]))}</span></div>` : ""}${R.whole ? "" : `<div><b>Різниця</b><b>${sign(f(R.gap[h]))}</b></div>`}${broken ? "" : `${R.whole ? "" : R.hasTower ? `<div><span>У башті на ${h + 1}:00, м³</span><span>${v(full(R.tower, "tower"))}</span></div>` : `<div><span>Накопичено на ${h + 1}:00, м³</span><span>${sign(R.net.raw[h + 1])}</span></div>`}${R.hasTank && !R.part ? `<div><span>У РЧВ на ${h + 1}:00, м³</span><span>${v(full(R.tank, "tank"))}</span></div>` : ""}`}`);
}
const sign = (q) => Math.abs(q) < .005 ? "0" : `${q > 0 ? "+" : "−"}${v(Math.abs(q))}`;
const sg1 = (q) => Math.abs(q) < .05 ? "0" : `${q > 0 ? "+" : "−"}${v1(Math.abs(q))}`;
const balanceHeight = () => 24 + 176 + 36 + (R.whole ? 0 : 92 + 36) + (isOpen() ? 10 : (R.whole ? -36 : R.hasTower ? 118 : 100) + (R.hasTank && !R.part ? 36 + 118 : 0)) + 26;
function drawLevel(svg, st, color, where) {
  if (!svg) return; const W = svg.clientWidth, H = svg.clientHeight; if (W < 120) return;
  svg.innerHTML = levelStrip({ W, T: 24, B: H - 24, st, color, where, name: "м³ у ємності", hoursRow: true }).o;
}

const dayCell = (l, k) => l[k] === null ? `<span class="none" tabindex="0" title="${{ avg: "Джерело не дає способу визначити середню добу для цієї складової", min: "Джерело не дає коефіцієнта найменшої доби для цієї складової" }[k] ?? ""}">не визначено</span>` : v(l[k]);

const GN = (g) => ({ times: "за годинами будівлі", k: "за K населеного пункту", even: "рівномірно" })[g] ?? C.OBJECTS[g][0].toLowerCase();
const partGraphs = (p) => [["auto", `Пропоную: ${GN(C.suggest(p))}`], ...(p.residents ? [["k", "За K населеного пункту"]] : []), ...Object.entries(C.OBJECTS).map(([k, x]) => [k, x[0]]), ["even", "Рівномірно всю добу"], ["own", "Свій графік"]];
/* ---------- Схема споруд і режими насосів: два незалежні вибори ---------- */
const SYSTEMS = {
  both: ["РЧВ, НС II і башта", "башта регулює мережу"],
  tank: ["РЧВ і НС II, без башти", "мережу нічим регулювати"],
  tower: ["Без РЧВ, з баштою", "НС I подає в мережу"],
  none: ["Без РЧВ і без башти", "НС I подає в мережу"],
};
const FIRST = { even: "Рівномірно цілодобово", hours: "Рівномірно у вибрані години", multi: "Ступінчаста", own: "Свій графік" };
const SECOND = { even: "Рівномірно цілодобово", hours: "Рівномірно у вибрані години", two: "Двоступінчаста", multi: "Багатоступінчаста", smooth: "Згладжена, пропонує програма", follow: "За споживанням, контрольний варіант" };
const GOALS = { tower: "найменша башта", close: "найближче до споживання", lack: "найменше недопостачання" };
const goalOf = () => C.goalFor(second().goal, R.hasTower), goals = () => Object.entries(GOALS).filter(([k]) => R.hasTower ? k !== "lack" : k !== "tower");
const steps3 = (k) => `${k} ${k < 5 ? "ступені" : "ступенів"}`, to24 = (h) => `${h || 24}:00`, span = (x) => x.len === 24 ? "цілу добу" : `${x.from}:00–${to24((x.from + x.len) % 24)}`;
const isOpen = () => Boolean(R.first.open || (!R.direct && R.second.open));
// Кількість перемикань за добу: стільки разів подача змінюється, доба замкнена.
const switches = (a) => { const k = C.pieces(a).length; return k > 1 ? k : 0; };
// Маленька схема для вибору конфігурації.
function icon(k) {
  const tank = k === "both" || k === "tank", tower = k === "both" || k === "tower", pump = (x, t) => `<circle cx="${x}" cy="38" r="9" fill="#fff" stroke="currentColor" stroke-width="1.6"/><text x="${x}" y="42" text-anchor="middle" style="font-size:11px;fill:currentColor">${t}</text>`;
  return `<svg viewBox="0 0 134 52" aria-hidden="true"><path d="M12 38H124m-6 -5l7 5l-7 5" fill="none" stroke="currentColor" stroke-width="1.6"/>${tower ? '<path d="M102 38V18" stroke="currentColor" stroke-width="1.6"/><rect x="91" y="4" width="22" height="15" rx="3" fill="var(--tint)" stroke="currentColor" stroke-width="1.6"/>' : ""}${pump(12, "I")}${tank ? `<rect x="32" y="28" width="24" height="19" rx="3" fill="var(--tint)" stroke="currentColor" stroke-width="1.6"/>${pump(76, "II")}` : ""}</svg>`;
}
/* ---------- Ліворуч: вихідні дані ---------- */
const list2 = (a) => a.map(ed).join(" і "), actions = (i) => `<div class="actions"><button class="mini" type="button" id="only" data-only="${i}">Його графік</button><button class="mini" type="button" id="copy" data-copy="${i}">Копіювати</button><button class="mini" type="button" id="remove" data-remove="${i}">Прибрати</button></div>`;
const NOW = {
  coef: (c) => `K доб. ${list2([c.kmax, c.kmin])}, α ${list2([c.amax, c.amin])}`,
  season: (c) => `${c.kSum || c.kWin ? `K літній ${ed(c.kSum) || "не задано"}, зимовий ${ed(c.kWin) || "не задано"}` : "сезон не задано"}, душ ${ed(c.netNorm)} л`,
  crash: (c) => ({ "": "не вказано", zero: "технологія зупиняється", own: "свій графік" })[c.crash.mode],
  extra: () => ({ all: `${ed(S.extra.pct)} % від усього водоспоживання`, zones: "відсоток від населення кожної зони", none: "не додаються" })[S.extra.base],
  system: () => R.whole ? `${S.reservoir ? "спільний РЧВ" : "без РЧВ"}, зон: ${S.zones.length}` : SYSTEMS[R.system][0],
  zones: () => S.zones.length > 1 ? `${S.zones.length}: ${S.zones.map((z) => z.name).join(", ")}` : "одна на всю систему",
  year: () => { const y = C.year(S, R.items); return `${v(y.total)} м³${y.full ? "" : ", не всі складові"}`; },
  first: () => stationNow(S.first, FIRST),
  second: () => R.whole ? "окремо для кожної зони" : stationNow(second(), SECOND),
  fire: () => R.fire.ok ? `${v1(R.fire.q)} л/с, ${S.fire.time} год` : "бракує даних",
  tank: () => S.tank.single === null ? "не вказано" : S.tank.single ? `один, ${S.tank.length == null ? "довжини не задано" : `${n(S.tank.length)} м`}, аварія ${S.tank.repair ? `${ed(S.tank.repair)} год` : "без тривалості"}` : "два і більше",
  special: () => `${S.tank.contact == null ? "контакт не задано" : `контакт ${ed(S.tank.contact)} хв`}, ${S.tank.quake == null ? "сейсмічність не вказано" : S.tank.quake ? `${S.tank.quake} балів` : "несейсмічний район"}`,
};
const stationNow = (m, names) => `${(names[m.mode] ?? SECOND[m.mode]).split(",")[0].toLowerCase()}${m.mode === "hours" ? `, ${m.on}:00–${to24(m.off)}` : m.mode === "two" ? `, малий ${m.from}:00–${to24(m.to)}` : m.mode === "multi" ? `, ${steps3(m.steps.length)}` : m.mode === "smooth" ? `, ${steps3(m.n)}` : ""}`;
const FORM = {
  homes: (c, p) => `<div class="fields">${num(`${p}.people`, "Жителів", 1, 1e7)}${num(`${p}.norm`, "Норма, л/добу", 1, 1000)}${S.extra.base === "zones" ? num(`${p}.extra`, "Невраховані, %", 0, 100) : ""}${pick(`${p}.graph`, "Графік", [["auto", "Найближчий"], ...C.GRAPH_K.map((k) => [k, `Для K = ${ed(k)}`]), ["own", "Свій, 24 частки"]])}</div>${c.graph === "own" ? `<div class="field"><label for="paste">Вставте 24 числа з Excel або впишіть нижче</label><input id="paste" data-paste="${p}.own" placeholder="1,5  1,5  1,5 …"></div><div class="own">${c.own.map((x, h) => `<div><label for="${p}.own.${h}">${hr(h)}, %</label>${cell(`${p}.own.${h}`, hr(h))}</div>`).join("")}</div>` : ""}<div class="box" id="kbox"></div>
${more("coef", "Коефіцієнти", NOW.coef(c), `<div class="fields">${num(`${p}.kmax`, "K<sub>доб.max</sub>, 1,1–1,3", 1, 2)}${num(`${p}.kmin`, "K<sub>доб.min</sub>, 0,7–0,9", 0.1, 1)}${num(`${p}.amax`, "α<sub>max</sub>, 1,2–1,4", 1, 2)}${num(`${p}.amin`, "α<sub>min</sub>, 0,4–0,6", 0.1, 1)}${pick(`${p}.betaBy`, "β за кількістю жителів", [["system", "усієї зони водопостачання"], ["own", "лише цієї забудови, як у книзі"]], "two")}${pick("beta", "β між рядками табл. 2", [["mid", "лінійна інтерполяція"], ["low", "табличне, менша чисельність"], ["high", "табличне, більша чисельність"]], "two")}</div>`)}`,
  plant: (c, p) => `<div class="fields">${pick(`${p}.count`, "Змін на добу", [1, 2, 3].map((x) => [x, x]))}${pick(`${p}.len`, "Тривалість зміни", [[7, "7 год"], [8, "8 год"], [12, "12 год"]])}<div class="field"><label for="${p}.start">Початок першої</label>${time(`${p}.start`, "Початок першої зміни")}</div>${pick(`${p}.mode`, "Вода на технологію", [["even", "Рівномірно"], ["own", "За графіком"]])}</div>
${c.shifts.map((_, s) => { const a = (C.clock(c.start) ?? 480) + s * c.len * 60, q = `${p}.shifts.${s}`; return `<div class="shift"><p>${s + 1} зміна, ${hh(a % 1440)}–${hh((a + c.len * 60) % 1440)}</p>${c.mode === "own" ? "" : num(`${q}.tech`, "Технічна, м³") + num(`${q}.pot`, "Питна, м³")}${num(`${q}.cold`, "Холодні цехи, осіб")}${num(`${q}.hot`, "Гарячі цехи, осіб")}${num(`${q}.nets`, "Душових сіток")}</div>`; }).join("")}
${c.mode === "own" ? periods(`${p}.periods`, "м³/год") : check(`${p}.techOwn`, "Технічна вода з окремого джерела, у спільний графік не додавати")}
${more("season", "Сезон і душ", NOW.season(c), `<div class="fields">${num(`${p}.kSum`, "K літній", 0.5, 3, 'data-empty placeholder="не задано"')}${num(`${p}.kWin`, "K зимовий", 0.1, 2, 'data-empty placeholder="не задано"')}${num(`${p}.netNorm`, "Л на душову сітку за зміну", 1, 5000, "", "two")}${pick(`${p}.hotBy`, "Гарячі цехи за годинами", [["book", "довідковий профіль книги"], ["six", "рівномірно 6 год, ДБН-64"]], "two")}</div>`)}${S.tank.single ? more("crash", "Аварійний графік", NOW.crash(c), `<div class="fields">${pick(`${p}.crash.mode`, "Технологія під час аварії водоводу", [["", "Не вказано"], ["zero", "Зупиняється, води не треба"], ["own", "За аварійним графіком"]], "two")}</div>${c.crash.mode === "own" ? periods(`${p}.crash.periods`, "м³/год") : ""}`) : ""}`,
  building: (c, p) => { const i = S.consumers.indexOf(c); return `${c.newer ? `<div class="box warn"><b>У проєкті вже редакція ${c.newer.revision}.</b> Середня доба: було ${v(c.peaks.QT)}, стало ${v(C.readBuilding(c.newer).peaks.QT)} м³.<div class="actions"><button class="mini" type="button" id="renew" data-renew="${i}">Оновити</button><button class="mini" type="button" id="keep" data-keep="${i}">Лишити редакцію ${c.revision}</button></div></div>` : ""}
<p class="cap">«${esc(c.from)}», редакція ${esc(c.revision)}. Норми, людей і зміни змінюють у самому розрахунку будівлі.</p>
<div class="fields">${pick(`${p}.base`, "Яку добу брати в баланс", [["QT", `Середню, ${v(c.peaks.QT)} м³`], ...(c.parts.some((x) => x.residents) ? [["QTK", "Середню · K доб.max для мешканців"]] : []), ...(c.peaks.Qmax ? [["Qmax", `Найбільшу, ${v(c.peaks.Qmax)} м³`]] : [])], "two")}${c.base === "QTK" ? num(`${p}.kmax`, "K<sub>доб.max</sub>, 1,1–1,3", 1, 2) : ""}</div><div class="box warn" id="twice" hidden></div>
<div>${c.parts.map((x, k) => `<div class="part"><label class="check"><input type="checkbox" id="${p}.parts.${k}.on" data-path="${p}.parts.${k}.on"${x.on ? " checked" : ""}><span>${esc(x.name)}<small>${[x.count !== null ? `${esc(x.unit)}: ${n(x.count)}` : "", x.norm ? `по ${ed(x.norm)} л` : "", C.hasTimes(x) ? x.events.map((e) => `${hh(e.start)}–${(e.start + e.length) % 1440 ? hh(e.start + e.length) : "24:00"}`).join(", ") : "без годин"].filter(Boolean).join(", ")}</small></span></label>${pick(`${p}.parts.${k}.graph`, "", partGraphs(x))}${x.graph === "own" ? periods(`${p}.parts.${k}.periods`, "м³/год") : ""}</div>`).join("")}</div>`; },
  water: (c, p) => `<div class="fields">${num(`${p}.area`, "Площа, м²", 1, 1e8)}${num(`${p}.norm`, "Норма, л/м²", 0.1, 50)}${num(`${p}.times`, "Поливів на добу", 1, 10)}</div>${periods(`${p}.spans`, "")}${check(`${p}.local`, "Вода з місцевого джерела, у спільний графік не додавати")}<div class="box" id="wbox"></div>`,
  object: (c, p) => `<div class="fields">${num(`${p}.volume`, "Найбільша доба, м³", 0, 1e6)}${num(`${p}.avg`, "Середня доба, м³", 0, 1e6, 'data-empty placeholder="не задано"')}${pick(`${p}.kind`, "Графік", [...Object.entries(C.OBJECTS).map(([k, x]) => [k, x[0]]), ["own", "Свій графік"]])}</div>${c.kind === "own" ? periods(`${p}.periods`, "м³/год") + '<p class="cap">Проміжки задають лише розподіл, його зведено до добової витрати.</p>' : ""}`,
};
const amount = (c) => { const x = itemOf(c); return x ? x.max.value > 0 || !x.sepMax ? `<b>${v(x.max.value)}</b> <small>м³/добу</small>` : "<small>окреме джерело</small>" : "<small>не враховано</small>"; };
function renderItems() {
  $("items").innerHTML = S.consumers.map((c, i) => { const p = `consumers.${i}`, open = U.open === i; return `<div class="item${c.on ? "" : " off"}"><button type="button" id="open${i}" data-open="${i}" aria-expanded="${open}">${dotOf(c)}<span>${esc(c.name)}</span><span id="v${i}">${amount(c)}</span></button>${open ? `<div class="body"><div class="field"><label for="${p}.name">Назва</label><input id="${p}.name" data-path="${p}.name" data-text maxlength="60" value="${esc(c.name)}"></div>${FORM[c.type](c, p)}<div class="notes2" id="notes"></div>${S.zones.length > 1 ? `<div class="fields">${pick(`${p}.zone`, "Зона водопостачання", S.zones.map((z, k) => [k, esc(z.name)]), "two")}</div>` : ""}${"ownTank" in c ? check(`${p}.ownTank`, "Має власну ємність") + (c.ownTank ? `<div class="fields">${num(`${p}.ownInfo.volume`, "Об’єм, м³", 0, 1e6, EMPTY)}${pick(`${p}.ownInfo.role`, "Призначення", [["", "Не вказано"], ["reg", "регулювальна"], ["other", "пожежна, інша"]])}</div>` : "") : ""}${check(`${p}.on`, "Враховувати в розрахунку")}${actions(i)}</div>` : ""}</div>`; }).join("");
}
// Ступені вручну: година початку й частка доби за годину. Ступінь діє до початку наступного.
function stepsEditor(p, least) {
  const list = get(`${p}.steps`), used = list.map((x) => x.from);
  return `<div class="steps-edit"><div class="stp cap"><span>Ступінь з</span><span>% доби за год</span><span></span><span></span></div>${list.map((x, i) => `<div class="stp"><select id="${p}.steps.${i}.from" data-path="${p}.steps.${i}.from" aria-label="Початок ступеня ${i + 1}">${[...Array(24).keys()].filter((h) => h === x.from || !used.includes(h)).map((h) => `<option value="${h}"${h === x.from ? " selected" : ""}>${h}:00</option>`).join("")}</select>${cell(`${p}.steps.${i}.share`, `Подача ступеня ${i + 1}, % доби за годину`)}<span class="cap" id="${p}.now.${i}"></span>${list.length > least ? `<button class="x" type="button" data-cutstep="${p}.${i}" aria-label="Прибрати ступінь">×</button>` : "<span></span>"}</div>`).join("")}<p class="cap" id="${p}.sum"></p><div class="actions">${list.length < 6 ? `<button class="mini" type="button" data-addstep="${p}">+ Ступінь</button>` : ""}<button class="mini" type="button" data-fix="${p}">Звести до 100 %</button></div></div>`;
}
function station(p, modes, least) {
  const m = get(p); let more2 = "";
  if (m.mode === "hours") more2 = pick(`${p}.on`, "Працює з", hours()) + pick(`${p}.off`, "до", hours(true));
  if (m.mode === "two") more2 = pick(`${p}.from`, "Малий ступінь з", hours()) + pick(`${p}.to`, "до", hours(true)) + num(`${p}.share`, "Малий ступінь, % доби за годину", 0, 4.16, "", "two");
  if (m.mode === "smooth") more2 = pick(`${p}.n`, "Ступенів", [2, 3, 4, 5, 6].map((x) => [x, x])) + pick(`${p}.min`, "Ступінь не коротший", [1, 2, 3, 4].map((x) => [x, `${x} год`])) + num(`${p}.cap`, "Подача не більша, м³/год", 0.001, 1e6, 'data-empty placeholder="без межі"') + num(`${p}.low`, "Q<sub>min</sub>, найменша подача", 0, 1e6, 'data-empty placeholder="не задано"') + pick(`${p}.lowBy`, "Одиниця Q<sub>min</sub>", [["m3", "м³/год"], ["pct", "% середньогодинної"]]) + pick(`${p}.goal`, "Критерій", goals(), "two");
  return `<div class="fields">${pick(`${p}.mode`, "Режим подачі", Object.entries(modes), "two")}${more2}</div>${m.mode === "multi" ? stepsEditor(p, least) : ""}${m.mode === "own" ? periods(`${p}.periods`, "м³/год") + '<p class="cap">Проміжки задають лише розподіл, його зведено до добової витрати.</p>' : ""}${m.mode === "smooth" ? `<div class="box warn" id="failed" hidden></div><div class="actions"><button class="mini" type="button" id="toManual" data-manual>Змінити вручну</button></div>` : ""}${p !== "first" && (m.mode === "two" || m.mode === "multi") ? '<div class="actions"><button class="mini" type="button" id="seed" data-seed>Підібрати програмою</button></div>' : ""}`;
}
const PLACES = [["in", "у самому пункті"], ["out", "поза пунктом"], ["line", "групова, одна нитка"], ["none", "немає в схемі"], ["", "не вказано"], [1, "I, вручну"], [2, "II, вручну"], [3, "III, вручну"]];
const EMPTY = 'data-empty placeholder="не задано"', ROMAN = { 1: "I", 2: "II", 3: "III" }, textField = (p, label, cls = "two") => `<div class="field ${cls}"><label for="${p}">${label}</label><input id="${p}" data-path="${p}" data-text maxlength="120" value="${esc(get(p))}"></div>`;
const inZone = (z) => R.zones[z], zoneButtons = (text) => `<p class="cap">${text}</p><div class="actions">${S.zones.map((z, i) => `<button class="mini" type="button" data-scope="${i}">${esc(z.name)}</button>`).join("")}</div>`;
// Пожежа: забудова за зонами, підприємства окремо, далі поповнення РЧВ і спосіб зберігання запасу в башті.
function fireForm() {
  const f = S.fire, plants = S.consumers.map((c, i) => [c, i]).filter(([c]) => c.type === "plant" && c.on !== false), folk = people(), many = S.zones.length > 1, out = plants.filter(([c]) => c.fire.place === "out").length;
  const towns = S.zones.map((z, i) => inZone(i).people ? pick(`zones.${i}.high`, many ? `Забудова, ${esc(z.name)}` : "Забудова", [["null", "Не вказано"], ["false", "До двох поверхів"], ["true", "Три й вище"]], many ? "two" : "") : "").join("");
  return `<div class="fields">${towns}${folk ? num("fire.inner", "Внутрішнє, забудова, л/с", 0, 200, EMPTY) : ""}${pick("fire.time", "Тривалість гасіння", [["null", "Не вказано"], [3, "3 години"], [2, "2 години"]])}</div>
${plants.map(([c, i]) => { const p = `consumers.${i}.fire`; return `<h3 class="sub">${esc(c.name)}</h3><div class="fields">${folk ? pick(`${p}.place`, "Де підприємство", [["", "Не вказано"], ["in", "у межах населеного пункту"], ["out", "поза межами"]], "two") : ""}${num(`${p}.outer`, "Зовнішнє, л/с, табл. 5–6", 0, 500, EMPTY)}${num(`${p}.inner`, "Внутрішнє, л/с", 0, 500, EMPTY)}${!folk || c.fire.place === "out" ? num(`${p}.area`, "Площа, га", 0.01, 1e5, EMPTY) : ""}${c.fire.area > 150 && (!folk || c.fire.place === "out") ? num(`${p}.twin`, "Друга будівля, л/с разом", 0, 500, 'data-empty placeholder="як перша"') : ""}</div>`; }).join("")}
${out > 1 || (!folk && plants.length > 1) ? `<div class="fields">${num("fire.custom", "На всі пожежі за технічними умовами, л/с", 0, 2000, EMPTY, "two")}</div>` : ""}
${S.zones.map((z, i) => z.tower ? `<h3 class="sub">Запас у башті${many ? `, ${esc(z.name)}` : ""}</h3><div class="fields">${pick(`zones.${i}.full`, "Скільки зберігати", [["false", "10 хвилин, п. 13.1.5"], ["true", "повний об’єм за технічними умовами"]], "two")}${z.full ? textField(`zones.${i}.why`, "Підстава: номер і дата технічних умов") : ""}</div>` : "").join("")}
${S.reservoir && many ? `<h3 class="sub">Спільний РЧВ</h3><div class="fields">${pick("fire.share", "Пожежний запас попередньо за", [["max", "більшим із двох сценаріїв"], ["all", "населенням усіх зон разом"], ["zones", "сумою окремих зон"]], "two")}</div>` : ""}
${S.reservoir ? `<h3 class="sub">Поповнення РЧВ під час пожежі</h3><p class="cap">Категорія кожного елемента, п. 8.4:</p>${Object.entries(C.PATH).map(([k, name]) => `<div class="elem"><label for="fire.path.${k}">${name}</label>${pick(`fire.path.${k}`, "", PLACES)}</div>`).join("")}<div class="fields">${R.fire.back?.doubt || f.source || Object.values(f.path).some((x) => x > 0) ? textField("fire.source", "Підстава для категорії: генплан, норма") : ""}${num("fire.supply", "Гарантована подача в РЧВ, м³/год", 0, 1e6, EMPTY, "two")}</div>${check("fire.okSource", "Джерело, водопідготовка й насоси це забезпечать")}${check("fire.okPipes", "Водоводи й арматура до РЧВ це пропустять")}${check("fire.okTime", "Подача дійде саме до цієї ємності весь час пожежі")}${check("fire.refill", "Враховувати поповнення")}<p class="cap" id="refillNow"></p>` : ""}`;
}
function yearForm() {
  const month = ["січень", "лютий", "березень", "квітень", "травень", "червень", "липень", "серпень", "вересень", "жовтень", "листопад", "грудень"].map((x, i) => [i + 1, x]), span = (p, label) => `<div class="cal"><span>${label}</span>${[0, 1].map((k) => `<select id="${p}.${k}" data-path="${p}.${k}" aria-label="${label}, ${k ? "до" : "з"}">${month.map(([a, b]) => `<option value="${a}"${get(`${p}.${k}`) === a ? " selected" : ""}>${b.slice(0, 3)}</option>`).join("")}</select>`).join("")}</div>`;
  return `<div class="fields">${num("year.number", "Рік", 2000, 2100)}</div><p class="cap">Дні тижня від понеділка: 5 означає пн–пт. Свята й зупинки вписуйте так: 01.01; 10.07–24.07</p><div class="calhead cap"><span>Споживач</span><span>з</span><span>до</span><span>днів</span></div>${S.consumers.map((c, i) => { if (c.on === false) return ""; c.cal ??= { from: 1, to: 12, week: 7 }; const p = `consumers.${i}.cal`, sel = (k, list) => `<select id="${p}.${k}" data-path="${p}.${k}" aria-label="${esc(c.name)}, ${{ from: "з місяця", to: "до місяця", week: "днів на тиждень" }[k]}">${list.map(([a, b]) => `<option value="${a}"${c.cal[k] === a ? " selected" : ""}>${b}</option>`).join("")}</select>`, m3 = month.map(([a, b]) => [a, b.slice(0, 3)]); return `<div class="cal four"><span>${esc(c.name)}</span>${sel("from", m3)}${sel("to", m3)}${sel("week", [7, 6, 5, 4, 3, 2, 1].map((x) => [x, x]))}<input id="${p}.stops" data-path="${p}.stops" data-text data-stops maxlength="200" placeholder="без зупинок" aria-label="${esc(c.name)}: свята й зупинки" value="${esc(c.cal.stops ?? "")}"></div>`; }).join("")}${S.consumers.some((c) => c.type === "plant") ? `<p class="cap">Коли діють K літній і K зимовий підприємств:</p>${span("year.summer", "Літо")}${span("year.winter", "Зима")}` : ""}`;
}
function renderSystem() {
  const direct = R.direct, many = S.zones.length > 1, z = `zones.${Z()}.second`;
  const tiles = R.whole ? zoneButtons("НС I і РЧВ спільні, а НС II і башта в кожної зони свої. Виберіть зону, щоб їх змінити:") : `<div class="tiles" role="group" aria-label="Схема споруд">${Object.entries(SYSTEMS).map(([k, [a, b]]) => `<button type="button" class="tile" id="sys-${k}" data-system="${k}" aria-pressed="${R.system === k}">${icon(k)}<b>${a}</b><small>${b}</small></button>`).join("")}</div>${many ? '<p class="cap">Башта стосується цієї зони, РЧВ спільний для всіх зон.</p>' : ""}`;
  $("system").innerHTML = more("system", `Схема споруд${R.part ? `, ${esc(R.name)}` : ""}`, NOW.system(), tiles)
  + more("first", "НС I", NOW.first(), station("first", direct ? { ...FIRST, follow: "За споживанням, контрольний варіант" } : FIRST, 2))
  + (direct ? "" : more("second", `НС II${R.part ? `, ${esc(R.name)}` : ""}`, NOW.second(), R.whole ? zoneButtons("Режим НС II задають для кожної зони:") : station(z, SECOND, 3)))
  + more("extra", "Невраховані витрати", NOW.extra(), `<div class="fields">${pick("extra.base", "Відсоток від чого", [["all", "усього водоспоживання, ДБН-74"], ["zones", "населення кожної забудови, як у книзі"], ["none", "не додавати"]], "two")}${S.extra.base === "all" ? num("extra.pct", "Відсоток, 5–20", 0, 100) : ""}</div>${S.extra.base === "all" ? '<p class="cap">Примітка 3 до табл. 1 ДБН-74: 5–10 % на першу чергу, 10–20 % на розрахунковий строк, залежно від міста. Для сіл відсотка там немає, це рішення інженера.</p>' : ""}`)
  + more("fire", "Пожежа", NOW.fire(), fireForm())
  + more("tank", "Водоводи", NOW.tank(), `<div class="fields">${pick("tank.single", "Скільки подають воду", [["null", "Не вказано"], ["false", "Два і більше"], ["true", "Один"]])}${S.tank.single ? num("tank.repair", "Аварія, год (табл. 37)", 1, 72, EMPTY) + num("tank.length", "Довжина лінії, м", 1, 1e6, EMPTY) : ""}</div>${S.tank.single ? `<p class="cap" id="ruleNow"></p>${S.consumers.some((c) => c.type === "plant" && c.on !== false) ? '<p class="cap">Аварійний графік виробництва вводять у полях підприємства.</p>' : ""}` : ""}`)
  + more("special", "Контакт і сейсмічність", NOW.special(), `<div class="fields">${num("tank.contact", "Контакт із хлором, хв", 0, 600, EMPTY)}${pick("tank.quake", "Сейсмічність", [["null", "Не вказано"], [0, "до 6 балів"], [7, "7 балів"], [8, "8 балів"], [9, "9 балів"]])}${S.tank.quake >= 7 ? pick("tank.oneSource", "Джерел водопостачання", [["null", "Не вказано"], ["true", "Одне"], ["false", "Два і більше"]]) : ""}</div><p class="cap">ДБН-74, п. 10.18.7: контакт не менше 30 хв, разом з амонізацією 60. Уведіть 0, якщо контакт не в РЧВ.</p>`)
  + more("year", "Календар року", NOW.year(), yearForm());
  $("zones").innerHTML = more("zones", "Зони водопостачання", esc(NOW.zones()), `${S.zones.map((x, i) => `<div class="zone"><input id="zones.${i}.name" data-path="zones.${i}.name" data-text maxlength="40" aria-label="Назва зони ${i + 1}" value="${esc(x.name)}"><span class="cap" id="zoneNow${i}"></span>${many ? `<button class="x" type="button" data-cutzone="${i}" aria-label="Прибрати зону">×</button>` : ""}</div>`).join("")}<p class="cap">β береться за населенням своєї зони (прим. 1 до табл. 2 ДБН-74). Дві забудови з одним водопостачанням лишайте в одній зоні. Зону споживача вибирають у його полях.</p><div class="actions"><button class="mini" type="button" id="addZone" data-addzone>+ Зона</button></div>`);
}
function stationHints() {
  R.zones.forEach((z, i) => { if ($(`zoneNow${i}`)) $(`zoneNow${i}`).textContent = z.people ? `${n(z.people)} жителів` : `${v(z.total)} м³/добу`; });
  const B = R.fire.back ?? null; if ($("refillNow") && B) $("refillNow").innerHTML = B.used ? "Поповнення враховано, усі умови підтверджено." : `<b>Поповнення не враховано.</b> ${B.why.length ? `Бракує: ${B.why.join("; ")}.` : "Умови підтверджено, але позначку не ввімкнено."}`;
  for (const p of ["first", `zones.${Z()}.second`]) {
    if (!$(`${p}.sum`)) continue; const m = get(p), r = p === "first" ? R.first : R.second;
    m.steps.forEach((x, i) => { const len = r.list.find((y) => y.from === x.from)?.len, q = R.total * x.share / 100; $(`${p}.now.${i}`).textContent = `${len} год, ${v(q)} м³/год`; });
    $(`${p}.sum`).innerHTML = r.open ? `<b class="bad-text">Разом ${n(r.sum, 2)} % доби.</b> Має бути 100 %, інакше об’ємів не пораховано.` : "Разом 100 % доби.";
  }
  if ($("failed")) { $("failed").hidden = !R.second.failed; $("failed").textContent = "За таких обмежень графіка немає. Зменште кількість або тривалість ступенів чи підніміть межу подачі. Поки взято рівномірну подачу."; }
}
// Пояснення під полями вибраного споживача. Оновлюються під час введення, самі поля не перемальовуються.
const thousand = (q) => `${n(q, q < 1 ? 2 : q % 1 ? 1 : 0)} тис.`;
function betaText(x) {
  const [[a, p], [b, q]] = x.near; if (a === b) return `β = <b>${n(x.beta, 3)}</b>, табл. 2, ${thousand(a)} жителів ${src("dbn")}`;
  const how = { mid: `лінійно ${src("eng")}`, low: `узято меншу чисельність ${src("input")}`, high: `узято більшу чисельність ${src("input")}` }[S.beta];
  return `β для ${thousand(x.by / 1000)} жителів: у табл. 2 є <b>${ed(p)}</b> (${thousand(a)}) і <b>${ed(q)}</b> (${thousand(b)}), між ними <b>${n(x.beta, 3)}</b>, ${how}`;
}
const ruleText = () => { const q = R.line.rule; return q ? `Примітка 2 до п. 13.1.6: ${{ true: "додаткового пожежного об’єму не треба", false: "додатковий пожежний об’єм потрібен", null: "перевірити не можна" }[q.exempt]}, ${q.why}.` : ""; };
function renderHints() {
  S.consumers.forEach((c, i) => { $(`v${i}`).innerHTML = amount(c); });
  for (const k of ["system", "zones", "first", "second", "extra", "fire", "tank", "special", "year"]) if ($(`now-${k}`)) $(`now-${k}`).textContent = NOW[k]();
  stationHints();
  if ($("ruleNow")) $("ruleNow").textContent = ruleText();
  const c = S.consumers[U.open], x = c && (itemOf(c) ?? C.consumer(c, R.zones[c.zone]?.people ?? 0, S.extra.base === "zones", S.beta)); if (!x) return;
  for (const k of ["coef", "season", "crash"]) if ($(`now-${k}`)) $(`now-${k}`).textContent = NOW[k](c);
  if ($("kbox")) $("kbox").innerHTML = `${betaText(x)}<br>K = α · β = ${ed(c.amax)} · ${n(x.beta, 3)} = <b>${n(x.k, 2)}</b> ${src("dbn")}<br>Графік має K = <b>${n(x.real, 2)}</b> ${src(c.graph === "own" ? "input" : "book")}, різниця ${n(Math.abs(x.real / x.k - 1) * 100, 1)}\u00a0%.${c.graph === "own" && Math.abs(x.shareSum - 100) > .05 ? ` Сума часток ${n(x.shareSum, 1)} %, зведено до 100 %.` : ""}`;
  if ($("wbox")) { const high = x.w.some((q, h) => q > 0 && !c.local && R.use[h] - q > R.avg); $("wbox").innerHTML = high ? "<b>Частина годин припадає на споживання, більше за середнє.</b> ДБН-74 (п. 6.1.7) каже поливати в інші години." : c.local ? `${v(x.q)} м³ за добу, у спільний водопровід не входить.` : "Години поливу відповідають п. 6.1.7 ДБН-74."; $("wbox").classList.toggle("warn", high); }
  if ($("twice")) { const town = S.consumers.some((q) => q.type === "homes" && q.on !== false); $("twice").hidden = !(x.residents && town); $("twice").innerHTML = `У будівлі ${n(x.residents)} мешканців. Якщо їх уже враховано в забудові, зніміть позначку нижче, інакше воду пораховано двічі.`; }
  $("notes").innerHTML = x.notes.map(([k, t]) => `<p class="note">${src(k === "warn" ? "miss" : k)}<span>${esc(t)}</span></p>`).join("");
}
const readable = (b) => { try { return C.readBuilding(b); } catch (e) { return null; } };
function renderPicker(message = "") {
  const list = (items, kind) => items.map((b, k) => `<button type="button" class="pickrow" id="${kind}${k}" data-sample="${kind}:${k}"><span>${esc(b.title)}<small>редакція ${esc(b.revision)}</small></span><b>${v(readable(b).peaks.QT)} м³</b></button>`).join("");
  $("picker").innerHTML = `<p class="cap">Розрахунки з цього проєкту (умовні), середня доба</p>${list(Object.values(SAMPLES), "sample")}<p class="cap">Або файл вашого проєкту із сайту. Він читається лише у вашому браузері.</p><label class="btn file">Вибрати файл проєкту<input type="file" id="file" accept=".json"></label>${message ? `<p class="box">${message}</p>` : ""}${list(fromFile, "file")}`;
}
function readProject(text) {
  const p = JSON.parse(text).payload, last = new Map(p.revisions.map((r) => [r.id, r]));
  return p.calculations.filter((c) => c.calculatorId === "water-consumption" && !c.trashedAt).flatMap((c) => { const r = last.get(c.currentRevisionId), s = r?.snapshot?.items?.[0]; const b = s?.balance?.entries && { title: String(c.object || c.title || "Будівля").slice(0, 60), revision: Number(r.number) || 1, inputs: s.inputs, balance: s.balance }; return b && readable(b)?.parts.length ? [b] : []; });
}

function flow() {
  const box = (x, name, a, b, tank) => `<g transform="translate(${x} 74)"><rect width="136" height="74" rx="10" fill="${tank ? "var(--tint)" : "#fff"}" stroke="var(--accent)" stroke-width="1.6"/><text x="68" y="20" text-anchor="middle">${name}</text><text class="s" x="68" y="43" text-anchor="middle" style="font-size:19px;stroke:none">${a}</text><text x="68" y="63" text-anchor="middle">${b}</text></g>`, pipe = (a, b) => `<path d="M${a} 111H${b - 8}m0 -6l9 6l-9 6" fill="none" stroke="var(--accent)" stroke-width="2.4"/>`;
  const list = R.part && !R.direct ? [["РЧВ", "спільний", "для всіх зон", 1]] : [["НС I", v(peak(R.pump1)), R.part ? "частка зони" : `м³/год, ${R.hours1} год`]]; if (!R.direct) { if (!R.part) list.push(["РЧВ", vol(R.tank.volume), "м³ регулює", 1]); list.push([R.whole ? "НС II, разом" : "НС II", v(peak(R.pump2)), "м³/год, найбільше"]); } list.push(["Мережа", v(R.max), "м³/год, найбільше"]);
  if ($("pane").clientWidth < 560) {
    // На телефоні схема йде згори вниз, щоб усе було видно без прокручування.
    let o = ""; list.forEach((b, i) => { const y = i * 108; o += `<g transform="translate(0 ${y - 74})">${box(0, ...b)}</g>`; if (i) o += `<path d="M68 ${y - 34}V${y - 8}m-6 0l6 8l6 -8" fill="none" stroke="var(--accent)" stroke-width="2.4"/>`; });
    if (R.hasTower) { const y = (list.length - 1) * 108 - 21; o += `<path d="M68 ${y}H176" stroke="var(--accent)" stroke-width="2.4"/><rect x="176" y="${y - 19}" width="52" height="38" rx="6" fill="var(--tint)" stroke="var(--accent)" stroke-width="1.6"/><path d="M178 ${y - 3}h48" stroke="var(--accent)" stroke-width="1.5"/><text class="s" x="176" y="${y + 38}">Башта ${v(R.tower.volume)} м³</text><text x="176" y="${y + 55}">регулює${R.fire.tower ? `, ще ${v(R.fire.tower)} пожежний` : ""}</text>`; }
    return `<svg class="flow" viewBox="-2 -2 330 ${list.length * 108 - 28}" role="img" aria-label="Схема подачі води">${o}</svg>`;
  }
  const step = R.direct ? 250 : 186, x0 = (820 - (list.length - 1) * step - 136) / 2; let o = ""; list.forEach((b, i) => { const x = x0 + i * step; o += box(x, ...b); if (i) o += pipe(x - step + 136, x); });
  if (R.hasTower) { const x = x0 + (list.length - 1) * step - (step - 136) / 2; o += `<path d="M${x} 111V46" stroke="var(--accent)" stroke-width="2.4"/><rect x="${x - 26}" y="8" width="52" height="38" rx="6" fill="var(--tint)" stroke="var(--accent)" stroke-width="1.6"/><path d="M${x - 24} 24H${x + 24}" stroke="var(--accent)" stroke-width="1.5"/><text class="s" x="${x + 36}" y="24">Башта ${v(R.tower.volume)} м³</text><text x="${x + 36}" y="41">регулює${R.fire.tower ? `, ще ${v(R.fire.tower)} пожежний` : ""}</text>`; }
  return `<div class="scroll"><svg class="flow" viewBox="0 ${R.hasTower ? 0 : 66} 820 ${R.hasTower ? 156 : 90}" role="img" aria-label="Схема подачі води">${o}</svg></div>`;
}
function cases() {
  const F = R.fire, dir = R.whole ? () => "за зонами" : R.hasTower ? (h) => { const d = R.pump2[h] - R.use[h]; return Math.abs(d) < .05 ? "не працює" : d > 0 ? `приймає ${v1(d / 3.6)}` : `віддає ${v1(-d / 3.6)}`; } : (h) => R.gap[h] < -.05 ? `башти немає, бракує ${v1(-R.gap[h] / 3.6)}` : R.gap[h] > .05 ? `башти немає, зайвого ${v1(R.gap[h] / 3.6)}` : "башти немає", t = R.pump2.map((q, h) => q - R.use[h]), th = t.indexOf(peak(t));
  return [["MAXD-HMAX", "Найбільша година найбільшої доби", hr(R.maxHour), R.max / 3.6, dir(R.maxHour)], ["MAXD-HAVG", "Середня година найбільшої доби", "", R.avg / 3.6, ""], ["MAXD-HMIN", "Найменша година найбільшої доби", hr(R.minHour), R.min / 3.6, dir(R.minHour)], ["MAXD-FIRE", "Найбільша година й пожежа", hr(R.maxHour), F.ok && !R.direct ? R.max / 3.6 + (F.qNet ?? F.q) : null, F.ok ? R.direct ? "гасіння не з мережі" : "" : "бракує даних про пожежу"], ...(R.hasTower && t[th] > .05 ? [["MAXD-FILL", "Найбільше надходження в башту", hr(th), R.use[th] / 3.6, dir(th)]] : []),
    ["AVGD-HAVG", "Середня година середньої доби", "", R.day.avg.full ? R.day.avg.value / 24 / 3.6 : null, R.day.avg.full ? "" : "середню добу визначено не для всіх"], ["MIND-HMIN", "Найменша година найменшої доби", "", R.least === null ? null : R.least / 3.6, R.least === null ? "немає способу для підприємства" : "лише забудова"]];
}
function issues() {
  const out = []; R.items.forEach((x) => x.notes.forEach(([k, t]) => out.push([k === "warn" ? "miss" : k, x.c.name, t, S.consumers.indexOf(x.c)])));
  if (S.extra.base === "all") out.push(["guess", "Невраховані витрати", "Відсоток залежить від категорії міста й черги будівництва, їх вибирає інженер. Для сіл ДБН відсотка не дає.", "extra"]);
  if (S.extra.base === "zones" && R.people) out.push(["book", "Невраховані витрати", "Відсоток узято від населення, як у книзі. За ТЗ 0.6 його беруть від усього водоспоживання.", "extra"]);
  if (S.beta === "mid" && R.items.some((x) => x.near && x.near[0][0] !== x.near[1][0])) out.push(["eng", "Коефіцієнт β", "Між рядками табл. 2 ДБН-74 його знайдено лінійною інтерполяцією. ДБН цього правила не дає.", S.consumers.findIndex((c) => c.type === "homes")]);
  for (const z of R.whole ? R.zones : [R]) { const p = z.peak, at = R.many ? `, ${z.name}` : ""; if (p.status === "less") out.push(["check", `Пікова перевірка${at}`, `П. 13.1.2 не виконано: о ${hr(p.hour)} потрібно ${v(p.need)}, подача ${v(p.give)} м³/год.`, "second"]); if (p.status === "more") out.push(["check", `Пікова перевірка${at}`, `У годину максимуму подача більша на ${v(p.diff)} м³/год. Потрібно оцінити тиск і регулювання.`, "second"]); for (const m of p.marked) out.push([m.ok ? "check" : "miss", m.name, m.ok ? "Своя ємність: перевірити за її схемою наповнення." : "Своя ємність не підтверджена: потрібні об’єм і призначення.", S.consumers.findIndex((c) => c.name === m.name)]); }
  S.zones.forEach((z, i) => { if (z.tower && z.full && !String(z.why).trim()) out.push(["miss", "Повний запас у башті", `${R.many ? `${z.name}: ` : ""}немає підстави, тому показано 10-хвилинний запас.`, "fire"]); });
  if (S.reservoir && S.fire.refill && R.fire.back && !R.fire.back.used) out.push(["miss", "Поповнення РЧВ", `Не враховано. Бракує: ${R.fire.back.why.join("; ")}.`, "fire"]);
  if (isOpen()) out.push(["miss", "Ступені насосів", "Подача за добу не дорівнює споживанню, об’ємів не пораховано.", R.first.open ? "first" : "second"]);
  if (!R.whole && !R.direct && second().mode === "smooth" && !R.second.failed) out.push(["eng", "НС II", `Графік запропонувала програма, критерій: ${GOALS[goalOf()]}. Інженер підтверджує або змінює.`, "second"]);
  if (!R.hasTower && !R.matched && !isOpen()) out.push(["check", "Схема без башти", `У деякі години бракує до ${v(R.lack.max)} м³/год. Потрібна перевірка тиску й мережі.`, "second"]);
  if (R.direct) out.push(["check", "Пряма подача без РЧВ", "Потрібне технічне обґрунтування режиму джерела й насосів.", "system"]);
  if (R.fire.need.length) out.push(["miss", "Пожежа", `Запас не пораховано. Потрібно: ${R.fire.need.join("; ")}.`, "fire"]); else out.push(["guess", "Пожежа", "Алгоритм попередній, його ще звіряють із ДБН (розділ 14 ТЗ).", "fire"]);
  if (S.tank.single === null) out.push(["miss", "Аварійний запас", "Не вказано, скільки водоводів подає воду.", "tank"]); else if (S.tank.single) {
    if (!S.tank.repair) out.push(["miss", "Аварійний запас", "Для одного водоводу потрібен час ліквідації аварії, таблиця 37 ДБН-74.", "tank"]);
    if (R.line.missing.length) out.push(["miss", "Аварійний графік виробництва", `Не вказано: ${R.line.missing.join(", ")}. Без нього аварійний об’єм неповний.`, S.consumers.findIndex((c) => c.name === R.line.missing[0])]);
    out.push([R.line.rule.exempt === null ? "miss" : "check", "Додатковий пожежний об’єм", `${ruleText()}${R.line.rule.exempt ? "" : " У суму РЧВ не входить, сумісність з основним не підтверджено."}`, "tank"]);
  }
  if (R.fire.shared) out.push(["check", "Спільний РЧВ кількох зон", "Пожежний запас потребує нормативного підтвердження, показано два сценарії.", "fire"]);
  if (S.tank.contact == null || S.tank.quake == null) out.push(["miss", "Контакт і сейсмічність", "Не вказано час контакту з хлором або сейсмічність району.", "special"]);
  out.push(["guess", "НС I", "Поповнення пожежного запасу в подачі ще не враховано (ДБН-74, п. 8.8).", "first"]);
  return out;
}
/* ---------- Праворуч: значення й графік. Полів введення тут немає ---------- */
function renderSum() {
  const box = (name, value, unit, main) => `<div class="card${main ? " main" : ""}"><span>${name}</span><b>${value}</b><small>${unit}</small></div>`;
  $("scope").hidden = !R.many; if (R.many) $("scope").innerHTML = `<span class="cap">Показати:</span><div class="seg" role="group" aria-label="Зона водопостачання">${[["all", "Уся система"], ...S.zones.map((z, i) => [i, z.name])].map(([k, x]) => `<button type="button" id="scope-${k}" data-scope="${k}" aria-pressed="${(R.whole ? "all" : R.zone) === k}">${esc(x)}</button>`).join("")}</div>`;
  $("sum").innerHTML = box("Найбільша доба", v(R.total), "м³", 1) + box("Середня доба", R.day.avg.full ? v(R.day.avg.value) : "—", R.day.avg.full ? "м³" : "не визначено") + box(`Найбільша година, ${hr(R.maxHour)}`, v(R.max), `м³, або ${v1(R.max / 3.6)} л/с`) + box("K годинної нерівномірності", n(R.k, 2), "спільний");
}
function renderGraph() {
  const all = layers(), only = U.hide.length ? all.filter((l) => !U.hide.includes(l.id)) : all;
  for (const b of document.querySelectorAll("[data-view]")) b.setAttribute("aria-pressed", b.dataset.view === U.view);
  for (const b of document.querySelectorAll("[data-unit]")) b.setAttribute("aria-pressed", b.dataset.unit === U.unit);
  $("units").hidden = U.view === "sum"; $("graph").style.height = U.view === "bal" ? `${balanceHeight()}px` : "";
  const whole = only.length === all.length || U.view === "sum" || U.view === "bal", lines = (U.view === "stack" ? "" : lg("use", "споживання")) + (whole ? (R.direct ? "" : lg("two", R.whole ? "НС II, разом" : "НС II")) + (showFirst() ? lg("one", "НС I") : "") : "");
  $("legend").innerHTML = (U.view === "stack" ? all.map((l) => `<button type="button" class="chip" id="hide-${l.id}" data-hide="${l.id}" aria-pressed="${!U.hide.includes(l.id)}" title="Показати або сховати на графіку"><i class="dot" style="background:${l.color}"></i>${esc(l.name)}</button>`).join("") : "") + lines
    + (whole ? "" : `<span class="only">${U.view === "book" ? `Показано: ${only.map((l) => esc(l.name)).join(", ") || "нікого"}. ` : ""}<button class="mini" type="button" id="showAll" data-all>Показати всіх</button></span>`);
  const notes = [];
  if (U.view === "sum" && !R.whole) notes.push(R.hasTower ? `Відхилення a₁ і a₂ разом дають об’єм башти: ${n(R.total ? R.tower.volume / R.total * 100 : 0, 2)} % доби, або ${v(R.tower.volume)} м³.` : `Відхилення a₁ і a₂ разом: ${n(R.total ? R.net.volume / R.total * 100 : 0, 2)} % доби, або ${v(R.net.volume)} м³. Башти немає, покрити їх нічим.`);
  if (U.view === "bal" && !R.fire.ok) notes.push(`Пожежного запасу не показано: бракує даних. ${change("fire", "Ввести дані")}`);
  if (U.view === "bal" && R.whole) notes.push("Башти й погодинну різницю видно в кожній зоні.");
  for (const z of R.whole ? R.zones : [R]) { const p = z.peak; if (["ok", "less", "more"].includes(p.status)) notes.push(`Пік, п. 13.1.2${R.whole ? `, ${esc(z.name)}` : ""}: ${hr(p.hour)} год, треба ${v(p.need)}, подача ${v(p.give)} м³/год ${badge(p.status)}`); }
  $("under").innerHTML = notes.map((x) => `<span>${x}</span>`).join("");
  drawMain();
}
const change = (k, text) => `<button class="linkish" type="button" data-go="${k}">${text}</button>`;
const row = (a, b, t) => `<div class="row${t ? " t" : ""}"><span>${a}</span><b>${b}</b></div>`;
const NONE = '<span class="none">не визначено</span>';
function useTab() {
  const all = layers(), top = peak(all.map((l) => sum(l.hours))) || 1;
  return `<div class="shares">${all.map((l) => { const q = sum(l.hours); return `<span>${esc(l.name)}</span><i style="width:${q / top * 100}%;background:${l.color}"></i><b>${v(q)} м³, ${n(q / R.total * 100, 1)} %</b>`; }).join("")}</div>`;
}
// Добовий баланс і відомості підприємств: на всю ширину, під даними й результатом.
function renderDay() {
  const total = (d) => d.full ? v(d.value) : d.value > 0 ? `${v(d.value)}*` : NONE, sep = sum(R.items.map((x) => x.sepMax));
  const td = (l) => `<td class="n" data-l="Середня">${dayCell(l, "avg")}</td><td class="n" data-l="Найбільша">${dayCell(l, "max")}</td><td class="n" data-l="Найменша">${dayCell(l, "min")}</td>`, tot = (x) => `<td class="n" data-l="Середня">${total(x.avg)}</td><td class="n" data-l="Найбільша">${total(x.max)}</td><td class="n" data-l="Найменша">${total(x.min)}</td>`;
  const tag = (l) => `<td>${src(l.src)}</td><td class="how">${esc(l.how).replace(/(літ \d+)\.(\d)/, "$1,$2")}</td>`, kind = (l) => l.sep ? " <small>(окреме джерело)</small>" : "";
  $("day").innerHTML = `<h2>Добовий баланс, м³${R.part ? `: ${esc(R.name)}` : ""}</h2>${R.whole ? `<h3>За зонами водопостачання</h3>${zoneTable()}<h3>За споживачами</h3>` : ""}<div class="scroll"><table class="stack balance"><thead><tr><th>Складова</th><th class="n">Середня</th><th class="n">Найбільша</th><th class="n">Найменша</th><th>Звідки</th><th>Як пораховано</th></tr></thead><tbody>${R.items.map((x) => x.lines.length > 1 ? `<tr class="group"><td>${dotOf(x.c)}${esc(x.c.name)}</td>${tot(x)}<td></td><td></td></tr>${x.lines.map((l) => `<tr class="sub${l.sep ? " sep" : ""}"><td>${esc(l.name)}${kind(l)}</td>${td(l)}${tag(l)}</tr>`).join("")}` : x.lines.map((l) => `<tr class="group${l.sep ? " sep" : ""}"><td>${dotOf(x.c)}${esc(x.c.name)}${kind(l)}</td>${td(l)}${tag(l)}</tr>`).join("")).join("")}${R.extra ? `<tr class="group"><td>${dot("extra")}Невраховані витрати, ${ed(S.extra.pct)} %</td><td class="n" data-l="Середня">${v(R.extra.avg)}</td><td class="n" data-l="Найбільша">${v(R.extra.max)}</td><td class="n" data-l="Найменша">${v(R.extra.min)}</td><td>${src("guess")}</td><td class="how">від усього водоспоживання, прим. 3 до табл. 1 ДБН-74</td></tr>` : ""}<tr class="total"><td>Разом у спільному водопроводі</td><td class="n" data-l="Середня">${total(R.day.avg)}</td><td class="n" data-l="Найбільша">${total(R.day.max)}</td><td class="n" data-l="Найменша">${total(R.day.min)}</td><td></td><td></td></tr></tbody></table></div>
${[R.day.avg, R.day.min].some((d) => !d.full) ? '<p class="cap">* Без складових, для яких джерело не дає способу визначити цю добу.</p>' : ""}${sep ? `<p class="cap">З окремих джерел за найбільшу добу: ${v(sep)} м³. У суму не входить.</p>` : ""}
${R.items.filter((x) => x.c.type === "plant").map(plantTable).join("")}`;
}
// Відомість підприємства: показники рядками, зміни стовпцями.
function plantTable(x) {
  const c = x.c, own = c.mode === "own", K = c.kSum, sh = c.shifts.map((s) => { const house = s.cold * .025 + s.hot * .045, wash = s.nets * c.netNorm / 1000, t = own ? 0 : s.tech + s.pot; return { ...s, house, wash, avg: K ? t + house + wash : null, summer: t * (K ?? 1) + house + wash, winter: K && c.kWin ? t * c.kWin + house + wash : null }; });
  const rows = [["Холодні цехи, осіб", "cold", n], ["Гарячі цехи, осіб", "hot", n], ["Душових сіток", "nets", (q) => ed(Math.round(q * 100) / 100)], ...(own ? [] : [["Технічна вода", "tech", v], ["Питна на технологію", "pot", v]]), ["Господарсько-питні потреби", "house", v], ["Душі", "wash", v], ...(own ? [] : [["Разом, середня за рік", "avg", v, 1], ["Разом, літо", "summer", v, 1], ["Разом, зима", "winter", v, 1]])];
  return `<h3>${esc(c.name)} за змінами, м³</h3><div class="scroll"><table><thead><tr><th>Показник</th>${sh.map((_, i) => `<th class="n">${i + 1} зміна</th>`).join("")}<th class="n">Доба</th></tr></thead><tbody>${rows.map(([name, k, f, b]) => `<tr${b ? ' class="bold"' : ""}><td>${name}</td>${sh.some((s) => s[k] === null) ? `<td class="n" colspan="${sh.length + 1}">${NONE}</td>` : `${sh.map((s) => `<td class="n">${f(s[k])}</td>`).join("")}<td class="n"><b>${f(sum(sh.map((s) => s[k])))}</b></td>`}</tr>`).join("")}</tbody></table></div>${own ? `<p class="cap">Технологія за графіком: ${v(x.given)} м³ за добу.</p>` : ""}`;
}
const vol = (q) => isOpen() ? NONE : v(q);
function stepsTable(hours, list) {
  const a = C.pieces(hours); if (a.length > 8) return `<p class="cap">Подача змінюється ${a.length} разів на добу, погодинно її видно у вкладці «За годинами».</p>`;
  return `<div class="scroll"><table class="steps-table"><thead><tr><th>Ступінь</th><th class="n">Годин</th><th class="n">м³/год</th><th class="n">л/с</th><th class="n">% доби за год</th><th class="n">За ступінь, м³</th></tr></thead><tbody>${a.map((x) => `<tr><td>${span(x)}</td><td class="n">${x.len}</td><td class="n"><b>${v(x.q)}</b></td><td class="n">${v1(x.q / 3.6)}</td><td class="n">${n(R.total ? x.q / R.total * 100 : 0, 2)}</td><td class="n">${v(x.q * x.len)}</td></tr>`).join("")}${a.length > 1 ? `<tr class="total"><td>Доба</td><td class="n">24</td><td></td><td></td><td></td><td class="n">${v(sum(hours))}</td></tr>` : ""}</tbody></table></div>`;
}
const warnGap = () => `<div class="box warn"><b>Подача й споживання за годинами не збігаються, хоча за добу рівні.</b> Найбільше бракує ${v(R.lack.max)} м³/год о ${hr(R.lack.hour)}, найбільше зайвого ${v(R.spare.max)} м³/год о ${hr(R.spare.hour)}. ${R.hasTank ? "РЧВ стоїть перед насосами й цього не покриває. " : ""}Потрібно перевірити регулювання тиску, характеристики мережі або додати регулювальну ємність.</div>`;
// Пікова перевірка за п. 13.1.2 для споживачів без власних регулювальних ємностей.
const PEAK = { ok: ["good", "виконано"], less: ["bad", "не виконано"], more: ["warnb", "подача більша, оцінити тиск"], tower: ["neutral", "є башта"], open: ["neutral", "не пораховано"], none: ["neutral", "немає споживання"] };
const badge = (k) => `<span class="badge ${PEAK[k][0]}">${{ good: "✓ ", bad: "✕ ", warnb: "! " }[PEAK[k][0]] ?? ""}${PEAK[k][1]}</span>`;
function peakBox(z) {
  const p = z.peak, pump = R.direct ? "НС I" : "НС II";
  return `<div class="col"><div class="head-row"><h3>Пікова перевірка, ДБН-74, п. 13.1.2</h3>${badge(p.status)}</div>${p.status === "tower" ? `<p class="cap">На мережі є регулювальна ємність, різницю покриває башта. Найбільша подача ${pump}: ${v(p.top)} м³/год.</p>` : p.status === "open" || p.status === "none" ? "" : `<div>${row(`Найбільше споживання, ${hr(p.hour)}`, `${v(p.need)} м³/год`)}${row(`${pump} у цю годину`, `${v(p.give)} м³/год`)}${row(`Найбільша подача ${pump} за добу`, `${v(p.top)} м³/год`)}${row(p.diff < 0 ? "Бракує" : "Зайве", `${v(Math.abs(p.diff))} м³/год`, 1)}</div><p class="cap">Для споживачів без власних регулювальних ємностей подача в найбільшу годину має дорівнювати споживанню. РЧВ перед НС II цього не замінює.</p>`}${p.marked.map((m) => `<p class="note">${src(m.ok ? "check" : "miss")}<span>${esc(m.name)}: ${m.ok ? `своя регулювальна ємність ${v(m.volume)} м³, перевіряється окремо.` : `до перевірки входить. Щоб відокремити, потрібна регулювальна ємність не менша за ${v(m.need)} м³ (за рівномірного наповнення).`}</span></p>`).join("")}</div>`;
}
const zoneTable = () => `<div class="scroll"><table class="stack"><thead><tr><th>Зона</th><th class="n">Жителів</th><th class="n">Найб. доба, м³</th><th class="n">Найб. година, м³</th><th class="n">НС II, найб., м³/год</th><th class="n">Башта, регул., м³</th><th>Пік, п. 13.1.2</th></tr></thead><tbody>${R.zones.map((z) => `<tr><td><button class="linkish" type="button" data-scope="${z.index}">${esc(z.name)}</button></td><td class="n" data-l="Жителів">${z.people ? n(z.people) : "0"}</td><td class="n" data-l="Найбільша доба">${v(z.total)}</td><td class="n" data-l="Найбільша година">${v(z.max)}</td><td class="n" data-l="Подача">${v(peak(z.pump2))}</td><td class="n" data-l="Башта">${z.hasTower ? z.second.open ? NONE : v(z.tower.volume) : "немає"}</td><td class="w">${badge(z.peak.status)}</td></tr>`).join("")}</tbody></table></div>`;
// Дуже мала подача ступеня: поріг 10 % середньогодинної, лише для попередження.
function weak(r, m) {
  const mean = R.total / 24, small = C.pieces(R.pump2).filter((x) => x.q < mean * .1), set = r.low != null, a = R.use.map((q, h) => q > R.total * 1e-4 ? R.pump2[h] / q : 1), low = Math.min(...a), h = a.indexOf(low);
  return `${set ? "" : `<p class="note">${src("check")}<span>Q<sub>min</sub> не задано. Нуль тут лише математична межа, найменшу продуктивність станції не перевірено.</span></p>`}${small.length ? `<p class="note">${src("check")}<span>${small.map((x) => `Ступінь ${span(x)}: ${x.len} год, лише ${v(x.q)} м³/год`).join("; ")}. Це математична пропозиція, а не підтверджений режим насосів.</span></p>` : ""}${!R.hasTower && low < .7 ? `<p class="note">${src("check")}<span>О ${hr(h)} подача покриває ${n(low * 100, 0)} % споживання.</span></p>` : ""}`;
}
// Той самий критерій і ті самі ступені за різних Qmin: скільки коштує вища нічна подача.
function qminTable(r, m) {
  const mean = R.total / 24, crit = { tower: ["Башта, м³", (x) => x.net.volume], close: ["Сума квадратів різниць", (x) => sum(x.gap.map((q) => q * q))], lack: ["Бракує до, м³/год", (x) => x.lack.max] }[r.goal];
  const list = [["не задано", null], ["25 % середньої", mean * .25], ["50 % середньої", mean * .5]], mine = r.low != null && !list.some(([, q]) => q !== null && Math.abs(q - r.low) < mean * 1e-3); if (mine) list.push([m.lowBy === "pct" ? `${ed(m.low)} % середньої` : "ваше", r.low]);
  const rows = list.map(([name, q]) => { const x = C.supply(R.use, plan({ low: q, lowBy: "m3" })), on = q === null ? r.low == null : r.low != null && Math.abs(q - r.low) < mean * 1e-3; return `<tr${on ? ' class="peak"' : ""}><td>${name}${on ? ", вибрано" : ""}</td><td class="n">${q === null ? "—" : v(q)}</td>${x.second.failed ? '<td class="n" colspan="4">графіка за таких обмежень немає</td>' : `<td class="n">${v(Math.min(...x.pump2))}</td><td class="n">${v(peak(x.pump2))}</td><td class="n"><b>${v(crit[1](x))}</b></td><td>${R.hasTower ? "є башта" : short(C.peakCheck(R.items, R.use, x).status)}</td>`}</tr>`; });
  return `<h3>Що змінює Q<sub>min</sub></h3><div class="scroll"><table class="modes"><thead><tr><th>Q<sub>min</sub></th><th class="n">м³/год</th><th class="n">Найменша подача</th><th class="n">Найбільша подача</th><th class="n">${crit[0]}</th><th>Пік 13.1.2</th></tr></thead><tbody>${rows.join("")}</tbody></table></div><p class="cap">Норми для Q<sub>min</sub> ДБН не дає, її беруть з умов експлуатації насосів. 25 і 50 % показано лише для порівняння.</p>`;
}
const short = (k) => badge(k).replace("подача більша, оцінити тиск", "більше").replace("не виконано", "ні").replace("виконано", "так");
function smoothNote(r, m) {
  const s = r.search, total = n(s.all);
  return `<p class="cap"><b>Пропозиція програми, найкращий знайдений варіант.</b> Критерій: ${GOALS[r.goal]}. Обмеження: ${steps3(m.n)}, кожен не коротший за ${m.min} год, Q<sub>min</sub> ${r.low != null ? `${v(r.low)} м³/год` : "не задано"}, Q<sub>max</sub> ${m.cap ? `${v(m.cap)} м³/год` : "не задано"}. Добовий обсяг збережено. ${s.full ? `Переглянуто всі ${total} наборів цілих годин.` : `Перевірено ${n(s.checked)} з ${total} наборів годин, тому кращий варіант може існувати.`} Нев’язка: бракує до ${v(R.lack.max)}, зайвого до ${v(R.spare.max)} м³/год, накопичено ${v(R.net.volume)} м³.</p>${weak(r, m)}`;
}
function pumpsTab() {
  const m = second(), tower = R.hasTower, head = `<div class="head-row"><span class="prelim">Порівняння графіків подачі, не підбір насосів</span>${change("system", "Змінити схему")}</div>${flow()}`, one = `<div class="head-row"><h3>НС I: ${(FIRST[S.first.mode] ?? SECOND.follow).split(",")[0].toLowerCase()}</h3>${change("first", "Змінити НС I")}</div>${stepsTable(R.pump1)}`;
  if (R.whole) return `${head}<h3>Зони водопостачання</h3>${zoneTable()}<p class="cap">НС II, башту й пікову перевірку дивіться в кожній зоні окремо.</p>${one}`;
  const variant = (mode, more2 = {}) => C.supply(R.use, plan({ mode, ...more2 })), smooth = (n2, goal) => [tower ? `Згладжена, ${steps3(n2)}` : `${steps3(n2)}, ${goal === "lack" ? "менше недопостачання" : "ближче до споживання"}`, variant("smooth", { n: n2, goal })];
  const modes = R.direct ? [] : [["Рівномірно цілодобово", variant("even")], ...(tower ? [2, 3, 4].map((k) => smooth(k, "tower")) : [3, 4].flatMap((k) => [smooth(k, "close"), smooth(k, "lack")])), ["За споживанням", variant("follow")]];
  const tankCell = (x) => R.part ? "" : `<td class="n">${v(x.tank.volume)}</td>`;
  const line = (name, x, on) => `<tr${on ? ' class="peak"' : ""}><td>${name}</td><td class="n">${switches(x.pump2)}</td><td class="n">${v(peak(x.pump2))}</td>${tower ? `<td class="n">${v(x.tower.volume)}</td>` : `<td class="n">${v(x.lack.max)}</td><td class="n">${v(x.net.volume)}</td><td>${short(C.peakCheck(R.items, R.use, x).status)}</td>`}${tankCell(x)}</tr>`;
  const same = (x) => x.pump2.every((q, h) => Math.abs(q - R.pump2[h]) < R.total * 1e-6), hit = modes.findIndex(([, x]) => same(x));
  return `${head}
${R.direct ? '<p class="note">' + src("check") + "<span>Пряма подача без РЧВ можлива лише з технічним обґрунтуванням: джерело й насоси мають витримувати такий режим.</span></p>" : ""}${peakBox(R)}${!tower && !R.matched && !isOpen() ? warnGap() : ""}
${showFirst() ? one : ""}
${R.direct ? "" : `<div class="head-row"><h3>НС II: ${SECOND[m.mode].split(",")[0].toLowerCase()}</h3>${change("second", "Змінити НС II")}</div>${m.mode === "smooth" && !R.second.failed ? smoothNote(R.second, m) : ""}${stepsTable(R.pump2)}${m.mode === "smooth" && !R.second.failed ? qminTable(R.second, m) : ""}
<h3>Порівняння режимів НС II</h3><div class="scroll"><table class="modes"><thead><tr><th>Режим</th><th class="n">Перемикань</th><th class="n">Найбільша подача, м³/год</th>${tower ? '<th class="n">Башта, м³</th>' : '<th class="n">Бракує до, м³/год</th><th class="n">Непокрита різниця, м³</th><th>Пік 13.1.2</th>'}${R.part ? "" : '<th class="n">РЧВ, м³</th>'}</tr></thead><tbody>${hit >= 0 || isOpen() ? "" : line(`${SECOND[m.mode].split(",")[0]}, вибрано`, R, true)}${modes.map(([name, x], i) => line(i === hit ? `${name}, вибрано` : name, x, i === hit)).join("")}</tbody></table></div><p class="cap">Перемикання означає зміну подачі за графіком, а не пуск насоса. ${tower ? "Об’єми регулювальні, без пожежного й аварійного." : "Найменше недопостачання допомагає порівняти варіанти, але пікової перевірки не замінює."}</p>`}
<h3>Порівняння схем із вибраними режимами</h3><div class="scroll"><table><thead><tr><th>Схема</th>${R.part ? "" : '<th class="n">РЧВ, регул., м³</th>'}<th class="n">Башта, регул., м³</th><th class="n">Непокрита різниця, м³</th></tr></thead><tbody>${Object.entries(SYSTEMS).filter(([k]) => !R.part || (k === "both" || k === "tank") === R.hasTank).map(([k, [a]]) => { const x = C.supply(R.use, plan({}, k)); return `<tr${k === R.system ? ' class="peak"' : ""}><td>${a}${k === R.system ? ", вибрано" : ""}</td>${R.part ? "" : `<td class="n">${x.hasTank ? vol(x.tank.volume) : "немає"}</td>`}<td class="n">${x.hasTower ? vol(x.tower.volume) : "немає"}</td><td class="n">${x.hasTower ? "0" : vol(x.net.volume)}</td></tr>`; }).join("")}</tbody></table></div>`;
}
// Ємність: крива рівня зі смугами запасів, склад об’єму й разом.
function vessel(id, where, name, st, color) {
  const res = reserves(where), known = res.every((r) => r.value !== null), total = st.volume + sum(res.map((r) => r.value ?? 0)), bar = [...res.filter((r) => r.value > 0), { value: st.volume, color, plain: 1 }], sw = (c, h) => `<i class="sw${h ? " hatch" : ""}" style="background-color:${c}"></i>`;
  return `<div class="col vessel"><h3>${name}</h3>${isOpen() ? `<p class="note">${src("miss")}<span>Ступені не дають 100 % доби, тому об’єму не пораховано.</span></p>` : `<svg class="chart low" id="${id}" role="img" aria-label="${name}: вода протягом доби, запаси смугами внизу"></svg><div class="compose" aria-hidden="true">${bar.map((r) => `<i class="${r.plain ? "" : "hatch"}" style="flex:${r.value} 0 0;background-color:${r.color}"></i>`).join("")}</div><div><div class="row"><span>${sw(color)}Регулювальний, п. 13.1.2</span><b>${v(st.volume)} м³</b></div>${res.map((r) => `<div class="row"><span>${sw(r.color, 1)}${r.name}</span><b>${r.value === null ? change(r.go, "вказати дані") : r.value ? `${v(r.value)} м³` : r.zero ?? "не потрібен"}</b></div>`).join("")}<div class="row t"><span>Разом, попередньо</span><b>${known ? `${v(total)} м³` : NONE}</b></div></div><p class="cap">Найбільший надлишок ${v(st.surplus)}, найбільша нестача ${v(st.deficit)} м³. Рівень о 0:00 і о 24:00 однаковий, доба замикається.</p>${st.volume < total * 1e-4 + 1e-6 ? `<p class="note">${src("check")}<span>Нуль означає лише, що за цих графіків ${where === "tank" ? "НС I і НС II" : "подачу й споживання"} не треба узгоджувати. ${where === "tank" ? "Сам резервуар може бути потрібен для пожежного, аварійного, контактного чи технологічного об’єму." : ""}</span></p>` : ""}`}</div>`;
}
// Те, що ДБН вимагає перевірити окремо. До суми РЧВ не входить, доки правила сумісності не підтверджено.
function apart() {
  const X = R.special, L = R.line, t = S.tank, rows = [], need = (k, text) => change(k, text), q = (x) => `<b>${v(x)} м³</b>`;
  if (t.single) {
    rows.push(["Додатковий пожежний, п. 13.1.6", L.rule.exempt ? "не потрібен" : R.addFire === null ? need("fire", "вказати дані") : q(R.addFire), L.rule.exempt ? `примітка 2: ${L.rule.why}` : `${L.rule.why}. Чи додавати його до основного, треба підтвердити`, L.rule.exempt ? "dbn" : L.rule.exempt === null ? "miss" : "check"]);
    rows.push(["Відновлення аварійного об’єму", L.back ? `<b>${v(L.back[0])}–${v(L.back[1])} м³/год</b>` : need("tank", "вказати дані"), "за 48–36 год, понад звичайну подачу", L.back ? "dbn" : "miss"]);
  }
  rows.push(["Контактний, п. 13.1.8", X.contact === null ? need("special", "вказати час") : X.contact ? q(X.contact) : "не в РЧВ", X.contact ? `${ed(t.contact)} хв за найбільшої подачі ${v(X.top)} м³/год. ${X.rest === null ? "Пожежного й аварійного ще не визначено" : X.rest ? `Понад пожежний і аварійний бракує ${v(X.rest)} м³` : "ДБН дозволяє зменшити його на пожежний і аварійний, вони більші"}` : "ДБН посилається на п. 10.18.6, а час є в п. 10.18.7", X.contact === null ? "miss" : "check"]);
  rows.push(["Водообмін запасу, п. 13.1.10", X.turn === null ? NONE : `<b>близько ${n(X.turn, 0)} год</b>`, X.turn === null ? "бракує пожежного або аварійного об’єму" : `межа 48 год. Орієнтир за ${X.turnBy === "min" ? "найменшої" : "найбільшої"} доби, якщо вода проходить крізь увесь об’єм`, X.turn === null ? "miss" : X.turn > 48 ? "miss" : "check"]);
  rows.push(["Сейсмічність, п. 18.1.1.3", X.quake === null ? need("special", "вказати") : X.quake < 7 ? "не діє" : X.unknown ? need("special", "вказати джерела") : X.strict ? X.double === null ? NONE : `<b>пожежний ${v(X.double)} м³</b>` : "об’ємів не змінює", X.strict ? `удвічі більший, бо джерело одне. Аварійний питний не менше ніж на ${X.hours} год: ${v(X.drink)} м³${X.quake === 9 ? ". Ще одна розрахункова пожежа, п. 18.1.1.4, не порахована" : ""}` : X.quake >= 7 ? "діють інші вимоги розділу 18, їх тут немає" : "", X.quake === null || X.unknown ? "miss" : X.strict ? "check" : "dbn"]);
  const total = t.single && R.addFire && R.lineBreak !== null && R.fire.volume !== null && !isOpen() ? R.tank.volume + R.fire.volume + R.lineBreak : null;
  return `<h3>Окремі позиції, до суми РЧВ не входять</h3><div class="scroll"><table class="apart"><tbody>${rows.map(([a, b, c, k]) => `<tr><td>${a}<br>${src(k)}</td><td>${b}</td><td class="how">${c}</td></tr>`).join("")}</tbody></table></div>${total !== null ? `<p class="cap">Якщо додатковий пожежний потрібен понад основний, разом буде ${v(total + R.addFire)} м³ замість ${v(total)} м³.</p>` : ""}`;
}
function tanksTab() {
  const F = R.fire, head = `<div class="head-row"><span class="cap">Об’єми за графіками й нормами ДБН-74, розділ 13.1</span>${change("system", "Змінити схему")}</div>`, extra13 = R.part ? "" : apart();
  const tank = R.hasTank ? vessel("lv1", "tank", "Резервуар чистої води", R.tank, TANK_C) : `<div class="col vessel"><h3>РЧВ у схемі немає</h3>${F.ok ? F.inTower ? "<p>Повний пожежний об’єм зберігає башта за технічними умовами.</p>" : `<p>Пожежний запас ${v(F.volume ?? F.whole)} м³ потрібен однаково. Місце для нього: окремі пожежні резервуари${R.hasTower ? " або, за технічними умовами, башта (п. 13.1.5)" : ""}.</p>` : `<p>Пожежного запасу не пораховано, бракує даних. ${change("fire", "Ввести дані")}</p>`}${S.tank.single && R.lineBreak ? `<p>Аварійний запас ${v(R.lineBreak)} м³ (п. 13.1.6) теж потребує окремої ємності.</p>` : ""}</div>`;
  const noTower = `<div class="col vessel"><h3>Водонапірної башти немає</h3>${isOpen() ? "" : R.matched ? "<p>НС II повторює споживання, різниці за годинами немає.</p>" : `<div>${row("Найбільше бракує за годину", `${v(R.lack.max)} м³/год, ${hr(R.lack.hour)}`)}${row("Найбільше зайвого за годину", `${v(R.spare.max)} м³/год, ${hr(R.spare.hour)}`)}${row("Непокрита різниця за добу", `${v(R.net.volume)} м³`, 1)}</div>`}${F.ok && !R.part ? `<p class="cap">Пожежний запас ${v(F.volume)} м³ ${R.hasTank ? "лежить у РЧВ." : "треба розмістити в окремих пожежних резервуарах."}</p>` : ""}</div>`;
  if (R.whole) return `${head}<div class="pair">${tank}<div class="col vessel"><h3>Башти за зонами</h3>${R.zones.map((z) => `<div>${row(`<button class="linkish" type="button" data-scope="${z.index}">${esc(z.name)}</button>`, z.hasTower ? "" : "башти немає")}${z.hasTower ? row("Регулювальний", z.second.open ? NONE : `${v(z.tower.volume)} м³`) + row(z.fire.full ? "Повний пожежний, за ТУ" : "Пожежний, 10 хв", z.fire.tower === null ? NONE : `${v(z.fire.tower)} м³`) : row("Непокрита різниця", z.second.open ? NONE : `${v(z.net.volume)} м³`)}</div>`).join("")}</div></div><p class="cap">РЧВ спільний: його регулювальний об’єм рахується за НС I і сумою всіх НС II.</p>${extra13}`;
  const shared = `<div class="col vessel"><h3>${R.hasTank ? "РЧВ спільний для всіх зон" : "РЧВ у схемі немає"}</h3><p>${R.hasTank ? "Його об’єм рахується за сумою всіх НС II." : "Пожежний запас усієї системи показано разом."}</p><div class="actions"><button class="mini" type="button" data-scope="all">Уся система</button></div></div>`;
  return `${head}${R.hasTower ? "" : peakBox(R)}${!R.hasTower && !R.matched && !isOpen() ? warnGap() : ""}<div class="pair">${R.part ? shared : tank}${R.hasTower ? vessel("lv2", "tower", "Водонапірна башта", R.tower, TOWER_C) : noTower}</div>${R.part ? "" : extra13}`;
}
// Пожежа: сценарій, два варіанти поповнення, місце кожного запасу.
const fires = (k) => `${k} ${k === 1 ? "пожежа" : k < 5 ? "пожежі" : "пожеж"}`;
function sharedBox(F) {
  const X = F.shared; if (!X) return ""; const card = (k, name, x) => `<div class="option${F.taken === k ? " on" : ""}"><span>${name}${F.taken === k ? ' <span class="badge neutral">узято попередньо</span>' : ""}</span><b>${v(x.whole)} м³</b><span>${v1(x.q)} л/с, ${fires(x.count)}</span></div>`, same = Math.abs(X.all.q - X.zones.q) < 1e-9;
  return `<h3>Спільний РЧВ: два сценарії</h3><div class="pair two-cards">${card("all", `За населенням усіх зон разом, ${n(X.all.people)}`, X.all)}${card("zones", "Сума окремих зон", X.zones)}</div><div>${X.zones.list.map((z) => row(`${esc(z.name)}, ${n(z.people)} жителів, ${fires(z.count)}`, `${v1(z.q)} л/с`)).join("")}</div><p class="note">${src("check")}<span><b>Потрібне нормативне підтвердження інженера.</b> Примітка 2 до табл. 3 говорить про кожну зону, а про спільний резервуар нічого. ${same ? "Тут обидва сценарії дають однакову витрату." : S.fire.share === "max" ? "Попередньо взято більший." : "Сценарій вибрав інженер."}</span></p>`;
}
function fireTab() {
  const F = R.fire, B = F.back, head = `<div class="head-row"><span class="prelim">Алгоритм ще не затверджено</span>${change("fire", F.ok ? "Змінити дані про пожежу" : "Ввести дані про пожежу")}</div>`;
  if (!F.ok) return `${head}<p>Запас не пораховано. Потрібно вказати ліворуч:</p><ul class="need">${[...new Set(F.need)].map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`;
  const scene = `<h3>Розрахунковий випадок</h3><p>${esc(F.rule)}</p><div>${F.parts.map(([a, q]) => row(`Пожежа ${esc(a)}`, `${v1(q)} л/с`)).join("")}${row("Разом на пожежі", `${v1(F.shared && !R.part ? F.shared.all.q : F.q)} л/с`, 1)}</div>${R.part ? "" : sharedBox(F)}<div>${row(`Вода на гасіння, ${S.fire.time} год`, `${v(F.water)} м³`)}${row(`Найбільше споживання за ці години, ${F.from}–${(F.from + S.fire.time - 1) % 24 + 1}`, `${v(F.best)} м³`)}${row("Разом, без поповнення", `${v(F.whole)} м³`, 1)}</div>`;
  if (R.part) return `${head}${scene}${F.tower !== null ? `<div>${row(F.full ? "Повний об’єм у башті, за технічними умовами" : "У башті на 10 хвилин, п. 13.1.5", `${v(F.tower)} м³`, 1)}</div>` : ""}<p class="cap">Для зони кількість пожеж береться за її населенням (прим. 2 до табл. 3 ДБН-74). Запас спільного РЧВ рахується для всієї системи. <button class="linkish" type="button" data-scope="all">Уся система</button></p>`;
  const path = !R.hasTank || F.inTower ? "" : `<h3>Категорії елементів тракту поповнення, п. 8.4</h3><div class="scroll"><table><thead><tr><th>Елемент</th><th>Категорія</th><th>Підстава</th></tr></thead><tbody>${B.parts.map((x) => `<tr><td>${x.name}</td><td>${x.skip ? "—" : x.category ? `<b>${ROMAN[x.category]}</b>` : NONE}</td><td class="how">${esc(x.by)}</td></tr>`).join("")}</tbody></table></div><p class="cap">Поповнення обмежує найнижча категорія. Елементи II категорії, пошкодження яких може зупинити подачу води на пожежу, ДБН-74 (п. 8.4) вимагає відносити до I категорії.</p>`;
  const pickd = (on) => on ? ' <span class="badge neutral">враховано</span>' : "";
  const fill = !R.hasTank || F.inTower ? "" : `<h3>Поповнення РЧВ під час пожежі</h3><div class="pair two-cards"><div class="option${B.used ? "" : " on"}"><span>Без поповнення${pickd(!B.used)}</span><b>${v(F.whole)} м³</b></div><div class="option${B.used ? " on" : ""}"><span>Поповнення підтверджено${pickd(B.used)}</span><b>${B.possible ? `${v(F.withRefill)} м³` : NONE}</b></div></div><div>${S.fire.supply ? row(`Подача за ${S.fire.time} год`, `${v(S.fire.supply * S.fire.time)} м³`) : ""}</div>${B.why.length ? `<p class="cap">Щоб врахувати поповнення, бракує: ${B.why.join("; ")}.</p>` : ""}`;
  const places = [...(F.inTower ? [] : [[R.hasTank ? "РЧВ" : "Окремі пожежні резервуари", "повний об’єм, п. 13.1.4", F.volume]]), ...R.zones.filter((z) => z.hasTower).map((z) => [R.many ? `Башта, ${z.name}` : "Водонапірна башта", z.fire.full ? `повний об’єм, п. 13.1.4, за технічними умовами: ${S.zones[z.index].why}` : "10 хвилин, п. 13.1.5", z.fire.tower]), ...(S.tank.single && R.hasTank ? [["РЧВ", R.addFire === 0 ? "додатковий не потрібен, прим. 2 до п. 13.1.6" : "додатковий, один водовід, п. 13.1.6, сумісність не підтверджено", R.addFire]] : [])];
  return `${head}${scene}${fill}${path}<h3>Де лежить пожежний запас</h3><div class="scroll"><table><thead><tr><th>Місце</th><th>Підстава</th><th class="n">м³</th></tr></thead><tbody>${places.map(([a, b, q]) => `<tr><td>${esc(a)}</td><td>${esc(b)}</td><td class="n"><b>${q === null ? NONE : v(q)}</b></td></tr>`).join("")}</tbody></table></div><p class="cap">${R.zones.some((z) => z.fire.full && z.hasTower) ? "Повний об’єм у башті замінює 10-хвилинний і не повторюється в РЧВ. " : ""}${R.zones.some((z) => !z.fire.full && z.hasTower) && !F.inTower ? "Десять хвилин у башті від запасу РЧВ не віднято. " : ""}Ці ж запаси показано смугами у вкладці «Резервуар і башта» й на графіку «Подача і баланс».${F.partly && !F.inTower ? " У РЧВ лежить запас лише для зон, де башта не тримає повного об’єму." : ""}</p>`;
}
const MONTHS = ["січ", "лют", "бер", "кві", "тра", "чер", "лип", "сер", "вер", "жов", "лис", "гру"];
function yearTab() {
  const y = C.year(S, R.items), day = R.total * y.length, top = peak(y.months) || 1, wide = $("pane").clientWidth > 520, big = top >= 10000;
  return `<div class="head-row"><span class="cap">Довідково: ${y.number} рік, ${y.length} днів. На розрахункові добу й годину не впливає</span>${change("year", "Змінити календар")}</div>
<div class="bars" role="img" aria-label="Водоспоживання за місяцями">${y.months.map((q, i) => `<div title="${MONTHS[i]}: ${v(q)} м³"><b>${n(big ? q / 1000 : q, big && wide ? 1 : 0)}</b><i style="height:${q / top * 110}px"></i><span>${MONTHS[i]}</span></div>`).join("")}</div><p class="cap">${big ? "Тис. м³" : "М³"} за місяць.</p>
<div class="scroll"><table><thead><tr><th>Споживач</th><th class="n">Днів на рік</th><th class="n">М³ за рік</th><th>Як пораховано</th></tr></thead><tbody>${y.rows.map((x) => `<tr${x.sep ? ' class="sep"' : ""}><td>${esc(x.c.name)}</td><td class="n">${n(x.days, 0)}</td><td class="n">${x.months ? `<b>${v(sum(x.months))}</b>` : NONE}</td><td class="how">${x.months ? x.how : x.why}</td></tr>`).join("")}${sum(y.extra) ? `<tr><td>Невраховані витрати</td><td></td><td class="n"><b>${v(sum(y.extra))}</b></td><td class="how">${ed(S.extra.pct)} % від суми</td></tr>` : ""}<tr class="total"><td>Разом за рік</td><td></td><td class="n">${v(y.total)}${y.full ? "" : "*"}</td><td></td></tr></tbody></table></div>${y.full ? "" : '<p class="cap">* Без складових, для яких річний обсяг не визначено. Якщо технологія стала весь рік, введіть K літній і K зимовий 1.</p>'}${y.full && day / y.total > 1.005 ? `<p class="cap">Найбільша доба, помножена на ${y.length}, дала б ${v(day)} м³, на ${n((day / y.total - 1) * 100, 0)} % більше. Так річний обсяг не рахують.</p>` : ""}`;
}
const TAB = {
  use: useTab,
  pumps: pumpsTab,
  tanks: tanksTab,
  fire: fireTab,
  year: yearTab,
  net: () => { const B = R.items.filter((x) => x.c.type === "building"), H = sum(B.map((x) => x.c.peaks.hour ?? 0)), together = B.length ? peak(R.use.map((_, h) => sum(B.map((x) => x.hours[h])))) : 0, q = (x) => x === null ? '<span class="none" title="У розрахунку будівлі цього числа немає">немає</span>' : v(x);
    return `<p class="cap">Витрата всієї системи, ДБН-74, п. 8.10. Вузлові витрати рахує калькулятор мережі.</p><div class="scroll"><table class="stack"><thead><tr><th>Випадок</th><th>Година</th><th class="n">л/с</th><th>Башта, л/с, і примітка</th></tr></thead><tbody>${cases().map(([code, name, h, q, t]) => `<tr><td>${name}<br><small>${code}</small></td><td class="h"${h ? ' data-l="Година"' : ""}>${h}</td><td class="n"${q === null ? "" : ' data-l="Витрата, л/с"'}>${q === null ? NONE : `<b>${v1(q)}</b>`}</td><td class="w">${t}</td></tr>`).join("")}</tbody></table></div>${B.length ? `<h3>Піки окремих будівель</h3><p class="cap">Для вводів у самі будівлі. До спільного графіка не додаються.</p><div class="scroll"><table class="stack"><thead><tr><th>Будівля</th><th class="n">Середня доба, м³</th><th class="n">Найбільша доба, м³</th><th class="n">Найбільша година, м³</th><th class="n">Секундна, л/с</th></tr></thead><tbody>${B.map((x) => `<tr><td>${esc(x.c.name)}<br><small>редакція ${esc(x.c.revision)}</small></td><td class="n" data-l="Середня доба">${q(x.c.peaks.QT)}</td><td class="n" data-l="Найбільша доба">${q(x.c.peaks.Qmax)}</td><td class="n" data-l="Найбільша година">${q(x.c.peaks.hour)}</td><td class="n" data-l="Секундна">${q(x.c.peaks.second)}</td></tr>`).join("")}</tbody></table></div>${B.length > 1 ? `<div class="box">Сума найбільших годин усіх будівель <b>${v(H)} м³/год</b>. За графіками вони разом беруть щонайбільше <b>${v(together)} м³/год</b>, бо піки не збігаються в часі.</div>` : ""}` : ""}`; },
  hours: () => { const all = layers(), tank = R.hasTank && !R.part; return `<div class="head-row"><span class="cap">м³ за годину${isOpen() ? "" : `. ${[R.whole ? "" : R.hasTower ? "Вода в башті" : "Непокрита різниця", tank ? "вода в РЧВ" : ""].filter(Boolean).join(", ") || "Різниця"}: на кінець години, без запасів`}</span><button class="mini" type="button" id="excel" data-excel>Копіювати для Excel</button></div><div class="scroll"><table class="grid"><thead><tr><th>Година</th><th class="n">Разом</th><th class="n">% доби</th><th class="n">л/с</th>${R.direct ? "" : '<th class="n">НС II</th>'}${showFirst() ? '<th class="n">НС I</th>' : ""}${R.whole ? "" : `<th class="n">${R.direct ? "НС I" : "НС II"} − спожи&shy;вання</th>`}${isOpen() ? "" : `${R.whole ? "" : R.hasTower ? '<th class="n">У башті</th>' : '<th class="n">Непокри&shy;то</th>'}${tank ? '<th class="n">У РЧВ</th>' : ""}`}${all.map((l) => `<th class="n">${esc(l.name)}</th>`).join("")}</tr></thead><tbody>${R.use.map((q, h) => `<tr${h === R.maxHour ? ' class="peak"' : ""}><td class="h">${hr(h)}</td><td class="n"><b>${v1(q)}</b></td><td class="n">${n(R.total ? q / R.total * 100 : 0, 2)}</td><td class="n">${v1(q / 3.6)}</td>${R.direct ? "" : `<td class="n">${v1(R.pump2[h])}</td>`}${showFirst() ? `<td class="n">${v1(R.pump1[h])}</td>` : ""}${R.whole ? "" : `<td class="n${R.gap[h] < -.05 ? " bad-text" : ""}">${sg1(R.gap[h])}</td>`}${isOpen() ? "" : `${R.whole ? "" : `<td class="n">${R.hasTower ? v1(R.tower.level[h + 1]) : sg1(R.net.raw[h + 1])}</td>`}${tank ? `<td class="n">${v1(R.tank.level[h + 1])}</td>` : ""}`}${all.map((l) => `<td class="n">${v1(l.hours[h])}</td>`).join("")}</tr>`).join("")}<tr class="total"><td>Доба</td><td class="n">${v1(R.total)}</td><td class="n">100</td><td></td>${R.direct ? "" : `<td class="n">${v1(sum(R.pump2))}</td>`}${showFirst() ? `<td class="n">${v1(sum(R.pump1))}</td>` : ""}${R.whole ? "" : `<td class="n">${sg1(sum(R.gap))}</td>`}${isOpen() ? "" : `${R.whole ? "" : "<td></td>"}${tank ? "<td></td>" : ""}`}${all.map((l) => `<td class="n">${v1(sum(l.hours))}</td>`).join("")}</tr></tbody></table></div>`; },
};
function renderPane() {
  $("tabs").innerHTML = Object.entries(TABS).map(([k, t]) => `<button type="button" role="tab" id="tab-${k}" data-tab="${k}" aria-controls="pane" aria-selected="${U.tab === k}">${t}</button>`).join("");
  $("pane").innerHTML = TAB[U.tab](); $("pane").setAttribute("aria-labelledby", `tab-${U.tab}`); drawLevels();
}
function drawLevels() { if (isOpen()) return; if (R.hasTank && !R.part) drawLevel($("lv1"), R.tank, TANK_C, "tank"); if (R.hasTower) drawLevel($("lv2"), R.tower, TOWER_C, "tower"); }
// Контрольні приклади: очікуване число з окремого рахунку поруч із числом макета.
function renderControls() {
  $("controls").innerHTML = CONTROLS.map((x) => { const rows = checkControl(x), bad = rows.filter((q) => !q.ok).length, f = (q, d) => n(q, Number.isInteger(Math.round(q * 1e6) / 1e6) ? 0 : d); return `<details class="ctl"><summary>${esc(x.no)}. ${esc(x.name)} <span class="badge ${bad ? "bad" : "good"}">${bad ? `не збіглося ${bad}` : `збіглося ${rows.length} з ${rows.length}`}</span></summary><p class="cap">${esc(x.about)}</p><div class="scroll"><table><thead><tr><th>Величина</th><th>Ручний рахунок</th><th class="n">Очікувано</th><th class="n">Макет</th></tr></thead><tbody>${rows.map((q) => `<tr><td>${esc(q.name)}</td><td class="how">${esc(q.how)}</td><td class="n">${f(q.want, q.digits)}</td><td class="n${q.ok ? "" : " bad-text"}"><b>${f(q.got, q.digits)}</b></td></tr>`).join("")}</tbody></table></div><div class="actions"><button class="mini" type="button" data-preset="${x.id}">Відкрити в макеті</button></div></details>`; }).join("");
}
function renderIssues() {
  const rank = ["miss", "check", "guess", "eng", "book"], list = issues().sort((a, b) => rank.indexOf(a[0]) - rank.indexOf(b[0])), miss = list.filter(([k]) => k === "miss").length;
  $("issues").innerHTML = `<h2>Що ще не визначено</h2><p class="cap">${miss ? `Бракує даних: ${miss}. ` : "Усі дані введено. "}Решта рядків: припущення, які треба підтвердити.</p><div class="scroll"><table class="stack"><tbody>${list.map(([k, a, t, go], i) => `<tr><td>${src(k)}</td><td class="w"><b>${esc(a)}.</b> ${esc(t)}</td><td class="n w"><button class="mini" type="button" id="go${i}" data-go="${go}">До полів</button></td></tr>`).join("")}</tbody></table></div>`;
}

/* ---------- Оновлення ---------- */
function results() { recalc(); renderSum(); renderGraph(); renderPane(); renderDay(); renderIssues(); renderHints(); save(); }
function render() { recalc(); document.querySelectorAll("[data-preset]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.preset === S.preset)); $("picker").hidden = !picker; $("addBuilding").setAttribute("aria-expanded", picker); if (picker) renderPicker(); renderItems(); renderSystem(); results(); }
function update() { results(); }
// Ступені від програми → поля. Два ступені мають свою форму, більше — таблицю.
function seed(list) {
  const m = second(); if (list.length < 2) { m.mode = "even"; return; } if (list.length > 6) return; const pc = (q) => R.total ? Math.round(q / R.total * 1e5) / 1e3 : 0;
  if (list.length === 2) { const [a, b] = [...list].sort((x, y) => x.q - y.q); Object.assign(m, { mode: "two", from: a.from, to: b.from, share: pc(a.q) }); }
  else Object.assign(m, { mode: "multi", steps: list.map((x) => ({ from: x.from, share: pc(x.q) })) });
}
function offer(m, mode) { if (mode !== "two" && mode !== "multi") return; const x = C.supply(R.use, plan({ mode: "smooth", n: mode === "two" ? 2 : Math.max(3, m.n), cap: null, low: null })); seed(C.pieces(x.pump2)); m.mode = mode; m.hand = false; }
const own = (p) => { get(p).hand = true; };
const again = (id) => { render(); const e = id && $(id); if (e) e.focus({ preventScroll: true }); };
function fresh(id) { S = { preset: id, ...PRESETS[id]() }; U.zone = "all"; U.open = 0; U.hide = []; picker = false; undo = null; }
let timer; const say = (html) => { $("toast").innerHTML = html; $("toast").hidden = false; clearTimeout(timer); timer = setTimeout(() => { $("toast").hidden = true; }, 6000); };
const NEW = { homes: () => homes("Нова забудова", 1000, 150, 10), plant: () => plant("Нове підприємство", [[0, 50, 50, 0, 4]]), water: () => watering("Новий полив", 5000, 4, [["04:00", "07:00"]]), object: () => object("Новий споживач", "canteen", 10) };
function added(c) { S.consumers.push(c); U.open = S.consumers.length - 1; U.hide = []; picker = false; again(`consumers.${U.open}.name`); $(`open${U.open}`).scrollIntoView({ block: "nearest" }); }

document.addEventListener("click", (e) => {
  const b = e.target.closest("button"); if (!b) return; const d = b.dataset;
  if (d.tab || d.view || d.preset || d.open) $("toast").hidden = true;
  if (d.preset) { fresh(d.preset); render(); if (b.closest(".ctl")) document.querySelector(".page-head").scrollIntoView(); }
  else if (d.tab) { U.tab = d.tab; renderPane(); $(b.id).focus({ preventScroll: true }); save(); }
  else if (d.open) { U.open = U.open === +d.open ? -1 : +d.open; again(b.id); }
  else if (d.add) added(NEW[d.add]());
  else if (d.sample) { const [kind, k] = d.sample.split(":"); added(building((kind === "file" ? fromFile : Object.values(SAMPLES))[+k])); }
  else if (b.id === "addBuilding") { picker = !picker; $("picker").hidden = !picker; b.setAttribute("aria-expanded", picker); if (picker) renderPicker(); }
  else if (d.copy) { const c = JSON.parse(JSON.stringify(S.consumers[+d.copy])); c.name = `${c.name}, копія`.slice(0, 60); added(c); }
  else if (d.remove) { undo = [+d.remove, S.consumers[+d.remove]]; S.consumers.splice(undo[0], 1); U.open = Math.min(undo[0], S.consumers.length - 1); U.hide = []; render(); say(`Прибрано «${esc(undo[1].name)}». <button class="mini light" type="button" id="undo">Повернути</button>`); }
  else if (b.id === "undo" && undo) { S.consumers.splice(undo[0], 0, undo[1]); U.open = undo[0]; undo = null; $("toast").hidden = true; render(); }
  else if (d.renew) { const c = S.consumers[+d.renew], x = building(c.newer, { name: c.name, base: c.base, kmax: c.kmax }); S.consumers[+d.renew] = x; render(); say(`Будівлю оновлено до редакції ${x.revision}.`); }
  else if (d.keep) { S.consumers[+d.keep].newer = null; render(); say("Лишили попередню редакцію."); }
  else if (d.scope) { U.zone = d.scope === "all" ? "all" : +d.scope; U.hide = []; hover = null; again(b.id); }
  else if ("addzone" in d) { S.zones.push({ ...JSON.parse(JSON.stringify(S.zones[0])), name: `Зона ${S.zones.length + 1}`, full: false, why: "" }); if (!U.more.includes("zones")) U.more.push("zones"); U.zone = "all"; again(`zones.${S.zones.length - 1}.name`); say("Зону додано. Виберіть її в полях споживачів."); }
  else if (d.cutzone) { const k = +d.cutzone; S.zones.splice(k, 1); S.consumers.forEach((c) => { c.zone = c.zone === k ? 0 : c.zone > k ? c.zone - 1 : c.zone; }); U.zone = "all"; U.hide = []; render(); say("Зону прибрано, її споживачів перенесено до першої."); }
  else if (d.system) { S.reservoir = d.system === "both" || d.system === "tank"; S.zones[Z()].tower = d.system === "both" || d.system === "tower"; if (S.first.mode === "follow" && S.reservoir) S.first.mode = "even"; again(b.id); }
  else if ("manual" in d) { seed(C.pieces(R.pump2)); again(`zones.${Z()}.second.mode`); }
  else if ("seed" in d) { const m = second(); offer(m, m.mode); again("seed"); }
  else if (d.addstep) { const l = get(`${d.addstep}.steps`), a = C.plan(l).sort((x, y) => y.len - x.len)[0]; if (l.length < 6 && a.len > 1) l.push({ from: (a.from + Math.floor(a.len / 2)) % 24, share: a.share }); l.sort((x, y) => x.from - y.from); own(d.addstep); render(); }
  else if (d.cutstep) { const k = d.cutstep.lastIndexOf("."), p = d.cutstep.slice(0, k); get(`${p}.steps`).splice(+d.cutstep.slice(k + 1), 1); own(p); render(); }
  else if (d.fix) { const l = get(`${d.fix}.steps`), s = C.planSum(C.plan(l)); if (s > 0) l.forEach((x) => { x.share = Math.round(x.share * 1e5 / s) / 1e3; }); own(d.fix); render(); }
  else if (d.more) { const l = get(d.more), z = l.at(-1), a = C.clock(z[1]) ?? 0, p2 = (m) => `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`; l.push([p2(a % 1440), p2((a + 60) % 1440), ...z.slice(2)]); again(`${d.more}.${l.length - 1}.0`); }
  else if (d.cut) { const k = d.cut.lastIndexOf("."); get(d.cut.slice(0, k)).splice(+d.cut.slice(k + 1), 1); render(); }
  else if (d.view) { U.view = d.view; hover = null; renderGraph(); save(); }
  else if (d.unit) { U.unit = d.unit; renderGraph(); save(); }
  else if (d.only) { const c = S.consumers[+d.only]; if (!R.items.some((x) => x.c === c)) { U.zone = "all"; recalc(); renderSystem(); results(); } U.hide = layers().map((l) => l.id).filter((id) => id !== +d.only); if (U.view === "sum") U.view = "book"; renderGraph(); $("graph").scrollIntoView({ block: "nearest" }); }
  else if ("all" in d) { U.hide = []; renderGraph(); }
  else if (d.hide) { const id = d.hide === "extra" ? "extra" : +d.hide; U.hide = U.hide.includes(id) ? U.hide.filter((x) => x !== id) : [...U.hide, id]; renderGraph(); $(b.id).focus({ preventScroll: true }); }
  else if (d.go) { if (isNaN(d.go)) { if (!U.more.includes(d.go)) U.more.push(d.go); } else U.open = +d.go; render(); const t = isNaN(d.go) ? document.querySelector(`[data-more-id=${d.go}] summary`) : $(`open${d.go}`); t.scrollIntoView({ block: "center" }); t.focus({ preventScroll: true }); }
  else if ("excel" in d) { const t = [...document.querySelectorAll("#pane table.grid tr")].map((r) => [...r.cells].map((c) => c.textContent.replace(/\u00a0/g, "")).join("\t")).join("\n"); (navigator.clipboard?.writeText(t) ?? Promise.reject()).then(() => say("Таблицю скопійовано, вставте її в Excel."), () => say("Браузер не дозволив копіювати.")); }
  else if (d.toast) say(d.toast);
  else if (b.classList.contains("menu-toggle")) b.setAttribute("aria-expanded", $("menu").classList.toggle("open"));
});
document.addEventListener("toggle", (e) => { const k = e.target.dataset?.moreId; if (!k) return; U.more = U.more.filter((x) => x !== k); if (e.target.open) U.more.push(k); save(); }, true);
const STRUCTURE = /\.(graph|mode|kind|betaBy|base|len|count|zone|full|place)$|steps\.\d\.from$|^tank\.(single|quake)$|^beta$|^fire\.path\.|ownTank$|ownInfo\.role$/;
document.addEventListener("input", (e) => {
  const x = e.target, d = x.dataset, path = d.path;
  if (d.paste) { const a = x.value.trim().split(/[\s;]+/).map((q) => +q.replace(",", ".")); if (a.length === 24 && a.every((q) => q >= 0) && sum(a) > 0) { put(d.paste, a); again(`${d.paste}.0`); } return; }
  if (!path) return;
  let value = x.value; const bad = (w) => { x.toggleAttribute("aria-invalid", w); return w; };
  if (x.type === "checkbox") value = x.checked;
  else if (x.tagName === "SELECT") value = { true: true, false: false, null: null }[value] ?? (value === "null" ? null : value !== "" && !isNaN(value) ? +value : value);
  else if ("time" in d) { if (bad(C.clock(value) === null)) return; }
  else if ("stops" in d) { if (bad(C.readStops(value, S.year.number).bad.length > 0)) return; }
  else if (!("text" in d)) { const s = value.replace(/\s/g, "").replace(",", "."); if (s === "" && "empty" in d) { bad(false); value = null; } else { value = +s; if (bad(s === "" || !(value >= +d.min && value <= +d.max))) return; } }
  if (path.endsWith(".count")) { const c = get(path.slice(0, -6)); while (c.shifts.length < value) c.shifts.push({ ...c.shifts.at(-1) }); c.shifts.length = value; }
  if (value === "own") { const o = get(path.slice(0, path.lastIndexOf("."))); if (path.endsWith(".graph") && o.type === "homes") o.own ??= [...C.GRAPHS[C.GRAPH_K.indexOf(C.nearest(itemOf(o)?.k ?? 1.5))]]; else if (!path.endsWith("betaBy")) o.periods ??= [["08:00", "17:00", 1], ["17:00", "18:00", 0.5]]; }
  put(path, value);
  if (/^zones\.\d+\.second\.(from|to|share|steps)/.test(path)) own(path.split(".").slice(0, 3).join("."));
  // Перехід на ручні ступені починається з пропозиції програми, якщо інженер ще не ввів своїх.
  if (/^zones\.\d+\.second\.mode$/.test(path) && !second().hand) offer(second(), value);
  if (STRUCTURE.test(path)) again(x.id); else { update(); if (path.endsWith(".name")) document.querySelector(`#open${U.open} span`).textContent = value; if (path.endsWith(".on") && !path.includes("parts")) x.closest(".item").classList.toggle("off", !value); }
});
document.addEventListener("change", async (e) => {
  if (e.target.id !== "file" || !e.target.files[0]) return;
  try { fromFile = readProject(await e.target.files[0].text()); renderPicker(fromFile.length ? "Виберіть будівлю з файла:" : "У цьому файлі немає розрахунків водоспоживання будівлі."); }
  catch (x) { fromFile = []; renderPicker("Файл не прочитано. Потрібен файл проєкту, збережений на сайті."); }
});
const at = (e) => { const r = $("graph").getBoundingClientRect(), L = U.view === "bal" ? 54 : 48, h = Math.floor((e.clientX - r.left - L) / (r.width - L - 6) * 24); return h >= 0 && h < 24 ? h : null; };
for (const t of ["pointermove", "pointerdown"]) document.addEventListener(t, (e) => { const h = e.target.closest?.("#graph") ? at(e) : null; if (h !== hover && $("graph")) { hover = h; drawMain(); } });
document.addEventListener("keydown", (e) => {
  const s = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (!s) return;
  if (e.target.id === "graph") { e.preventDefault(); hover = ((hover ?? R.maxHour - s) + s + 24) % 24; drawMain(); }
  else if (e.target.dataset?.tab) { const k = Object.keys(TABS); U.tab = k[(k.indexOf(U.tab) + s + k.length) % k.length]; renderPane(); $(`tab-${U.tab}`).focus({ preventScroll: true }); }
});
let width = 0; const watch = new ResizeObserver(() => { if (!R || $("graph").clientWidth === width) return; width = $("graph").clientWidth; drawMain(); if (U.tab === "tanks" || U.tab === "pumps") renderPane(); });
function start(old) {
  renderControls();
  if (!old) try { old = JSON.parse(localStorage.getItem(KEY)); } catch (e) { /* почнемо з прикладу */ }
  try { if (!old?.S?.consumers) throw 0; S = old.S; U = { ...U, ...old.U }; render(); } catch (e) { fresh("mix"); render(); }
  watch.observe($("graph"));
}
const hot = window.claude?.hot; hot?.snapshot?.(() => ({ S, U }));
hot?.ready ? hot.ready((d) => start(d?.S ? d : null)) : start(hot?.data?.S ? hot.data : null);
}
