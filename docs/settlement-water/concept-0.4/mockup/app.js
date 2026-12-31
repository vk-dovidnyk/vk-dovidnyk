{
const $ = (id) => document.getElementById(id), C = Core, sum = C.sum;
const esc = (x) => String(x).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const n = (x, d = 0) => x.toLocaleString("uk-UA", { minimumFractionDigits: d, maximumFractionDigits: d });
const v = (x) => Math.abs(x) < .005 ? "0" : n(x, Math.abs(x) < 10 ? 2 : Math.abs(x) < 1000 ? 1 : 0), v1 = (x) => n(x, 1), ed = (x) => x === null || x === undefined ? "" : String(x).replace(".", ",");
const hr = (h) => `${h}–${h + 1}`, peak = (a) => Math.max(...a), hh = (m) => `${Math.floor(m / 60) % 24}:${String(m % 60).padStart(2, "0")}`;
const TYPES = { homes: "Забудова", plant: "Підприємство", building: "Будівля з проєкту", water: "Полив", object: "Інший споживач", extra: "Невраховані витрати" };
const TABS = { use: "Витрати", pumps: "Насоси", tanks: "Резервуар і башта", fire: "Пожежа", net: "Для мережі", hours: "За годинами" };
const SRC = { dbn: ["ДБН", "Норма або формула ДБН"], book: ["Книга", "Довідкові дані Хоружого, Ткачука або Белана, Хоружого"], input: ["Введено", "Число інженера"], import: ["З проєкту", "Збережений розрахунок будівлі"], guess: ["Припущення", "Прийнято без норми, треба підтвердити"], miss: ["Бракує", "Даних немає"] };
const src = (k) => `<span class="src ${k}" title="${SRC[k][1]}">${SRC[k][0]}</span>`;
const col = (t) => `var(--${t})`, dot = (t) => `<i class="dot" style="background:${col(t)}"></i>`;
// Споживачі одного типу мають один колір, кожен наступний трохи світліший.
const hue = (c) => { const k = S.consumers.filter((x) => x.type === c.type).indexOf(c); return k ? `color-mix(in srgb, ${col(c.type)} ${Math.max(40, 100 - 28 * k)}%, #fff)` : col(c.type); }, dotOf = (c) => `<i class="dot" style="background:${hue(c)}"></i>`;
let S, R, U = { tab: "use", open: 0, more: [], unit: "pct", view: "book", hide: [] }, hover = null, picker = false, fromFile = [], undo = null;

function recalc() {
  R = C.calculate(S);
  if (S.auto && S.pumps.mode === "steps" && R.total > 0) { const b = C.bestSteps(R.use); Object.assign(S.pumps, { from: b.from, to: b.to, share: b.share }); R = C.calculate(S); }
}
const itemOf = (c) => R.items.find((x) => x.c === c) ?? null, KEY = "maket-vodospozhyvannia-0.4-b";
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
  if (U.view === "sum") return drawSum(svg, W, H);
  const top = nice(1.08 * f(peak([...use, ...(pumps ? [...R.pump2, ...R.pump1] : [])])) || 1), { x, y, o, L, T, B } = axes(W, H, top, name, book), Y = (q) => y(f(q)), bw = x(1) - x(0); let out = o;
  if (!book) use.forEach((_, h) => { let q = 0; for (const l of shown) if (l.hours[h] > 0) { const a = Y(q), b = Y(q + l.hours[h]); q += l.hours[h]; if (a - b > .6) out += `<rect x="${x(h) + .75}" y="${b}" width="${bw - 1.5}" height="${Math.max(.6, a - b - 1)}" fill="${l.color}" opacity="${hover === null || hover === h ? 1 : .5}"/>`; } });
  else if (hover !== null) out += `<rect x="${x(hover)}" y="${T}" width="${bw}" height="${B - T}" fill="var(--tint)" opacity=".7"/>`;
  if (pumps) out += `<path d="${stepPath(R.pump1, x, Y)}" fill="none" ${PEN.one}/>${R.direct ? "" : `<path d="${stepPath(R.pump2, x, Y)}" fill="none" ${PEN.two}/>`}`;
  const zero = use.findIndex((q) => q > 0) >= 0; if (zero) out += `<path d="${stepPath(use, x, Y)}" fill="none" ${book ? PEN.use : 'stroke="var(--ink)" stroke-width="1.6"'}/>`;
  const m = use.indexOf(peak(use));
  if (book && W > 480 && zero) {
    // Розмірні лінії з підписом уздовж, як у книзі.
    const dim = (h, q, text) => { const a = x(h + .5), b = Y(q); if (B - b < 70) return ""; return `<path d="M${a} ${B}V${b}M${a - 4} ${B - 8}L${a} ${B}L${a + 4} ${B - 8}M${a - 4} ${b + 8}L${a} ${b}L${a + 4} ${b + 8}" fill="none" stroke="var(--ink)" stroke-width="1.1"/><text class="s" transform="translate(${a - 6} ${B - 12}) rotate(-90)">${text}</text>`; };
    out += dim(m, use[m], `P max = ${v(f(use[m]))}`);
    if (pumps && R.steps) { const lo = [...Array(24).keys()].filter((h) => R.pump2[h] === R.pump2[S.pumps.from]), hi = [...Array(24).keys()].filter((h) => !lo.includes(h) && Math.abs(h - m) > 2); if (lo.length) out += dim(lo.find((h) => h >= 1) ?? lo[0], R.pump2[lo[0]], `P₁ = ${v(f(R.pump2[lo[0]]))}`); if (hi.length) { const h = hi[Math.floor(hi.length * .7)]; out += dim(h, R.pump2[h], `P₂ = ${v(f(R.pump2[h]))}`); } }
    else if (pumps && S.pumps.first === "all") { const h = m > 12 ? 8 : 18; out += dim(h, R.avg, `P сер = ${v(f(R.avg))}`); }
  } else if (zero) for (const [h, t] of [[m, "найбільша"]]) { const text = `${t} ${v(f(use[h]))}`, w = text.length * 3.8; out += `<text class="s" x="${Math.min(Math.max(x(h + .5), L + w), W - 6 - w)}" y="${Math.max(Y(pumps ? Math.max(use[h], R.pump2[h], R.pump1[h]) : use[h]) - 8, 12)}" text-anchor="middle">${text}</text>`; }
  svg.innerHTML = out; svg.setAttribute("aria-label", `Погодинний графік. Найбільша година ${hr(m)}: ${v(use[m])} м³.`);
  tipAt(x, W, (h) => `<strong>${hr(h)} год, ${name}</strong>${shown.filter((q) => q.hours[h] > 0).map((q) => `<div><span>${esc(q.name)}</span><span>${v(f(q.hours[h]))}</span></div>`).join("")}<div><b>Разом</b><b>${v(f(use[h]))}</b></div>${pumps ? `${R.direct ? "" : `<div><span>НС II</span><span>${v(f(R.pump2[h]))}</span></div>`}<div><span>НС I</span><span>${v(f(R.pump1[h]))}</span></div>` : ""}`);
}
function tipAt(x, W, html) { const t = $("tip"); if (!t) return; t.hidden = hover === null; if (hover === null) return; t.innerHTML = html(hover); t.style.left = `${x(hover + 1) + 240 > W ? Math.max(0, x(hover) - 238) : x(hover + 1) + 8}px`; }
const cumul = (a) => a.reduce((o, q) => [...o, o.at(-1) + q], [0]);
// Інтегральний графік: накопичене споживання й подача у відсотках доби, як на рис. 2.1, б.
function drawSum(svg, W, H) {
  const { x, y, o, B } = axes(W, H, 100, "% добової, накопичено", true), pc = (a) => cumul(a).map((q) => R.total ? q / R.total * 100 : 0), use = pc(R.use), p2 = pc(R.pump2), p1 = pc(R.pump1), line = (a, pen) => `<path d="M${a.map((q, h) => `${x(h)} ${y(q)}`).join("L")}" fill="none" ${PEN[pen]}/>`;
  let out = o + line(p1, "one") + (R.direct ? "" : line(p2, "two")) + line(use, "use");
  const d = p2.map((q, h) => q - use[h]), hi = d.indexOf(peak(d)), lo = d.indexOf(Math.min(...d));
  if (R.hasTower) for (const [h, t, side] of [[hi, "a₁", -1], [lo, "a₂", 1]]) if (Math.abs(d[h]) > .05) { const text = `${t} = ${n(Math.abs(d[h]), 2)} %`, X = x(h), a = y(use[h]), right = side > 0 && X + 100 < W; out += `<circle cx="${X}" cy="${y((use[h] + p2[h]) / 2)}" r="9" fill="none" stroke="var(--loss)" stroke-width="2"/><text class="s" x="${right ? X + 16 : X - 14}" y="${right ? Math.min(a + 22, B - 6) : Math.max(a - 14, 40)}" text-anchor="${right ? "start" : "end"}">${text}</text>`; }
  svg.innerHTML = out; svg.setAttribute("aria-label", "Інтегральний графік споживання й подачі");
  tipAt(x, W, (h) => `<strong>На ${h + 1}:00, % добової</strong><div><span>Спожито</span><span>${v(use[h + 1])}</span></div>${R.direct ? "" : `<div><span>Подала НС II</span><span>${v(p2[h + 1])}</span></div>`}<div><span>Подала НС I</span><span>${v(p1[h + 1])}</span></div>`);
}
function drawLevel(svg, st, color) {
  if (!svg) return; const W = svg.clientWidth, H = svg.clientHeight; if (W < 120) return; const top = nice(st.volume * 1.15 || 1), { x, y, o, L } = axes(W, H, top, "м³ у ємності", false), a = st.level, m = a.indexOf(peak(a)), z = a.indexOf(0), lab = (h, t, dy) => { const w = t.length * 3.9; return `<text class="s" x="${Math.min(Math.max(x(h), L + w), W - 6 - w)}" y="${y(a[h]) + dy}" text-anchor="middle">${t}</text>`; };
  svg.innerHTML = o + (st.volume > 1e-6 ? `<path d="M${x(0)} ${y(0)}L${a.map((q, h) => `${x(h)} ${y(q)}`).join("L")}V${y(0)}Z" fill="${color}" opacity=".16"/><path d="M${a.map((q, h) => `${x(h)} ${y(q)}`).join("L")}" fill="none" stroke="${color}" stroke-width="2.6"/>${lab(m, `повна, ${v(a[m])}`, -7)}<circle cx="${x(z)}" cy="${y(0)}" r="4" fill="${color}"/><path d="M${x(0)} ${y(a[0])}H${x(24)}" stroke="var(--muted)" stroke-dasharray="3 4"/>` : "");
}

const dayCell = (l, k) => l[k] === null ? `<span class="none" tabindex="0" title="${{ avg: "Джерело не дає способу визначити середню добу для цієї складової", min: "Джерело не дає коефіцієнта найменшої доби для цієї складової" }[k] ?? ""}">не визначено</span>` : v(l[k]);

const GN = (g) => ({ times: "за годинами будівлі", k: "за K населеного пункту", even: "рівномірно" })[g] ?? C.OBJECTS[g][0].toLowerCase();
const partGraphs = (p) => [["auto", `Пропоную: ${GN(C.suggest(p))}`], ...(p.residents ? [["k", "За K населеного пункту"]] : []), ...Object.entries(C.OBJECTS).map(([k, x]) => [k, x[0]]), ["even", "Рівномірно всю добу"], ["own", "Свій графік"]];
const MODES = { steps: ["НС II у два ступені", "резервуар і башта"], even: ["НС II рівномірно", "резервуар і башта"], follow: ["НС II за споживанням", "резервуар, без башти"], direct: ["НС I одразу в мережу", "лише башта, без резервуара"] };
/* ---------- Ліворуч: вихідні дані ---------- */
const list2 = (a) => a.map(ed).join(" і "), actions = (i) => `<div class="actions"><button class="mini" type="button" id="only" data-only="${i}">Його графік</button><button class="mini" type="button" id="copy" data-copy="${i}">Копіювати</button><button class="mini" type="button" id="remove" data-remove="${i}">Прибрати</button></div>`;
const NOW = {
  coef: (c) => `K доб. ${list2([c.kmax, c.kmin])}, α ${list2([c.amax, c.amin])}`,
  season: (c) => `${c.kSum || c.kWin ? `K літній ${ed(c.kSum) || "не задано"}, зимовий ${ed(c.kWin) || "не задано"}` : "сезон не задано"}, душ ${ed(c.netNorm)} л`,
  extra: () => S.extra.base === "all" ? `${ed(S.extra.pct)} % від усього водоспоживання` : "відсоток від населення кожної зони",
  pumps: () => `${MODES[S.pumps.mode][0]}${S.pumps.first === "all" ? ", НС I цілодобово" : `, НС I з ${S.pumps.on}:00 до ${S.pumps.off || 24}:00`}`,
  fire: () => R.fire.ok ? `${v1(R.fire.q)} л/с, ${S.fire.time} год` : "бракує даних",
  tank: () => S.tank.single === null ? "не вказано" : S.tank.single ? `один, аварія ${S.tank.repair ? `${ed(S.tank.repair)} год` : "без тривалості"}` : "два і більше",
};
const FORM = {
  homes: (c, p) => `<div class="fields">${num(`${p}.people`, "Жителів", 1, 1e7)}${num(`${p}.norm`, "Норма, л/добу", 1, 1000)}${num(`${p}.extra`, "Невраховані, %", 0, 100)}${pick(`${p}.graph`, "Графік", [["auto", "Найближчий"], ...C.GRAPH_K.map((k) => [k, `Для K = ${ed(k)}`]), ["own", "Свій, 24 частки"]])}</div>${c.graph === "own" ? `<div class="field"><label for="paste">Вставте 24 числа з Excel або впишіть нижче</label><input id="paste" data-paste="${p}.own" placeholder="1,5  1,5  1,5 …"></div><div class="own">${c.own.map((x, h) => `<div><label for="${p}.own.${h}">${hr(h)}, %</label>${cell(`${p}.own.${h}`, hr(h))}</div>`).join("")}</div>` : ""}<div class="box" id="kbox"></div>
${more("coef", "Коефіцієнти", NOW.coef(c), `<div class="fields">${num(`${p}.kmax`, "K<sub>доб.max</sub>, 1,1–1,3", 1, 2)}${num(`${p}.kmin`, "K<sub>доб.min</sub>, 0,7–0,9", 0.1, 1)}${num(`${p}.amax`, "α<sub>max</sub>, 1,2–1,4", 1, 2)}${num(`${p}.amin`, "α<sub>min</sub>, 0,4–0,6", 0.1, 1)}${pick(`${p}.betaBy`, "β за кількістю жителів", [["system", "усієї системи"], ["own", "лише цієї зони"]], "two")}</div>`)}`,
  plant: (c, p) => `<div class="fields">${pick(`${p}.count`, "Змін на добу", [1, 2, 3].map((x) => [x, x]))}${pick(`${p}.len`, "Тривалість зміни", [[7, "7 год"], [8, "8 год"], [12, "12 год"]])}<div class="field"><label for="${p}.start">Початок першої</label>${time(`${p}.start`, "Початок першої зміни")}</div>${pick(`${p}.mode`, "Вода на технологію", [["even", "Рівномірно"], ["own", "За графіком"]])}</div>
${c.shifts.map((_, s) => { const a = (C.clock(c.start) ?? 480) + s * c.len * 60, q = `${p}.shifts.${s}`; return `<div class="shift"><p>${s + 1} зміна, ${hh(a % 1440)}–${hh((a + c.len * 60) % 1440)}</p>${c.mode === "own" ? "" : num(`${q}.tech`, "Технічна, м³") + num(`${q}.pot`, "Питна, м³")}${num(`${q}.cold`, "Холодні цехи, осіб")}${num(`${q}.hot`, "Гарячі цехи, осіб")}${num(`${q}.nets`, "Душових сіток")}</div>`; }).join("")}
${c.mode === "own" ? periods(`${p}.periods`, "м³/год") : check(`${p}.techOwn`, "Технічна вода з окремого джерела, у спільний графік не додавати")}
${more("season", "Сезон і душ", NOW.season(c), `<div class="fields">${num(`${p}.kSum`, "K літній", 0.5, 3, 'data-empty placeholder="не задано"')}${num(`${p}.kWin`, "K зимовий", 0.1, 2, 'data-empty placeholder="не задано"')}${num(`${p}.netNorm`, "Л на душову сітку за зміну", 1, 5000, "", "two")}</div>`)}`,
  building: (c, p) => { const i = S.consumers.indexOf(c); return `${c.newer ? `<div class="box warn"><b>У проєкті вже редакція ${c.newer.revision}.</b> Середня доба: було ${v(c.peaks.QT)}, стало ${v(C.readBuilding(c.newer).peaks.QT)} м³.<div class="actions"><button class="mini" type="button" id="renew" data-renew="${i}">Оновити</button><button class="mini" type="button" id="keep" data-keep="${i}">Лишити редакцію ${c.revision}</button></div></div>` : ""}
<p class="cap">«${esc(c.from)}», редакція ${esc(c.revision)}. Норми, людей і зміни змінюють у самому розрахунку будівлі.</p>
<div class="fields">${pick(`${p}.base`, "Яку добу брати в баланс", [["QT", `Середню, ${v(c.peaks.QT)} м³`], ...(c.parts.some((x) => x.residents) ? [["QTK", "Середню · K доб.max для мешканців"]] : []), ...(c.peaks.Qmax ? [["Qmax", `Найбільшу, ${v(c.peaks.Qmax)} м³`]] : [])], "two")}${c.base === "QTK" ? num(`${p}.kmax`, "K<sub>доб.max</sub>, 1,1–1,3", 1, 2) : ""}</div><div class="box warn" id="twice" hidden></div>
<div>${c.parts.map((x, k) => `<div class="part"><label class="check"><input type="checkbox" id="${p}.parts.${k}.on" data-path="${p}.parts.${k}.on"${x.on ? " checked" : ""}><span>${esc(x.name)}<small>${[x.count !== null ? `${esc(x.unit)}: ${n(x.count)}` : "", x.norm ? `по ${ed(x.norm)} л` : "", C.hasTimes(x) ? x.events.map((e) => `${hh(e.start)}–${(e.start + e.length) % 1440 ? hh(e.start + e.length) : "24:00"}`).join(", ") : "без годин"].filter(Boolean).join(", ")}</small></span></label>${pick(`${p}.parts.${k}.graph`, "", partGraphs(x))}${x.graph === "own" ? periods(`${p}.parts.${k}.periods`, "м³/год") : ""}</div>`).join("")}</div>`; },
  water: (c, p) => `<div class="fields">${num(`${p}.area`, "Площа, м²", 1, 1e8)}${num(`${p}.norm`, "Норма, л/м²", 0.1, 50)}${num(`${p}.times`, "Поливів на добу", 1, 10)}</div>${periods(`${p}.spans`, "")}${check(`${p}.local`, "Вода з місцевого джерела, у спільний графік не додавати")}<div class="box" id="wbox"></div>`,
  object: (c, p) => `<div class="fields">${num(`${p}.volume`, "Витрата, м³/добу", 0, 1e6)}${pick(`${p}.kind`, "Графік", [...Object.entries(C.OBJECTS).map(([k, x]) => [k, x[0]]), ["own", "Свій графік"]])}</div>${c.kind === "own" ? periods(`${p}.periods`, "м³/год") + '<p class="cap">Проміжки задають лише розподіл, його зведено до добової витрати.</p>' : ""}`,
};
const amount = (c) => { const x = itemOf(c); return x ? x.max.value > 0 || !x.sepMax ? `<b>${v(x.max.value)}</b> <small>м³/добу</small>` : "<small>окреме джерело</small>" : "<small>не враховано</small>"; };
function renderItems() {
  $("items").innerHTML = S.consumers.map((c, i) => { const p = `consumers.${i}`, open = U.open === i; return `<div class="item${c.on ? "" : " off"}"><button type="button" id="open${i}" data-open="${i}" aria-expanded="${open}">${dotOf(c)}<span>${esc(c.name)}</span><span id="v${i}">${amount(c)}</span></button>${open ? `<div class="body"><div class="field"><label for="${p}.name">Назва</label><input id="${p}.name" data-path="${p}.name" data-text maxlength="60" value="${esc(c.name)}"></div>${FORM[c.type](c, p)}<div class="notes2" id="notes"></div>${check(`${p}.on`, "Враховувати в розрахунку")}${actions(i)}</div>` : ""}</div>`; }).join("");
}
function renderSystem() {
  const p = S.pumps;
  $("system").innerHTML = more("extra", "Невраховані витрати", NOW.extra(), `<div class="fields">${pick("extra.base", "Відсоток від чого", [["zones", "населення кожної зони, як у книзі"], ["all", "усього водоспоживання (прим. 3 до табл. 1)"]], "two")}${S.extra.base === "all" ? num("extra.pct", "Відсоток, 5–20", 0, 100) : ""}</div>`)
  + more("pumps", "Насосні станції", NOW.pumps(), `<div class="fields">${pick("pumps.mode", "Схема подачі", Object.entries(MODES).map(([k, [a, b]]) => [k, `${a}: ${b}`]), "two")}${pick("pumps.first", "Робота НС I", [["all", "Цілодобово"], ["hours", "У вибрані години"]], "two")}${p.first === "hours" ? pick("pumps.on", "НС I з", hours()) + pick("pumps.off", "до", hours(true)) : ""}${p.mode === "steps" ? pick("pumps.from", "Малий ступінь з", hours()) + pick("pumps.to", "до", hours(true)) + num("pumps.share", "Малий ступінь, % доби за годину", 0, 4.16, "", "two") : ""}</div>${p.mode === "steps" ? check("auto", "Підбирати ступені так, щоб башта була найменшою") : ""}`)
  + more("fire", "Пожежа", NOW.fire(), `<div class="fields">${R.people ? pick("fire.high", "Забудова", [["null", "Не вказано"], ["false", "До двох поверхів"], ["true", "Три й вище"]]) : num("fire.outer", "Зовнішнє гасіння, л/с", 0, 500, 'data-empty placeholder="не задано"') + num("fire.area", "Площа підприємства, га", 0.1, 10000, 'data-empty placeholder="не задано"')}${num("fire.inner", "Внутрішнє гасіння, л/с", 0, 200, 'data-empty placeholder="не задано"')}${pick("fire.time", "Тривалість гасіння", [["null", "Не вказано"], [3, "3 години"], [2, "2 години"]])}${R.people && R.plants ? pick("fire.place", "Підприємство", [["", "Не вказано"], ["in", "у межах пункту"], ["out", "поза межами"]]) : ""}</div>${check("fire.refill", "Під час пожежі НС I поповнює резервуар (I і II категорія)")}`)
  + more("tank", "Водоводи до резервуара", NOW.tank(), `<div class="fields">${pick("tank.single", "Кількість", [["null", "Не вказано"], ["false", "Два і більше"], ["true", "Один"]])}${S.tank.single ? num("tank.repair", "Аварія, год (табл. 37)", 1, 72, 'data-empty placeholder="не задано"') : ""}</div>`);
}
// Пояснення під полями вибраного споживача. Оновлюються під час введення, самі поля не перемальовуються.
function renderHints() {
  S.consumers.forEach((c, i) => { $(`v${i}`).innerHTML = amount(c); });
  for (const k of ["extra", "pumps", "fire", "tank"]) $(`now-${k}`).textContent = NOW[k]();
  const c = S.consumers[U.open], x = c && (itemOf(c) ?? C.consumer(c, R.people)); if (!x) return;
  for (const k of ["coef", "season"]) if ($(`now-${k}`)) $(`now-${k}`).textContent = NOW[k](c);
  if ($("kbox")) $("kbox").innerHTML = `K = α · β = ${ed(c.amax)} · ${n(x.beta, 3)} = <b>${n(x.k, 2)}</b> ${src("dbn")}<br>Графік має K = <b>${n(x.real, 2)}</b> ${src(c.graph === "own" ? "input" : "book")}, різниця ${n(Math.abs(x.real / x.k - 1) * 100, 1)}\u00a0%.${c.graph === "own" && Math.abs(x.shareSum - 100) > .05 ? ` Сума часток ${n(x.shareSum, 1)} %, зведено до 100 %.` : ""}`;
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
  const list = [["НС I", v(peak(R.pump1)), `м³/год, ${R.hours1} год`]]; if (!R.direct) list.push(["Резервуар", v(R.tank.volume), "м³ регулює", 1], ["НС II", v(peak(R.pump2)), "м³/год, найбільше"]); list.push(["Мережа", v(R.max), "м³/год, найбільше"]);
  if ($("pane").clientWidth < 560) {
    // На телефоні схема йде згори вниз, щоб усе було видно без прокручування.
    let o = ""; list.forEach((b, i) => { const y = i * 108; o += `<g transform="translate(0 ${y - 74})">${box(0, ...b)}</g>`; if (i) o += `<path d="M68 ${y - 34}V${y - 8}m-6 0l6 8l6 -8" fill="none" stroke="var(--accent)" stroke-width="2.4"/>`; });
    if (R.hasTower) { const y = (list.length - 1) * 108 - 21; o += `<path d="M68 ${y}H176" stroke="var(--accent)" stroke-width="2.4"/><rect x="176" y="${y - 19}" width="52" height="38" rx="6" fill="var(--tint)" stroke="var(--accent)" stroke-width="1.6"/><path d="M178 ${y - 3}h48" stroke="var(--accent)" stroke-width="1.5"/><text class="s" x="176" y="${y + 38}">Башта ${v(R.tower.volume)} м³</text><text x="176" y="${y + 55}">регулює</text>`; }
    return `<svg class="flow" viewBox="-2 -2 330 ${list.length * 108 - 28}" role="img" aria-label="Схема подачі води">${o}</svg>`;
  }
  const step = R.direct ? 250 : 186, x0 = (820 - (list.length - 1) * step - 136) / 2; let o = ""; list.forEach((b, i) => { const x = x0 + i * step; o += box(x, ...b); if (i) o += pipe(x - step + 136, x); });
  if (R.hasTower) { const x = x0 + (list.length - 1) * step - (step - 136) / 2; o += `<path d="M${x} 111V46" stroke="var(--accent)" stroke-width="2.4"/><rect x="${x - 26}" y="8" width="52" height="38" rx="6" fill="var(--tint)" stroke="var(--accent)" stroke-width="1.6"/><path d="M${x - 24} 24H${x + 24}" stroke="var(--accent)" stroke-width="1.5"/><text class="s" x="${x + 36}" y="24">Башта ${v(R.tower.volume)} м³</text><text x="${x + 36}" y="41">регулює</text>`; }
  return `<div class="scroll"><svg class="flow" viewBox="0 0 820 156" role="img" aria-label="Схема подачі води">${o}</svg></div>`;
}
const level = (id, st, name) => `<div class="col"><h3>${name}</h3><svg class="chart low" id="${id}" role="img" aria-label="Скільки води в ємності протягом доби"></svg><div><div class="row"><span>Найбільший надлишок</span><b>${v(st.surplus)} м³</b></div><div class="row"><span>Найбільша нестача</span><b>${v(st.deficit)} м³</b></div><div class="row"><span>Рівень о 0:00 і о 24:00</span><b>${v(st.level[0])} = ${v(st.level[24])} м³</b></div><div class="row t"><span>Регулювальний об’єм</span><b>${v(st.volume)} м³</b></div></div></div>`;
function cases() {
  const F = R.fire, dir = R.hasTower ? (h) => { const d = R.pump2[h] - R.use[h]; return Math.abs(d) < .05 ? "не працює" : d > 0 ? `приймає ${v1(d / 3.6)}` : `віддає ${v1(-d / 3.6)}`; } : () => "немає", t = R.pump2.map((q, h) => q - R.use[h]), th = t.indexOf(peak(t));
  return [["MAXD-HMAX", "Найбільша година найбільшої доби", hr(R.maxHour), R.max / 3.6, dir(R.maxHour)], ["MAXD-HAVG", "Середня година найбільшої доби", "", R.avg / 3.6, ""], ["MAXD-HMIN", "Найменша година найбільшої доби", hr(R.minHour), R.min / 3.6, dir(R.minHour)], ["MAXD-FIRE", "Найбільша година й пожежа", hr(R.maxHour), F.ok && !R.direct ? R.max / 3.6 + F.q : null, F.ok ? R.direct ? "гасіння не з мережі" : "" : "бракує даних про пожежу"], ...(R.hasTower && t[th] > .05 ? [["MAXD-FILL", "Найбільше надходження в башту", hr(th), R.use[th] / 3.6, dir(th)]] : []),
    ["AVGD-HAVG", "Середня година середньої доби", "", R.day.avg.full ? R.day.avg.value / 24 / 3.6 : null, R.day.avg.full ? "" : "середню добу визначено не для всіх"], ["MIND-HMIN", "Найменша година найменшої доби", "", R.least === null ? null : R.least / 3.6, R.least === null ? "немає способу для підприємства" : "лише забудова"]];
}
function issues() {
  const out = []; R.items.forEach((x) => x.notes.forEach(([k, t]) => out.push([k === "warn" ? "miss" : k, x.c.name, t, S.consumers.indexOf(x.c)])));
  if (S.extra.base === "all" || R.items.some((x) => x.lines.some((l) => l.key))) out.push(["guess", "Невраховані витрати", "Від чого брати відсоток, ще не затверджено (розділ 14 ТЗ, питання 1).", "extra"]);
  if (R.fire.need.length) out.push(["miss", "Пожежа", `Запас не пораховано. Потрібно: ${R.fire.need.join("; ")}.`, "fire"]); else out.push(["guess", "Пожежа", "Алгоритм попередній, його ще звіряють із ДБН (розділ 14 ТЗ, питання 7).", "fire"]);
  if (S.tank.single === null) out.push(["miss", "Аварійний запас", "Не вказано, скільки водоводів подає воду.", "tank"]); else if (R.lineBreak === null) out.push(["miss", "Аварійний запас", "Для одного водоводу потрібен час ліквідації аварії, таблиця 37 ДБН-74.", "tank"]);
  out.push(["guess", "НС I", "Поповнення пожежного запасу в подачі ще не враховано (ДБН-74, п. 8.8).", "pumps"]);
  return out;
}
/* ---------- Праворуч: значення й графік. Полів введення тут немає ---------- */
function renderSum() {
  const box = (name, value, unit, main) => `<div class="card${main ? " main" : ""}"><span>${name}</span><b>${value}</b><small>${unit}</small></div>`;
  $("sum").innerHTML = box("Найбільша доба", v(R.total), "м³", 1) + box("Середня доба", R.day.avg.full ? v(R.day.avg.value) : "—", R.day.avg.full ? "м³" : "не визначено") + box(`Найбільша година, ${hr(R.maxHour)}`, v(R.max), `м³, або ${v1(R.max / 3.6)} л/с`) + box("K годинної нерівномірності", n(R.k, 2), "спільний");
}
function renderGraph() {
  const all = layers(), only = U.hide.length ? all.filter((l) => !U.hide.includes(l.id)) : all;
  for (const b of document.querySelectorAll("[data-view]")) b.setAttribute("aria-pressed", b.dataset.view === U.view);
  for (const b of document.querySelectorAll("[data-unit]")) b.setAttribute("aria-pressed", b.dataset.unit === U.unit);
  $("units").hidden = U.view === "sum";
  const whole = only.length === all.length || U.view === "sum", lines = (U.view === "stack" ? "" : lg("use", "споживання")) + (whole ? (R.direct ? "" : lg("two", "НС II")) + lg("one", "НС I") : "");
  $("legend").innerHTML = (U.view === "stack" ? all.map((l) => `<button type="button" class="chip" id="hide-${l.id}" data-hide="${l.id}" aria-pressed="${!U.hide.includes(l.id)}" title="Показати або сховати на графіку"><i class="dot" style="background:${l.color}"></i>${esc(l.name)}</button>`).join("") : "") + lines
    + (whole ? "" : `<span class="only">${U.view === "book" ? `Показано: ${only.map((l) => esc(l.name)).join(", ") || "нікого"}. ` : ""}<button class="mini" type="button" id="showAll" data-all>Показати всіх</button></span>`);
  $("under").textContent = U.view !== "sum" ? "" : R.hasTower ? `Відхилення a₁ і a₂ разом дають об’єм башти: ${n(R.tower.volume / R.total * 100, 2)} % доби, або ${v(R.tower.volume)} м³.` : "НС II повторює споживання, тому башти немає.";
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
  $("day").innerHTML = `<h2>Добовий баланс, м³</h2><div class="scroll"><table class="stack balance"><thead><tr><th>Складова</th><th class="n">Середня</th><th class="n">Найбільша</th><th class="n">Найменша</th><th>Звідки</th><th>Як пораховано</th></tr></thead><tbody>${R.items.map((x) => x.lines.length > 1 ? `<tr class="group"><td>${dotOf(x.c)}${esc(x.c.name)}</td>${tot(x)}<td></td><td></td></tr>${x.lines.map((l) => `<tr class="sub${l.sep ? " sep" : ""}"><td>${esc(l.name)}${kind(l)}</td>${td(l)}${tag(l)}</tr>`).join("")}` : x.lines.map((l) => `<tr class="group${l.sep ? " sep" : ""}"><td>${dotOf(x.c)}${esc(x.c.name)}${kind(l)}</td>${td(l)}${tag(l)}</tr>`).join("")).join("")}${R.extra ? `<tr class="group"><td>${dot("extra")}Невраховані витрати, ${ed(S.extra.pct)} %</td><td class="n" data-l="Середня">${v(R.extra.avg)}</td><td class="n" data-l="Найбільша">${v(R.extra.max)}</td><td class="n" data-l="Найменша">${v(R.extra.min)}</td><td>${src("guess")}</td><td class="how">від усього водоспоживання, прим. 3 до табл. 1 ДБН-74</td></tr>` : ""}<tr class="total"><td>Разом у спільному водопроводі</td><td class="n" data-l="Середня">${total(R.day.avg)}</td><td class="n" data-l="Найбільша">${total(R.day.max)}</td><td class="n" data-l="Найменша">${total(R.day.min)}</td><td></td><td></td></tr></tbody></table></div>
${[R.day.avg, R.day.min].some((d) => !d.full) ? '<p class="cap">* Без складових, для яких джерело не дає способу визначити цю добу.</p>' : ""}${sep ? `<p class="cap">З окремих джерел за найбільшу добу: ${v(sep)} м³. У суму не входить.</p>` : ""}
${R.items.filter((x) => x.c.type === "plant").map(plantTable).join("")}`;
}
// Відомість підприємства: показники рядками, зміни стовпцями.
function plantTable(x) {
  const c = x.c, own = c.mode === "own", K = c.kSum, sh = c.shifts.map((s) => { const house = s.cold * .025 + s.hot * .045, wash = s.nets * c.netNorm / 1000, t = own ? 0 : s.tech + s.pot; return { ...s, house, wash, avg: K ? t + house + wash : null, summer: t * (K ?? 1) + house + wash, winter: K && c.kWin ? t * c.kWin + house + wash : null }; });
  const rows = [["Холодні цехи, осіб", "cold", n], ["Гарячі цехи, осіб", "hot", n], ["Душових сіток", "nets", (q) => ed(Math.round(q * 100) / 100)], ...(own ? [] : [["Технічна вода", "tech", v], ["Питна на технологію", "pot", v]]), ["Господарсько-питні потреби", "house", v], ["Душі", "wash", v], ...(own ? [] : [["Разом, середня за рік", "avg", v, 1], ["Разом, літо", "summer", v, 1], ["Разом, зима", "winter", v, 1]])];
  return `<h3>${esc(c.name)} за змінами, м³</h3><div class="scroll"><table><thead><tr><th>Показник</th>${sh.map((_, i) => `<th class="n">${i + 1} зміна</th>`).join("")}<th class="n">Доба</th></tr></thead><tbody>${rows.map(([name, k, f, b]) => `<tr${b ? ' class="bold"' : ""}><td>${name}</td>${sh.some((s) => s[k] === null) ? `<td class="n" colspan="${sh.length + 1}">${NONE}</td>` : `${sh.map((s) => `<td class="n">${f(s[k])}</td>`).join("")}<td class="n"><b>${f(sum(sh.map((s) => s[k])))}</b></td>`}</tr>`).join("")}</tbody></table></div>${own ? `<p class="cap">Технологія за графіком: ${v(x.given)} м³ за добу.</p>` : ""}`;
}
const TAB = {
  use: useTab,
  pumps: () => { const p = S.pumps, best = p.mode === "steps" ? null : C.bestSteps(R.use); return `<div class="head-row"><span class="prelim">Попередньо, це не підбір насосів</span>${change("pumps", "Змінити насоси")}</div>${flow()}<div>${row(`НС I, ${R.hours1} год на добу`, `${v(peak(R.pump1))} м³/год, ${v1(peak(R.pump1) / 3.6)} л/с`)}${R.direct ? "" : R.steps ? row(`НС II, малий ступінь, ${S.pumps.from}:00–${S.pumps.to || 24}:00`, `${v(R.pump2[S.pumps.from])} м³/год`) + row("НС II, великий ступінь", `${v(peak(R.pump2))} м³/год, ${v1(peak(R.pump2) / 3.6)} л/с`) : row("НС II, найбільше", `${v(peak(R.pump2))} м³/год, ${v1(peak(R.pump2) / 3.6)} л/с`)}</div>
<h3>Порівняння схем, регулювальний об’єм</h3><div class="scroll"><table class="variants"><thead><tr><th>Схема</th><th class="n">Резервуар, м³</th><th class="n">Башта, м³</th></tr></thead><tbody>${Object.entries(MODES).map(([k, [a, b]]) => { const x = C.supply(R.use, { ...p, ...(k === "steps" && best ? { from: best.from, to: best.to, share: best.share } : {}), mode: k }); return `<tr${p.mode === k ? ' class="peak"' : ""}><td>${a}<br><small>${b}</small></td><td class="n">${x.direct ? "немає" : v(x.tank.volume)}</td><td class="n">${x.hasTower ? v(x.tower.volume) : "немає"}</td></tr>`; }).join("")}</tbody></table></div>`; },
  tanks: () => `<div class="head-row"><span class="cap">Регулювальний об’єм за графіками, ДБН-74, п. 13.1.2</span>${change("pumps", "Змінити насоси")}</div><div class="pair">${R.direct ? "<p>Резервуара чистої води в цій схемі немає.</p>" : level("lv1", R.tank, "Резервуар чистої води")}${R.hasTower ? level("lv2", R.tower, "Водонапірна башта") : "<p>НС II повторює споживання, тому башти немає.</p>"}</div>${R.direct ? "" : row("Аварійний запас, п. 13.1.6", S.tank.single === null ? change("tank", "вкажіть водоводи") : S.tank.single === false ? "не потрібен" : R.lineBreak === null ? change("tank", "вкажіть тривалість аварії") : `${v(R.lineBreak)} м³`, 1)}${S.tank.single && R.lineBreak ? '<p class="cap">70 % середньогодинної витрати. Виробничі потреби за аварійним графіком і додатковий пожежний об’єм сюди не входять.</p>' : ""}`,
  fire: () => { const F = R.fire; return `<div class="head-row"><span class="prelim">Алгоритм ще не затверджено</span>${change("fire", F.ok ? "Змінити дані про пожежу" : "Ввести дані про пожежу")}</div>${F.ok ? `${S.fire.place === "out" ? `<p class="note">${src("miss")}<span>Підприємство поза межами пункту: пожежі рахують за п. 6.2.12 ДБН-74. Тут показано лише населений пункт.</span></p>` : ""}<div>${row("Одночасних пожеж", F.count)}${row("На всі пожежі разом", `${v1(F.q)} л/с`)}${row(`Вода на гасіння, ${S.fire.time} год`, `${v(F.water)} м³`)}${R.direct ? "" : row(`Споживання за ці години, ${F.from}–${(F.from + S.fire.time - 1) % 24 + 1}`, `${v(F.best)} м³`) + (F.refill ? row("Поповнення від НС I", `−${v(F.refill)} м³`) : "")}${row(R.direct ? "Окремі пожежні резервуари" : "Пожежний запас у резервуарах", `${v(F.volume)} м³`, 1)}${F.tower !== null ? row("10 хвилин у башті, п. 13.1.5", `${v(F.tower)} м³`, 1) : ""}</div>` : `<p>Запас не пораховано. Потрібно вказати ліворуч:</p><ul class="need">${F.need.map((x) => `<li>${x}</li>`).join("")}</ul>`}`; },
  net: () => { const B = R.items.filter((x) => x.c.type === "building"), H = sum(B.map((x) => x.c.peaks.hour ?? 0)), together = B.length ? peak(R.use.map((_, h) => sum(B.map((x) => x.hours[h])))) : 0, q = (x) => x === null ? '<span class="none" title="У розрахунку будівлі цього числа немає">немає</span>' : v(x);
    return `<p class="cap">Витрата всієї системи, ДБН-74, п. 8.10. Вузлові витрати рахує калькулятор мережі.</p><div class="scroll"><table class="stack"><thead><tr><th>Випадок</th><th>Година</th><th class="n">л/с</th><th>Башта, л/с, і примітка</th></tr></thead><tbody>${cases().map(([code, name, h, q, t]) => `<tr><td>${name}<br><small>${code}</small></td><td class="h"${h ? ' data-l="Година"' : ""}>${h}</td><td class="n"${q === null ? "" : ' data-l="Витрата, л/с"'}>${q === null ? NONE : `<b>${v1(q)}</b>`}</td><td class="w">${t}</td></tr>`).join("")}</tbody></table></div>${B.length ? `<h3>Піки окремих будівель</h3><p class="cap">Для вводів у самі будівлі. До спільного графіка не додаються.</p><div class="scroll"><table class="stack"><thead><tr><th>Будівля</th><th class="n">Середня доба, м³</th><th class="n">Найбільша доба, м³</th><th class="n">Найбільша година, м³</th><th class="n">Секундна, л/с</th></tr></thead><tbody>${B.map((x) => `<tr><td>${esc(x.c.name)}<br><small>редакція ${esc(x.c.revision)}</small></td><td class="n" data-l="Середня доба">${q(x.c.peaks.QT)}</td><td class="n" data-l="Найбільша доба">${q(x.c.peaks.Qmax)}</td><td class="n" data-l="Найбільша година">${q(x.c.peaks.hour)}</td><td class="n" data-l="Секундна">${q(x.c.peaks.second)}</td></tr>`).join("")}</tbody></table></div>${B.length > 1 ? `<div class="box">Сума найбільших годин усіх будівель <b>${v(H)} м³/год</b>. За графіками вони разом беруть щонайбільше <b>${v(together)} м³/год</b>, бо піки не збігаються в часі.</div>` : ""}` : ""}`; },
  hours: () => { const all = layers(); return `<div class="head-row"><span class="cap">м³ за годину</span><button class="mini" type="button" id="excel" data-excel>Копіювати для Excel</button></div><div class="scroll"><table class="grid"><thead><tr><th>Година</th><th class="n">Разом</th><th class="n">% доби</th><th class="n">л/с</th>${R.direct ? "" : '<th class="n">НС II</th>'}<th class="n">НС I</th>${all.map((l) => `<th class="n">${esc(l.name)}</th>`).join("")}</tr></thead><tbody>${R.use.map((q, h) => `<tr${h === R.maxHour ? ' class="peak"' : ""}><td class="h">${hr(h)}</td><td class="n"><b>${v1(q)}</b></td><td class="n">${n(R.total ? q / R.total * 100 : 0, 2)}</td><td class="n">${v1(q / 3.6)}</td>${R.direct ? "" : `<td class="n">${v1(R.pump2[h])}</td>`}<td class="n">${v1(R.pump1[h])}</td>${all.map((l) => `<td class="n">${v1(l.hours[h])}</td>`).join("")}</tr>`).join("")}<tr class="total"><td>Доба</td><td class="n">${v1(R.total)}</td><td class="n">100</td><td></td>${R.direct ? "" : `<td class="n">${v1(sum(R.pump2))}</td>`}<td class="n">${v1(sum(R.pump1))}</td>${all.map((l) => `<td class="n">${v1(sum(l.hours))}</td>`).join("")}</tr></tbody></table></div>`; },
};
function renderPane() {
  $("tabs").innerHTML = Object.entries(TABS).map(([k, t]) => `<button type="button" role="tab" id="tab-${k}" data-tab="${k}" aria-controls="pane" aria-selected="${U.tab === k}">${t}</button>`).join("");
  $("pane").innerHTML = TAB[U.tab](); $("pane").setAttribute("aria-labelledby", `tab-${U.tab}`); drawLevels();
}
function drawLevels() { if (!R.direct) drawLevel($("lv1"), R.tank, "#0c6a83"); if (R.hasTower) drawLevel($("lv2"), R.tower, "#4a3aa7"); }
function renderIssues() {
  const rank = ["miss", "guess", "book"], list = issues().sort((a, b) => rank.indexOf(a[0]) - rank.indexOf(b[0])), miss = list.filter(([k]) => k === "miss").length;
  $("issues").innerHTML = `<h2>Що ще не визначено</h2><p class="cap">${miss ? `Бракує даних: ${miss}. ` : "Усі дані введено. "}Решта рядків: припущення, які треба підтвердити.</p><div class="scroll"><table class="stack"><tbody>${list.map(([k, a, t, go], i) => `<tr><td>${src(k)}</td><td class="w"><b>${esc(a)}.</b> ${esc(t)}</td><td class="n w"><button class="mini" type="button" id="go${i}" data-go="${go}">До полів</button></td></tr>`).join("")}</tbody></table></div>`;
}

/* ---------- Оновлення ---------- */
function results() { recalc(); renderSum(); renderGraph(); renderPane(); renderDay(); renderIssues(); renderHints(); save(); }
function render() { recalc(); document.querySelectorAll("[data-preset]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.preset === S.preset)); $("picker").hidden = !picker; $("addBuilding").setAttribute("aria-expanded", picker); if (picker) renderPicker(); renderItems(); renderSystem(); results(); }
function update() { results(); for (const k of ["from", "to", "share"]) { const e = $(`pumps.${k}`); if (e && e !== document.activeElement) e.value = k === "share" ? n(S.pumps.share, 2) : S.pumps[k]; } }
const again = (id) => { render(); const e = id && $(id); if (e) e.focus({ preventScroll: true }); };
function fresh(id) { S = { preset: id, auto: id !== "book", ...PRESETS[id]() }; U.open = 0; U.hide = []; picker = false; undo = null; }
let timer; const say = (html) => { $("toast").innerHTML = html; $("toast").hidden = false; clearTimeout(timer); timer = setTimeout(() => { $("toast").hidden = true; }, 6000); };
const NEW = { homes: () => homes("Нова забудова", 1000, 150, 10), plant: () => plant("Нове підприємство", [[0, 50, 50, 0, 4]]), water: () => watering("Новий полив", 5000, 4, [["04:00", "07:00"]]), object: () => object("Новий споживач", "canteen", 10) };
function added(c) { S.consumers.push(c); U.open = S.consumers.length - 1; U.hide = []; picker = false; again(`consumers.${U.open}.name`); $(`open${U.open}`).scrollIntoView({ block: "nearest" }); }

document.addEventListener("click", (e) => {
  const b = e.target.closest("button"); if (!b) return; const d = b.dataset;
  if (d.tab || d.view || d.preset || d.open) $("toast").hidden = true;
  if (d.preset) { fresh(d.preset); render(); }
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
  else if (d.more) { const l = get(d.more), z = l.at(-1), a = C.clock(z[1]) ?? 0, p2 = (m) => `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`; l.push([p2(a % 1440), p2((a + 60) % 1440), ...z.slice(2)]); again(`${d.more}.${l.length - 1}.0`); }
  else if (d.cut) { const k = d.cut.lastIndexOf("."); get(d.cut.slice(0, k)).splice(+d.cut.slice(k + 1), 1); render(); }
  else if (d.view) { U.view = d.view; hover = null; renderGraph(); save(); }
  else if (d.unit) { U.unit = d.unit; renderGraph(); save(); }
  else if (d.only) { U.hide = layers().map((l) => l.id).filter((id) => id !== +d.only); if (U.view === "sum") U.view = "book"; renderGraph(); $("graph").scrollIntoView({ block: "nearest" }); }
  else if ("all" in d) { U.hide = []; renderGraph(); }
  else if (d.hide) { const id = d.hide === "extra" ? "extra" : +d.hide; U.hide = U.hide.includes(id) ? U.hide.filter((x) => x !== id) : [...U.hide, id]; renderGraph(); $(b.id).focus({ preventScroll: true }); }
  else if (d.go) { if (isNaN(d.go)) { if (!U.more.includes(d.go)) U.more.push(d.go); } else U.open = +d.go; render(); const t = isNaN(d.go) ? document.querySelector(`[data-more-id=${d.go}] summary`) : $(`open${d.go}`); t.scrollIntoView({ block: "center" }); t.focus({ preventScroll: true }); }
  else if ("excel" in d) { const t = [...document.querySelectorAll("#pane table.grid tr")].map((r) => [...r.cells].map((c) => c.textContent.replace(/\u00a0/g, "")).join("\t")).join("\n"); (navigator.clipboard?.writeText(t) ?? Promise.reject()).then(() => say("Таблицю скопійовано, вставте її в Excel."), () => say("Браузер не дозволив копіювати.")); }
  else if (d.toast) say(d.toast);
  else if (b.classList.contains("menu-toggle")) b.setAttribute("aria-expanded", $("menu").classList.toggle("open"));
});
document.addEventListener("toggle", (e) => { const k = e.target.dataset?.moreId; if (!k) return; U.more = U.more.filter((x) => x !== k); if (e.target.open) U.more.push(k); save(); }, true);
const STRUCTURE = /\.(graph|mode|kind|betaBy|base|len|count)$|^pumps\.(first|mode)$|^tank\.single$|^extra\.base$|^fire\.place$/;
document.addEventListener("input", (e) => {
  const x = e.target, d = x.dataset, path = d.path;
  if (d.paste) { const a = x.value.trim().split(/[\s;]+/).map((q) => +q.replace(",", ".")); if (a.length === 24 && a.every((q) => q >= 0) && sum(a) > 0) { put(d.paste, a); again(`${d.paste}.0`); } return; }
  if (!path) return;
  let value = x.value; const bad = (w) => { x.toggleAttribute("aria-invalid", w); return w; };
  if (x.type === "checkbox") value = x.checked;
  else if (x.tagName === "SELECT") value = { true: true, false: false, null: null }[value] ?? (value === "null" ? null : value !== "" && !isNaN(value) ? +value : value);
  else if ("time" in d) { if (bad(C.clock(value) === null)) return; }
  else if (!("text" in d)) { const s = value.replace(/\s/g, "").replace(",", "."); if (s === "" && "empty" in d) { bad(false); value = null; } else { value = +s; if (bad(s === "" || !(value >= +d.min && value <= +d.max))) return; } }
  if (path.endsWith(".count")) { const c = get(path.slice(0, -6)); while (c.shifts.length < value) c.shifts.push({ ...c.shifts.at(-1) }); c.shifts.length = value; }
  if (value === "own") { const o = get(path.slice(0, path.lastIndexOf("."))); if (path.endsWith(".graph") && o.type === "homes") o.own ??= [...C.GRAPHS[C.GRAPH_K.indexOf(C.nearest(itemOf(o)?.k ?? 1.5))]]; else if (!path.endsWith("betaBy")) o.periods ??= [["08:00", "17:00", 1], ["17:00", "18:00", 0.5]]; }
  put(path, value);
  if (/^pumps\.(from|to|share)$/.test(path)) { S.auto = false; if ($("auto")) $("auto").checked = false; }
  if (STRUCTURE.test(path)) again(x.id); else { update(); if (path.endsWith(".name")) document.querySelector(`#open${U.open} span`).textContent = value; if (path.endsWith(".on") && !path.includes("parts")) x.closest(".item").classList.toggle("off", !value); }
});
document.addEventListener("change", async (e) => {
  if (e.target.id !== "file" || !e.target.files[0]) return;
  try { fromFile = readProject(await e.target.files[0].text()); renderPicker(fromFile.length ? "Виберіть будівлю з файла:" : "У цьому файлі немає розрахунків водоспоживання будівлі."); }
  catch (x) { fromFile = []; renderPicker("Файл не прочитано. Потрібен файл проєкту, збережений на сайті."); }
});
const at = (e) => { const r = $("graph").getBoundingClientRect(), h = Math.floor((e.clientX - r.left - 48) / (r.width - 54) * 24); return h >= 0 && h < 24 ? h : null; };
for (const t of ["pointermove", "pointerdown"]) document.addEventListener(t, (e) => { const h = e.target.closest?.("#graph") ? at(e) : null; if (h !== hover && $("graph")) { hover = h; drawMain(); } });
document.addEventListener("keydown", (e) => {
  const s = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (!s) return;
  if (e.target.id === "graph") { e.preventDefault(); hover = ((hover ?? R.maxHour - s) + s + 24) % 24; drawMain(); }
  else if (e.target.dataset?.tab) { const k = Object.keys(TABS); U.tab = k[(k.indexOf(U.tab) + s + k.length) % k.length]; renderPane(); $(`tab-${U.tab}`).focus({ preventScroll: true }); }
});
let width = 0; const watch = new ResizeObserver(() => { if (!R || $("graph").clientWidth === width) return; width = $("graph").clientWidth; drawMain(); if (U.tab === "tanks" || U.tab === "pumps") renderPane(); });
function start(old) {
  if (!old) try { old = JSON.parse(localStorage.getItem(KEY)); } catch (e) { /* почнемо з прикладу */ }
  try { if (!old?.S?.consumers) throw 0; S = old.S; U = { ...U, ...old.U }; render(); } catch (e) { fresh("mix"); render(); }
  watch.observe($("graph"));
}
const hot = window.claude?.hot; hot?.snapshot?.(() => ({ S, U }));
hot?.ready ? hot.ready((d) => start(d?.S ? d : null)) : start(hot?.data?.S ? hot.data : null);
}
