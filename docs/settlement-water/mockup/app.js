{
const $ = (id) => document.getElementById(id);
const esc = (x) => String(x).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const n = (x, d = 0) => x.toLocaleString("uk-UA", { minimumFractionDigits: d, maximumFractionDigits: d });
const v = (x) => n(x, Math.abs(x) < 100 ? 1 : 0);
const hr = (h) => `${h}–${h + 1}`;
const TYPES = { homes: "Житлова забудова", plant: "Підприємства", water: "Полив", object: "Окремі об’єкти", building: "Будівлі з проєкту" };
const TABS = { flow: "Витрати", pumps: "Насоси", tanks: "Резервуар і башта", fire: "Пожежа", net: "Для мережі", table: "За годинами" };
const COLOR = (t) => `var(--${t})`;
const copy = (x) => JSON.parse(JSON.stringify(x));
let S, R, hover = null;

const fresh = (id) => ({ preset: id, tab: S?.tab ?? "flow", unit: S?.unit ?? "m3", open: 0, auto: id !== "book", ...copy(PRESETS[id]) });
function recalc() {
  R = Core.calculate(S);
  if (S.auto && S.pumps.mode === "steps" && R.total > 0) { const b = Core.bestSteps(R.use); Object.assign(S.pumps, { from: b.from, to: b.to, share: b.share }); R = Core.calculate(S); }
}
const save = () => { try { localStorage.setItem("maket-vodospozhyvannia", JSON.stringify(S)); } catch (e) { /* пам’ять браузера недоступна */ } };

/* Поля: data-path указує місце в стані, data-min і data-max — дозволені межі */
const get = (path) => path.split(".").reduce((o, k) => o[k], S);
function put(path, value) { const keys = path.split("."), last = keys.pop(); keys.reduce((o, k) => o[k], S)[last] = value; }
const num = (path, label, min = 0, max = 1e7, cls = "") => `<div class="field ${cls}"><label for="${path}">${label}</label><input id="${path}" data-path="${path}" data-min="${min}" data-max="${max}" inputmode="decimal" value="${String(get(path) ?? "").replace(".", ",")}"></div>`;
const pick = (path, label, options, cls = "") => `<div class="field ${cls}"><label for="${path}">${label}</label><select id="${path}" data-path="${path}">${options.map(([a, b]) => `<option value="${a}"${String(get(path)) === String(a) ? " selected" : ""}>${b}</option>`).join("")}</select></div>`;
const check = (path, label) => `<label class="check"><input type="checkbox" id="${path}" data-path="${path}"${get(path) ? " checked" : ""}>${label}</label>`;
const hours = (end) => [...Array(24).keys()].map((h) => end ? [h + 1 === 24 ? 0 : h + 1, `${h + 1}:00`] : [h, `${h}:00`]);

/* Графік проміжками: з котрої до котрої години скільки кубометрів за годину */
const periods = (path, note) => { const list = get(path); return `<div class="periods"><p class="cap">Проміжок і витрата, м³/год</p>${list.map((_, s) => `<div class="period">${[0, 1].map((k) => `<select id="${path}.${s}.${k}" data-path="${path}.${s}.${k}" aria-label="${k ? "До" : "З"}">${hours(k === 1).map(([a, b]) => `<option value="${a}"${list[s][k] === a ? " selected" : ""}>${b}</option>`).join("")}</select>`).join("<span>–</span>")}<input id="${path}.${s}.2" data-path="${path}.${s}.2" data-min="0" data-max="1000000" inputmode="decimal" aria-label="Витрата, м³/год" value="${String(list[s][2]).replace(".", ",")}">${list.length > 1 ? `<button class="x" type="button" data-cut="${path}.${s}" aria-label="Прибрати проміжок">×</button>` : "<span></span>"}</div>`).join("")}<button class="mini" type="button" data-more="${path}">+ Проміжок</button><p class="found">${note}</p></div>`; };
const partGraphs = (p) => [["auto", `Пропоную: ${GRAPH_NAME(Core.suggest(p))}`], ...(Core.hasTimes(p) ? [["times", "За годинами з розрахунку будівлі"]] : []), ...(p.residents ? [["k", "За K населеного пункту"]] : []), ...Object.entries(Core.OBJECTS).map(([k, x]) => [k, x[0]]), ["even", "Рівномірно всю добу"], ["own", "Свій графік"]];
const GRAPH_NAME = (g) => ({ times: "як у будівлі", k: "за K пункту", even: "рівномірно" })[g] ?? Core.OBJECTS[g][0].toLowerCase();
const clockOf = (m) => `${Math.floor(m / 60) % 24}:${String(m % 60).padStart(2, "0")}`;
function partInfo(p) {
  const times = Core.hasTimes(p) ? p.events.map((e) => `${clockOf(e.start)}–${(e.start + e.length) % 1440 ? clockOf(e.start + e.length) : "24:00"}`).join(", ") : "";
  return [p.count !== null ? `${esc(p.unit)}: ${n(p.count)}` : "", p.norm ? `по ${n(p.norm, p.norm % 1 ? 2 : 0)} л` : "", times].filter(Boolean).join(", ");
}
function buildingBody(c, p) {
  return `<p class="found">Споживачі прийшли з розрахунку «${esc(c.from)}». Норми, кількість і зміни тут не вводять, їх змінюють у самому розрахунку будівлі.</p>`
    + c.parts.map((x, k) => `<div class="part"><label class="check"><input type="checkbox" id="${p}.parts.${k}.on" data-path="${p}.parts.${k}.on"${x.on ? " checked" : ""}><span>${esc(x.name)}<small>${partInfo(x)}</small></span><b data-out="${p}.${k}"></b></label>${x.on ? pick(`${p}.parts.${k}.graph`, "Графік", partGraphs(x)) + (x.graph === "own" ? periods(`${p}.parts.${k}.periods`, `Ваш графік задає лише години. Добова витрата ${n(x.daily, 2)} м³ лишається з розрахунку.`) : "") : ""}</div>`).join("")
    + (c.parts.some((x) => x.residents) ? `<div class="fields">${num(`${p}.kd`, "K<sub>доб.max</sub>, 1,1–1,3", 1, 2)}${num(`${p}.alpha`, "α<sub>max</sub>, 1,2–1,4", 1, 2)}</div>` : "") + `<p class="found" data-out="${p}.note"></p>`;
}
function itemBody(c, i) {
  const p = `consumers.${i}`;
  let html = `<div class="field full"><label for="${p}.name">Назва</label><input id="${p}.name" data-path="${p}.name" data-text maxlength="60" value="${esc(c.name)}"></div>`;
  if (c.type === "homes") {
    html = `<div class="fields">${html}${num(`${p}.people`, "Жителів", 1, 1e7)}${num(`${p}.norm`, "Норма, л/добу", 1, 1000)}${num(`${p}.extra`, "Невраховані, %", 0, 100)}${num(`${p}.kd`, "K<sub>доб.max</sub>, 1,1–1,3", 1, 2)}${num(`${p}.alpha`, "α<sub>max</sub>, 1,2–1,4", 1, 2)}${pick(`${p}.graph`, "Графік", [["auto", "Найближчий"], ...Core.GRAPH_K.map((k) => [k, `для K = ${n(k, k * 10 % 1 ? 2 : 1)}`]), ["own", "Свій графік"]])}</div><p class="found" data-out="k${i}"></p>`;
    if (c.graph === "own") html += `<div class="own">${c.own.map((x, h) => `<div><label for="${p}.own.${h}">${hr(h)}, %</label><input id="${p}.own.${h}" data-path="${p}.own.${h}" data-min="0" data-max="100" inputmode="decimal" value="${String(x).replace(".", ",")}"></div>`).join("")}</div>`;
  } else if (c.type === "plant") {
    html = `<div class="fields">${html}${pick(`${p}.start`, "Початок першої зміни", hours())}<div class="field"><label for="${p}.count">Змін по 8 годин</label><select id="${p}.count" data-shifts="${i}">${[1, 2, 3].map((x) => `<option${x === c.shifts.length ? " selected" : ""}>${x}</option>`).join("")}</select></div>${num(`${p}.netNorm`, "Вода на душову сітку, л за зміну. ДБН В.2.5-64: 500", 1, 5000, "full")}${pick(`${p}.techMode`, "Вода на технологію", [["even", "Рівномірно протягом зміни"], ["own", "За технологічним завданням"]], "full")}</div>${c.techMode === "own" ? periods(`${p}.periods`, `<span data-out="t${i}"></span>`) : ""}`
      + c.shifts.map((x, s) => `<div class="shift"><p>Зміна ${s + 1}: ${(c.start + 8 * s) % 24}:00–${(c.start + 8 * s + 8) % 24 || 24}:00</p>${[["tech", "Технологія, м³"], ["cold", "Холодні цехи, осіб"], ["hot", "Гарячі цехи, осіб"], ["nets", "Душових сіток"]].filter(([k]) => k !== "tech" || c.techMode !== "own").map(([k, l]) => `<div><label for="${p}.shifts.${s}.${k}">${l}</label><input id="${p}.shifts.${s}.${k}" data-path="${p}.shifts.${s}.${k}" data-min="0" data-max="1000000" inputmode="decimal" value="${String(x[k]).replace(".", ",")}"></div>`).join("")}</div>`).join("");
  } else if (c.type === "building") {
    html = `<div class="fields">${html}</div>${buildingBody(c, p)}`;
  } else if (c.type === "water") {
    html = `<div class="fields">${html}${num(`${p}.volume`, "Витрата, м³/добу", 0, 1e6, "full")}${c.spans.map((_, s) => pick(`${p}.spans.${s}.0`, `${s ? "Друге" : "Перше"} поливання з`, hours()) + pick(`${p}.spans.${s}.1`, "до", hours(true))).join("")}</div><p class="found" data-out="w${i}"></p>`;
  } else html = `<div class="fields">${html}${pick(`${p}.kind`, "Графік", [...Object.entries(Core.OBJECTS).map(([k, x]) => [k, x[0]]), ["own", "Свій графік"]], "full")}${num(`${p}.volume`, "Витрата, м³/добу", 0, 1e6, "full")}</div>${c.kind === "own" ? periods(`${p}.periods`, "Ваш графік задає лише години, його зведено до добової витрати.") : ""}`;
  return `<div class="body">${html}${S.consumers.length > 1 ? `<button class="link" type="button" data-remove="${i}">Прибрати споживача</button>` : ""}</div>`;
}
function renderItems() {
  $("items").innerHTML = S.consumers.map((c, i) => `<div class="item"><button type="button" data-open="${i}" aria-expanded="${S.open === i}"><span class="dot" style="background:${COLOR(c.type)}"></span><span data-out="name${i}">${esc(c.name)}</span><b><span data-out="q${i}"></span> <small>м³/добу</small></b></button>${S.open === i ? itemBody(c, i) : ""}</div>`).join("");
}

/* Графік */
const unit = { m3: ["м³/год", (x) => x], pct: ["% добової", (x) => R.total ? x / R.total * 100 : 0], ls: ["л/с", (x) => x / 3.6] };
const nice = (m) => { const p = 10 ** Math.floor(Math.log10(m || 1)), f = m / p; return (f <= 1 ? 1 : f <= 1.5 ? 1.5 : f <= 2 ? 2 : f <= 3 ? 3 : f <= 4 ? 4 : f <= 5 ? 5 : f <= 6 ? 6 : f <= 8 ? 8 : 10) * p; };
const TICKS = (top) => { const p = 10 ** Math.floor(Math.log10(top) + 1e-9), f = Math.round(top / p * 10) / 10, k = { 1: 4, 1.5: 3, 2: 4, 3: 3, 4: 4, 5: 5, 6: 3, 8: 4, 10: 5 }[f] ?? 4; return [...Array(k + 1).keys()].map((i) => top * i / k); };
const steps = (list, x, y) => "M" + list.map((q, h) => `${x(h)} ${y(q)}H${x(h + 1)}`).join("L");
function stacks() { const t = {}; for (const k in TYPES) t[k] = Array(24).fill(0); R.items.forEach((x) => x.hours.forEach((q, h) => { t[x.c.type][h] += q; })); return t; }
function draw() {
  const svg = $("graph"), W = svg.clientWidth, H = svg.clientHeight; if (W < 120) return;
  const L = 46, T = 30, B = H - 26, t = stacks(), [name, f] = unit[S.unit], tab = S.tab, F = R.fire;
  const fireAt = (h) => tab === "fire" && F.known && Array.from({ length: S.fire.time }, (_, i) => (F.from + i) % 24).includes(h) ? 3.6 * F.q : 0;
  const top = nice(1.06 * f(Math.max(...R.use.map((q, h) => q + fireAt(h)), ...(tab === "pumps" || tab === "tanks" || tab === "net" ? [...R.pump2, ...(tab === "net" ? [] : R.pump1)] : [0])))), x = (h) => L + (W - L - 4) * h / 24, y = (q) => B - (B - T) * f(q) / top, bw = x(1) - x(0);
  let out = `<text x="0" y="12">${name}</text>` + TICKS(top).map((q) => { const yy = B - (B - T) * q / top; return `<path d="M${L} ${yy}H${W - 4}" stroke="${q ? "#e3e9ed" : "#8a9aa4"}"/><text x="${L - 8}" y="${yy + 4}" text-anchor="end">${n(q, top <= 4 ? 1 : top < 10 && q % 1 ? 1 : 0)}</text>`; }).join("");
  for (let h = 0; h <= 24; h += W < 480 ? 4 : 2) out += `<text x="${x(h)}" y="${H - 6}" text-anchor="${h === 24 ? "end" : "middle"}">${h}</text>`;
  const strong = { flow: [R.maxHour, R.minHour], net: [R.maxHour, R.transitHour] }[tab];
  R.use.forEach((_, h) => {
    let q = 0; const faded = hover !== null ? hover !== h : tab === "net" && !strong.includes(h);
    out += `<g opacity="${faded ? .45 : 1}">`;
    for (const k in TYPES) if (t[k][h] > 0) { const a = y(q), b = y(q + t[k][h]), gap = q ? 1.5 : 0; q += t[k][h]; if (a - b > gap) out += `<rect x="${x(h) + 1}" y="${b}" width="${bw - 2}" height="${a - b - gap}" fill="${COLOR(k)}"/>`; }
    const e = fireAt(h); if (e) out += `<rect x="${x(h) + 1}" y="${y(q + e)}" width="${bw - 2}" height="${y(q) - y(q + e) - 1.5}" fill="url(#hatch)" stroke="${COLOR("fire")}"/>`;
    out += "</g>";
  });
  const say = (h, q, text) => { const w = text.length * 7.4 / 2, c = Math.min(Math.max(x(h + .5), L + w), W - 4 - w); return `<text class="strong" x="${c}" y="${Math.max(y(q) - 7, 12)}" text-anchor="middle">${text}</text>`; };
  if (tab === "flow") out += `<path d="M${L} ${y(R.avg)}H${W - 4}" stroke="var(--muted)" stroke-width="2" stroke-dasharray="6 5" fill="none"/>` + say(R.maxHour, R.max, `найбільша ${v(f(R.max))}`) + (R.min > R.max / 100 ? say(R.minHour, R.min, `найменша ${v(f(R.min))}`) : "");
  if (["pumps", "tanks"].includes(tab)) out += `${R.direct ? "" : `<path d="${steps(R.pump1, x, y)}" stroke="#fff" stroke-width="5" fill="none"/><path d="${steps(R.pump1, x, y)}" stroke="var(--muted)" stroke-width="2.5" stroke-dasharray="6 5" fill="none"/>`}<path d="${steps(R.pump2, x, y)}" stroke="#fff" stroke-width="6" fill="none"/><path d="${steps(R.pump2, x, y)}" stroke="var(--ink)" stroke-width="3" fill="none"/>`;
  if (tab === "net") out += `<path d="${steps(R.pump2, x, y)}" stroke="var(--ink)" stroke-width="3" fill="none"/>`;
  if (tab === "fire" && F.known) out += say((F.from + 1) % 24, R.max + 3.6 * F.q, `пожежа + ${v(f(3.6 * F.q))}`);
  svg.innerHTML = `<defs><pattern id="hatch" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="7" height="7" fill="#fbe3e1"/><path d="M0 0V7" stroke="#d03b3b" stroke-width="4"/></pattern></defs>` + out;
  svg.setAttribute("aria-label", `Погодинний графік. Найбільша година ${hr(R.maxHour)}: ${v(R.max)} м³. Найменша ${hr(R.minHour)}: ${v(R.min)} м³.`);
  $("legend").innerHTML = Object.keys(TYPES).filter((k) => Core.sum(t[k]) > 0).map((k) => `<span><b class="dot" style="background:${COLOR(k)}"></b>${TYPES[k]}</span>`).join("")
    + ({ flow: `<span><i class="dash"></i>Середня за добу</span>`, pumps: R.direct ? `<span><i></i>Подача НС I</span>` : `<span><i></i>Подача НС II</span><span><i class="dash"></i>Подача НС I</span>`, net: `<span><i></i>Подача ${feeder()}</span>`, fire: `<span><b class="dot" style="background:var(--fire)"></b>Гасіння пожежі</span>` }[tab === "tanks" ? "pumps" : tab] ?? "");
  const tip = $("tip"); tip.hidden = hover === null;
  if (hover !== null) {
    const h = hover, line = (a, q) => `<div><span>${a}</span><span>${v(f(q))}</span></div>`;
    tip.innerHTML = `<strong>${hr(h)} год, ${name}</strong>` + Object.keys(TYPES).filter((k) => t[k][h] > 0).map((k) => line(TYPES[k], t[k][h])).join("") + line("<b>Разом</b>", R.use[h]) + (tab === "flow" || tab === "fire" ? "" : line(`Подача ${feeder()}`, R.pump2[h]) + (R.direct || tab === "net" ? "" : line("Подача НС I", R.pump1[h])));
    tip.style.left = `${x(h + 1) + 220 > W ? Math.max(0, x(h) - 218) : x(h + 1) + 8}px`;
  }
}
function level(list, volume, color) {
  const W = 320, H = 110, x = (h) => 4 + (W - 8) * h / 24, y = (q) => 90 - 68 * (volume ? q / volume : 0), i = list.indexOf(Math.max(...list));
  return `<svg class="level" viewBox="0 0 ${W} ${H}" role="img" aria-label="Скільки води в ємності протягом доби, найбільше ${v(volume)} м³"><path d="M4 90${list.map((q, h) => `L${x(h)} ${y(q)}`).join("")}L${x(24)} 90Z" fill="${color}" opacity=".18"/><path d="M${list.map((q, h) => `${x(h)} ${y(q)}`).join("L")}" fill="none" stroke="${color}" stroke-width="2.5"/><path d="M4 90H${W - 4}" stroke="#8a9aa4"/><text class="strong" x="${Math.min(Math.max(x(i), 34), W - 40)}" y="${y(list[i]) - 6}" text-anchor="middle">${v(volume)} м³</text>${[0, 6, 12, 18, 24].map((h) => `<text x="${x(h)}" y="106" text-anchor="${h === 0 ? "start" : h === 24 ? "end" : "middle"}">${h}</text>`).join("")}</svg>`;
}

/* Розрахунки під графіком: settings — поля, result — числа, які оновлюються без перемальовування полів */
const card = (label, value, u, main) => `<div class="card${main ? " main" : ""}"><span>${label}</span><b>${value} <small>${u}</small></b></div>`;
const row = (a, b, total) => `<div class="sumline${total ? " total" : ""}"><span>${a}</span><b>${b}</b></div>`;
const feeder = () => R.direct ? "НС I" : "НС II";
const MODES = { steps: "Резервуар, НС II у два ступені, башта", even: "Резервуар, НС II рівномірно, башта", follow: "Резервуар, НС II за споживанням, без башти", direct: "Без резервуара: НС I одразу в мережу з баштою" };
const peak = (a) => Math.max(...a);
function scheme() {
  const box = (name, value, u, cls = "") => `<div class="node ${cls}"><span>${name}</span><b>${value}</b><small>${u}</small></div>`, arrow = '<i aria-hidden="true">→</i>';
  const list = [box("НС I", v(peak(R.pump1)), "м³/год")];
  if (!R.direct) list.push(box("Резервуар", v(R.tank.volume), "м³ регулює", "tank"), box("НС II", v(peak(R.pump2)), "м³/год, найбільше"));
  if (R.hasTower) list.push(box("Башта", v(R.tower.volume), "м³ регулює", "tank"));
  list.push(box("Мережа", v(R.max), "м³/год, найбільше"));
  return `<div class="scheme">${list.join(arrow)}</div>`;
}
function variants() {
  const best = S.pumps.mode === "steps" ? null : Core.bestSteps(R.use);
  return `<div class="scroll"><table class="data-table variants"><thead><tr><th>Схема</th><th class="n">НС I, м³/год</th><th class="n">НС II, м³/год</th><th class="n">Резервуар, м³</th><th class="n">Башта, м³</th><th></th></tr></thead><tbody>${Object.entries(MODES).map(([mode, name]) => {
    const x = Core.calculate({ ...S, pumps: { ...S.pumps, ...(mode === "steps" && best ? { from: best.from, to: best.to, share: best.share } : {}), mode } }), now = mode === S.pumps.mode;
    return `<tr${now ? ' class="peak"' : ""}><td>${name}</td><td class="n">${v(peak(x.pump1))}</td><td class="n">${x.direct ? "немає" : v(peak(x.pump2))}</td><td class="n">${x.direct ? "немає" : v(x.tank.volume)}</td><td class="n">${x.hasTower ? v(x.tower.volume) : "немає"}</td><td>${now ? "Вибрано" : `<button class="mini" type="button" data-mode="${mode}">Вибрати</button>`}</td></tr>`; }).join("")}</tbody></table></div><p class="src">Тут лише регулювальні об’єми, без пожежного й аварійного запасу.</p>`;
}
const PANES = {
  flow: { settings: () => "", result: () => {
    const t = stacks(), keys = Object.keys(TYPES).filter((k) => Core.sum(t[k]) > 0), big = Math.max(...keys.map((k) => Core.sum(t[k])));
    return `<div class="cards">${card("За добу найбільшого водоспоживання", v(R.total), "м³/добу", 1)}${card(`Найбільша година, ${hr(R.maxHour)}`, v(R.max), `м³, або ${v(R.max / 3.6)} л/с`)}${card(`Найменша година, ${hr(R.minHour)}`, v(R.min), `м³, або ${v(R.min / 3.6)} л/с`)}${card("K годинної нерівномірності, спільний", n(R.k, 2), "")}</div>
<div class="shares">${keys.map((k) => { const q = Core.sum(t[k]); return `<span>${TYPES[k]}</span><i style="width:${q / big * 100}%;background:${COLOR(k)}"></i><b>${v(q)} м³, ${n(q / R.total * 100, 1)} %</b>`; }).join("")}</div>`; } },
  pumps: { settings: () => `<div class="set">${pick("pumps.mode", "Схема", Object.entries(MODES), "wide2")}${pick("pumps.first", "Робота НС I", [["all", "Цілодобово"], ["hours", "У вибрані години"]])}${S.pumps.first === "hours" ? pick("pumps.on", "НС I працює з", hours()) + pick("pumps.off", "до", hours(true)) : ""}${S.pumps.mode === "steps" ? pick("pumps.from", "НС II, малий ступінь з", hours()) + pick("pumps.to", "до", hours(true)) + num("pumps.share", "Малий ступінь, % доби за год", 0, 4.16) : ""}</div>${S.pumps.mode === "steps" ? check("auto", "Підбирати ступені НС II так, щоб башта була найменшою") : ""}`,
    result: () => { const s = R.steps, one = (q) => `${n(R.total ? q / R.total * 100 : 0, 2)} %, ${v(q / 3.6)} л/с`, top1 = peak(R.pump1);
      return `${scheme()}<div class="cards">${card(`НС I, ${R.hours1} год на добу`, v(top1), `м³/год<br>${one(top1)}`)}${R.direct ? "" : s ? card(`НС II, малий ступінь, ${s.t1} год`, v(R.total * S.pumps.share / 100), `м³/год<br>${one(R.total * S.pumps.share / 100)}`) + card(`НС II, великий ступінь, ${24 - s.t1} год`, v(R.total * s.p2 / 100), `м³/год<br>${one(R.total * s.p2 / 100)}`, 1) : card("НС II, найбільша подача", v(peak(R.pump2)), `м³/год<br>${one(peak(R.pump2))}`, 1)}</div>
<p>${R.direct ? `НС I, наприклад свердловини, подає воду просто в мережу. Різницю між подачею й споживанням покриває башта: <b>${v(R.tower.volume)} м³</b>.` : `НС I наповнює резервуар, НС II забирає з нього. Для цього резервуар має вміщати <b>${v(R.tank.volume)} м³</b>. ` + (R.hasTower ? `Різницю між НС II і споживанням покриває башта: <b>${v(R.tower.volume)} м³</b>.` : "НС II повторює графік споживання, тому башти немає.")}</p><h3 class="sub">Порівняння схем для цього графіка</h3>${variants()}`; } },
  tanks: { settings: () => S.pumps.mode === "direct" ? "" : `<div class="set">${check("tank.single", "Вода йде одним водоводом")}${S.tank.single ? num("tank.repair", "Час ліквідації аварії, год", 1, 72) : ""}${num("tank.other", "Промивання фільтрів та інше, м³", 0, 1e6)}</div>`,
    result: () => `<div class="two"><div><h3>Водонапірна башта</h3>${R.hasTower ? level(R.tower.level, R.tower.volume, "#0c6a83") + row("Регулювальний об’єм", `${v(R.tower.volume)} м³`) + row("Запас на 10 хвилин пожежі", `${v(R.towerFire)} м³`) + row("Об’єм бака", `${v(R.towerTotal)} м³`, 1) : `<p>Башти немає: НС II працює за споживанням.</p>`}</div>
<div>${R.direct ? `<h3>Пожежні резервуари</h3><p>Резервуарів чистої води в цій схемі немає. Воду на гасіння тримають окремо, ${R.onlyPlants ? "для підприємства умови дає п. 6.2.1 ДБН В.2.5-74." : "для пунктів до 5 тис. жителів це дозволяє п. 6.2.1 ДБН В.2.5-74."}${R.people > 5000 ? " <b>Тут жителів більше, схему треба обґрунтувати.</b>" : ""}</p>${row(`Вода на гасіння, ${S.fire.time} год`, R.fire.known ? `${v(R.fire.volume)} м³` : "немає даних", 1)}` : `<h3>Резервуари чистої води</h3>${level(R.tank.level, R.tank.volume, "#0c6a83")}${row("Регулювальний об’єм", `${v(R.tank.volume)} м³`)}${row("Пожежний запас", R.fire.known ? `${v(R.fire.volume)} м³` : "немає даних")}${R.single ? row("Додатковий пожежний, один водовід", `${v(R.single)} м³`) : ""}${R.wBreak ? row("Аварійний запас, 70 % середньої", `${v(R.wBreak)} м³`) : ""}${S.tank.other ? row("Промивання фільтрів та інше", `${v(S.tank.other)} м³`) : ""}${row("Разом, не менш як у двох резервуарах", `${v(R.tankTotal)} м³`, 1)}`}</div></div>` },
  fire: { settings: () => `<div class="set">${R.onlyPlants ? pick("fire.building", "Найбільша будівля, таблиця 5", Object.entries(Core.FIRE5).map(([k, x]) => [k, x[0]]), "wide2") + num("fire.volume", "Її об’єм, тис. м³", 0.1, 5000) + num("fire.area", "Площа підприємства, га", 0.1, 10000) : pick("fire.high", "Забудова", [["false", "До двох поверхів"], ["true", "Три поверхи й вище"]])}${num("fire.inner", "Внутрішнє гасіння, л/с на пожежу", 0, 200)}${pick("fire.time", "Тривалість гасіння", [[3, "3 години"], [2, "2 години"]])}</div>${check("fire.refill", "Під час пожежі НС I поповнює резервуар (I і II категорія)")}`,
    result: () => { const F = R.fire; return F.known ? `<div class="cards">${card(R.onlyPlants ? "Одночасних пожеж за площею, п. 6.2.11" : "Одночасних пожеж за таблицею 3", F.count, "")}${card("На одну пожежу", v(F.q1), `л/с: ${n(F.outer)} зовні + ${n(S.fire.inner, S.fire.inner % 1 ? 2 : 0)} усередині`)}${card("Найбільша година разом із пожежею", v(R.fireUse / 3.6 + F.q), "л/с", 1)}</div>
<div>${R.direct ? row(`Вода на гасіння в окремих резервуарах: 3,6 · ${v(F.q)} · ${S.fire.time}`, `${v(F.water)} м³`, 1) : `${row(`Вода на гасіння: 3,6 · ${v(F.q)} · ${S.fire.time}`, `${v(F.water)} м³`)}${row(`Споживання за ${S.fire.time} найбільші години, ${F.from}–${F.from + S.fire.time}, ${R.onlyPlants ? "без побутових потреб, душів і поливу" : "без душів і поливу"}`, `${v(F.need)} м³`)}${F.refill ? row("Поповнення від НС I", `−${v(F.refill)} м³`) : ""}${row("Пожежний запас у резервуарах", `${v(F.volume)} м³`, 1)}`}</div>` : `<p>${R.onlyPlants ? "Для такої будівлі таблиця 5" : `Для населення ${n(R.people)} таблиця 3`} ДБН не дає витрати. Її визначають за технічними або містобудівними умовами.</p>`; } },
  net: { settings: () => R.onlyPlants ? "" : `<div class="set">${num("least.kd", "K<sub>доб.min</sub>, 0,7–0,9", 0.1, 1)}${num("least.alpha", "α<sub>min</sub>, 0,4–0,6", 0.1, 1)}</div>`, result: () => { const F = R.fire, line = (a, h, use, pump) => `<tr><td>${a}</td><td>${h}</td><td class="n">${v(use / 3.6)}</td><td class="n">${v(pump / 3.6)}</td><td>${Math.abs(pump - use) < .05 ? "не працює" : pump > use ? `наповнюється, ${v((pump - use) / 3.6)}` : `віддає ${v((use - pump) / 3.6)}`}</td></tr>`, plain = (a, use) => `<tr><td>${a}</td><td></td><td class="n">${v(use / 3.6)}</td><td></td><td></td></tr>`;
    return `<div class="scroll"><table class="data-table cases"><thead><tr><th>Розрахунковий випадок</th><th>Година</th><th class="n">Споживання, л/с</th><th class="n">${feeder()}, л/с</th><th>Башта, л/с</th></tr></thead><tbody>${line("Найбільше споживання", hr(R.maxHour), R.max, R.pump2[R.maxHour])}${F.known && !R.direct ? line("Найбільше споживання й пожежа", hr(R.maxHour), R.fireUse + 3.6 * F.q, R.fireUse + 3.6 * F.q) : ""}${R.hasTower && R.transit > .05 ? line("Найбільше надходження в башту", hr(R.transitHour), R.use[R.transitHour], R.pump2[R.transitHour]) : ""}${line("Найменше споживання", hr(R.minHour), R.min, R.pump2[R.minHour])}${plain("Середня година найбільшої доби", R.avg)}${R.onlyPlants ? "" : plain("Середня година середньої доби, лише забудова", R.meanDay) + plain("Найменша година найменшої доби, лише забудова", R.leastHour)}</tbody></table></div>
<p>На такі режими мережу перевіряють за п. 8.10 ДБН В.2.5-74.${R.direct ? " Пожежі тут немає: у цій схемі воду на гасіння беруть з окремих резервуарів, а не з мережі." : ""}</p>`; }, after: () => `<div class="actions"><button class="btn" type="button" data-toast="У готовому калькуляторі кнопка перенесе вибрану витрату в «Напірний водопровід».">Перенести в «Напірний водопровід»</button></div>` },
  table: { settings: () => "", result: () => `<div class="scroll"><table class="data-table"><thead><tr><th class="name">Година</th>${R.items.map((x) => `<th class="n">${esc(x.c.name)}</th>`).join("")}<th class="n">Разом, м³</th><th class="n">%</th>${R.direct ? "" : `<th class="n">НС I</th>`}<th class="n">${feeder()}</th>${R.direct ? "" : `<th class="n">У резервуарі</th>`}${R.hasTower ? `<th class="n">У башті</th>` : ""}</tr></thead><tbody>${R.use.map((q, h) => `<tr${h === R.maxHour ? ' class="peak"' : ""}><td class="name">${hr(h)}</td>${R.items.map((x) => `<td class="n">${n(x.hours[h], 1)}</td>`).join("")}<td class="n">${n(q, 1)}</td><td class="n">${n(q / R.total * 100, 2)}</td>${R.direct ? "" : `<td class="n">${n(R.pump1[h], 1)}</td>`}<td class="n">${n(R.pump2[h], 1)}</td>${R.direct ? "" : `<td class="n">${n(R.tank.level[h + 1], 1)}</td>`}${R.hasTower ? `<td class="n">${n(R.tower.level[h + 1], 1)}</td>` : ""}</tr>`).join("")}<tr><td class="name"><b>Доба</b></td>${R.items.map((x) => `<td class="n"><b>${n(x.max, 1)}</b></td>`).join("")}<td class="n"><b>${n(R.total, 1)}</b></td><td class="n"><b>100</b></td>${R.direct ? "" : `<td class="n"><b>${n(Core.sum(R.pump1), 1)}</b></td>`}<td class="n"><b>${n(Core.sum(R.pump2), 1)}</b></td>${R.direct ? "" : "<td></td>"}${R.hasTower ? "<td></td>" : ""}</tr></tbody></table></div><p class="src">Усі витрати в м³. Воду в башті й резервуарі показано на кінець години, без пожежного запасу.</p>` },
};
function renderPane() {
  $("tabs").innerHTML = Object.entries(TABS).map(([k, x]) => `<button type="button" role="tab" id="tab-${k}" data-tab="${k}" aria-controls="pane" aria-selected="${S.tab === k}" tabindex="${S.tab === k ? 0 : -1}">${x}</button>`).join("");
  $("pane").setAttribute("aria-labelledby", `tab-${S.tab}`);
  $("settings").innerHTML = PANES[S.tab].settings(); $("after").innerHTML = PANES[S.tab].after?.() ?? ""; $("toast").hidden = true;
}
function update() {
  recalc();
  const out = {}, town = S.consumers.some((c) => c.type === "homes");
  R.items.forEach((x, i) => {
    out[`q${i}`] = v(x.max); out[`name${i}`] = esc(x.c.name);
    if (x.c.type === "homes") out[`k${i}`] = `K = α · β = ${n(x.c.alpha, 2)} · ${n(x.beta, 2)} = <b>${n(x.k, 2)}</b>. ` + (x.c.graph === "own" ? `Сума вашого графіка ${n(x.shareSum, 1)} %${Math.abs(x.shareSum - 100) < .05 ? "." : ", у розрахунку її зведено до 100 %."}` : x.c.graph === "auto" ? `Узято найближчий типовий графік, для K = ${n(x.auto, 2)}.` : `Вибрано графік для K = ${n(x.c.graph, 2)}, найближчий для K = ${n(x.auto, 2)}.`);
    if (x.c.type === "plant") out[`t${i}`] = x.c.techMode === "own" ? `За добу на технологію: <b>${v(Core.sum(Core.fromPeriods(x.c.periods)))} м³</b>.` : "";
    if (x.c.type === "building") {
      x.parts.forEach((p, k) => { out[`consumers.${i}.${k}`] = `${n(p.max, Math.abs(p.max) < 10 ? 2 : 1)} м³`; });
      const res = x.parts.find((p) => p.k && p.max), none = x.parts.filter((p, k) => p.max && p.mode === "even" && x.c.parts[k].graph === "auto").length;
      out[`consumers.${i}.note`] = [res ? `K = α · β = ${n(x.c.alpha, 2)} · ${n(res.k / x.c.alpha, 2)} = <b>${n(res.k, 2)}</b> для ${n(R.people)} жителів. Запропоновано типовий графік для K = ${n(res.auto ?? Core.nearest(res.k), 2)}.` : "", res && town ? `<b>Якщо ці ${n(x.residents)} мешканців уже є в забудові, зніміть позначку, інакше воду пораховано двічі.</b>` : "", none ? "Є споживач без годин роботи. Задайте йому графік." : "", x.c.skipped?.length ? `Не ввійшло, бо добової витрати немає: ${esc(x.c.skipped.join(", "))}.` : ""].filter(Boolean).join(" ");
    }
    if (x.c.type === "water") out[`w${i}`] = (() => { const list = x.hours.filter((q) => q > 0), high = x.hours.some((q, h) => q > 0 && R.use[h] - q > R.avg); return `${list.length} год по ${v(list[0] ?? 0)} м³. ${high ? "Частина годин припадає на споживання, більше за середнє. ДБН (п. 6.1.7) радить поливати в інші години." : "Полив не збігається з годинами великого споживання."}`; })();
  });
  for (const k in out) document.querySelectorAll(`[data-out="${k}"]`).forEach((e) => { e.innerHTML = out[k]; });
  $("sum").textContent = v(R.total);
  if (S.auto && S.pumps.mode === "steps") for (const k of ["from", "to", "share"]) { const e = $(`pumps.${k}`); if (e && e !== document.activeElement) e.value = k === "share" ? n(S.pumps.share, 2) : S.pumps[k]; }
  $("result").innerHTML = R.total > 0 ? PANES[S.tab].result() : "<p>Додайте витрату хоча б одного споживача.</p>";
  $("head").innerHTML = `Найбільше беруть о <b>${hr(R.maxHour)}</b> год: ${v(R.max)} м³, або ${v(R.max / 3.6)} л/с.`;
  draw(); save();
}
function render() {
  document.querySelectorAll("[data-preset]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.preset === S.preset));
  document.querySelectorAll("[data-unit]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.unit === S.unit));
  $("wrong").hidden = true; recalc(); renderItems(); renderPane(); update();
}

/* Будівлі з проєкту: вигадані зразки або файл, збережений на сайті. Файл читається тут, у браузері */
let fromFile = [];
const dailyOf = (b) => { const r = Core.readBuilding(b.inputs, b.entries); return `${n(Core.sum(r.parts.map((p) => p.daily)), 1)} м³/добу`; };
function renderPicker(message = "") {
  const list = (items, kind) => items.map((b, k) => `<button type="button" class="pickrow" data-sample="${kind}:${k}"><span>${esc(b.title)}</span><b>${dailyOf(b)}</b></button>`).join("");
  $("picker").innerHTML = `<p class="cap">Розрахунки будівель у проєкті, вигадані для показу</p>${list(Object.values(SAMPLES), "sample")}<p class="cap">Або ваш проєкт із сайту: «Проєкти», «Зберегти у файл». Файл нікуди не надсилається.</p><label class="btn file">Вибрати файл проєкту<input type="file" id="file" accept=".json"></label>${message ? `<p class="found">${message}</p>` : ""}${list(fromFile, "file")}`;
}
function readProject(text) {
  const p = JSON.parse(text).payload, last = new Map(p.revisions.map((r) => [r.id, r]));
  return p.calculations.filter((c) => c.calculatorId === "water-consumption" && !c.trashedAt).flatMap((c) => { const s = last.get(c.currentRevisionId)?.snapshot?.items?.[0]; const b = s?.balance?.entries && { title: String(c.object || c.title || "Будівля").slice(0, 60), inputs: s.inputs, entries: s.balance.entries }; return b && Core.readBuilding(b.inputs, b.entries).parts.length ? [b] : []; });
}
document.addEventListener("change", async (e) => {
  if (e.target.id !== "file" || !e.target.files[0]) return;
  try { fromFile = readProject(await e.target.files[0].text()); renderPicker(fromFile.length ? "Виберіть будівлю з файла:" : "У цьому файлі немає розрахунків водоспоживання будівлі."); }
  catch (x) { fromFile = []; renderPicker("Файл не прочитано. Потрібен файл проєкту, збережений на сайті."); }
});

const NEW = {
  homes: () => ({ type: "homes", name: "Нова забудова", people: 1000, norm: 180, extra: 10, kd: 1.2, alpha: 1.3, graph: "auto" }),
  plant: () => ({ type: "plant", name: "Нове підприємство", netNorm: 500, start: 8, shifts: [{ tech: 50, cold: 50, hot: 0, nets: 4 }] }),
  water: () => ({ type: "water", name: "Новий полив", volume: 50, spans: [[4, 7], [21, 0]] }),
  building: (b) => { const r = Core.readBuilding(b.inputs, b.entries); return { type: "building", name: b.title, from: b.title, kd: 1.2, alpha: 1.3, ...r }; },
  object: () => ({ type: "object", name: "Новий об’єкт", kind: "canteen", volume: 10 }),
};
document.addEventListener("click", (e) => {
  const b = e.target.closest("button"); if (!b) return; const d = b.dataset;
  if (d.sample) { const [kind, k] = d.sample.split(":"); S.consumers.push(NEW.building((kind === "file" ? fromFile : Object.values(SAMPLES))[+k])); S.open = S.consumers.length - 1; $("picker").hidden = true; $("addBuilding").setAttribute("aria-expanded", false); renderItems(); update(); renderPane(); update(); $(`consumers.${S.open}.name`).focus(); }
  else if (b.id === "addBuilding") { const open = $("picker").hidden; if (open) renderPicker(); $("picker").hidden = !open; b.setAttribute("aria-expanded", open); }
  else if (d.more) { const list = get(d.more), end = list.at(-1)[1]; list.push([end, (end + 1) % 24, list.at(-1)[2]]); renderItems(); update(); $(`${d.more}.${list.length - 1}.0`).focus({ preventScroll: true }); }
  else if (d.cut) { const at = d.cut.lastIndexOf("."); get(d.cut.slice(0, at)).splice(+d.cut.slice(at + 1), 1); renderItems(); update(); }
  else if (d.preset) { S = fresh(d.preset); hover = null; render(); }
  else if (d.unit) { S.unit = d.unit; render(); }
  else if (d.tab) { S.tab = d.tab; hover = null; renderPane(); update(); $(`tab-${d.tab}`).focus({ preventScroll: true }); }
  else if (d.open) { S.open = S.open === +d.open ? null : +d.open; renderItems(); update(); document.querySelector(`[data-open="${d.open}"]`).focus({ preventScroll: true }); }
  else if (d.add) { S.consumers.push(NEW[d.add]()); S.open = S.consumers.length - 1; renderItems(); update(); renderPane(); update(); $(`consumers.${S.open}.name`).focus(); }
  else if (d.remove) { S.consumers.splice(+d.remove, 1); S.open = null; renderItems(); update(); renderPane(); update(); }
  else if (d.mode) { S.pumps.mode = d.mode; renderPane(); update(); $("pumps.mode").focus({ preventScroll: true }); }
  else if (d.toast) { $("toast").textContent = d.toast; $("toast").hidden = false; }
  else if (b.classList.contains("menu-toggle")) { const open = $("menu").classList.toggle("open"); b.setAttribute("aria-expanded", open); }
});
const STRUCTURE = /\.graph$|\.on$|\.techMode$|\.kind$|\.start$|^pumps\.(mode|first)$|^tank\.single$/;
document.addEventListener("input", (e) => {
  const x = e.target, path = x.dataset?.path;
  if (x.dataset?.shifts) { const list = S.consumers[+x.dataset.shifts].shifts; while (list.length < +x.value) list.push({ ...list.at(-1) }); list.length = +x.value; renderItems(); update(); $(x.id).focus(); return; }
  if (!path) return;
  let value = x.value;
  if (x.type === "checkbox") value = x.checked;
  else if (x.tagName === "SELECT") value = value === "true" ? true : value === "false" ? false : value !== "" && !isNaN(value) ? +value : value;
  else if (!("text" in x.dataset)) {
    const s = value.replace(/\s/g, "").replace(",", "."); value = +s;
    const wrong = s === "" || !(value >= +x.dataset.min && value <= +x.dataset.max);
    x.toggleAttribute("aria-invalid", wrong); $("wrong").hidden = !document.querySelector("[aria-invalid]");
    if (wrong) return;
  }
  if (path.endsWith(".graph") && value === "own" && S.consumers[+path.split(".")[1]].type === "homes") { const i = +path.split(".")[1], c = S.consumers[i], r = R.items[i]; c.own = [...r.shares]; }
  put(path, value);
  if (value === "own" && /\.(graph|kind|techMode)$/.test(path) && S.consumers[+path.split(".")[1]].type !== "homes") { const o = get(path.slice(0, path.lastIndexOf("."))); o.periods ??= path.endsWith("techMode") ? [[o.start, (o.start + 8) % 24, Math.round(o.shifts[0].tech / 8 * 100) / 100]] : [[8, 17, 1], [17, 18, 0.5]]; }
  if (/^pumps\.(from|to|share)$/.test(path)) { S.auto = false; if ($("auto")) $("auto").checked = false; }
  if (STRUCTURE.test(path)) { path.startsWith("consumers") ? renderItems() : renderPane(); $(x.id)?.focus({ preventScroll: true }); }
  update();
});
$("tabs").addEventListener("keydown", (e) => { const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (!d) return; const keys = Object.keys(TABS); $(`tab-${keys[(keys.indexOf(S.tab) + d + keys.length) % keys.length]}`).click(); });
const at = (e) => { const r = $("graph").getBoundingClientRect(), h = Math.floor((e.clientX - r.left - 46) / (r.width - 50) * 24); return h >= 0 && h < 24 ? h : null; };
$("graph").addEventListener("pointermove", (e) => { const h = at(e); if (h !== hover) { hover = h; draw(); } });
$("graph").addEventListener("pointerdown", (e) => { hover = at(e); draw(); });
$("graph").addEventListener("pointerleave", (e) => { if (e.pointerType === "mouse") { hover = null; draw(); } });
$("graph").addEventListener("blur", () => { hover = null; draw(); });
$("graph").addEventListener("keydown", (e) => { const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (!d) return; e.preventDefault(); hover = ((hover ?? R.maxHour - d) + d + 24) % 24; draw(); });
const watch = new ResizeObserver(() => R && draw());
function start(old) {
  if (!old) try { old = JSON.parse(localStorage.getItem("maket-vodospozhyvannia")); } catch (e) { /* почнемо з прикладу */ }
  try { if (!old?.consumers || !old.least) throw 0; S = old; render(); } catch (e) { S = undefined; S = fresh("town"); render(); }
  watch.observe($("graph"));
}
const hot = window.claude?.hot; hot?.snapshot?.(() => S);
hot?.ready ? hot.ready((d) => start(d?.consumers ? d : null)) : start(hot?.data?.consumers ? hot.data : null);
}
