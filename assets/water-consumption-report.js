// Водоспоживання: знімок розрахунку, підписи чисел, застереження, хід розрахунку і звіт PDF.
// Екран і PDF беруть усе з одного знімка, тому числа й застереження в них однакові. Тут нічого не перераховується.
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
      const homes = input.items.filter((x) => x.kind === "consumer" && x.basis !== "N" && data.byCode.get(x.code)?.type === "A1");
      const joined = result.spans.some((x) => x.groups.some((g) => g.key === "U:people" && !g.house && result.entries.consumers.some((e) => e.house !== null && e.pool === g.key)));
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
      input: { climate: { row: inputs.climate }, residential: inputs.residential, heat: inputs.heat, items: inputs.items }, result: { stopped: null, errors: [], ...balance, entries },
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
    for (const [what, x] of cells) for (const s of S) for (const m of x[s].missing) if (!["input", "low", "high", "mixed"].includes(m.reason)) { const k = `${m.name}: ${reason(m)}`; open.set(k, uniq([...open.get(k) ?? [], what])); }
    for (const [k, where] of open) note("bad", "missing", "Не враховано", `${k}. Через це неповна або не визначена: ${where.join(", ")}.`);
    // За межами А.5: число крайнього стовпця лише тут, у підсумок воно не входить.
    // Перелік збирається з усієї доби, як і позначка «частково»: справжній максимум міг припасти на проміжок, де групу не визначено.
    const out5 = new Map(), whole = r.spans.flatMap((x) => x.groups.flatMap((g) => S.flatMap((s) => ["ls", "m3h"].map((unit) => ({ g, s, unit })))));
    for (const { g, s, unit } of [...active, ...whole]) { const c = g[unit][s]; if (c.reason === "low" || c.reason === "high") { const k = `${c.reason}|${g.names.join(", ")}`; const x = out5.get(k) ?? { reason: c.reason, names: g.names.join(", "), rows: new Map() }; const row = x.rows.get(s) ?? { q: g.specific[s] }; row[unit] = Math.max(row[unit] ?? 0, c.edge ?? 0); x.rows.set(s, row); out5.set(k, x); } }
    for (const x of out5.values()) note("bad", x.reason, "Поза межами таблиці А.5: нормою не підтверджено", `${x.names}: питома витрата ${x.reason === "low" ? "менша за 4 л/год" : "більша за 80 л/год"} (${S.filter((s) => x.rows.has(s)).map((s) => `${STREAM[s]} ${fmt(x.rows.get(s).q, 2)} л/год`).join(", ")}). Максимальну витрату цієї групи не визначено й у підсумок не включено. Лише довідково, за крайнім стовпцем ${x.reason === "low" ? "4 л/год (може бути завищено)" : "80 л/год (може бути занижено)"}: ${S.filter((s) => x.rows.has(s)).map((s) => `${STREAM[s]} ${[["ls", "л/с"], ["m3h", "м³/год"]].filter(([u]) => x.rows.get(s)[u]).map(([u, t]) => `${fmt(x.rows.get(s)[u], 2)} ${t}`).join(" і ")}`).join("; ")}.${x.reason === "low" ? " Якщо відома кількість водорозбірних приладів, введіть N: питома витрата на прилад буде більшою." : ""}`);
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
    for (const { g, s, unit } of active) for (const d of g[unit][s].doubts ?? []) {
      const where = d.table !== "А.5" ? `таблиця ${d.table}, ${d.key === "cold_m3h" ? "холодна, м³/год, " : d.table === "А.8" ? "" : "загальна, м³/год, "}U = ${fmt(d.n, 0)}` : `таблиця А.5, ${{ total_ls: "загальна або гаряча, л/с", total_m3h: "загальна або гаряча, м³/год", cold_ls: "холодна, л/с", cold_m3h: "холодна, м³/год" }[d.key]}, N = ${fmt(d.n, 0)}, ${d.q} л/год`;
      const text = d.table === "А.8" ? (d.inner ? "Між U = 1 і 4 узято 0,35 з Excel, а надруковане 9,35 не використано." : `Для одного мешканця надруковано 9,35 м³/год загальної води. Узято надруковане число, але воно, імовірно, помилкове: для 4 мешканців там 0,37. Перевірте вручну.`)
        : d.library === d.dbn ? `число ${fmt(d.library, 3)} ${d.comment[0].toLowerCase()}${d.comment.slice(1)} Так само надруковано в ДБН.` : `у калькуляторі ${fmt(d.library, 3)}, у ДБН надруковано ${fmt(d.dbn, 3)}, розбіжність джерел не вирішено. З надрукованим числом ця витрата групи була б ${fmt(d.other, 3)} замість ${fmt(g[unit][s].value, 3)}.`;
      cellsUsed.set(where + text, { where, text });
    }
    for (const { where, text } of cellsUsed.values()) note("warn", "cell", "Сумнівне число норми", `${where[0].toUpperCase()}${where.slice(1)}: ${text[0].toLowerCase()}${text.slice(1)}`);
    const houses = uniq(active.filter((x) => x.g.house).map((x) => JSON.stringify([x.g.house.norm, x.g.house.below, x.g.house.near]))).map((x) => JSON.parse(x));
    for (const [norm, below, near] of houses) {
      if (below) note("warn", "below150", "Норма менша за 150 л/добу", `Для норми ${fmt(norm)} л/добу таблиці в ДБН немає, узято А.6 для 150 л/добу.`);
      if (near) note("warn", "between", "Проміжний набір, а не таблиця ДБН", `Для норми ${fmt(norm)} л/добу значення інтерпольовано між сусідніми таблицями (${near}).`);
    }
    if (shot.homes) note("warn", "method", "Житло пораховано за А.5, а не за А.6–А.9", `Таблиці А.6–А.9 складено лише для житла з однаковою нормою. У спільній групі з іншими споживачами діє А.5, тому числа змінюються стрибком. Саме житло за методом «${shot.homes.method}»: ${fmt(shot.homes.second)} л/с і ${fmt(shot.homes.hour)} м³/год; уся група за А.5: ${fmt(r.peak.second.tot.value)} л/с і ${fmt(r.peak.hour.tot.value)} м³/год.${r.daily.maximum.tot.value !== null && r.daily.maximum.tot.value < shot.homes.Qmax ? ` Максимальна добова стала меншою (${fmt(shot.homes.Qmax, 1)} і ${fmt(r.daily.maximum.tot.value, 1)} м³/добу), бо для більшої групи з іншою питомою витратою таблиця А.4 дає менший kd.` : ""}`);
    if (consumers.some((e) => e.assumedT)) note("info", "time", "Тривалість для житла", "* T = 24 год для житла є припущенням: у таблиці А.1 її немає. Іншу тривалість можна ввести в даних споживача.");
    const changed = people.filter((e) => e.changedT);
    if (changed.length) note("info", "ownT", "Власна тривалість T", `${changed.map((e) => `${e.name}: ${uniq(e.events.map((x) => fmt(x.T))).join(" і ")} год замість ${fmt(e.table)} год за таблицею А.2`).join("; ")}.`);
    const own = consumers.filter((e) => e.kind === "custom");
    if (own.length) note("info", "own", "Норму введено користувачем", `${own.map((e) => `${e.name}, джерело: ${e.item.source.trim()}${e.item.factor ? `, ручний кліматичний коефіцієнт ${fmt(e.item.factor)}` : ""}`).join("; ")}. Кліматичний коефіцієнт району до таких норм автоматично не застосовується.`);
    if (showers.length) {
      if (showers.some((e) => S.some((s) => e.item.q0[s] !== null))) note("info", "showerSecond", "Секундна витрата душових не є вимогою ДБН", `${showers.every((e) => e.byBook) ? "0,20 / 0,14 / 0,14 л/с на сітку (загальна, гаряча, холодна) за одночасної роботи: Староверов, Шиллер (ред.), «Внутренние санитарно-технические устройства», ч. 2, 1990." : "Значення однієї сітки змінив користувач."} Загальна витрата не дорівнює сумі гарячої й холодної: це окремі найбільші значення підводок, їх не складають.`);
      if (r.baths.complete) note("info", "showerTime", "Тривалість роботи душових", `${uniq(showers.flatMap((e) => e.cycles.map((c) => c.minutes))).map((m) => `${fmt(m)} хв`).join(" і ")}, проєктне припущення. Тривалість 45 хв після зміни є усталеною практикою, наведеною в технічній літературі; у ДБН В.2.5-64:2012 вона не встановлена. Тривалість не змінює об’єму за зміну, а T для вибору kd береться саме з неї.`);
      const twice = people.filter((e) => [26, 41, 42, 44].includes(e.item.code));
      if (twice.length) note("warn", "double", "Можливий подвійний облік душових", `Норма «${uniq(twice.map(name)).join("», «")}» уже охоплює душові. Якщо групові душові введено для тих самих людей, приберіть один із записів.`);
      if (r.tanks) note("warn", "tanks", "Баки-акумулятори, п. 15.2", "Установлено 10 або більше душових сіток. Для групових душових промислових підприємств п. 15.2 ДБН В.2.5-64 вимагає передбачати баки-акумулятори. Бак тут не підбирається.");
    } else if (people.some((e) => [52, 53].includes(e.item.code))) note("info", "showersApart", "Душові цеху", "Норма виробничого цеху не охоплює групових душових: за приміткою 1 до таблиці А.2 їх враховують додатково, окремим записом «Душові».");
    if (consumers.some((e) => e.kind === "fixtures") && people.length) note("warn", "doubleA3", "Можливий подвійний облік приладів", "Прилади за таблицею А.3 і споживачі за нормами А.1, А.2 можуть описувати ту саму воду. Вводьте прилади лише для тих приміщень, яких немає серед споживачів.");
    const same = uniq(people.filter((e) => e.basis === "N").map(name)).filter((n) => people.filter((e) => e.name === n && e.basis === "N").length > 1);
    if (same.length) note("warn", "devices", "Прилади додаються", `«${same.join("», «")}» введено кількома записами з кількістю приладів N. Прилади різних записів додаються. Якщо це ті самі прилади для різних змін, об’єднайте зміни в одному записі.`);
    if (r.unscheduled.length && (r.scheduled || r.entries.consumers.length + showers.length + steady.length > 1)) note("info", "schedule", "Графік не задано", `${uniq(r.unscheduled).join(", ")}: початок не вказано, тому вважається, що вода витрачається одночасно з усіма іншими. Щоб урахувати справжній час, вкажіть початок.`);
    const flows = steady.filter((e) => e.peak && !e.ownLs && !e.noT);
    if (flows.length) note("info", "steady", "Полив і басейн", `${uniq(flows.map(name)).join(", ")}: витрату в піку взято рівномірною протягом заданого часу. Це припущення; фактичну витрату л/с можна ввести в записі.`);
    if (r.daily.several && r.daily.maximum.tot.value !== null) note("info", "daily", "Сума максимальних добових витрат груп", "Для різних одиниць (люди, душові сітки, м² поливу, місткість басейну) ДБН не дає спільного kd. Цей коефіцієнт узято для кожної групи окремо, а максимальні добові витрати груп додано. Це прийняте правило підсумовування, а не формула ДБН. До поливу й басейну kd не застосовано.");
    if (consumers.length && uniq(consumers.map((e) => e.pool)).length > 1) note("info", "pools", "Групи з різною основою", "Споживачі U, прилади N та інші одиниці не мають спільного знаменника для таблиць А.4 і А.5. Кожну групу пораховано окремо, а витрати одночасно активних груп додано.");
    if (active.some(({ g, s, unit }) => g[unit][s].between)) note("info", "nodes", "Проміжні значення таблиць", "Між рядками або стовпцями таблиць А.5–А.9 значення пораховано лінійною інтерполяцією. Це спосіб обчислення калькулятора, а не формула ДБН. За межі таблиць розрахунок не виходить.");
    if (r.idle && r.minimum.tot.value !== null) note("info", "idle", "Мінімальна годинна", "Стосується лише часу, коли споживачі працюють. У решту доби витрати немає, і це число її не описує. Душові, полив і басейн до неї не входять.");
    if (r.heat.valid && r.entries.consumers.length + showers.length) {
      if (r.heat.loss.lossK > W.HEAT.lossK || r.heat.loss.lossS > W.HEAT.lossS) note("warn", "loss", "Питомі тепловтрати більші за межі п. 5.3", `За п. 5.3 вони мають бути не більшими за ${W.HEAT.lossK} Вт/м для труб у підвалах, техпідпіллях і на горищах та ${W.HEAT.lossS} Вт/м для труб у шахтах, каналах і штрабах.`);
      note("info", "cold", "Температура холодної води", r.heat.t.summer !== null ? `${fmt(r.heat.t.winter)} і ${fmt(r.heat.t.summer)} °С. ${r.heat.t.winter === W.HEAT.winter && r.heat.t.summer === W.HEAT.summer ? "Типові 5 і 15 °С є довідковими, за додатком К ДБН В.2.5-39:2008; ДБН В.2.5-64 їх не встановлює." : "Значення введено користувачем."}`
        : `${fmt(r.heat.t.winter)} °С. ${r.heat.t.winter === W.HEAT.winter ? "Типове значення 5 °С є довідковим, за додатком К ДБН В.2.5-39:2008; ДБН В.2.5-64 його не встановлює." : "Значення введено користувачем."}`);
    }
    if (!r.heat.valid) note("bad", "heat", "Теплове навантаження не пораховано", "Температура холодної води має бути від 0 до 55 °С, довжини й питомі тепловтрати не можуть бути від’ємними.");
    if (consumers.length) note("info", "circulation", "Гаряча вода", "Витрата лише на водорозбір. Циркуляцію за розділом 12 і залишкову циркуляційну витрату за п. 5.2 не враховано.");
    const order = { bad: 0, warn: 1, info: 2 };
    return out.map((x, i) => [x, i]).sort(([a, i], [b, j]) => order[a.level] - order[b.level] || i - j).map(([x]) => x);
  }

  /* ---------- Підписи даних ---------- */

  function shiftText(e) { return e.events.length ? e.events.map((x) => `${fmt(x.people, 0)} × ${fmt(x.T)} год${x.start === null ? "" : `, ${clock(x.start)}–${clock(x.start + x.length)}`}`).join("; ") : "T не задано"; }
  // Короткий опис запису для списку й PDF.
  function describe(e) {
    const x = e.item;
    if (e.kind === "showers") return `${e.n} сіток; ${e.cycles.map((c) => `${c.used} у користуванні${c.together !== c.used ? `, одночасно ${c.together}` : ""}${c.minutes === null ? ", тривалість не задано" : `, ${fmt(c.minutes)} хв`}${c.start ? `, ${c.start}–${clock(W.minutesOf(c.start) + (c.minutes ?? 0))}` : ""}`).join("; ")}`;
    if (e.kind === "watering" || e.kind === "pool") {
      const when = x.start ? `, ${clock(W.minutesOf(x.start))}–${clock(W.minutesOf(x.start) + e.T * 60)}` : x.starts?.filter(Boolean).length ? `, початок ${x.starts.join(", ")}` : "", where = e.daily && e.peak ? "" : e.daily ? "; лише в добовому балансі" : e.peak ? "; лише в піку" : "; у підсумках не враховано";
      return e.kind === "pool" ? `${fmt(x.volume)} м³, поповнення ${fmt(x.percent)} % за ${e.T === null ? "T не задано" : `${fmt(e.T)} год`}${when}${where}` : `${fmt(x.area)} м² × ${fmt(e.norm.tot)} л/м² × ${e.times}${e.T === null ? ", тривалість не задано" : `, ${fmt(e.T * 60)} хв`}${when}${where}`;
    }
    if (e.kind === "fixtures") return `${fmt(e.n.tot, 0)} приладів за таблицею А.3, ${fmt(e.events[0].rate.tot * 1000)} л/год`;
    return `${shiftText(e)}; ${e.unit}; ${fmt(e.norm.tot)} / ${fmt(e.norm.hot)} л${e.n ? `; N = ${e.n.tot}, Nh = ${e.n.hot}, Nc = ${e.n.cold}` : ""}`;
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
      for (const [left, x] of [["Q<sup>h</sup><sub>T</sub>", h.average], ["Q<sup>h</sup><sub>hr</sub>", h.hour]]) if (x.q > 0) rows.push(seasons(h).map((t) => eq(left, `1,16 × ${sig(x.q)} × (55 − ${fmt(h.t[t])})${tail}`, fmt(x.full[t], 3), "кВт")).join("; "));
      if (h.showers) rows.push(`Душові окремо, без тепловтрат: за об’ємом у найбільшій годині ${seasons(h).map((t) => `1,16 × ${sig(h.showers.volume)} × (55 − ${fmt(h.t[t])}) = <b>${fmt(h.showers.byVolume[t], 2)}</b> кВт`).join("; ")}${h.showers.rate === null ? "" : `; ${RATE[0].toLowerCase()}${RATE.slice(1)} ${seasons(h).map((t) => `1,16 × ${sig(h.showers.rate)} × (55 − ${fmt(h.t[t])}) = <b>${fmt(h.showers.byRate[t], 2)}</b> кВт`).join("; ")}`}`);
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
  const value = (key, cell) => (cell.value === null ? "не визначено" : fmt(cell.value, NAMES[key][3]));
  // Другий рядок комірки: стан, якщо він не «розраховано», і час.
  const under = (cell) => [cell.state === "ok" || cell.state === "assumed" ? "" : cell.value === null ? (cell.state === "out" ? "поза межами А.5" : "") : "частково", cell.value ? period(cell.span) : ""].filter(Boolean).join(", ");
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

  /* ---------- PDF ---------- */

  const NUMBER = `<b>e-construction.gov.ua/laws_detail/3874234926928758701</b>`.replace(/<\/?b>/g, "");
  function sources(shot) {
    const { entries } = shot.result, x = [`ДБН В.2.5-64:2012 «Внутрішній водопровід та каналізація» зі Зміною № 1, актуалізований текст: пп. 5.1–5.3, 15.2, формули (1)–(7), таблиця 1, таблиці А.1–А.9. Державний реєстр: ${NUMBER}.`];
    if (entries.showers.length) x.push("Староверов И. Г., Шиллер Ю. И. (ред.). Внутренние санитарно-технические устройства. Ч. 2: Водопровод и канализация. М.: Стройиздат, 1990: табл. 2.1, с. 6, і табл. 2.2, рядок 33, с. 10 (витрати душової сітки); с. 15 (45 хв після зміни, усі сітки одночасно). Довідкове джерело, не чинна норма.");
    if (shot.result.heat.valid && (entries.consumers.length || entries.showers.length)) x.push(`ДБН В.2.5-39:2008, додаток К: температура холодної води ${shot.result.heat.t.summer === null ? "5" : "5 і 15"} °С, довідково.`);
    if (shot.place?.standard) x.push(`${shot.place.standard}: архітектурно-будівельний кліматичний район.`);
    for (const e of entries.consumers) if (e.kind === "custom") x.push(`«${e.name}»: ${e.item.source.trim()} (вказав користувач).`);
    return x;
  }
  const head = (shot, title) => `<div class="brand-line"><img src="../assets/brand-mark.svg" alt=""><div><strong>ВК / ЗВК Довідник</strong><div class="sub">Проєктування зовнішніх мереж і споруд ВК · Інженерні розрахунки · Калькулятори · Довідники · Практичні рішення</div></div><div class="sub meta">Калькулятор: версія ${esc(shot.versions.calculator)}<br>Методика: ${esc(shot.versions.method)}, набір даних: ${esc(shot.versions.data)}<br>Сформовано: ${new Date().toLocaleDateString("uk-UA")}</div></div><h1>${title}</h1>`;
  const table = (heads, rows, cls = "") => `<table${cls ? ` class="${cls}"` : ""}><thead><tr>${heads.map((h) => `<th>${h}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
  const cellHtml = (key, cell) => `<b>${value(key, cell)}</b>${under(cell) ? `<br>${under(cell)}` : ""}`;
  const resultRows = (r, rows) => rows.map(([key, x]) => [`${label(key, r)} <span class="fx">${NAMES[key][1]}</span>, ${NAMES[key][2]}`, ...S.map((s) => cellHtml(key, x[s])), uniq(S.map((s) => STATE[x[s].state])).join("; ")]);
  const HEADS = ["Величина", "Загальна (tot)", "Гаряча (h)", "Холодна (c)", "Стан"];
  // Методика 1.0 рахує тепло для двох періодів. У записах версії 0.3.0 (методика 1.1) температура одна: їх показуємо так, як збережено.
  const seasons = (h) => (h.t.summer === null ? ["winter"] : ["winter", "summer"]);
  const coldText = (h) => seasons(h).map((t) => fmt(h.t[t])).join(" і ");
  function heatRows(h) {
    const count = seasons(h).length, loss = h.withLoss ? fmt(h.kw, 3) : "0";
    const row = (name, x) => [name, ...seasons(h).map((t) => (x.full[t] === null ? "не визначено" : `<b>${fmt(x.full[t], 3)}</b>${h.withLoss ? `<br>без втрат ${fmt(x.bare[t], 3)}` : ""}`)), x.missing.length ? `частково: не враховано ${esc(lost(x))}` : ""];
    // Середня годинна qT за формулою (2) стосується споживачів. Душові мають власні рядки, тому нуль тут ввів би в оману.
    const average = row("За середньою годинною Q<sup>h</sup><sub>T</sub>", h.average);
    if (h.showers && !h.average.missing.length) average[3] = "лише споживачі; душові наведено окремо";
    if (h.showers && h.average.q === 0) average.splice(1, count, ...Array(count).fill("—"));
    const out = [average, row("За максимальною годинною Q<sup>h</sup><sub>hr</sub>", h.hour), ["Тепловтрати труб Q<sup>ht</sup>", ...Array(count).fill(loss), h.withLoss ? "входять у перші два рядки" : "довжини труб не введено, результат без тепловтрат"]];
    if (h.showers) { const x = h.showers; out.push(["Душові окремо, за об’ємом у найбільшій годині", ...seasons(h).map((t) => (x.byVolume[t] === null ? "не визначено" : fmt(x.byVolume[t], 2))), "без тепловтрат"], [RATE, ...seasons(h).map((t) => (x.byRate[t] === null ? "не визначено" : fmt(x.byRate[t], 2))), "душові окремо, без тепловтрат; діє лише протягом роботи душових і потужності водонагрівача не визначає"]); }
    return out;
  }
  const heatHeads = (h) => ["Теплова потужність, кВт", ...seasons(h).map((t) => `t<sup>c</sup> = ${fmt(h.t[t])} °С${h.t.summer === null ? "" : t === "winter" ? ", опалювальний період" : ", неопалювальний період"}`), "Примітка"];
  function entryRows(shot) {
    const { consumers, showers, steady } = shot.result.entries;
    return [...consumers, ...showers, ...steady].map((e, i) => {
      const live = e.kind === "showers" || e.kind === "watering" || e.kind === "pool", T = e.kind === "showers" ? uniq(e.cycles.map((c) => (c.minutes === null ? "—" : fmt(c.T)))).join("; ") : live ? fmt(e.T) : e.kind === "fixtures" ? "—" : e.events.length ? uniq(e.events.map((x) => fmt(x.T))).join("; ") + (e.assumedT ? "*" : "") : "не задано";
      return { e, cells: [i + 1, esc(e.name), e.kind === "showers" ? e.n : e.kind === "watering" ? fmt(e.item.area) : e.kind === "pool" ? fmt(e.item.volume) : fmt(e.people, 0), esc(e.kind === "watering" ? `м² × ${e.times} поливання` : e.unit), ...S.map((s) => (e.Q ? fmt(e.Q[s], 3) : "—")), ...S.map((s) => (e.n && typeof e.n === "object" ? fmt(e.n[s], 0) : "—")), T, esc(describe(e))] };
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
  const ruleOf = ({ input, result: { entries } }) => !entries?.consumers.length ? [] : entries.consumers.some((e) => e.house !== null) ? [["Житло", RESIDENTIAL[input.residential]]] : [["Максимальні витрати споживачів", RESIDENTIAL.A5]];
  const conditions = (shot) => `${shot.project ? `<b>Проєкт:</b> ${esc(shot.project)}. ` : ""}${shot.object ? `<b>Об’єкт:</b> ${esc(shot.object)}. ` : ""}<b>Кліматичний район:</b> ${esc(shot.climate.text)} <b>Житло:</b> ${shot.input.residential === "A5" ? "за таблицею А.5" : "за таблицями А.6–А.9, якщо споживачі лише мешканці з однією нормою"}.`;
  // Висновок про повноту: чи для всіх груп визначено добову, годинну й секундну витрату. Числа окремих потоків наведено в застереженнях.
  function verdict(r) {
    const cells = [r.daily.average, r.daily.maximum, r.peak.hour, r.peak.second], lost = uniq(cells.flatMap((x) => S.flatMap((s) => x[s].missing)).map((m) => `${m.name}: ${reason(["low", "high", "mixed"].includes(m.reason) ? { ...m, specific: undefined, upper: undefined } : m)}`));
    if (!lost.length) return { level: "full", text: "Витрати визначено для всіх введених груп у межах реалізованих методик", lost };
    if (r.peak.hour.tot.value === null && r.peak.second.tot.value === null) return { level: "none", text: "Максимальну витрату не визначено через нестачу вихідних даних або межі таблиць", lost };
    return { level: "part", text: "Результат частковий. Не всі введені групи мають визначені максимальні витрати", lost };
  }
  function outcome(shot) {
    const { result: r } = shot, line = (key, x) => `${label(key, r)}: ${S.map((s) => `${STREAM[s]} ${value(key, x[s])}${x[s].missing.length && x[s].value !== null ? " (частково)" : ""}`).join(", ")} ${NAMES[key][2]}`, v = verdict(r);
    return `<div class="outcome"><p>${[line("QT", r.daily.average), line("Qmax", r.daily.maximum), line("qhr", r.peak.hour), line("q", r.peak.second)].join(".<br>")}.</p><p><b>${v.text}.</b>${v.lost.length ? ` Не враховано: ${esc(list(v.lost))}.` : ""} Діаметри, втрати тиску й окремі ділянки не розраховувалися. Остаточні рішення приймає інженер.</p></div>`;
  }
  const LEVEL = { bad: "Увага", warn: "Перевірте", info: "Пояснення" };
  const notesHtml = (shot) => `<ul>${shot.notes.map((n) => `<li><span class="state ${n.level === "info" ? "" : n.level}">${LEVEL[n.level]}. ${esc(n.title)}.</span> ${esc(n.text)}</li>`).join("")}</ul>`;
  function tablePage(shot) {
    const { result: r } = shot;
    return `<section class="page landscape">${head(shot, "Водоспоживання. Таблиця результатів")}<p>${conditions(shot)}</p><h2>Вихідні дані</h2>${table(ENTRY_HEADS, entryRows(shot).map((x) => x.cells), "tight")}
<h2>Добові, годинні та секундні витрати</h2>${table(HEADS, resultRows(r, [...dailyRows(r), ...flowRows(r)]))}${r.daily.parts.length ? `<h2>Склад добового балансу</h2>${table(PART_HEADS, partRows(r))}` : ""}${r.scheduled ? `<h2>Проміжки доби</h2>${table(SPAN_HEADS, spanRows(r), "tight")}` : ""}${r.entries.showers.length ? `<h2>Групові душові</h2>${showersHtml(r)}` : ""}${r.heat.valid ? `<h2>Теплове навантаження ГВП</h2>${table(heatHeads(r.heat), heatRows(r.heat))}` : ""}<h2>Застереження</h2>${notesHtml(shot)}</section>`;
  }
  function notePage(shot, book) {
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
  const html = (shot, mode, book) => (shot.result.stopped || !Object.values(shot.result.entries).flat().length ? `<section class="page">${head(shot, "Звіт ще не сформовано")}${shot.result.stopped ? notesHtml(shot) : "<p>Додайте споживачів.</p>"}</section>` : `${mode === "note" ? "" : tablePage(shot)}${mode === "table" ? "" : notePage(shot, book)}`);

  return { snapshot, pack, unpack, notes, steps, describe, reason, lost, fmt, sig, clock, period, esc, NAMES, STATE, STREAM, sym, label, value, under, flowRows, dailyRows, showerTable, verdict, RESIDENTIAL, ruleOf, heatRows, heatHeads, entryRows, method, showerRows, ENTRY_HEADS, HEADS, resultRows, partRows, PART_HEADS, spanRows, SPAN_HEADS, sources, html, LEVEL };
})();
