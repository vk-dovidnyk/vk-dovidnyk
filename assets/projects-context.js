// Панель «Контекст розрахунку»: спільний для всіх калькуляторів вибір проєкту, об'єкта й місця будівництва.
// Проєкти лише читаються зі сховища assets/projects.js. Власних записів у ньому панель не робить, до мережі не звертається.
// Увесь введений текст виводиться через textContent, а не як розмітка.
// Панель згорнута в один рядок із назвами проєкту й об'єкта. Поля вибору випадають із нього й ховаються, щойно вибір зроблено.
//
// connect(spec) малює панель у <section id="projectContext"> і повертає контекст. spec:
//   page          стала назва сторінки: під нею в браузері пам'ятаються змінені вручну назви для звіту, окремо для кожного проєкту й об'єкта
//   saves         чи вміє калькулятор зберігати в «Проєкти»
//   usesPlace     чи бере методика щось із місця будівництва
//   reportField   ID поля з назвою об'єкта для звіту, якщо воно є
//   onChange(x)   вибір, місце або дані проєкту змінилися; x — те саме, що current()
// Контекст:
//   current()     { mode: "quick" | "project", locked, project: { id, name } | null, object, place }
//                 place: { code, point, decisions: [{ id, value }], from: "object" | "project" | "own" } | null
//   lines()       рядки для звіту: [["Проєкт", …], ["Об’єкт", …]]; без проєкту порожньо
//   fileLabel()   те саме для назви файла, без недозволених символів і пробілів: частина браузерів сама міняє їх на «_»
//   renewName()   поле назви для звіту знову заповнюється саме (після «Скинути»)
//   show(x)       відкрито збережений розрахунок або чернетку: { project, object } беруться із запису й тут не змінюються; gone — проєкту вже немає
//   reload()      перечитати проєкти, наприклад після збереження
//
// Вибір живе в адресі після #, тому переживає оновлення сторінки й на сервер не надсилається.
// own=1 в адресі означає, що місце вибрано на карті. Без цієї позначки місце поруч із проєктом прийшло з його картки й належить йому.
const VKProjectContext = (() => {
  "use strict";

  const OPENED = /^#(calculation|draft|compare)\b/, NEW = "+", KNOWN = ["place", "project", "object"], QUICK = "", NAMES = 30;
  const el = (tag, props = {}, ...children) => { const node = Object.assign(document.createElement(tag), props); node.append(...children.filter(Boolean)); return node; };
  const quoted = (text) => `«${text}»`;
  const plain = (text) => text.replace(/\s+/g, " ").trim();

  // Об'єкти проєкту: з його розрахунків і з окремих місць. Окремого переліку об'єктів у сховищі немає.
  function objectsOf(project, calculations) {
    const names = [...calculations.filter((x) => !x.trashedAt).map((x) => x.object), ...(project.objectSites ?? []).map((x) => x.object)];
    return [...new Set(names.filter(Boolean))].sort((a, b) => a.localeCompare(b, "uk", { numeric: true }));
  }
  // Власне місце об'єкта, інакше місце проєкту. За назвами місце не вгадується.
  function siteFor(project, object) {
    const own = object && project?.objectSites?.find((x) => x.object === object)?.site;
    return own ? { site: own, from: "object" } : project?.site ? { site: project.site, from: "project" } : null;
  }
  const keyOf = (id, object) => (id ? `${id}|${object}` : QUICK);
  function readAddress() {
    const params = new URLSearchParams(OPENED.test(location.hash) ? "" : location.hash.slice(1)), code = params.get("place");
    const [lat, lon] = (params.get("point") ?? "").split(",").map(Number), id = params.get("project");
    return {
      id, object: id ? plain(params.get("object") ?? "") : "", chosen: !id || params.get("own") === "1",
      place: code ? {
        code, point: params.has("point") && Number.isFinite(lat) && Number.isFinite(lon) ? { lat, lon } : null, from: "own",
        decisions: (params.get("set") ?? "").split(";").filter((x) => x.includes(":")).map((x) => ({ id: x.slice(0, x.indexOf(":")), value: x.slice(x.indexOf(":") + 1) }))
      } : null
    };
  }

  function connect({ page, saves = false, usesPlace = false, reportField = null, onChange = () => {} }) {
    const root = document.getElementById("projectContext"), field = reportField && document.getElementById(reportField), locked = OPENED.test(location.hash), MEMORY = `vk-report-name:${page}`;
    // own — місце, яке не належить жодному проєкту: його вибрали на карті. ownName — його назва, ownLinked — воно прийшло з посилання на проєкт, якого тут немає.
    // news — що змінилося в проєкті, доки сторінка була відкрита; gone — назва проєкту, який за цей час зник.
    const state = { ready: false, failed: false, stale: false, missing: false, gone: "", projects: [], project: null, object: "", objects: [], own: null, ownName: "", ownLinked: false, typing: false, news: [], lost: false };
    let turn = 0, sent = null;

    /* ---------- Панель ---------- */

    const project = el("select", { id: "contextProject", autocomplete: "off" }), object = el("select", { id: "contextObject", autocomplete: "off" }), name = el("input", { id: "contextNewObject", autocomplete: "off", placeholder: "Наприклад, Будівля 1" });
    const fieldOf = (input, label) => el("div", { className: "field" }, el("label", { htmlFor: input.id }, label), input);
    const objectField = fieldOf(object, "Об’єкт"), nameField = fieldOf(name, "Назва нового об’єкта"), card = el("a", { className: "small" }), now = el("span", { id: "contextNow", className: "context-now" }), alert = el("div", { id: "contextAlert", className: "context-info" }),
      info = el("div", { id: "contextInfo", className: "context-info" }), report = el("div", { id: "contextReport", className: "context-info" });
    root.classList.add("context-panel");
    alert.setAttribute("role", "status");
    const head = el("summary", {}, el("b", {}, "Проєкт"), now), box = el("details", { id: "contextBox", className: "context-box" }, head, el("div", { className: "context-drop" }, fieldOf(project, "Проєкт"), objectField, nameField, info, report, card));
    root.replaceChildren(box, alert);
    const close = (back) => { if (!box.open) return; box.open = false; if (back) head.focus(); };
    document.addEventListener("click", (event) => { if (!event.composedPath().includes(box)) close(); });
    box.addEventListener("keydown", (event) => { if (event.key === "Escape" && !event.defaultPrevented) close(true); });

    // Список перебудовуємо лише після змін, щоб не закрити його під рукою.
    function fill(select, options, value) {
      const key = JSON.stringify(options);
      if (select.dataset.key !== key) { select.dataset.key = key; select.replaceChildren(...options.map(([value, text]) => el("option", { value }, text))); }
      select.value = value;
    }
    function put(box, parts) {
      const key = JSON.stringify(parts.map((x) => x.textContent));
      box.hidden = !parts.length;
      if (box.dataset.key !== key) { box.dataset.key = key; box.replaceChildren(...parts); }
    }
    const line = (...parts) => el("p", { className: "small" }, ...parts);
    const cardUrl = () => `../projects.html${state.project ? `#project=${state.project.id}` : ""}`;
    const place = () => siteFor(state.project, state.object);
    const siteLine = (site) => `${VKProjects.siteText(site)}${site.point ? `, точка ${VKProjects.coordinates(site.point)}` : ""}`;
    const drop = () => el("button", { type: "button", className: "link", onclick: () => { setOwn(null); saveAddress(); apply(); } }, "Прибрати це місце");

    // Те, про що треба знати одразу: у згорнутій панелі це видно під рядком проєкту.
    const alerts = () => (state.failed ? ["Проєкти зараз недоступні: браузер не дав відкрити сховище. Швидкий розрахунок працює як звичайно."] : !state.ready ? [] : [
      state.stale && "Перечитати проєкт не вдалося. Показано те, що було прочитано раніше.",
      state.gone ? `Проєкт ${quoted(state.gone)} переміщено в кошик або видалено. ${locked ? "Розрахунок на екрані не змінено." : "Введене на сторінці лишилося, тепер це швидкий розрахунок."}`
        : state.missing && "Проєкту з цієї адреси в цьому браузері немає. Можливо, його видалено або він на іншому пристрої.",
      ...(state.project ? state.news : [])
    ].filter(Boolean));
    // Один рядок згорнутої панелі.
    function brief() {
      const site = place()?.site, own = usesPlace && state.own ? state.ownName || `код ${state.own.code}` : "";
      if (!state.project) return `не вибрано, швидкий розрахунок${own ? `; місце з карти: ${own}` : ""}`;
      return `${state.project.name}${state.object ? ` → ${state.object}` : ""}${site ? `; ${VKProjects.siteText(site)}` : own ? `; місце з карти: ${own}` : ""}`;
    }
    function describe() {
      const out = alerts().map((text) => line(text));
      if (state.failed || !state.ready) return out;
      const mine = usesPlace && state.own ? state.ownName || `код ${state.own.code}` : "";
      if (!state.project) {
        if (mine) out.push(line(`${state.ownLinked ? "Місце взято з посилання" : "Місце, вибране на карті"}: ${mine}. До жодного проєкту воно не належить. `, drop()));
        return state.projects.length || locked ? out : [...out, line("Проєктів ще немає. ", el("a", { href: cardUrl() }, "Створити проєкт"))];
      }
      const found = place();
      out.push(line(el("strong", {}, state.project.name), state.object && " → ", state.object && el("strong", {}, state.object), ". ",
        found ? `Місце будівництва: ${siteLine(found.site)} (${found.from === "object" ? "власне місце об’єкта" : "місце проєкту"}).`
          : !usesPlace ? "Місце будівництва не задано."
          : mine ? `У проєкті місце будівництва не задано, тому діє місце, вибране на карті: ${mine}. Місцем проєкту воно не є. `
          : "Місце будівництва не задано. Параметри, що залежать від місця, не підставлено, а вже введені лишилися без змін.", !found && mine && drop()));
      if (found && mine) out.push(line(`Місце, вибране на карті (${mine}), зараз не діє: у проєкті є своє. `, drop()));
      if (locked) out.push(line("Проєкт і об’єкт узято зі збереженого запису. Щоб вибрати інші, натисніть «Зберегти як новий розрахунок»."));
      else if (!saves) out.push(line("Цей калькулятор ще не зберігає розрахунків у «Проєкти». Вибір діє на цій сторінці та в тому, що ви з неї друкуєте чи завантажуєте."));
      else if (state.object && !state.objects.includes(state.object) && !state.lost) out.push(line("Новий об’єкт з’явиться в проєкті після збереження розрахунку."));
      return out;
    }
    function draw() {
      const { objects } = state, chosen = state.project;
      root.hidden = locked && !chosen && !state.gone;
      root.classList.toggle("quick-context", !chosen);
      fill(project, [["", "Швидкий розрахунок — без проєкту"], ...(locked && chosen ? [[chosen.id, chosen.name]] : state.projects.map((x) => [x.id, x.name]))], chosen?.id ?? "");
      project.disabled = locked || !state.ready || state.failed;
      objectField.hidden = !chosen;
      fill(object, [["", "Без об’єкта"], ...[...objects, ...(state.object && !objects.includes(state.object) ? [state.object] : [])].map((x) => [`=${x}`, x]), ...(locked ? [] : [[NEW, "Новий об’єкт…"]])], state.typing ? NEW : state.object && `=${state.object}`);
      object.disabled = locked;
      nameField.hidden = !chosen || !state.typing;
      name.maxLength = VKProjects.LIMITS.name;
      card.hidden = !chosen; card.href = cardUrl(); card.textContent = "Картка проєкту";
      now.textContent = brief();
      put(info, describe()); put(alert, alerts().map((text) => line(text)));
      const text = field?.value.trim() ?? "";
      put(report, !locked && chosen && title.manual && state.object && text !== state.object ? [line(text ? `У звіті інша назва об’єкта: ${quoted(text)}, її введено вручну. ` : "Назву об’єкта зі звіту прибрано вручну. ", el("button", { type: "button", className: "link", onclick: renewName }, `Узяти ${quoted(state.object)}`))] : []);
    }

    /* ---------- Назва об'єкта у звіті ---------- */

    // Поле заповнюється саме, доки користувач не змінить його. Прив'язку до об'єкта проєкту текст у полі не змінює.
    // Ручна назва належить тому вибору, для якого її введено: швидкому режиму, проєкту без об'єкта або об'єкту проєкту.
    // До іншого вибору вона не переходить, а з поверненням з'являється знову.
    const wanted = () => (state.project ? state.object : "");
    // owner — чий текст зараз у полі, null — ще нічий; quick — ручна назва швидкого режиму. Її пам'ятає лише ця вкладка: вона переживає оновлення сторінки, але не закриття вкладки.
    const title = { owner: QUICK, manual: false, quick: null };
    let writing = false;
    function write(text) {
      if (field.value === text) return;
      writing = true;
      field.value = text;
      field.dispatchEvent(new Event("input", { bubbles: true }));
      writing = false;
    }
    function memory() {
      try { const x = JSON.parse(localStorage.getItem(MEMORY)); if (Array.isArray(x?.names)) return { owner: x.owner, text: x.text, manual: x.manual === true, names: x.names.filter((y) => Array.isArray(y) && y.every((z) => typeof z === "string")) }; } catch { /* немає або пошкоджено */ }
      return { owner: QUICK, text: "", manual: false, names: [] };
    }
    const kept = (key) => (key === QUICK ? title.quick : memory().names.find(([x]) => x === key)?.[1] ?? null);
    function rememberQuick(text) {
      title.quick = text;
      try { if (text === null) sessionStorage.removeItem(MEMORY); else sessionStorage.setItem(MEMORY, text); } catch { /* без пам'яті вкладки назва не переживе оновлення */ }
    }
    function remember() {
      const { owner, manual } = title, names = memory().names.filter(([x]) => x !== owner);
      if (owner === QUICK) rememberQuick(manual ? field.value : null);
      else if (manual) names.push([owner, field.value]);
      try {
        if (owner === QUICK && !names.length) localStorage.removeItem(MEMORY);
        else localStorage.setItem(MEMORY, JSON.stringify({ ...(owner !== QUICK && { owner, text: field.value, manual }), names: names.slice(-NAMES) }));
      } catch { /* без пам'яті браузера назва лише не переживе оновлення */ }
    }
    // Калькулятор міг повернути в поле текст минулого разу: згадуємо, для якого вибору його введено.
    function recall() {
      const { owner, text, manual } = memory(), typed = field.value.trim() !== "";
      if (typed && typeof owner === "string" && text === field.value) Object.assign(title, { owner, manual });
      else if (typed) { Object.assign(title, { owner: QUICK, manual: true }); return rememberQuick(field.value); }
      else title.owner = null;
      try { title.quick = sessionStorage.getItem(MEMORY); } catch { /* пам'ять вкладки недоступна */ }
    }
    function named() {
      if (!field || locked) return;
      const next = keyOf(state.project?.id, state.object), from = title.owner;
      if (next !== from) {
        const own = kept(next);
        // Проєкт зник не з волі користувача: введену ним назву лишаємо.
        const stay = title.manual && from !== null && Boolean(state.gone) && next === QUICK;
        title.owner = next;
        if (own !== null && !stay) { title.manual = true; write(own); } else if (!stay) title.manual = false;
      }
      if (!title.manual) write(wanted());
      remember();
    }
    function renewName() {
      if (!field || locked) return;
      title.manual = false;
      write(wanted());
      remember(); draw();
    }
    field?.addEventListener("input", () => { if (writing || locked) return; title.owner ??= QUICK; title.manual = field.value.trim() !== wanted(); remember(); draw(); });

    /* ---------- Вибір ---------- */

    function current() {
      const found = place(), x = found?.site;
      return Object.freeze({
        mode: state.project ? "project" : "quick", locked, project: state.project && Object.freeze({ id: state.project.id, name: state.project.name }), object: wanted(),
        place: x ? { code: x.code, point: x.point, decisions: x.decisions.map(({ id, value }) => ({ id, value })), from: found.from } : state.own
      });
    }
    function tell() {
      const now = current(), key = JSON.stringify(now);
      if (key === sent) return;
      sent = key;
      onChange(now);
    }
    function setOwn(place, linked = false) {
      Object.assign(state, { own: place, ownName: "", ownLinked: linked });
      if (place && usesPlace && typeof VKPlaces !== "undefined") VKPlaces.place(place.code).then((x) => { if (x && state.own === place) { state.ownName = VKPlaces.label(x); draw(); } }).catch(() => {});
    }
    function saveAddress() {
      if (locked) return;
      const { own } = state, params = new URLSearchParams({
        ...(own && { place: own.code, ...(own.point && { point: `${own.point.lat},${own.point.lon}` }), ...(own.decisions.length && { set: own.decisions.map((x) => `${x.id}:${x.value}`).join(";") }), ...(state.project && { own: "1" }) }),
        ...(state.project && { project: state.project.id, ...(state.object && { object: state.object }) })
      });
      history.replaceState(null, "", String(params) ? `#${params}` : location.pathname + location.search);
    }
    // Читає перелік проєктів і вибраний проєкт. Сховище одразу закривається, щоб не заважати іншим вкладкам.
    async function load(id) {
      const own = ++turn;
      let store = null, projects = [], opened = null, failed = false;
      try {
        store = await VKProjects.open();
        projects = await store.listProjects();
        if (id && projects.some((x) => x.id === id)) opened = await store.getProject(id);
      } catch { failed = true; }
      store?.close();
      if (own !== turn) return false;
      // Сховище підвело вже після вибору: вибраного не втрачаємо, але кажемо про це.
      state.stale = Boolean(failed && id && state.project?.id === id);
      if (state.stale) return true;
      Object.assign(state, { ready: true, failed, projects: projects.map(({ id, name }) => ({ id, name })), project: opened?.project ?? null, objects: opened ? objectsOf(opened.project, opened.calculations) : [], missing: Boolean(id && !opened && !failed) });
      if (!state.project) Object.assign(state, { object: "", typing: false });
      return true;
    }
    async function choose(id, wantedObject) {
      Object.assign(state, { news: [], gone: "", lost: false });
      project.setAttribute("aria-busy", "true");
      const done = await load(id);
      if (!done) return false;
      project.removeAttribute("aria-busy");
      if (state.project) state.object = wantedObject;
      return true;
    }
    function apply() { named(); draw(); tell(); }
    async function fromAddress() {
      const { id, object, place, chosen } = readAddress();
      state.typing = false;
      // Місце з картки проєкту далі береться з самого проєкту, а не з посилання: воно могло змінитися.
      setOwn(chosen ? place : null);
      if (!id) { Object.assign(state, { project: null, object: "", objects: [], missing: false }); tell(); }
      if (!await choose(id, object)) return;
      if (id && place && !state.project) setOwn(place, !chosen);
      apply();
    }
    function pickObject(text) {
      const typed = plain(text), same = (x) => x.toLocaleLowerCase("uk") === typed.toLocaleLowerCase("uk");
      // Та сама назва з іншими великими літерами чи пробілами — той самий об'єкт.
      Object.assign(state, { object: state.objects.find((x) => x === text) ?? state.objects.find(same) ?? typed, typing: false, news: [], lost: false });
      saveAddress(); apply(); close(true);
    }

    project.addEventListener("change", async () => {
      state.typing = false;
      if (!await choose(project.value, "")) return;
      saveAddress(); apply();
      // Далі вибирають об'єкт. Якщо вибирати нема з чого, панель уже не потрібна.
      if (!state.objects.length) close(true);
    });
    object.addEventListener("change", () => {
      if (object.value !== NEW) return pickObject(object.value.slice(1));
      state.typing = true; name.value = ""; draw(); name.focus();
    });
    name.addEventListener("change", () => pickObject(name.value));
    name.addEventListener("keydown", (event) => { if (event.key === "Enter") { event.preventDefault(); name.blur(); } else if (event.key === "Escape") { event.preventDefault(); state.typing = false; draw(); object.focus(); } });

    // Що змінилося в тому самому проєкті, доки сторінка була відкрита. Введеного на сторінці це не змінює.
    function changes(before) {
      const site = (x) => (x ? JSON.stringify([x.site.code, x.site.point, x.site.decisions]) : ""), now = place(), out = [];
      if (before.name !== state.project.name) out.push(`Проєкт перейменовано, раніше він називався ${quoted(before.name)}.`);
      if (site(before.place) !== site(now)) out.push(`Місце будівництва в проєкті змінено. ${before.place ? `Раніше було: ${siteLine(before.place.site)}.` : "Раніше його не було задано."}${usesPlace ? " Уже введені параметри лишилися без змін." : ""}`);
      state.lost = state.objects.includes(state.object) ? false : state.lost || before.listed;
      if (before.listed && state.lost) out.push(`Об’єкта ${quoted(state.object)} у проєкті вже немає: його розрахунки перейменовано, перенесено або видалено. На сторінці він лишається вибраним${saves ? " і знову з’явиться в проєкті після збереження" : ""}.`);
      return out;
    }
    const seen = () => state.project && { id: state.project.id, name: state.project.name, place: place(), listed: state.objects.includes(state.object) };
    async function reload() {
      // Доки користувач вибирає проєкт, його вибір важливіший.
      if (locked || !state.ready || project.hasAttribute("aria-busy")) return;
      const before = seen();
      if (!await load(before?.id ?? null)) return;
      if (before && !state.project) Object.assign(state, { gone: before.name, news: [] });
      else if (before && !state.stale) { const found = changes(before); if (found.length) state.news = found; }
      apply();
    }
    if (!locked) {
      // Посилання «До результату» змінюють адресу. Повертаємо вибір, щоб він пережив оновлення сторінки.
      addEventListener("hashchange", () => {
        if (OPENED.test(location.hash)) return;
        const params = new URLSearchParams(location.hash.slice(1));
        if (KNOWN.some((x) => params.has(x))) fromAddress(); else if (state.project || state.own) saveAddress();
      });
      // Проєкт могли створити або змінити в іншій вкладці.
      addEventListener("focus", reload);
      addEventListener("pageshow", (event) => { if (event.persisted) reload(); });
      document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") reload(); });
    }

    const lines = () => (state.project ? [["Проєкт", state.project.name], ["Об’єкт", field ? field.value.trim() : state.object]].filter(([, text]) => text) : []);
    const fileLabel = () => lines().map(([, text]) => plain(text.replace(/[\\/:*?"<>|\u0000-\u001f]/g, " ")).slice(0, 60).trim().replace(/ /g, "_")).filter(Boolean).join("_");
    function show(record) {
      const before = seen();
      Object.assign(state, { ready: true, project: record.project, object: record.object, objects: record.object ? [record.object] : [], gone: record.gone ? record.project.name : "" });
      if (before?.id === record.project.id) { const found = changes({ ...before, listed: false }); if (found.length) state.news = found; } else state.news = [];
      draw();
    }

    draw();
    if (!locked) queueMicrotask(() => { if (field) recall(); fromAddress(); });
    return Object.freeze({ current, lines, fileLabel, renewName, show, reload });
  }

  return Object.freeze({ connect });
})();
