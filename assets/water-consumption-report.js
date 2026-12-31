// Водоспоживання: знімок розрахунку, підписи чисел, застереження, хід розрахунку і звіт PDF.
// Екран і PDF беруть усе з одного знімка, тому числа й застереження в них однакові. Тут нічого не перераховується.
// Записи методик 1.0 і 1.1 не мають рядків зведеної таблиці й оцінки стоків: їх показано так, як збережено (функції steps і старі таблиці).
const WaterReport = (() => {
  "use strict";
  const W = WaterConsumption, S = W.STREAMS, STREAM = { tot: "загальна", hot: "гаряча", cold: "холодна" };
  const esc = (x) => String(x ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  // Округлення лише для показу; мала поправка прибирає двійковий хвіст (3,175 показується як 3,18).
  const fmt = (x, digits = 2) => (x === null || x === undefined || !Number.isFinite(x) ? "—" : (Math.round(x * 10 ** digits * (1 + 1e-11)) / 10 ** digits).toLocaleString("uk-UA", { maximumFractionDigits: digits }));
  // Проміжні числа: не менше чотирьох значущих цифр.
  const sig = (x) => (x === 0 ? "0" : x === null ? "—" : fmt(x, Math.max(0, Math.min(8, Math.max(3 - Math.floor(Math.log10(Math.abs(x))), Math.abs(x) >= 1 ? 3 : 0)))));
  const clock = (m) => { const x = ((Math.round(m) % 1440) + 1440) % 1440; return `${String(Math.floor(x / 60)).padStart(2, "0")}:${String(x % 60).padStart(2, "0")}`; };
  const period = (span) => (!span || span.to - span.from >= 1440 ? "" : `${clock(span.from)}–${clock(span.to)}`);
  const list = (x) => x.join("; ");
  const uniq = (x) => [...new Set(x)];

  const NAMES = {
    QT: ["Середня добова", "Q<sub>T</sub>", "м³/добу", 3], Qmax: ["Максимальна добова", "Q<sub>max</sub>", "м³/добу", 3],
    qT: ["Середня годинна споживачів", "q<sub>T</sub>", "м³/год", 3], qhr: ["Максимальна годинна", "q<sub>hr</sub>", "м³/год", 2], volume: ["Об’єм за найбільшу рухому годину, за середніми витратами", "V<sub>60</sub>", "м³", 3], qmin: ["Мінімальна годинна", "q<sub>hr min</sub>", "м³/год", 4], q: ["Максимальна секундна", "q", "л/с", 2],
  };
  const SUP = { tot: "tot", hot: "h", cold: "c" };
  const sym = (key, s) => `${NAMES[key][1].replace("<sub>", `<sup>${SUP[s]}</sup><sub>`)}${key === "q" ? `<sup>${SUP[s]}</sup>` : ""}`;
  const STATE = { ok: "розраховано", assumed: "з проєктним припущенням", partial: "частковий результат", out: "поза межами таблиці", undefined: "не визначено" };

  // Чому складову не враховано.
  function reason(m) {
    const q = m.specific ? `${fmt(m.specific, 2)} л/год` : "";
    return {
      T: "не задано тривалість T", "shower-T": "не задано тривалість роботи душових", "steady-T": "не задано тривалість", "shower-second": "не задано секундну витрату однієї сітки",
      low: `питома витрата ${q && q + " "}менша за 4 л/год, а таблиця А.5 починається з 4`, high: `питома витрата ${q && q + " "}більша за 80 л/год, а таблиця А.5 закінчується на 80`,
      empty: `у таблиці А.5 для ${fmt(m.count, 0)} од. і ${q} стоїть прочерк`, "count-high": "понад 18 000 одиниць, такого рядка в таблиці А.5 немає", count: "кількість має бути цілим числом",
      below: "число таблиці А.5 менше за середню годинну витрату, тож максимумом бути не може", "kd-empty": "у таблиці А.4 для цієї кількості й питомої витрати стоїть прочерк", "kd-count": "у таблиці А.4 немає рядка для понад 50 000 одиниць",
      "a3-daily": "таблиця А.3 дає лише годинні витрати приладів", none: "немає споживачів, для яких діє формула (3)", mixed: `о ${clock(m.at ?? 0)} склад споживачів змінюється, а таблиці А.5–А.9 дають максимум лише для незмінного складу${m.upper === undefined ? "" : `; довідкова оцінка ${fmt(m.upper)} м³/год`}`, input: m.problems ? list(m.problems).replace(/\.$/, "") : "помилка у вихідних даних",
    }[m.reason] ?? m.reason;
  }
  // Знімок методики 1.2 і новіших: є окремий розрахунок кожного запису.
  const modern = (result) => Array.isArray(result.rows);
  const EDGE = ["edge-low", "edge-high", "floor"], edged = (cell) => cell.flags.some((f) => EDGE.includes(f));
  const hotOf = (h) => h.hot ?? W.HEAT.hot;
  // Чого не стосуються kd і питома витрата. Душові за таблицями А.4 і А.5 рахуються як споживачі, тому їх тут не названо.
  const apart = (r) => (r.entries.consumers.some((e) => W.isNet(e.item)) ? "душових за довідником" : "душових");
  const lost = (cell) => list(uniq(cell.missing.map((m) => (m.reason === "none" ? reason(m) : `${m.name}: ${reason(m)}`))));

  /* ---------- Знімок ---------- */

  // Для друку сторінка додає project — назву вибраного проєкту; у знімок вона не входить.
  // meta: { calculator, object, climate, place, datasets }. Усе, що треба для показу й друку, лежить у знімку.
  function snapshot(input, data, meta) {
    const plain = (x) => JSON.parse(JSON.stringify(x)), result = W.calculate(input, data);
    const shot = { calculatorId: "water-consumption", ...meta, versions: { calculator: meta.calculator, ...result.versions }, input: plain(input), result: plain(result) };
    delete shot.calculator;
    if (!result.stopped) {
      // Житло в спільній групі за А.5: те саме житло окремо, щоб показати вплив зміни методу.
      const alike = result.entries.consumers.filter((e) => e.house !== null && (e.basis === "U" || e.n === null)), homes = alike.map((e) => e.item);
      const joined = result.spans.some((x) => x.groups.some((g) => !g.house && alike.some((e) => e.pool === g.key)));
      if (homes.length && joined && input.residential !== "A5") {
        const alone = W.calculate({ ...input, items: homes }, data), group = alone.spans[0].groups[0];
        if (group?.house) shot.homes = plain({ method: group.method, second: alone.peak.second.tot.value, hour: alone.peak.hour.tot.value, Qmax: alone.daily.maximum.tot.value });
      }
      shot.notes = notes(shot);
    } else shot.notes = [{ level: "bad", key: "climate", title: "Розрахунок зупинено", text: "Для цього місця кліматичний район не визначено або норм для нього немає. Коефіцієнт сусіднього району не підставляється: виберіть район з обґрунтуванням." }];
    return shot;
  }

  /* ---------- Збереження у «Проєкти» ---------- */

  // Повні числа розрахунку для збереженої редакції. Введене лежить у знімку окремо, тому тут лише його ID.
  function pack({ result }) {
    const { windows, stopped, errors, versions, ...rest } = JSON.parse(JSON.stringify(result));
    const entry = ({ item, events, ...e }) => ({ id: item.id, ...e, events: events.map(({ cycle, ...x }) => x) });
    rest.entries = Object.fromEntries(Object.entries(rest.entries).map(([kind, x]) => [kind, x.map(entry)]));
    return rest;
  }
  // Збережений запис → знімок для екрана й друку. Нічого не перераховує: числа й застереження ті, що записано.
  function unpack(item, object = "") {
    const { inputs, balance, adopted, data, checks } = item, byId = new Map(inputs.items.map((x) => [x.id, x]));
    const entries = Object.fromEntries(Object.entries(balance.entries).map(([kind, x]) => [kind, x.map((e) => ({ ...e, item: byId.get(e.id) }))]));
    return { calculatorId: "water-consumption", object, climate: { row: inputs.climate, text: adopted.climate }, place: inputs.site, datasets: data.sets, versions: { calculator: item.calcVersion, method: item.methodVersion, data: data.version },
      input: { climate: { row: inputs.climate }, residential: inputs.residential, ...(inputs.specific === undefined ? {} : { specific: inputs.specific, drain: inputs.drain }), heat: inputs.heat, items: inputs.items }, result: { stopped: null, errors: [], ...balance, entries },
      notes: checks.map((x) => ({ level: x.cls, key: x.id.replace(/-\d+$/, ""), title: x.label, text: x.detail })) };
  }

  /* ---------- Застереження ---------- */

  // Групи, з яких складено показані максимуми: [{ group, stream, unit }].
  function used({ spans, peak }) {
    const out = [], touches = (x, w) => [-1440, 0, 1440].some((k) => x.from + k < w.to - 1e-9 && x.to + k > w.from + 1e-9);
    for (const s of S) for (const [unit, cell] of [["ls", peak.second[s]], ["m3h", peak.hour[s]]]) for (const x of spans) if (cell.span && (unit === "ls" ? x.from === cell.span.from : touches(x, cell.span))) for (const g of x.groups) out.push({ g, s, unit });
    return out;
  }
  function notes(shot) {
    const { result: r, input } = shot, out = [], note = (level, key, title, text) => out.push({ level, key, title, text });
    const { consumers, showers, steady } = r.entries, name = (e) => e.name, active = used(r), people = consumers.filter((e) => e.kind !== "fixtures");
    for (const e of r.errors) note("bad", "input", `${e.name}: не враховано`, e.problems.map((p) => p.text).join(" "));
    // Чого не враховано у сумах.
    const cells = [["максимальна добова", r.daily.maximum], ["середня добова", r.daily.average], ["максимальна секундна", r.peak.second], ["максимальна годинна", r.peak.hour]], open = new Map();
    for (const [what, x] of cells) for (const s of S) for (const m of x[s].missing) if (!["input", "mixed"].includes(m.reason)) { const k = `${m.name}: ${reason(m)}`; open.set(k, uniq([...open.get(k) ?? [], what])); }
    for (const [k, where] of open) note("bad", "missing", "Не враховано", `${k}. Через це неповна або не визначена: ${where.join(", ")}.`);
    // Поза межами А.5 діє крайній стовпець. Спершу групи показаних максимумів, далі решта доби: та сама група може бути поза межами лише в іншу годину.
    const whole = r.spans.flatMap((x) => x.groups.flatMap((g) => S.flatMap((s) => ["ls", "m3h"].map((unit) => ({ g, s, unit }))))), edges = new Map(), floors = new Map();
    for (const { g, s, unit } of [...active, ...whole]) {
      const c = g[unit][s], who = g.names.join(", ");
      if (c.limit) { const k = `${c.limit}|${who}`, x = edges.get(k) ?? { limit: c.limit, who, rows: new Map() }; if (!x.rows.has(s)) x.rows.set(s, g.specific[s]); edges.set(k, x); }
      if (c.floor && !floors.has(`${who}|${s}|${unit}`)) floors.set(`${who}|${s}|${unit}`, `${who}, ${STREAM[s]}: у таблиці ${fmt(c.table, 3)}, прийнято середню ${fmt(c.value, 3)} ${unit === "ls" ? "л/с" : "м³/год"}`);
    }
    for (const limit of [4, 80]) {
      const own = [...edges.values()].filter((x) => x.limit === limit);
      if (own.length) note("warn", limit === 4 ? "edgeLow" : "edgeHigh", limit === 4 ? "Нижче меж таблиці А.5" : "Вище меж таблиці А.5", `${limit === 4 ? "Питома витрата менша за 4 л/год: прийнято стовпець 4 л/год; це прийняте правило калькулятора, не окреме значення ДБН." : "Питома витрата більша за 80 л/год: прийнято стовпець 80 л/год; оцінка може бути меншою за фактичний максимум."} ${own.map((x) => `${x.who}: ${S.filter((s) => x.rows.has(s)).map((s) => `${STREAM[s]} ${fmt(x.rows.get(s), 2)} л/год`).join(", ")}`).join("; ")}.`);
    }
    if (floors.size) note("warn", "floor", "Прийнято середню витрату замість табличної", `Табличне значення було нижчим за середню витрату, тому прийнято середню як нижню межу оцінки. Це не визначений фактичний максимум. ${[...floors.values()].join("; ")}.`);
    // Година зі зміною складу: табличного максимуму для неї немає, оцінка лише тут і в підсумок не входить.
    const shifty = S.map((s) => ({ s, c: r.peak.hour[s], m: r.peak.hour[s].missing.find((m) => m.reason === "mixed") })).filter((x) => x.m);
    if (shifty.length) note("bad", "mixed", "Година, коли змінюється склад споживачів", `Таблиці А.5–А.9 дають максимальну годинну витрату для незмінного складу. Для години, посеред якої хтось починає або закінчує роботу, ДБН такого числа не дає, і ділити табличний максимум за часткою години підстав немає. Тому ${shifty.some((x) => x.c.value !== null) ? "показано найбільше серед годин із незмінним складом, і воно може бути не остаточним" : "максимальну годинну не визначено"}. Лише довідково, якщо в таку годину взяти повні табличні максимуми всіх груп: ${shifty.map(({ s, c, m }) => `${STREAM[s]} ${fmt(m.upper)} м³/год близько ${clock(m.at)} (визначено ${c.value === null ? "нічого" : fmt(c.value)})`).join("; ")}. У підсумок ці числа не входять.`);
    // Частковий максимум не менший за об'єм, який за середніми нормами проходить за ту саму годину.
    const hour = r.peak.hour.tot, volume = r.volume.tot;
    if (hour.missing.length && volume.value > (hour.value ?? 0) + 1e-9 && hour.value !== null) note("warn", "bound", "Максимальна годинна неповна", `Відома частина ${fmt(hour.value)} м³/год. Уже за середніми нормами за годину ${period(volume.span) || "роботи"} проходить ${fmt(volume.value, 3)} м³, тому справжній максимум не менший за це число.`);
    // Частина без kd лишається в середній добовій, але випадає з максимальної: показати, що порівнювати їх не можна.
    const short = S.filter((s) => { const x = r.daily.maximum[s]; return x.missing.length && x.value !== null && x.value < r.daily.average[s].value - 1e-9; });
    if (short.length) note("warn", "boundDaily", "Максимальна добова неповна", `${short.map((s) => `${STREAM[s]}: відома частина ${fmt(r.daily.maximum[s].value, 3)} м³/добу, а середня добова всіх груп ${fmt(r.daily.average[s].value, 3)} м³/добу`).join("; ")}. Склад цих чисел різний. Справжня максимальна добова не менша за середню.`);
    const cellsUsed = new Map();
    const suspects = [...active.flatMap(({ g, s, unit }) => (g[unit][s].doubts ?? []).map((d) => ({ d }))), ...(r.rows.length > 1 ? r.rows.flatMap((x) => (x.read?.doubts ?? []).map((d) => ({ d, row: x.name }))) : [])], shownCells = new Set();
    for (const { d, row } of suspects) {
      const id = [d.table, d.key, d.n, d.q].join("|"); if (row && shownCells.has(id)) continue; shownCells.add(id);
      const where = d.table !== "А.5" ? `таблиця ${d.table}, ${d.key === "cold_m3h" ? "холодна, м³/год, " : d.table === "А.8" ? "" : "загальна, м³/год, "}U = ${fmt(d.n, 0)}` : `таблиця А.5, ${{ total_ls: "загальна або гаряча, л/с", total_m3h: "загальна або гаряча, м³/год", cold_ls: "холодна, л/с", cold_m3h: "холодна, м³/год" }[d.key]}, N = ${fmt(d.n, 0)}, ${d.q} л/год`;
      const text = d.table === "А.8" ? (d.inner ? "Між U = 1 і 4 узято 0,35 з Excel, а надруковане 9,35 не використано." : `Для одного мешканця надруковано 9,35 м³/год загальної води. Узято надруковане число, але воно, імовірно, помилкове: для 4 мешканців там 0,37. Перевірте вручну.`)
        : d.comment.startsWith("Значення взято") ? `${fmt(d.used, 3)}. ${d.comment}` : `число ${fmt(d.used, 3)} ${d.comment[0].toLowerCase()}${d.comment.slice(1)} Так само надруковано в ДБН.`;
      cellsUsed.set(where + text, { where, text: `${text}${row ? ` Це число взято лише в рядку «${row}» зведеної таблиці, у спільний розрахунок воно не входить.` : ""}` });
    }
    for (const { where, text } of cellsUsed.values()) note("warn", "cell", "Сумнівне число норми", `${where[0].toUpperCase()}${where.slice(1)}: ${text[0].toLowerCase()}${text.slice(1)}`);
    const houses = uniq(active.filter((x) => x.g.house).map((x) => JSON.stringify([x.g.house.norm, x.g.house.below, x.g.house.near]))).map((x) => JSON.parse(x));
    for (const [norm, below, near] of houses) {
      if (below) note("warn", "below150", "Норма менша за 150 л/добу", `Для норми ${fmt(norm)} л/добу таблиці в ДБН немає, узято А.6 для 150 л/добу.`);
      if (near) note("warn", "between", "Проміжний набір, а не таблиця ДБН", `Для норми ${fmt(norm)} л/добу значення інтерпольовано між сусідніми таблицями (${near}).`);
    }
    if (shot.homes) note("warn", "method", "Житло пораховано за А.5, а не за А.6–А.9", `Таблиці А.6–А.9 складено лише для житла з однаковою нормою. У спільній групі з іншими споживачами діє А.5, тому числа змінюються стрибком. Саме житло за методом «${shot.homes.method}»: ${fmt(shot.homes.second)} л/с і ${fmt(shot.homes.hour)} м³/год; уся група за А.5: ${fmt(r.peak.second.tot.value)} л/с і ${fmt(r.peak.hour.tot.value)} м³/год.${r.daily.maximum.tot.value !== null && r.daily.maximum.tot.value < shot.homes.Qmax ? ` Максимальна добова стала меншою (${fmt(shot.homes.Qmax, 1)} і ${fmt(r.daily.maximum.tot.value, 1)} м³/добу), бо для більшої групи з іншою питомою витратою таблиця А.4 дає менший kd.` : ""}`);
    if (consumers.some((e) => e.assumedT)) note("info", "time", "Тривалість для житла", "* T = 24 год для житла є припущенням: у таблиці А.1 її немає. Іншу тривалість можна ввести в даних споживача.");
    const netted = people.filter((e) => W.isNet(e.item)), counted = people.filter((e) => e.n), bare = people.filter((e) => !e.n && e.house === null && !netted.includes(e)), homesN = counted.filter((e) => e.house !== null && r.spans.some((x) => x.groups.some((g) => g.house && g.names.includes(e.name))));
    if (bare.length) note("info", "noDevices", "Кількість приладів не введено", `${uniq(bare.map(name)).join(", ")}: прийнято N = U, як дозволяє п. 5.2 ДБН В.2.5-64. Якщо фактична кількість приладів відома, введіть її: рядок таблиці А.5 береться за приладами.`);
    // Умовне N = U в одній групі зі справді встановленими приладами: п. 5.2 ДБН це дозволяє, але число сильно впливає на всю групу.
    const inN = consumers.filter((e) => e.pool === "N"), assumedN = inN.filter((e) => e.kind !== "fixtures" && e.item.n.tot === null), knownN = inN.filter((e) => !assumedN.includes(e));
    if (assumedN.length && knownN.length) note("warn", "devicesMix", "Частину приладів прийнято умовно", `${assumedN.map((e) => `${e.name}: N не введено, прийнято N = U${e.events.length === 1 ? ` = ${fmt(e.people, 0)}` : ""}`).join("; ")}. Це число стоїть в одній групі з установленими приладами (${knownN.map((e) => `${e.name}: N = ${fmt(e.n.tot, 0)}`).join("; ")}), і від нього залежать питома витрата та рядок таблиці А.5 для всієї групи. Введіть кількість приладів у кожному записі.`);
    if (homesN.length) note("info", "homeDevices", "Прилади житла", `${uniq(homesN.map(name)).join(", ")}: таблиці А.6–А.9 складено за кількістю мешканців U, тому введену кількість приладів тут не використано.`);
    for (const e of counted) { const text = countsText(e); if (text) note("warn", "counts", "Перевірте кількість приладів", `${e.name}: ${text}. Змішувач із гарячою й холодною водою входить і в Nh, і в Nc, а в N один раз. Розрахунок не зупинено.`); }
    const changed = people.filter((e) => e.changedT);
    if (changed.length) note("info", "ownT", "Власна тривалість T", `${changed.map((e) => `${e.name}: ${uniq(e.events.map((x) => fmt(x.T))).join(" і ")} год замість ${fmt(e.table)} год за таблицею А.2`).join("; ")}.`);
    const own = consumers.filter((e) => e.kind === "custom");
    if (own.length) note("info", "own", "Норму введено користувачем", `${own.map((e) => `${e.name}, джерело: ${e.item.source.trim()}${e.item.factor ? `, ручний кліматичний коефіцієнт ${fmt(e.item.factor)}` : ""}`).join("; ")}. Кліматичний коефіцієнт району до таких норм автоматично не застосовується.`);
    if (showers.length) {
      if (showers.some((e) => S.some((s) => e.item.q0[s] !== null))) note("info", "showerSecond", "Секундна витрата душових не є вимогою ДБН", `${showers.every((e) => e.byBook) ? "0,20 / 0,14 / 0,14 л/с на сітку (загальна, гаряча, холодна) за одночасної роботи: Староверов, Шиллер (ред.), «Внутренние санитарно-технические устройства», ч. 2, 1990." : "Значення однієї сітки змінив користувач."} Загальна витрата не дорівнює сумі гарячої й холодної: це окремі найбільші значення підводок, їх не складають.`);
      if (r.baths.complete) note("info", "showerTime", "Тривалість роботи душових", `${uniq(showers.flatMap((e) => e.cycles.map((c) => c.minutes))).map((m) => `${fmt(m)} хв`).join(" і ")}, проєктне припущення. Тривалість 45 хв після зміни є усталеною практикою, наведеною в технічній літературі; у ДБН В.2.5-64:2012 вона не встановлена. Тривалість не змінює об’єму за зміну.`);
      note("info", "showerDay", "Максимальна добова душових", "Для групових душових у калькуляторі прийнято Qmax = QT; це окреме правило калькулятора. Коефіцієнт kd таблиці А.4 до них не застосовано.");
    }
    if (netted.length) {
      const most = Math.max(...netted.map((e) => Math.max(...(e.events.length ? e.events : [e]).map((x) => x.people))));
      note("info", "showerTables", "Душові пораховано за таблицями А.4 і А.5", `${uniq(netted.map(name)).join(", ")}: спосіб вибрав інженер. Сітки враховано як звичайних споживачів: kd за таблицею А.4, максимальні витрати за таблицею А.5. Тривалості T для душової сітки в таблиці А.2 немає, її введено в записі. За довідником 1990 року секундна витрата ${fmt(most, 0)} сіток, що працюють одночасно, була б ${S.map((s) => fmt(W.SHOWER.q0[s] * most)).join(" / ")} л/с (загальна, гаряча, холодна).`);
    }
    if (showers.length || netted.length) {
      const twice = people.filter((e) => [26, 41, 42, 44].includes(e.item.code));
      if (twice.length) note("warn", "double", "Можливий подвійний облік душових", `Норма «${uniq(twice.map(name)).join("», «")}» уже охоплює душові. Якщо групові душові введено для тих самих людей, приберіть один із записів.`);
      if (r.tanks) note("warn", "tanks", "Баки-акумулятори, п. 15.2", "Установлено 10 або більше душових сіток. Для групових душових промислових підприємств п. 15.2 ДБН В.2.5-64 вимагає передбачати баки-акумулятори. Бак тут не підбирається.");
    } else if (people.some((e) => [52, 53].includes(e.item.code))) note("info", "showersApart", "Душові цеху", "Норма виробничого цеху не охоплює групових душових: за приміткою 1 до таблиці А.2 їх враховують додатково, окремим записом.");
    if (consumers.some((e) => e.kind === "fixtures") && people.length) note("warn", "doubleA3", "Можливий подвійний облік приладів", "Прилади за таблицею А.3 і споживачі за нормами А.1, А.2 можуть описувати ту саму воду. Вводьте прилади лише для тих приміщень, яких немає серед споживачів.");
    const same = uniq(counted.map(name)).filter((n) => counted.filter((e) => e.name === n).length > 1);
    if (same.length) note("warn", "devices", "Прилади додаються", `«${same.join("», «")}» введено кількома записами з кількістю приладів N. Прилади різних записів додаються. Якщо це ті самі прилади для різних змін, об’єднайте зміни в одному записі.`);
    if (r.unscheduled.length && (r.scheduled || r.entries.consumers.length + showers.length + steady.length > 1)) note("info", "schedule", "Графік не задано", `${uniq(r.unscheduled).join(", ")}: початок не вказано, тому вважається, що вода витрачається одночасно з усіма іншими. Щоб урахувати справжній час, вкажіть початок.`);
    const flows = steady.filter((e) => e.peak && !e.ownLs && !e.noT);
    if (flows.length) note("info", "steady", "Полив і басейн", `${uniq(flows.map(name)).join(", ")}: витрату в піку взято рівномірною протягом заданого часу. Це припущення; фактичну витрату л/с можна ввести в записі.`);
    if (r.daily.several && r.daily.maximum.tot.value !== null) note("info", "daily", "Сума максимальних добових витрат груп", "Для різних одиниць (люди, душові сітки, м² поливу, місткість басейну) ДБН не дає спільного kd. Цей коефіцієнт узято для кожної групи окремо, а максимальні добові витрати груп додано. Це прийняте правило підсумовування, а не формула ДБН. До " + `${apart(r)}, поливу й басейну kd не застосовано.`);
    if (consumers.length && uniq(consumers.map((e) => e.pool)).length > 1) note("info", "pools", "Групи з різною основою", "Споживачі U, прилади N та інші одиниці не мають спільного знаменника для таблиць А.4 і А.5. Кожну групу пораховано окремо, а витрати одночасно активних груп додано.");
    if (active.some(({ g, s, unit }) => g[unit][s].between)) note("info", "nodes", "Проміжні значення таблиць", "Між рядками або стовпцями таблиць А.5–А.9 значення пораховано лінійною інтерполяцією. Це спосіб обчислення калькулятора, а не формула ДБН. За межі рядків U чи N розрахунок не виходить, а за межами стовпців 4 і 80 л/год таблиці А.5 бере крайній стовпець.");
    if (r.idle && r.minimum.tot.value !== null) note("info", "idle", "Мінімальна годинна", `Стосується лише часу, коли споживачі працюють. У решту доби витрати немає, і це число її не описує. Душові, полив і басейн до неї не входять.`);
    if (r.heat.valid && r.entries.consumers.length + showers.length) {
      if (r.heat.hot !== W.HEAT.hot) note("warn", "hot", "Температура гарячої води", `${fmt(r.heat.hot)} °С: значення змінив користувач. У формулах (5) і (6) ДБН В.2.5-64 стоїть 55 °С.`);
      if (r.heat.mode === "percent") note("info", "percent", "Тепловтрати взято відсотком", `${fmt(r.heat.percent)} % від тепла на нагрівання води. Це проєктне припущення калькулятора, а не формула ДБН. Коли відомі довжини труб, рахуйте втрати за формулою (7): вибір є в блоці «Тепло».`);
      else if (r.heat.loss.lossK > W.HEAT.lossK || r.heat.loss.lossS > W.HEAT.lossS) note("warn", "loss", "Питомі тепловтрати більші за межі п. 5.3", `За п. 5.3 вони мають бути не більшими за ${W.HEAT.lossK} Вт/м для труб у підвалах, техпідпіллях і на горищах та ${W.HEAT.lossS} Вт/м для труб у шахтах, каналах і штрабах.`);
      note("info", "cold", "Температура холодної води", `${fmt(r.heat.t.winter)} °С. ${r.heat.t.winter === W.HEAT.winter ? "Типове значення 5 °С є довідковим, за додатком К ДБН В.2.5-39:2008; ДБН В.2.5-64 його не встановлює." : "Значення введено користувачем."}`);
    }
    if (!r.heat.valid) note("bad", "heat", "Теплове навантаження не пораховано", r.heat.t.winter >= 0 && r.heat.hot <= r.heat.t.winter ? `Температура гарячої води (${fmt(r.heat.hot)} °С) має бути більшою за температуру холодної (${fmt(r.heat.t.winter)} °С).` : r.heat.mode === "percent" ? "Температура холодної води має бути не меншою за 0 °С, гарячої не більшою за 100 °С, а відсоток тепловтрат від 0 до 20 %." : "Температура холодної води має бути не меншою за 0 °С, гарячої не більшою за 100 °С, а довжини й питомі тепловтрати не можуть бути від’ємними.");
    if (consumers.length) note("info", "circulation", "Гаряча вода", "Витрата лише на водорозбір. Циркуляцію за розділом 12 і залишкову циркуляційну витрату за п. 5.2 не враховано.");
    const order = { bad: 0, warn: 1, info: 2 };
    return out.map((x, i) => [x, i]).sort(([a, i], [b, j]) => order[a.level] - order[b.level] || i - j).map(([x]) => x);
  }

  /* ---------- Підписи даних ---------- */

  function shiftText(e) { return e.events.length ? e.events.map((x) => `${fmt(x.people, 0)} × ${fmt(x.T)} год${x.start === null ? "" : `, ${clock(x.start)}–${clock(x.start + x.length)}`}`).join("; ") : "T не задано"; }
  // Чому співвідношення N, Nh і Nc незвичне. Порожньо, якщо зауважень немає.
  function countsText(e) {
    const { tot, hot, cold } = e.n, N = tot ?? Math.max(0, ...e.events.map((x) => x.people)), H = hot ?? N, C = cold ?? N, wet = e.per.hot > 0, out = [];
    if (!(N > 0)) return "";
    if (wet && H > N) out.push(`Nh = ${H} більше за N = ${N}`);
    if (C > N) out.push(`Nc = ${C} більше за N = ${N}`);
    if (N > (wet ? H : 0) + C) out.push(`N = ${N} більше за суму Nh + Nc = ${(wet ? H : 0) + C}`);
    return out.join("; ");
  }
  const devicesText = (n) => (n.tot === null ? `N не введено, прийнято U${n.hot === null ? "" : `, Nh = ${n.hot}`}${n.cold === null ? "" : `, Nc = ${n.cold}`}` : `N = ${n.tot}, Nh = ${n.hot}, Nc = ${n.cold}`);
  // Звідки кількість страв: порахована за місцями чи введена інженером.
  const dishesText = (e) => (!W.FOOD_CODES.includes(e.item.code) || e.item.shifts?.length ? "" : e.item.food ? "розраховано автоматично" : "введено інженером");
  // Короткий опис запису для списку й PDF.
  function describe(e) {
    const x = e.item;
    if (e.kind === "showers") return `${e.n} сіток; ${e.cycles.map((c) => `${c.used} у користуванні${c.together !== c.used ? `, одночасно ${c.together}` : ""}${c.minutes === null ? ", тривалість не задано" : `, ${fmt(c.minutes)} хв`}${c.start ? `, ${c.start}–${clock(W.minutesOf(c.start) + (c.minutes ?? 0))}` : ""}`).join("; ")}`;
    if (e.kind === "watering" || e.kind === "pool") {
      const when = x.start ? `, ${clock(W.minutesOf(x.start))}–${clock(W.minutesOf(x.start) + e.T * 60)}` : x.starts?.filter(Boolean).length ? `, початок ${x.starts.join(", ")}` : "", where = e.daily && e.peak ? "" : e.daily ? "; лише в добовому балансі" : e.peak ? "; лише в піку" : "; у підсумках не враховано";
      return e.kind === "pool" ? `${fmt(x.volume)} м³, поповнення ${fmt(x.percent)} % за ${e.T === null ? "T не задано" : `${fmt(e.T)} год`}${when}${where}` : `${fmt(x.area)} м² × ${fmt(e.norm.tot)} л/м² × ${e.times}${e.T === null ? ", тривалість не задано" : `, ${fmt(e.T * 60)} хв`}${when}${where}`;
    }
    if (e.kind === "fixtures") return `${fmt(e.n.tot, 0)} приладів за таблицею А.3, ${fmt(e.events[0].rate.tot * 1000)} л/год`;
    return `${shiftText(e)}; ${e.unit}; ${fmt(e.norm.tot)} / ${fmt(e.norm.hot)} л${e.n ? `; ${devicesText(e.n)}` : ""}${dishesText(e) ? `; кількість страв ${dishesText(e)}` : ""}${W.isNet(x) ? "; за таблицями А.4 і А.5" : ""}`;
  }

  // Підпис таблиці, за якою пораховано групу.
  const method = (g) => (g.house ? `${g.method}${g.house.below ? " (150 л/добу)" : g.house.near ? ` (${g.house.key} л/добу)` : ""}` : S.some((s) => ["low", "high"].includes(g.ls[s].reason)) ? "А.5, поза межами" : "А.5");

  /* ---------- Хід розрахунку ---------- */

  const three = (f) => S.map((s) => f(s)).filter(Boolean).join("; ");
  const eq = (left, right, value, unit) => `${left} = ${right} = <b>${value}</b>${unit ? ` ${unit}` : ""}`;
  // Розділи [заголовок, [рядки HTML]] з фактичними числами знімка.
  function steps(shot) {
    const { result: r } = shot, out = [], { consumers, showers, steady } = r.entries, all = (e) => esc(e.name);
    const rows1 = consumers.filter((e) => e.kind !== "fixtures").map((e) => `<b>${all(e)}.</b> ${e.norm.factor !== 1 ? `Норма з кліматичним коефіцієнтом ${fmt(e.norm.factor)}: ${fmt(e.norm.base.tot, 4)} × ${fmt(e.norm.factor)} = ${fmt(e.norm.tot, 4)} л, гаряча ${fmt(e.norm.base.hot, 4)} × ${fmt(e.norm.factor)} = ${fmt(e.norm.hot, 4)} л. ` : ""}${three((s) => (e.per[s] > 0 ? eq(sym("QT", s), `${fmt(e.per[s], 4)} × ${fmt(e.people, 0)} / 1000`, sig(e.Q[s])) : ""))} м³/добу${e.kind === "custom" ? `. Джерело норми: ${esc(e.item.source.trim())}` : ""}`);
    for (const e of showers) rows1.push(`<b>${all(e)}.</b> ${e.norm.factor !== 1 ? `Кліматичний коефіцієнт ${fmt(e.norm.factor)}. ` : ""}${three((s) => eq(sym("QT", s), `${fmt(e.per[s], 4)} × ${e.cycles.length > 1 ? `(${e.cycles.map((c) => c.used).join(" + ")})` : e.cycles[0].used} / 1000`, sig(e.Q[s])))} м³/добу`);
    for (const e of steady) rows1.push(`<b>${all(e)}.</b> ${e.kind === "pool" ? eq("Q", `${fmt(e.item.volume)} × ${fmt(e.item.percent)} / 100`, sig(e.Q.tot), "м³/добу") : `${e.norm.factor !== 1 ? `Норма ${fmt(e.norm.base.tot)} × ${fmt(e.norm.factor)} = ${fmt(e.norm.tot, 4)} л/м². ` : ""}${eq("Q", `${fmt(e.norm.tot, 4)} × ${fmt(e.item.area)} × ${e.times} / 1000`, sig(e.Q.tot), "м³/добу")}`}${e.daily ? "" : ". До добового балансу не включено"}${e.fill ? `. Початкове заповнення ${fmt(e.fill.volume)} м³${e.fill.rate ? ` за ${fmt(e.fill.hours)} год, ${sig(e.fill.rate)} м³/год` : ""} у баланс не входить` : ""}`);
    if (rows1.length) out.push(["Середні добові витрати", rows1]);
    const rows2 = r.daily.parts.map((p) => {
      const lines = S.map((s) => { const m = p.max[s]; if (!(p.Q[s] > 0)) return ""; if (m.kd === null && !m.missing.length) return `${sym("Qmax", s)} = ${sig(m.value)} м³/добу, без k<sub>d</sub>`; if (m.kd === null) return `${sym("Qmax", s)}: ${esc(m.missing.map(reason).join("; "))}`; return `питома ${fmt(m.specific, 3)} л/год на ${fmt(m.count, 0)} од., k<sub>d</sub> = ${fmt(m.kd)}, ${eq(sym("Qmax", s), `${sig(m.Q)} × ${fmt(m.kd)}`, sig(m.value))}`; }).filter(Boolean);
      return `<b>${esc(p.label)}.</b> ${lines.join("; ")}`;
    });
    if (r.daily.several) rows2.push(`<b>${three((s) => (r.daily.maximum[s].value === null ? "" : r.daily.maximum[s].parts.length < 2 ? `${sym("Qmax", s)} = ${sig(r.daily.maximum[s].value)}` : eq(sym("Qmax", s), r.daily.maximum[s].parts.map((x) => sig(x.value)).join(" + "), sig(r.daily.maximum[s].value))))} м³/добу</b>`);
    if (rows2.length) out.push(["Максимальні добові витрати, формула (1) і таблиця А.4", rows2]);
    const at = r.spans.find((x) => x.from === r.peak.second.tot.span?.from) ?? r.spans[0], from = period(at);
    const rows3 = at.groups.map((g) => `<b>${esc(g.names.join(", "))}</b> (${g.basis === "N" ? "прилади N" : "U одночасно"}, ${esc(method(g))}). ${S.filter((s) => g.q[s] > 0).map((s) => `${STREAM[s]}: ${eq(sym("qT", s), "", sig(g.q[s])).replace(" =  = ", " = ")} м³/год, питома ${sig(g.q[s])} × 1000 / ${fmt(g.count[s], 0)} = ${fmt(g.specific[s], 3)} л/год; ${g.ls[s].value === null ? `${sym("q", s)}: ${esc(reason({ ...g.ls[s], specific: g.specific[s], count: g.count[s] }))}` : `${sym("q", s)} = ${sig(g.ls[s].value)} л/с`}; ${g.m3h[s].value === null ? `${sym("qhr", s)} не визначено` : `${sym("qhr", s)} = ${sig(g.m3h[s].value)} м³/год`}${g.min[s].kmin ? `; k<sub>max</sub> = ${sig(g.m3h[s].value)} / ${sig(g.q[s])} = ${fmt(g.min[s].kmax, 3)}, k<sub>min</sub> = ${fmt(g.min[s].kmin, 3)}, ${sym("qmin", s)} = ${sig(g.q[s])} × ${fmt(g.min[s].kmin, 3)} = ${sig(g.min[s].value)} м³/год` : ""}`).join(".<br>")}`);
    if (rows3.length) out.push([`Споживачі у визначальний проміжок${from ? ` ${from}` : ""}, формули (2)–(4), таблиці А.5–А.9`, rows3]);
    const rows4 = showers.flatMap((e) => e.cycles.map((c, i) => `<b>${all(e)}${e.cycles.length > 1 ? `, період ${i + 1}${c.start ? ` (${c.start})` : ""}` : ""}.</b> ${three((s) => `${STREAM[s]}: ${eq("V", `${fmt(e.per[s], 4)} × ${c.used} / 1000`, sig(c.V[s]))} м³${c.T === null ? "" : `, за найбільшу годину ${c.T > 1 ? `${sig(c.V[s])} × 60 / ${fmt(c.minutes)} = ` : ""}${sig(c.hourly[s])} м³, інтенсивність за час роботи ${sig(c.V[s])} / ${fmt(c.T, 3)} = ${sig(c.rate[s])} м³/год, середня ${sig(c.mean[s])} л/с`}${c.ls[s] === null ? "" : `, ${eq(sym("q", s), `${fmt(e.item.q0[s], 3)} × ${c.together}`, sig(c.ls[s]))} л/с`}`).replaceAll("; ", ".<br>")}`));
    for (const text of uniq(showers.flatMap((e) => e.cycles.map(hourText)).filter(Boolean))) rows4.push(esc(text));
    if (rows4.length) out.push(["Групові душові", rows4]);
    const sum = (cell, unit) => (cell.value === null ? `не визначено: ${esc(lost(cell))}` : `${cell.parts.length > 1 ? `${cell.parts.map((p) => sig(p.value)).join(" + ")} = ` : ""}<b>${sig(cell.value)}</b> ${unit}${period(cell.span) ? `, ${period(cell.span)}` : ""}${cell.missing.length ? ` (частковий результат; не враховано ${esc(lost(cell))})` : ""}`);
    const volume = r.average.tot.value + r.volume.tot.value > 0 ? [`<b>Об’єм за найбільшу рухому годину, за середніми витратами.</b> ${three((s) => `${STREAM[s]} ${sum(r.volume[s], "м³")}`)}. Це не максимальна годинна витрата за таблицями норми`] : [];
    out.push(["Одночасна робота: найбільші значення за добу", [...volume, ...[["q", r.peak.second, "л/с"], ["qhr", r.peak.hour, "м³/год"]].map(([k, x, unit]) => `<b>${NAMES[k][0]}.</b> ${three((s) => `${sym(k, s)} = ${sum(x[s], unit)}`).replaceAll("; q", ".<br>q")}`)]]);
    if (r.heat.valid && r.average.hot.value + (r.peak.hour.hot.value ?? 0) > 0) {
      const h = r.heat, rows = [], tail = h.withLoss ? ` + ${sig(h.kw)}` : "";
      rows.push(h.withLoss ? `Q<sup>ht</sup> = (${fmt(h.loss.lossK)} × ${fmt(h.loss.lengthK)} + ${fmt(h.loss.lossS)} × ${fmt(h.loss.lengthS)}) / 1000 = <b>${sig(h.kw)}</b> кВт` : "Довжини труб не введено: результат без тепловтрат.");
      for (const [left, x] of [["Q<sup>h</sup><sub>T</sub>", h.average], ["Q<sup>h</sup><sub>hr</sub>", h.hour]]) if (x.q > 0) rows.push(seasons(h).map((t) => eq(left, `1,16 × ${sig(x.q)} × (${fmt(hotOf(h))} − ${fmt(h.t[t])})${tail}`, fmt(x.full[t], 3), "кВт")).join("; "));
      if (h.showers) rows.push(`Душові окремо, без тепловтрат: за об’ємом у найбільшій годині ${seasons(h).map((t) => `1,16 × ${sig(h.showers.volume)} × (${fmt(hotOf(h))} − ${fmt(h.t[t])}) = <b>${fmt(h.showers.byVolume[t], 2)}</b> кВт`).join("; ")}${h.showers.rate === null ? "" : `; ${RATE[0].toLowerCase()}${RATE.slice(1)} ${seasons(h).map((t) => `1,16 × ${sig(h.showers.rate)} × (${fmt(hotOf(h))} − ${fmt(h.t[t])}) = <b>${fmt(h.showers.byRate[t], 2)}</b> кВт`).join("; ")}`}`);
      out.push(["Теплове навантаження, формули (5)–(7)", rows]);
    }
    return out;
  }

  /* ---------- Таблиці результатів, спільні для екрана й PDF ---------- */

  // Числа трьох блоків: [ключ, підпис, комірки за потоками].
  // Об'єм за рухому годину окремий рядок: він рахується за середніми витратами й не є максимальною годинною.
  const flowRows = (r) => [["q", r.peak.second], ["qhr", r.peak.hour], ["qT", r.average], ...(r.scheduled || r.entries.showers.length || r.entries.steady.some((e) => e.peak) ? [["volume", r.volume]] : []), ["qmin", r.minimum]];
  const dailyRows = (r) => [["QT", r.daily.average], ["Qmax", r.daily.maximum]];
  const label = (key, r) => (key === "Qmax" && r.daily.several ? "Сума максимальних добових витрат груп" : NAMES[key][0]);
  // У записах з методики 1.2 q і qhr показано до трьох знаків, як у зведеній таблиці.
  const value = (key, cell, r) => (cell.value === null ? "не визначено" : fmt(cell.value, r && modern(r) ? Math.max(3, NAMES[key][3]) : NAMES[key][3]));
  // Другий рядок комірки: стан, якщо він не «розраховано», і час.
  const under = (cell) => [cell.value > 0 && !cell.missing.length && edged(cell) ? "оцінка поза А.5" : "", cell.state === "ok" || cell.state === "assumed" ? "" : cell.value === null ? (cell.state === "out" ? "поза межами А.5" : "") : "частково", cell.value ? period(cell.span) : ""].filter(Boolean).join(", ");
  // Об'єм за годину й інтенсивність за час роботи різні величини, хоч для 60 хв числа однакові.
  const hourText = (c) => c.T === null ? "" : c.T > 1 ? `Душові працюють ${fmt(c.minutes)} хв, довше за годину. Якщо вода подається рівномірно, за найбільшу годину проходить 60/${fmt(c.minutes)} об’єму. Рівномірна подача є прийнятим припущенням, а не вимогою ДБН.`
    : `Душові працюють ${fmt(c.minutes)} хв, не довше за годину, тому за найбільшу годину проходить увесь об’єм. ${c.T < 1 ? "Інтенсивність більша за об’єм за годину, бо стосується лише часу роботи." : "Інтенсивність чисельно така сама, бо робота триває рівно годину."}`;
  const RATE = "Теплова потужність за середньою інтенсивністю водорозбору протягом душового періоду (довідкова оцінка)";
  const showerTable = (r) => {
    if (!r.entries.showers.length) return null;
    // Однакові періоди (ті самі сітки й тривалість) показано однією таблицею.
    const list = r.entries.showers.flatMap((e) => { const map = new Map(); e.cycles.forEach((c) => { const k = [c.used, c.together, c.minutes].join(); map.set(k, [...map.get(k) ?? [], c]); }); return [...map.values()].map((same) => ({ e, c: same[0], same })); });
    return list.map(({ e, c, same }) => {
      const times = same.filter((x) => x.start).map((x) => `${x.start}–${clock(W.minutesOf(x.start) + (x.minutes ?? 0))}`);
      const each = (f) => Object.fromEntries(S.map((s) => [s, f(s)])), q0 = e.byBook ? "довідник Староверова і Шиллера, 1990; не вимога ДБН" : "введено користувачем";
      const share = c.T === null ? "" : c.T > 1 ? `об’єм × 60/${fmt(c.minutes)} за рівномірної подачі, припущення` : "увесь об’єм: робота не довша за 60 хв";
      return { name: e.name, count: c.used, hour: hourText(c), about: `${c.used} сіток у користуванні, одночасно працює ${c.together}${c.minutes === null ? "" : `, ${fmt(c.minutes)} хв`}${times.length ? `, ${times.join(" і ")}` : ""}${same.length > 1 ? `. Числа для кожного з ${same.length} однакових періодів` : ""}`,
      // [величина, одиниця, числа, звідки]; спершу одна сітка, потім усі сітки цього періоду.
      one: [["Об’єм за зміну", "л/сітку", e.per, "ДБН В.2.5-64, таблиця А.2, рядок 20"], ["Об’єм за найбільшу годину", "л/сітку", c.T === null ? null : each((s) => e.per[s] * Math.min(1, 1 / c.T)), share], [`Інтенсивність за ${c.minutes === null ? "час роботи" : `${fmt(c.minutes)} хв`}`, "л/год на сітку", c.T === null ? null : each((s) => e.per[s] / c.T), "об’єм, поділений на час роботи"], ["Максимальна секундна", "л/с на сітку", e.item.q0, q0]],
      all: [["Об’єм за зміну", "м³", c.V, ""], ["Об’єм за найбільшу годину", "м³", c.hourly, share], [`Інтенсивність за ${c.minutes === null ? "час роботи" : `${fmt(c.minutes)} хв`}`, "м³/год", c.rate, "об’єм, поділений на час роботи"], ["Середня секундна за час роботи", "л/с", c.mean, "не максимальна"], ["Максимальна секундна", "л/с", c.ls, q0]] };
    });
  };

  /* ---------- Методика 1.2: зведена таблиця ---------- */

  const SUM_NOTE = "Довідкова сума індивідуальних максимумів. Не є основним максимальним розрахунковим показником об’єкта: максимуми окремих груп можуть виникати в різний час.";
  const CELL_NAMES = { QT: "середня добова", Qmax: "максимальна добова", qT: "середня годинна", qhr: "максимальна годинна", q: "максимальна секундна", qmin: "мінімальна годинна" };
  const FLOW_HEADS = [["tot", "заг."], ["hot", "гар."], ["cold", "хол."]];
  const A5_COLUMNS = [4, 6, 8, 10, 12, 14, 16, 18, 20, 23, 26, 30, 35, 40, 45, 50, 55, 60, 70, 80];
  const entriesOf = (r) => { const { consumers, showers, steady } = r.entries; return [...consumers, ...showers, ...steady]; };
  const outside = (read, s) => read && read.method === "А.5" && read.specific[s] !== null && (read.specific[s] < 4 * (1 - 1e-9) ? 4 : read.specific[s] > 80 * (1 + 1e-9) ? 80 : 0);
  // Коли працює запис: години змін, душових чи поливань. Без початку вважається, що разом з усіма.
  function whenText(e) {
    const list = e.events.filter((x) => x.start !== null).map((x) => `${clock(x.start)}–${clock(x.start + x.length)}`);
    return e.kind === "fixtures" ? "уся доба" : !e.events.length || e.noT && !list.length ? "не задано" : list.length ? uniq(list).join("; ") : "разом з усіма";
  }
  const hoursText = (e) => e.kind === "showers" ? uniq(e.cycles.map((c) => (c.T === null ? "не задано" : fmt(c.T)))).join("; ") : ["watering", "pool", "fixtures"].includes(e.kind) ? (e.kind === "fixtures" ? "24" : e.T === null ? "не задано" : fmt(e.T)) : e.events.length ? uniq(e.events.map((x) => fmt(x.T))).join("; ") : "не задано";
  const total = (x) => x.reduce((a, b) => a + b, 0);
  const amountOf = (e) => (e.kind === "showers" ? total(e.cycles.map((c) => c.used)) : e.kind === "watering" ? e.item.area : e.kind === "pool" ? e.item.volume : e.people);
  // Стовпці: заголовок групи, підзаголовок, на якому з двох аркушів А4 стовпець стоїть (0 — на обох), клас кольору й числа для рядка, суми та об'єкта.
  function columnsOf(shot) {
    const { result: r } = shot, known = (value, digits, missing) => (value === null || value === undefined ? (missing ? "не визн." : "—") : `${fmt(value, digits)}${missing ? " част." : ""}`);
    const lostIn = (row, key, s) => row.lost.some((m) => m.cell === key && m.stream === s), sumLost = (key, s) => r.errors.length > 0 || r.rows.some((row) => lostIn(row, key, s));
    const single = (title, part, row, cls = "") => ({ title, part, cls, row });
    const three = (group, part, row, sum = () => "", whole = () => "") => FLOW_HEADS.map(([s, title]) => ({ group, title, part, cls: s, row: (x) => row(x, s), sum: () => sum(s), total: () => whole(s) }));
    const flows = (key, part, digits, cells) => three(`${NAMES[key][1]}, ${NAMES[key][2]}`, part, (x, s) => known(x.row[key][s], digits, lostIn(x.row, key, s)), (s) => known(r.sum[key][s], digits, sumLost(key, s)), (s) => known(cells[s].value, digits, cells[s].missing.some((m) => m.reason !== "none")));
    const metered = r.daily.parts.filter((p) => p.kind === "consumers"), oneKd = metered.length === 1 && r.daily.parts.length === 1 ? metered[0] : null, heat = (key, part) => (r.heat.valid && r.heat[part].q !== null && !(part === "average" && !r.entries.consumers.length) ? fmt(r.heat[part].full.winter, 2) : "—");
    const hasHeat = r.heat.valid;
    return [
      single("№", 0, (x) => String(x.no)), single("Споживач", 0, (x) => esc(x.e.name), "name"), single("Кількість U за добу", 1, (x) => fmt(amountOf(x.e))), single("Одиниця", 1, (x) => esc(x.e.kind === "watering" ? `м² × ${x.e.times}` : x.e.unit), "unit"),
      ...[["заг.", "tot"], ["гар.", "hot"]].map(([title, s]) => ({ group: "Норма, л/добу", title, part: 1, cls: s, row: (x) => (x.e.norm ? fmt(x.e.norm[s], 3) : "—") })),
      ...[["N", "tot"], ["N<sup>h</sup>", "hot"], ["N<sup>c</sup>", "cold"]].map(([title, s]) => ({ group: "Прилади", title, part: 1, cls: "", row: (x) => (x.row.read ? (x.e.n && x.e.n[s] !== null ? fmt(x.e.n[s], 0) : "=\u00a0U") : "—") })),
      single("T, год", 1, (x) => hoursText(x.e)), single("Графік", 1, (x) => whenText(x.e), "when"),
      single("Питому віднесено до", 1, (x) => (x.row.read ? (x.row.read.method === "А.5" ? `${x.row.read.basis} = ${S.map((s) => fmt(x.row.read.count[s], 0)).join(" / ")}` : `U = ${fmt(x.row.read.count.tot, 0)}, ${esc(x.row.read.method ?? "")}`) : "—"), "base"),
      ...flows("QT", 1, 3, r.daily.average), ...three("k<sub>d</sub>", 1, (x, s) => (x.row.kd[s] === null ? "—" : fmt(x.row.kd[s])), () => "", (s) => (oneKd && oneKd.max[s].kd !== null ? fmt(oneKd.max[s].kd) : "")), ...flows("Qmax", 1, 3, r.daily.maximum),
      ...flows("qT", 2, 4, r.average), ...three("Питома, л/год", 2, (x, s) => (x.row.read && x.row.read.specific[s] !== null ? `${fmt(x.row.read.specific[s])}${outside(x.row.read, s) ? "*" : ""}` : "—")),
      ...flows("qhr", 2, 3, r.peak.hour), ...flows("q", 2, 3, r.peak.second), ...three("k<sub>min</sub>", 2, (x, s) => (x.row.read && x.row.read.kmin[s] !== null ? fmt(x.row.read.kmin[s], 3) : "—")), ...flows("qmin", 2, 4, r.minimum),
      ...[["heatT", "середня", "average"], ["heatHr", "макс.", "hour"]].map(([key, title, part]) => ({ group: "Тепло, кВт", title, part: 2, cls: "hot", row: (x) => (hasHeat && x.row[key] !== null && !["watering", "pool"].includes(x.e.kind) ? fmt(x.row[key], 2) : "—"), sum: () => (hasHeat && r.sum[key] !== null ? fmt(r.sum[key], 2) : "—"), total: () => heat(key, part), pipes: () => fmt(r.heat.kw, 2) })),
    ];
  }
  // Таблиця як дані: { heads: [[{ html, span, tall, cls }], …], body: [{ cls, cells: [{ html, cls }] }] }. part: 0 — уся, 1 — добові, 2 — годинні й секундні.
  function summaryTable(shot, part = 0) {
    const { result: r } = shot, columns = columnsOf(shot).filter((c) => !part || !c.part || c.part === part), rows = new Map(r.rows.map((x) => [x.id, x]));
    const top = [], low = [];
    columns.forEach((c, i) => { if (!c.group) top.push({ html: c.title, span: 1, tall: true, cls: c.cls }); else { if (columns[i - 1]?.group !== c.group) top.push({ html: c.group, span: columns.filter((x) => x.group === c.group).length, cls: "group" }); low.push({ html: c.title, cls: c.cls }); } });
    const body = entriesOf(r).map((e, i) => { const x = { no: i + 1, e, row: rows.get(e.item.id) }; return { cls: "", cells: columns.map((c) => ({ html: c.row(x), cls: c.cls })) }; });
    for (const e of r.errors) body.push({ cls: "off", cells: [{ html: "—", cls: "" }, { html: esc(e.name), cls: "name" }, { html: `Не враховано: ${esc(list(uniq(e.problems.map((p) => p.text))))}`, cls: "why", span: columns.length - 2 }] });
    const line = (cls, title, get) => ({ cls, cells: [{ html: "", cls: "" }, { html: title, cls: "name" }, ...columns.slice(2).map((c) => ({ html: get(c) ?? "", cls: c.cls }))] });
    if (r.heat.valid && r.heat.kw > 0 && part !== 1) body.push(line("pipes", "Тепловтрати труб Q<sup>ht</sup>, один раз на об’єкт", (c) => c.pipes?.()));
    return { heads: [top, low], body, foot: [line("sum", "Сума рядків", (c) => c.sum?.()), line("total", "По об’єкту, спільний розрахунок", (c) => c.total?.())] };
  }
  // Пояснення під таблицею.
  function summaryNotes(shot) {
    const { result: r } = shot, out = [`Кожен рядок пораховано окремо, ніби цей запис на об’єкті один. Головним є рядок «По об’єкту, спільний розрахунок»: у ньому враховано, хто працює одночасно.`, `Сума рядків. ${SUM_NOTE}`], lostBy = new Map();
    if (r.rows.some((x) => S.some((s) => outside(x.read, s)))) out.push("* Питома витрата поза межами таблиці А.5: прийнято крайній стовпець 4 або 80 л/год. Це правило калькулятора, а не ДБН.");
    for (const e of r.errors) lostBy.set(`${e.name}: ${e.problems.map((p) => p.text).join(" ").replace(/\.$/, "")}`, ["усі величини"]);
    for (const row of r.rows) for (const m of row.lost) { const k = `${row.name}: ${reason({ ...m, upper: undefined })}`; lostBy.set(k, uniq([...lostBy.get(k) ?? [], CELL_NAMES[m.cell]])); }
    if (lostBy.size) out.push(`Повністю або частково не враховано в сумі рядків: ${[...lostBy].map(([k, cells]) => `${esc(k)} (${cells.join(", ")})`).join("; ")}.`);
    if (r.heat.valid && r.entries.consumers.length + r.entries.showers.length) out.push(r.heat.mode === "percent" ? `Тепло в рядках уже містить ${fmt(r.heat.percent)} % тепловтрат.` : r.heat.kw > 0 ? "Тепло в рядках споживачів наведено без тепловтрат труб: вони спільні й додаються один раз до кожного підсумку." : "Тепло наведено без тепловтрат: довжини труб не введено.");
    if (r.entries.showers.length + r.entries.steady.length) out.push(`Для ${apart(r)}, поливу й басейну немає k<sub>d</sub>, питомої, середньої та мінімальної годинної витрати. Їхні об’єми входять у добову, максимальну годинну й секундну.`);
    if (r.entries.consumers.some((e) => W.isNet(e.item))) out.push("Мінімальної годинної витрати для душових немає в обох способах розрахунку.");
    return out;
  }
  const attrs = (x) => `${x.cls ? ` class="${x.cls}"` : ""}${x.span > 1 ? ` colspan="${x.span}"` : ""}${x.tall ? ' rowspan="2"' : ""}`;
  const gridHtml = ({ heads, body, foot }, cls = "") => { const rows = (all) => all.map((r) => `<tr${attrs(r)}>${r.cells.map((c) => `<td${attrs(c)}>${c.html}</td>`).join("")}</tr>`).join(""); return `<table class="grid ${cls}"><thead>${heads.map((h) => `<tr>${h.map((x) => `<th${attrs(x)}>${x.html}</th>`).join("")}</tr>`).join("")}</thead><tbody>${rows(body)}${rows(foot)}</tbody></table>`; };

  /* ---------- Методика 1.2: оцінка стоків ---------- */

  const DRAIN_NOTE = "Спрощена оцінка для об’єкта. Не замінює розрахунок конкретного каналізаційного стояка за п. 5.4: потрібен перелік приладів, приєднаних саме до цього стояка.";
  const DRAIN_HEADS = ["Стоки", "Значення", "Як пораховано"];
  function drainRows(r) {
    const d = r.drain, show = (x, digits, unit) => (x.value === null ? "не визначено" : `<b>${fmt(x.value, digits)}</b> ${unit}${x.missing.length ? ", частково" : ""}`), balance = "балансова оцінка: дорівнює воді споживачів і душових; не розрахунок за п. 5.4";
    return [["Максимальна секундна q<sup>s</sup><sub>оц</sub> = q<sup>tot</sup> + q<sub>0</sub><sup>s</sup>", show({ value: d.ls, missing: d.second.missing }, 2, "л/с"), d.ls === null ? "секундну витрату води не визначено" : `${fmt(d.second.value, 3)} + ${fmt(d.q0)} = ${fmt(d.ls, 3)}; прилад із найбільшим стоком: ${esc(d.name)}, таблиця А.3`],
      ["Середня добова", show(d.average, 3, "м³/добу"), balance], ["Максимальна добова", show(d.maximum, 3, "м³/добу"), balance], ["Максимальна годинна", show(d.hour, 2, "м³/год"), balance]];
  }
  const drainAside = (r) => (r.drain?.excluded.length ? `До стоків не включено: ${esc(uniq(r.drain.excluded).join(", "))}.` : "");

  /* ---------- Методика 1.2: пояснювальна записка ----------
     Розділ: { title, blocks }. Блок: p (абзац), calc (рядки «вода | символ | дія | результат»), table, unit (блок одного споживача, не розривається), grid (зведена таблиця), showers, html.
     Тексти вже безпечні: назви користувача пройшли esc(). З розмітки лише b, sub, sup, br. */

  const TAG = { dbn: "[ДБН]", rule: "[Правило калькулятора]", guess: "[Інженерне припущення]", book: "[Довідник]" };
  const P = (html) => ({ type: "p", html }), CALC = (tag, title, rows) => ({ type: "calc", html: `<b>${TAG[tag]}</b> ${title}`, rows: rows.filter(Boolean) }), TABLE = (heads, rows, kind = "") => ({ type: "table", heads, rows, kind }), UNIT = (title, blocks) => ({ type: "unit", title, blocks: blocks.filter(Boolean) });
  const lines3 = (f) => S.map((s) => { const x = f(s); return x && [STREAM[s], ...x]; });
  const columnText = (q) => { const near = A5_COLUMNS.find((x) => Math.abs(x - q) <= 1e-9 * x), next = A5_COLUMNS.findIndex((x) => x > q); return near ? String(near) : q < 4 ? "4, межа таблиці" : q > 80 ? "80, межа таблиці" : `між ${A5_COLUMNS[next - 1]} і ${A5_COLUMNS[next]}`; };
  const triple = (f) => S.map(f).join(" / ");
  function noteSections(shot, { book = "", table: withGrid = true } = {}) {
    const { result: r, input } = shot, h = r.heat, out = [], entries = entriesOf(r), rows = new Map(r.rows.map((x) => [x.id, x])), rowOf = (e) => rows.get(e.item.id), { consumers, showers, steady } = r.entries;
    const section = (title, ...blocks) => out.push({ title, blocks: blocks.flat().filter(Boolean) }), title = (e) => `${entries.indexOf(e) + 1}. ${esc(e.name)}`, people = consumers.filter((e) => e.kind !== "fixtures");
    const why = (e, key, s) => esc(list(uniq(rowOf(e).lost.filter((m) => m.cell === key && m.stream === s).map(reason))));

    section("Об’єкт, кліматичний район, головні результати", P(conditions(shot)), TABLE(HEADS, resultRows(r, [...dailyRows(r), ["qhr", r.peak.hour], ["q", r.peak.second]])));

    section("Вихідні дані", entries.map((e) => {
      const x = e.item, facts = [];
      if (e.kind === "consumer" || e.kind === "custom") {
        facts.push(TABLE(["Споживач", "Одиниця", "Норма загальна, л/добу", "у т. ч. гаряча, л/добу"], [[esc(e.name), esc(e.unit), fmt(e.norm.tot, 4), fmt(e.norm.hot, 4)]]));
        if (e.kind === "custom") facts.push(P(`${TAG.guess} Норму ввів користувач, джерело: ${esc(x.source.trim())}.`));
        else facts.push(P(`${TAG.dbn} Норма за таблицею ${e.house === null ? "А.2" : "А.1"}${e.norm.factor !== 1 ? `, кліматичний коефіцієнт ${fmt(e.norm.factor)}: ${fmt(e.norm.base.tot, 4)} × ${fmt(e.norm.factor)} = ${fmt(e.norm.tot, 4)} л, гаряча ${fmt(e.norm.base.hot, 4)} × ${fmt(e.norm.factor)} = ${fmt(e.norm.hot, 4)} л` : ""}.`));
        if (e.kind === "custom" && x.factor) facts.push(P(`${TAG.guess} Кліматичний коефіцієнт ${fmt(x.factor)} введено вручну.`));
        if (dishesText(e)) facts.push(P(x.food ? `${TAG.dbn} Кількість страв розраховано автоматично, примітка 6 до таблиці А.2: U = 2,2 × n × m × T × ψ = 2,2 × ${fmt(x.food.seats)} × ${fmt(x.food.m)} × ${fmt(x.food.hours)} × ${fmt(x.food.psi)} = <b>${fmt(e.people, 0)}</b> страв за добу.` : `${TAG.guess} Кількість страв <b>${fmt(e.people, 0)}</b> за добу введено інженером.`));
        facts.push(P(`U = ${e.events.length > 1 ? `${e.events.map((y) => fmt(y.people, 0)).join(" + ")} = ` : ""}${fmt(e.people, 0)}; ${e.n ? devicesText(e.n) : "N не введено, прийнято N = U (п. 5.2)"}; T = ${hoursText(e)}${hoursText(e) === "не задано" ? "" : " год"}; графік: ${whenText(e)}.`));
        if (W.isNet(x)) facts.push(P(`${TAG.rule} Спосіб розрахунку душових вибрав інженер: за таблицями А.4 і А.5, як для інших споживачів. Тривалості T для душової сітки в таблиці А.2 немає, її введено в записі.`));
        const read = rowOf(e).read;
        if (read?.method === "А.5") facts.push(P(`Питому витрату віднесено до ${read.basis === "N" ? "санітарних приладів N" : "споживачів U"}; k<sub>d</sub> узято за ${read.basis === "N" ? "N" : "U"}; рядок таблиці А.5 вибрано за кількістю приладів.`));
      } else if (e.kind === "fixtures") facts.push(P(`${TAG.dbn} ${esc(describe(e))}. Добової витрати таблиця А.3 не дає.`));
      else if (e.kind === "showers") facts.push(P(`${esc(describe(e))}.`), P(`${TAG.dbn} Об’єм на сітку за зміну ${triple((s) => fmt(e.per[s], 3))} л, таблиця А.2, рядок 20${e.norm.factor !== 1 ? `, з кліматичним коефіцієнтом ${fmt(e.norm.factor)}` : ""}.`), P(`${e.byBook ? TAG.book : TAG.guess} Секундна витрата сітки ${triple((s) => (e.item.q0[s] === null ? "не задано" : fmt(e.item.q0[s], 3)))} л/с${e.byBook ? ": Староверов, Шиллер, 1990" : ", введено користувачем"}. Тривалість роботи є проєктним припущенням.`));
      else facts.push(P(`${esc(describe(e))}.`));
      return UNIT(title(e), facts);
    }));

    section("Середні добові витрати", entries.filter((e) => e.Q).map((e) => {
      const daily = e.daily === false ? P("До добового балансу не включено.") : null;
      if (e.kind === "pool") return UNIT(title(e), [CALC("dbn", "Поповнення басейну, таблиця А.2: місткість, помножена на відсоток.", [["холодна", "Q", `${fmt(e.item.volume)} × ${fmt(e.item.percent)} / 100`, `${sig(e.Q.tot)} м³/добу`]]), e.fill && P(`Початкове заповнення ${fmt(e.fill.volume)} м³${e.fill.rate ? ` за ${fmt(e.fill.hours)} год, ${sig(e.fill.rate)} м³/год` : ""} у баланс не входить.`), daily]);
      if (e.kind === "watering") return UNIT(title(e), [CALC("dbn", "Полив, таблиця А.2: норма, помножена на площу й кількість поливань.", [["холодна", "Q", `${fmt(e.norm.tot, 4)} × ${fmt(e.item.area)} × ${e.times} / 1000`, `${sig(e.Q.tot)} м³/добу`]]), daily]);
      const count = e.kind === "showers" ? (e.cycles.length > 1 ? `(${e.cycles.map((c) => c.used).join(" + ")})` : e.cycles[0].used) : fmt(e.people, 0);
      return UNIT(title(e), [CALC("dbn", `Q<sub>T</sub> = норма × ${e.kind === "showers" ? "кількість сіток" : "U"} / 1000`, lines3((s) => e.per[s] > 0 && [sym("QT", s), `${fmt(e.per[s], 4)} × ${count} / 1000`, `${sig(e.Q[s])} м³/добу`]))]);
    }), consumers.length > people.length && P("Для приладів за таблицею А.3 добової витрати норма не дає."));

    section("Максимальні добові витрати й k<sub>d</sub>", people.map((e) => {
      const row = rowOf(e), read = row.read;
      return UNIT(title(e), [CALC("dbn", `Q<sub>max</sub> = Q<sub>T</sub> × k<sub>d</sub>, формула (1); k<sub>d</sub> за таблицею А.4`, lines3((s) => e.Q[s] > 0 && (row.kd[s] === null ? [sym("Qmax", s), "", `не визначено: ${why(e, "Qmax", s)}`] : [sym("Qmax", s), `${sig(e.Q[s])} × ${fmt(row.kd[s])}`, `${sig(row.Qmax[s])} м³/добу`]))),
        S.some((s) => read.dayCount[s] && read.daySpecific[s]) && P(`Для вибору k<sub>d</sub>: ${S.filter((s) => read.dayCount[s] && read.daySpecific[s] !== null).map((s) => `${STREAM[s]} ${fmt(read.daySpecific[s])} л/год на ${fmt(read.dayCount[s], 0)} ${read.basis === "N" && e.n && e.n[s] !== null ? "приладів" : "од. U за добу"}`).join("; ")}.`)]);
    }), showers.length > 0 && UNIT("Групові душові", [P(`${TAG.rule} Для групових ${apart(r)} прийнято Q<sub>max</sub> = Q<sub>T</sub>: ${showers.map((e) => `${esc(e.name)} ${triple((s) => sig(e.Q[s]))}`).join("; ")} м³/добу. k<sub>d</sub> не застосовано.`)]), steady.some((e) => e.daily) && P(`${TAG.rule} До поливу й басейну k<sub>d</sub> не застосовано: Q<sub>max</sub> = Q<sub>T</sub>.`));

    section("Середні годинні та питомі витрати", consumers.map((e) => {
      const row = rowOf(e), read = row.read;
      if (e.noT) return UNIT(title(e), [P("Не визначено: не задано тривалість T.")]);
      // Зміни, які дають найбільшу середню витрату: ті, що працюють разом.
      const at = (t) => e.events.filter((x) => x.start === null || ((t - x.start) % 1440 + 1440) % 1440 < x.length - 1e-9), live = e.events.map((x) => at(x.start ?? 0)).reduce((a, b) => (total(b.map((x) => x.rate.tot)) > total(a.map((x) => x.rate.tot)) + 1e-12 ? b : a));
      const hour = e.kind === "fixtures" ? CALC("dbn", "q<sub>T</sub> за таблицею А.3: сума середніх годинних витрат приладів", lines3((s) => row.qT[s] > 0 && [sym("qT", s), "", `${sig(row.qT[s])} м³/год`]))
        : CALC("dbn", `q<sub>T</sub> = Q<sub>T</sub> / T, формула (2)${live.length > 1 ? "; зміни, що працюють разом, додано" : e.events.length > 1 ? "; за найбільшою зміною" : ""}`, lines3((s) => row.qT[s] > 0 && [sym("qT", s), live.map((x) => `${sig(e.per[s] * x.people / 1000)} / ${fmt(x.T)}`).join(" + "), `${sig(row.qT[s])} м³/год`]));
      return UNIT(title(e), [hour, read.method !== "А.5" ? P(`${TAG.dbn} Житло з однією нормою: максимальні витрати за таблицями А.6–А.9 залежать лише від U, питома витрата не потрібна.`)
        : CALC("dbn", `Питома середня годинна, п. 5.2 а): q<sub>T</sub> × 1000 / ${read.basis}, на ${read.basis === "N" ? "один санітарний прилад" : "одного споживача"}`, lines3((s) => read.specific[s] !== null && [`q<sub>0</sub><sup>${SUP[s]}</sup>`, `${sig(read.specific[s] * read.count[s] / 1000)} × 1000 / ${fmt(read.count[s], 0)}`, `${fmt(read.specific[s], 3)} л/год`]))]);
    }), (showers.length > 0 || steady.length > 0) && P(`Для ${apart(r)}, поливу й басейну питомої та середньої годинної за формулою (2) немає.`));

    section("Максимальні секундні та годинні витрати", consumers.map((e) => {
      const row = rowOf(e), read = row.read;
      if (e.noT) return UNIT(title(e), [P("Не визначено: не задано тривалість T.")]);
      const a5 = read.method === "А.5", got = (key, s) => (row[key][s] === null ? `не визначено: ${why(e, key, s)}` : `<b>${fmt(row[key][s], 3)}</b>`), text = [];
      if (a5 && S.some((s) => outside(read, s) === 4)) text.push(P(`${TAG.rule} Питома витрата менша за 4 л/год (${S.filter((s) => outside(read, s) === 4).map((s) => STREAM[s]).join(", ")}): прийнято стовпець 4 л/год. ДБН розрахунку за крайнім стовпцем не встановлює.`));
      if (a5 && S.some((s) => outside(read, s) === 80)) text.push(P(`${TAG.rule} Питома витрата більша за 80 л/год (${S.filter((s) => outside(read, s) === 80).map((s) => STREAM[s]).join(", ")}): прийнято стовпець 80 л/год; оцінка може бути меншою за фактичний максимум. ДБН розрахунку за крайнім стовпцем не встановлює.`));
      const floors = [["ls", "q", "л/с"], ["m3h", "qhr", "м³/год"]].flatMap(([unit, key, name]) => S.filter((s) => read.table[unit][s] !== null).map((s) => `${STREAM[s]}: у таблиці ${fmt(read.table[unit][s], 3)}, прийнято ${fmt(row[key][s], 3)} ${name}`));
      if (floors.length) text.push(P(`${TAG.rule} Табличне число було нижчим за середню витрату, прийнято середню як нижню межу оцінки: ${floors.join("; ")}.`));
      if (consumers.length && !a5) text.push(P(`Таблиця ${esc(read.method)}, U = ${fmt(read.count.tot, 0)}.`));
      return UNIT(title(e), [TABLE(a5 ? ["Вода", "Питома, л/год", "Рядок А.5, приладів", "Стовпець А.5, л/год", "q, л/с", "q<sub>hr</sub>, м³/год"] : ["Вода", "U", "q, л/с", "q<sub>hr</sub>, м³/год"], S.filter((s) => read.count[s] !== null).map((s) => (a5 ? [STREAM[s], fmt(read.specific[s], 3), `N${s === "tot" ? "" : `<sup>${SUP[s]}</sup>`} = ${fmt(read.devices[s], 0)}${e.n && e.n[s] !== null ? "" : " (= U)"}`, columnText(read.specific[s]), got("q", s), got("qhr", s)] : [STREAM[s], fmt(read.count[s], 0), got("q", s), got("qhr", s)]))), P(`${TAG.dbn} Таблиц${a5 ? "я А.5, п. 5.2" : "і А.6–А.9, п. 5.2 в)"}. ${TAG.rule} Між рядками й стовпцями лінійна інтерполяція.`), ...text]);
    }), showers.map((e) => UNIT(title(e), e.cycles.slice(0, 1).flatMap((c) => [CALC(e.byBook ? "book" : "guess", "q = q<sub>0</sub> × кількість сіток, що працюють одночасно", lines3((s) => c.ls[s] !== null && [sym("q", s), `${fmt(e.item.q0[s], 3)} × ${c.together}`, `${sig(c.ls[s])} л/с`])),
      c.T === null ? P("Тривалість не задано, тому об’єму за годину не визначено.") : CALC("rule", `Об’єм за найбільшу годину${c.T > 1 ? `: за рівномірної подачі 60/${fmt(c.minutes)} об’єму` : ": увесь об’єм, бо робота не довша за 60 хв"}`, lines3((s) => [`V<sup>${SUP[s]}</sup><sub>60</sub>`, c.T > 1 ? `${sig(c.V[s])} × 60 / ${fmt(c.minutes)}` : sig(c.V[s]), `${sig(c.hourly[s])} м³`])),
      e.cycles.length > 1 && P(`Показано перший із ${e.cycles.length} періодів; усі періоди наведено в таблиці нижче.`)]).filter(Boolean))), steady.filter((e) => e.peak).map((e) => UNIT(title(e), [e.T === null ? P("Тривалість не задано, витрату в піку не визначено.") : CALC("guess", "Рівномірна подача протягом заданого часу", [["холодна", "q<sub>T</sub>", `${sig(e.one)} / ${fmt(e.T)}`, `${sig(e.rate.tot)} м³/год`], ["холодна", "q", e.ownLs ? "введено користувачем" : `${sig(e.rate.tot)} / 3,6`, `${sig(e.ls.tot)} л/с`]])])), showers.length > 0 && { type: "showers" });

    if (consumers.length + showers.length) {
      const t = `(${fmt(hotOf(h))} − ${fmt(h.t.winter)})`, k = h.mode === "percent" ? ` × ${fmt(1 + h.percent / 100, 4)}` : "", one = (label, name, q, value) => value !== null && q > 0 && [label, name, `1,16 × ${sig(q)} × ${t}${k}`, `${fmt(value, 3)} кВт`], qT = "Q<sup>h</sup><sub>T</sub>", qHr = "Q<sup>h</sup><sub>hr</sub>";
      section("Тепловий розрахунок", ...(!h.valid ? [P("Не пораховано: перевірте температури й тепловтрати.")] : [
        P(`Гаряча вода t<sup>h</sup> = ${fmt(hotOf(h))} °С${hotOf(h) === W.HEAT.hot ? ` ${TAG.dbn}` : `. ${TAG.guess} Температуру змінив користувач, у формулах (5) і (6) ДБН стоїть 55 °С`}. Холодна вода t<sup>c</sup> = ${fmt(h.t.winter)} °С ${h.t.winter === W.HEAT.winter ? `${TAG.book} типове значення, ДБН В.2.5-39:2008, додаток К` : `${TAG.guess} введено користувачем`}.`),
        h.mode === "percent" ? P(`${TAG.guess} Тепловтрати ${fmt(h.percent)} % від тепла на нагрівання: проєктне припущення калькулятора, а не формула ДБН. Довжини труб не враховано.`)
          : CALC("dbn", "Тепловтрати труб, формула (7), один раз на об’єкт", [["труби", "Q<sup>ht</sup>", `(${fmt(h.loss.lossK)} × ${fmt(h.loss.lengthK)} + ${fmt(h.loss.lossS)} × ${fmt(h.loss.lengthS)}) / 1000`, `${sig(h.kw)} кВт`]]),
        ...[...consumers, ...showers].filter((e) => rowOf(e).heatT > 0 || rowOf(e).heatHr > 0).map((e) => { const row = rowOf(e); return UNIT(title(e), [CALC("dbn", `Q<sup>h</sup> = 1,16 q<sup>h</sup> (t<sup>h</sup> − t<sup>c</sup>)${h.mode === "percent" ? " × (1 + K / 100)" : ", без тепловтрат труб"}, формули (5) і (6)`, [one("середня", qT, row.qT.hot, row.heatT), one("максимальна", qHr, row.qhr.hot, row.heatHr)])]); }),
        UNIT("По об’єкту, спільний розрахунок", [CALC("dbn", `Формули (5) і (6)${h.mode === "pipes" && h.kw > 0 ? ", Q<sup>ht</sup> додано один раз" : ""}`, [["середня", qT, h.average], ["максимальна", qHr, h.hour]].map(([label, name, x]) => x.q > 0 && [label, name, `1,16 × ${sig(x.q)} × ${t}${k}${h.mode === "pipes" && h.kw > 0 ? ` + ${sig(h.kw)}` : ""}`, `${fmt(x.full.winter, 3)} кВт${x.missing.length ? ", частково" : ""}`])), showers.length > 0 && P("Середня годинна стосується лише споживачів; душові входять у максимальну годинну.")]),
        withGrid === true && UNIT("Теплове навантаження ГВП", [TABLE(heatHeads(h), heatRows(h))]),
      ]));
    }
    if (r.drain) section("Оцінка стоків", P(`${TAG.rule} <b>${DRAIN_NOTE}</b>`), TABLE(DRAIN_HEADS, drainRows(r)), drainAside(r) && P(drainAside(r)));

    const sum = (x, unit) => lines3((s) => { const c = x[s]; return c.value === null ? (c.missing.length ? ["", "", `не визначено: ${esc(lost(c))}`] : null) : [unit[0](s), c.parts.length > 1 ? c.parts.map((p) => sig(p.value)).join(" + ") : "", `${sig(c.value)} ${unit[1]}${period(c.span) ? `, ${period(c.span)}` : ""}${c.missing.length ? ", частково" : ""}`]; });
    const at = r.spans.find((x) => x.from === r.peak.second.tot.span?.from) ?? r.spans[0], groupCell = (g, s, unit, digits) => (g[unit][s].value === null ? "не визн." : fmt(g[unit][s].value, digits));
    section("Підсумок по об’єкту й зведена таблиця", P(`${TAG.rule} Споживачі, які працюють одночасно й мають однакову одиницю та основу питомої витрати, рахуються однією групою. Добу поділено за всіма початками й завершеннями; найбільше для загальної, гарячої та холодної води визначено окремо.`),
      r.daily.parts.length > 0 && UNIT("Добові витрати груп", [TABLE(PART_HEADS, partRows(r), "tight"), r.daily.several && CALC("rule", "Максимальні добові витрати груп додано", sum(r.daily.maximum, [(s) => sym("Qmax", s), "м³/добу"]))]),
      at.groups.length > 0 && UNIT(`Групи споживачів${period(at) ? `, ${period(at)}, коли загальна секундна витрата найбільша` : ""}`, [TABLE(["Група", "Таблиця", "Знаменник питомої", "Прилади для А.5", "Питома, л/год", "q, л/с", "q<sub>hr</sub>, м³/год"], at.groups.map((g) => [esc(g.names.join(", ")), esc(method(g)), `${g.basis} = ${triple((s) => fmt(g.count[s], 0))}`, g.house ? "—" : triple((s) => fmt(g.devices[s], 0)), triple((s) => fmt(g.specific[s])), triple((s) => groupCell(g, s, "ls", 3)), triple((s) => groupCell(g, s, "m3h", 3))])), P("У кожній клітинці: загальна / гаряча / холодна.")]),
      UNIT("Найбільші витрати об’єкта", [CALC("rule", "Максимальна секундна: групи споживачів, душові, полив і басейн, що працюють одночасно", sum(r.peak.second, [(s) => sym("q", s), "л/с"])), CALC("rule", "Максимальна годинна: табличні максимуми груп і об’єми душових, поливу й басейну за ту саму годину", sum(r.peak.hour, [(s) => sym("qhr", s), "м³/год"]))]),
      ...(withGrid === "none" ? [] : [TABLE(HEADS, resultRows(r, [...dailyRows(r), ...flowRows(r)])), withGrid ? { type: "grid", shot } : P("Зведену таблицю з рядками споживачів, сумою рядків і спільним розрахунком наведено на попередніх сторінках.")]));

    section("Припущення, застереження та джерела", { type: "notes" }, book && { type: "html", html: `<h3>Формули ДБН В.2.5-64 і позначення</h3>${book}` }, { type: "sources" }, { type: "outcome" });
    return out;
  }
  // Аркуш «Лише таблиця».
  function tableSections(shot) {
    const { result: r } = shot, h = r.heat;
    return [
      { title: "Добові, годинні та секундні витрати", blocks: [TABLE(HEADS, resultRows(r, [...dailyRows(r), ...flowRows(r)]))] }, { title: "Зведена таблиця", blocks: [{ type: "grid", shot }] },
      r.daily.parts.length > 0 && { title: "Склад добового балансу", blocks: [TABLE(PART_HEADS, partRows(r), "tight")] }, r.scheduled && { title: "Проміжки доби", blocks: [TABLE(SPAN_HEADS, spanRows(r), "tight")] },
      r.entries.showers.length > 0 && { title: "Групові душові", blocks: [{ type: "showers" }] }, h.valid && { title: "Теплове навантаження ГВП", blocks: [TABLE(heatHeads(h), heatRows(h))] },
      r.drain && { title: "Оцінка стоків", blocks: [P(DRAIN_NOTE), TABLE(DRAIN_HEADS, drainRows(r)), drainAside(r) && P(drainAside(r))].filter(Boolean) },
    ].filter(Boolean);
  }
  // table: true — зі зведеною таблицею, false — з посиланням на неї, "none" — без підсумкових таблиць (хід розрахунку на сторінці).
  // Блоки → HTML для екрана й друку калькулятора.
  const calcHtml = (b) => `<div class="calc"><p>${b.html}</p><table class="calc-rows"><tbody>${b.rows.map(([name, left, right, value]) => `<tr><th scope="row">${name}</th><td>${left}</td><td>${right ? `= ${right}` : ""}</td><td>${left ? "= " : ""}<b>${value}</b></td></tr>`).join("")}</tbody></table></div>`;
  function blocksHtml(blocks, shot) {
    return blocks.map((b) => ({
      p: () => `<p>${b.html}</p>`, calc: () => calcHtml(b), table: () => `<div class="table-wrap">${table(b.heads, b.rows, `data-table ${b.kind}`)}</div>`, unit: () => `<section class="unit"><h3>${b.title}</h3>${blocksHtml(b.blocks, shot)}</section>`, html: () => b.html,
      grid: () => `<div class="wide-part"><h3>Добові витрати</h3>${gridHtml(summaryTable(shot, 1), "half")}<h3>Годинні та секундні витрати</h3>${gridHtml(summaryTable(shot, 2), "half")}${summaryNotes(shot).map((x) => `<p>${x}</p>`).join("")}</div>`,
      showers: () => showersHtml(shot.result), notes: () => notesHtml(shot), outcome: () => outcome(shot), sources: () => `<h3>Джерела</h3><ul>${sources(shot).map((x) => `<li>${esc(x)}</li>`).join("")}</ul><p>Набір даних, версія ${esc(shot.versions.data)}: ${setsText(shot)}.</p>`,
    })[b.type]()).join("");
  }
  const setsText = (shot) => Object.values(shot.datasets).map((d) => `${d.id} (звірено ${d.verified.split("-").reverse().join(".")}${d.status === "partially_verified" ? ", частково" : ""})`).join("; ");
  const html3 = (sections, shot, numbered = false) => sections.map(({ title, blocks }, i) => `<h2>${numbered ? `${i + 1}. ` : ""}${title}</h2>${blocksHtml(blocks, shot)}`).join("");


  /* ---------- PDF ---------- */

  const NUMBER = `<b>e-construction.gov.ua/laws_detail/3874234926928758701</b>`.replace(/<\/?b>/g, "");
  function sources(shot) {
    const { entries } = shot.result, x = [`ДБН В.2.5-64:2012 «Внутрішній водопровід та каналізація» зі Зміною № 1, актуалізований текст: пп. ${modern(shot.result) ? "5.1–5.4" : "5.1–5.3"}, 15.2, формули (1)–(7), таблиця 1, таблиці А.1–А.9. Державний реєстр: ${NUMBER}.`];
    if (entries.showers.length) x.push("Староверов И. Г., Шиллер Ю. И. (ред.). Внутренние санитарно-технические устройства. Ч. 2: Водопровод и канализация. М.: Стройиздат, 1990: табл. 2.1, с. 6, і табл. 2.2, рядок 33, с. 10 (витрати душової сітки); с. 15 (45 хв після зміни, усі сітки одночасно). Довідкове джерело, не чинна норма.");
    if (shot.result.heat.valid && (entries.consumers.length || entries.showers.length)) x.push(`ДБН В.2.5-39:2008, додаток К: температура холодної води ${shot.result.heat.t.summer === null ? "5" : "5 і 15"} °С, довідково.`);
    if (shot.place?.standard) x.push(`${shot.place.standard}: архітектурно-будівельний кліматичний район.`);
    for (const e of entries.consumers) if (e.kind === "custom") x.push(`«${e.name}»: ${e.item.source.trim()} (вказав користувач).`);
    return x;
  }
  const head = (shot, title) => `<div class="brand-line"><img src="../assets/brand-mark.svg" alt=""><div><strong>ВК / ЗВК Довідник</strong><div class="sub">Проєктування зовнішніх мереж і споруд ВК · Інженерні розрахунки · Калькулятори · Довідники · Практичні рішення</div></div><div class="sub meta">Калькулятор: версія ${esc(shot.versions.calculator)}<br>Методика: ${esc(shot.versions.method)}, набір даних: ${esc(shot.versions.data)}<br>Сформовано: ${new Date().toLocaleDateString("uk-UA")}</div></div><h1>${title}</h1>`;
  const table = (heads, rows, cls = "") => `<table${cls ? ` class="${cls}"` : ""}><thead><tr>${heads.map((h) => `<th>${h}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
  const cellHtml = (key, cell, r) => `<b>${value(key, cell, r)}</b>${under(cell) ? `<br>${under(cell)}` : ""}`;
  const resultRows = (r, rows) => rows.map(([key, x]) => [`${label(key, r)} <span class="fx">${NAMES[key][1]}</span>, ${NAMES[key][2]}`, ...S.map((s) => cellHtml(key, x[s], r)), uniq(S.map((s) => (x[s].state === "assumed" && edged(x[s]) ? "оцінка: поза межами А.5" : STATE[x[s].state]))).join("; ")]);
  const HEADS = ["Величина", "Загальна (tot)", "Гаряча (h)", "Холодна (c)", "Стан"];
  // Методика 1.0 рахувала тепло для двох періодів, 1.1 — для однієї температури. Старі редакції показуємо так, як їх збережено.
  const seasons = (h) => (h.t.summer === null ? ["winter"] : ["winter", "summer"]);
  const coldText = (h) => seasons(h).map((t) => fmt(h.t[t])).join(" і ");
  function heatRows(h) {
    const count = seasons(h).length, loss = h.withLoss ? fmt(h.kw, 3) : "0";
    const row = (name, x) => [name, ...seasons(h).map((t) => (x.full[t] === null ? "не визначено" : `<b>${fmt(x.full[t], 3)}</b>${h.withLoss ? `<br>без втрат ${fmt(x.bare[t], 3)}` : ""}`)), x.missing.length ? `частково: не враховано ${esc(lost(x))}` : ""];
    // Середня годинна qT за формулою (2) стосується споживачів. Душові мають власні рядки, тому нуль тут ввів би в оману.
    const average = row("За середньою годинною Q<sup>h</sup><sub>T</sub>", h.average);
    if (h.showers && !h.average.missing.length) average[count + 1] = "лише споживачі; душові наведено окремо";
    if (h.showers && h.average.q === 0) average.splice(1, count, ...Array(count).fill("—"));
    const out = [average, row("За максимальною годинною Q<sup>h</sup><sub>hr</sub>", h.hour), h.mode === "percent" ? ["Тепловтрати, відсоток від тепла на нагрівання", ...Array(count).fill(`${fmt(h.percent)} %`), "проєктне припущення калькулятора, а не формула ДБН; входить у перші два рядки"] : ["Тепловтрати труб Q<sup>ht</sup>", ...Array(count).fill(loss), h.withLoss ? "входять у перші два рядки" : "довжини труб не введено, результат без тепловтрат"]];
    if (h.showers) { const x = h.showers; out.push(["Душові окремо, за об’ємом у найбільшій годині", ...seasons(h).map((t) => (x.byVolume[t] === null ? "не визначено" : fmt(x.byVolume[t], 2))), "без тепловтрат"], [RATE, ...seasons(h).map((t) => (x.byRate[t] === null ? "не визначено" : fmt(x.byRate[t], 2))), "душові окремо, без тепловтрат; діє лише протягом роботи душових і потужності водонагрівача не визначає"]); }
    return out;
  }
  const heatHeads = (h) => ["Теплова потужність, кВт", ...seasons(h).map((t) => `t<sup>c</sup> = ${fmt(h.t[t])} °С${h.t.summer === null ? "" : t === "winter" ? ", опалювальний період" : ", неопалювальний період"}${h.hot === undefined ? "" : `, t<sup>h</sup> = ${fmt(h.hot)} °С`}`), "Примітка"];
  function entryRows(shot) {
    const { consumers, showers, steady } = shot.result.entries;
    return [...consumers, ...showers, ...steady].map((e, i) => {
      const live = e.kind === "showers" || e.kind === "watering" || e.kind === "pool", T = e.kind === "showers" ? uniq(e.cycles.map((c) => (c.minutes === null ? "—" : fmt(c.T)))).join("; ") : live ? fmt(e.T) : e.kind === "fixtures" ? "—" : e.events.length ? uniq(e.events.map((x) => fmt(x.T))).join("; ") + (e.assumedT ? "*" : "") : "не задано";
      return { e, cells: [i + 1, esc(e.name), e.kind === "showers" ? e.n : e.kind === "watering" ? fmt(e.item.area) : e.kind === "pool" ? fmt(e.item.volume) : fmt(e.people, 0), esc(e.kind === "watering" ? `м² × ${e.times} поливання` : e.unit), ...S.map((s) => (e.Q ? fmt(e.Q[s], 3) : "—")), ...S.map((s) => (e.n && typeof e.n === "object" ? (e.n[s] === null ? "U" : fmt(e.n[s], 0)) : "—")), T, esc(describe(e))] };
    });
  }
  const ENTRY_HEADS = ["№", "Споживач", "Кількість за добу", "Од. вим.", "Q<sup>tot</sup><sub>T</sub>, м³/добу", "Q<sup>h</sup><sub>T</sub>", "Q<sup>c</sup><sub>T</sub>", "N", "N<sup>h</sup>", "N<sup>c</sup>", "T, год", "Дані, зміни й графік"];
  const partRows = (r) => r.daily.parts.flatMap((p) => [[esc(p.label), ...S.map((s) => fmt(p.Q[s], 3)), ...S.map((s) => (p.max[s].kd === null ? "—" : fmt(p.max[s].kd))), ...S.map((s) => (p.max[s].value === null ? "не визначено" : fmt(p.max[s].value, 3)))]]);
  const PART_HEADS = ["Група", "Q<sup>tot</sup><sub>T</sub>, м³/добу", "Q<sup>h</sup><sub>T</sub>", "Q<sup>c</sup><sub>T</sub>", "k<sub>d</sub>, загальна", "k<sub>d</sub>, гаряча", "k<sub>d</sub>, холодна", "Q<sup>tot</sup><sub>max</sub>, м³/добу", "Q<sup>h</sup><sub>max</sub>", "Q<sup>c</sup><sub>max</sub>"];
  // Що відбувається в кожному проміжку доби.
  const spanRows = (r) => r.spans.map((x) => [period(x) || "уся доба", esc([...x.groups.map((g) => `${g.names.join(", ")} (${g.basis === "N" ? "N" : "U"} = ${fmt(g.count.tot, 0)})`), ...x.showers.map((w) => `${w.name} (${w.together} сіток)`), ...x.flows].join("; ") || "витрати немає"), ...S.map((s) => fmt(x.average[s].value, 4)), ...S.map((s) => fmt(x.intensity[s].value, 3)), ...S.map((s) => (x.second[s].value === null ? "не визн." : fmt(x.second[s].value) + (x.second[s].missing.length && x.second[s].value ? " част." : "")))]);
  const SPAN_HEADS = ["Час", "Що працює", "q<sup>tot</sup><sub>T</sub> споживачів, м³/год", "q<sup>h</sup><sub>T</sub>", "q<sup>c</sup><sub>T</sub>", "Інтенсивність усіх, м³/год", "гаряча", "холодна", "q<sup>tot</sup>, л/с", "q<sup>h</sup>", "q<sup>c</sup>"];
  const showerRows = (rows) => rows.map(([name, unit, v, src]) => [`${name}, ${unit}`, ...S.map((s) => (v === null || v[s] === null ? "не визначено" : fmt(v[s], unit.startsWith("л/год") ? 1 : 3))), src]);
  const showersHtml = (r) => (showerTable(r) ?? []).map((x) => `<h3>${esc(x.name)}: ${esc(x.about)}</h3>${table(["Показник", "Загальна", "Гаряча", "Холодна", "Джерело"], [["<b>Одна сітка</b>", "", "", "", ""], ...showerRows(x.one), [`<b>Усі сітки, ${x.count}</b>`, "", "", "", ""], ...showerRows(x.all)])}${x.hour ? `<p>${esc(x.hour)}</p>` : ""}`).join("");
  // За якими таблицями взято максимуми. Вибір А.5 або А.6–А.9 є лише для житла, тому без нього житло не згадується. Без споживачів рядка немає.
  const RESIDENTIAL = { A5: "за таблицею А.5", A6A9: "за таблицями А.6–А.9, якщо споживачі лише мешканці з однією нормою" };
  // Основа питомої витрати є в записах з методики 1.2.
  const SPECIFIC = { U: "на споживача (U)", N: "на прилад (N)", each: "окремо для кожного споживача" };
  const ruleOf = ({ input, result: { entries } }) => !entries?.consumers.length ? [] : [entries.consumers.some((e) => e.house !== null) ? ["Житло", RESIDENTIAL[input.residential]] : ["Максимальні витрати споживачів", RESIDENTIAL.A5], ...(SPECIFIC[input.specific] ? [["Питома витрата", SPECIFIC[input.specific]]] : [])];
  const conditions = (shot) => `${shot.project ? `<b>Проєкт:</b> ${esc(shot.project)}. ` : ""}${shot.object ? `<b>Об’єкт:</b> ${esc(shot.object)}. ` : ""}<b>Кліматичний район:</b> ${esc(shot.climate.text)}${ruleOf(shot).map(([name, text]) => ` <b>${name}:</b> ${text}.`).join("")}`;
  // Висновок про повноту: чи для всіх груп визначено добову, годинну й секундну витрату. Числа окремих потоків наведено в застереженнях.
  function verdict(r) {
    const cells = [r.daily.average, r.daily.maximum, r.peak.hour, r.peak.second], lost = uniq(cells.flatMap((x) => S.flatMap((s) => x[s].missing)).map((m) => `${m.name}: ${reason(["low", "high", "mixed"].includes(m.reason) ? { ...m, specific: undefined, upper: undefined } : m)}`));
    if (!lost.length) return { level: "full", text: cells.some((x) => S.some((s) => edged(x[s]))) ? "Витрати визначено для всіх введених груп, частину оцінено за крайнім стовпцем таблиці А.5" : "Витрати визначено для всіх введених груп у межах реалізованих методик", lost };
    if (r.peak.hour.tot.value === null && r.peak.second.tot.value === null) return { level: "none", text: "Максимальну витрату не визначено через нестачу вихідних даних або межі таблиць", lost };
    return { level: "part", text: "Результат частковий. Не всі введені групи мають визначені максимальні витрати", lost };
  }
  function outcome(shot) {
    const { result: r } = shot, line = (key, x) => `${label(key, r)}: ${S.map((s) => `${STREAM[s]} ${value(key, x[s], r)}${x[s].missing.length && x[s].value !== null ? " (частково)" : ""}`).join(", ")} ${NAMES[key][2]}`, v = verdict(r);
    return `<div class="outcome"><p>${[line("QT", r.daily.average), line("Qmax", r.daily.maximum), line("qhr", r.peak.hour), line("q", r.peak.second)].join(".<br>")}.</p><p><b>${v.text}.</b>${v.lost.length ? ` Не враховано: ${esc(list(v.lost))}.` : ""} Діаметри, втрати тиску й окремі ділянки не розраховувалися. Остаточні рішення приймає інженер.</p></div>`;
  }
  const LEVEL = { bad: "Увага", warn: "Перевірте", info: "Пояснення" };
  const notesHtml = (shot) => `<ul>${shot.notes.map((n) => `<li><span class="state ${n.level === "info" ? "" : n.level}">${LEVEL[n.level]}. ${esc(n.title)}.</span> ${esc(n.text)}</li>`).join("")}</ul>`;
  function tablePage(shot) {
    const { result: r } = shot;
    if (modern(r)) return `<section class="page landscape">${head(shot, "Водоспоживання. Таблиця результатів")}<p>${conditions(shot)}</p>${html3(tableSections(shot), shot)}<h2>Застереження</h2>${notesHtml(shot)}</section>`;
    return `<section class="page landscape">${head(shot, "Водоспоживання. Таблиця результатів")}<p>${conditions(shot)}</p><h2>Вихідні дані</h2>${table(ENTRY_HEADS, entryRows(shot).map((x) => x.cells), "tight")}
<h2>Добові, годинні та секундні витрати</h2>${table(HEADS, resultRows(r, [...dailyRows(r), ...flowRows(r)]))}${r.daily.parts.length ? `<h2>Склад добового балансу</h2>${table(PART_HEADS, partRows(r))}` : ""}${r.scheduled ? `<h2>Проміжки доби</h2>${table(SPAN_HEADS, spanRows(r), "tight")}` : ""}${r.entries.showers.length ? `<h2>Групові душові</h2>${showersHtml(r)}` : ""}${r.heat.valid ? `<h2>Теплове навантаження ГВП</h2>${table(heatHeads(r.heat), heatRows(r.heat))}` : ""}<h2>Застереження</h2>${notesHtml(shot)}</section>`;
  }
  function notePage(shot, book, whole) {
    if (modern(shot.result)) return `<section class="page">${head(shot, "Водоспоживання. Пояснювальна записка")}${html3(noteSections(shot, { book, table: !whole }), shot, true)}</section>`;
    const { result: r } = shot, h = r.heat, sets = Object.values(shot.datasets).map((d) => `${d.id} (звірено ${d.verified.split("-").reverse().join(".")}${d.status === "partially_verified" ? ", частково" : ""})`);
    const parts = [
      ["Загальні відомості", `<p>Водоспоживання об’єкта за розділом 5 ДБН В.2.5-64:2012 зі Зміною № 1: добові, годинні й секундні витрати загальної, гарячої та холодної води й теплове навантаження ГВП. ${conditions(shot)}</p>`],
      ["Вихідні дані та прийняті параметри", `${table(["№", "Споживач", "Кількість за добу", "Од. вим.", "Дані, зміни й графік"], entryRows(shot).map(({ cells: c }) => [c[0], c[1], c[2], c[3], c[11]]))}<p>Теплове навантаження: холодна вода ${coldText(h)} °С; труби в підвалах, техпідпіллях і на горищах ${fmt(h.loss.lengthK)} м по ${fmt(h.loss.lossK)} Вт/м, у шахтах, каналах і штрабах ${fmt(h.loss.lengthS)} м по ${fmt(h.loss.lossS)} Вт/м.</p>`],
      ["Методика та розрахункові залежності", `<p>Номери формул з ДБН. Однорідні споживачі, які працюють одночасно, рахуються як одна група; доба поділена на проміжки за всіма початками й завершеннями, найбільші значення для загальної, гарячої та холодної води визначено окремо. Кількість приладів N не змінюється від перетину змін. Максимальна годинна є найбільшою серед 60-хвилинних вікон, у яких склад споживачів не змінюється: табличний максимум за часткою години не ділиться. Об’єм за рухому годину рахується окремо, за середніми витратами.</p>${book}`],
      ["Хід розрахунку", steps(shot).map(([title, rows]) => `<h3>${title}</h3>${rows.map((x) => `<p class="fx">${x}</p>`).join("")}`).join("")],
      ["Результати", `${table(HEADS, resultRows(r, [...dailyRows(r), ...flowRows(r)]))}${r.entries.showers.length ? showersHtml(r) : ""}${h.valid ? `<h3>Теплове навантаження ГВП</h3>${table(heatHeads(h), heatRows(h))}` : ""}`],
      ["Нормативні та довідкові джерела", `<ul>${sources(shot).map((x) => `<li>${esc(x)}</li>`).join("")}</ul><p>Набори даних: ${sets.join("; ")}.</p>`],
      ["Перевірки та застереження", notesHtml(shot)],
      ["Висновок", outcome(shot)],
    ];
    return `<section class="page">${head(shot, "Водоспоживання. Пояснювальна записка")}${parts.map(([t, b], i) => `<h2>${i + 1}. ${t}</h2>${b}`).join("")}</section>`;
  }
  const html = (shot, mode, book) => (shot.result.stopped || !Object.values(shot.result.entries).flat().length ? `<section class="page">${head(shot, "Звіт ще не сформовано")}${shot.result.stopped ? notesHtml(shot) : "<p>Додайте споживачів.</p>"}</section>` : `${mode === "note" ? "" : tablePage(shot)}${mode === "table" ? "" : notePage(shot, book, mode === "full")}`);

  return { snapshot, pack, unpack, notes, steps, modern, summaryTable, summaryNotes, gridHtml, noteSections, tableSections, blocksHtml, describe, countsText, reason, lost, fmt, sig, clock, period, esc, NAMES, STATE, STREAM, sym, label, value, under, flowRows, dailyRows, showerTable, showersHtml, drainRows, DRAIN_HEADS, DRAIN_NOTE, SUM_NOTE, verdict, RESIDENTIAL, SPECIFIC, edged, hotOf, ruleOf, heatRows, heatHeads, entryRows, method, showerRows, ENTRY_HEADS, HEADS, resultRows, partRows, PART_HEADS, spanRows, SPAN_HEADS, sources, html, LEVEL };
})();
