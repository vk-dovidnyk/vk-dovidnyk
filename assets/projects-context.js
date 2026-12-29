// Панель «Контекст розрахунку»: спільний для всіх калькуляторів вибір проєкту, об'єкта й місця будівництва.
// Проєкти лише читаються зі сховища assets/projects.js. Власних записів у ньому панель не робить, до мережі не звертається.
// Увесь введений текст виводиться через textContent, а не як розмітка.
//
// connect(spec) малює панель у <section id="projectContext"> і повертає контекст. spec:
//   page          стала назва сторінки: під нею в цій вкладці пам'ятається змінена вручну назва для звіту
//   saves         чи вміє калькулятор зберігати в «Проєкти»
//   usesPlace     чи бере методика щось із місця будівництва
//   reportField   ID поля з назвою об'єкта для звіту, якщо воно є
//   onChange(x)   вибір, місце або дані проєкту змінилися; x — те саме, що current()
// Контекст:
//   current()     { mode: "quick" | "project", locked, project: { id, name } | null, object, place }
//                 place: { code, point, decisions: [{ id, value }], from: "object" | "project" | "own" } | null
//   lines()       рядки для звіту: [["Проєкт", …], ["Об’єкт", …]]; без проєкту порожньо
//   fileLabel()   те саме для назви файла, без недозволених символів і пробілів: частина браузерів сама міняє їх на «_»
//   renewName()   поле назви для звіту знову заповнюється саме (після «Скинути» чи «Показати приклад»)
//   show(x)       відкрито збережений розрахунок або чернетку: { project, object } беруться із запису й тут не змінюються
//   reload()      перечитати проєкти, наприклад після збереження
//
// Вибір живе в адресі після #, тому переживає оновлення сторінки й на сервер не надсилається.
const VKProjectContext = (() => {
  "use strict";

  const OPENED = /^#(calculation|draft|compare)\b/, NEW = "+", KNOWN = ["place", "project", "object"];
  const el = (tag, props = {}, ...children) => { const node = Object.assign(document.createElement(tag), props); node.append(...children.filter(Boolean)); return node; };
  const quoted = (text) => `«${text}»`;
  const plain = (text) => text.replace(/\s+/g, " ").trim();
  const samePoint = (a, b) => (!a && !b) || Boolean(a && b && a.lat === b.lat && a.lon === b.lon);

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
  function readAddress() {
    const params = new URLSearchParams(OPENED.test(location.hash) ? "" : location.hash.slice(1)), code = params.get("place");
    const [lat, lon] = (params.get("point") ?? "").split(",").map(Number), id = params.get("project");
    return {
      id, object: id ? plain(params.get("object") ?? "") : "",
      place: code ? {
        code, point: params.has("point") && Number.isFinite(lat) && Number.isFinite(lon) ? { lat, lon } : null, from: "own",
        decisions: (params.get("set") ?? "").split(";").filter((x) => x.includes(":")).map((x) => ({ id: x.slice(0, x.indexOf(":")), value: x.slice(x.indexOf(":") + 1) }))
      } : null
    };
  }

  function connect({ page, saves = false, usesPlace = false, reportField = null, onChange = () => {} }) {
    const root = document.getElementById("projectContext"), field = reportField && document.getElementById(reportField), locked = OPENED.test(location.hash), MEMORY = `vk-report-name:${page}`;
    // own — місце з адреси, яке не належить вибраному проєкту: його вибрали на карті.
    const state = { ready: false, failed: false, missing: false, projects: [], project: null, object: "", objects: [], own: null, typing: false };
    let turn = 0, sent = null, manual = false, filled = "";

    /* ---------- Панель ---------- */

    const project = el("select", { id: "contextProject", autocomplete: "off" }), object = el("select", { id: "contextObject", autocomplete: "off" }), name = el("input", { id: "contextNewObject", autocomplete: "off", placeholder: "Наприклад, Будівля 1" });
    const fieldOf = (input, label) => el("div", { className: "field" }, el("label", { htmlFor: input.id }, label), input);
    const objectField = fieldOf(object, "Об’єкт"), nameField = fieldOf(name, "Назва нового об’єкта"), card = el("a", { className: "small" }), info = el("div", { id: "contextInfo", className: "context-info" }), report = el("div", { id: "contextReport", className: "context-info" });
    info.setAttribute("role", "status");
    root.classList.add("context-panel");
    root.replaceChildren(el("h2", {}, "Контекст розрахунку"), fieldOf(project, "Проєкт"), objectField, nameField, card, info, report);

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

    function describe() {
      if (state.failed) return [line("Проєкти зараз недоступні: браузер не дав відкрити сховище. Швидкий розрахунок працює як звичайно.")];
      if (!state.ready) return [];
      const out = [];
      if (state.missing) out.push(line("Проєкту з цієї адреси в цьому браузері немає. Можливо, його видалено або він на іншому пристрої."));
      if (!state.project) return state.projects.length || locked ? out : [...out, line("Проєктів ще немає. ", el("a", { href: cardUrl() }, "Створити проєкт"))];
      const found = place(), site = found && `${VKProjects.siteText(found.site)}${found.site.point ? `, точка ${VKProjects.coordinates(found.site.point)}` : ""}`;
      out.push(line(el("strong", {}, state.project.name), state.object && " → ", state.object && el("strong", {}, state.object), ". ",
        found ? `Місце будівництва: ${site} (${found.from === "object" ? "власне місце об’єкта" : "місце проєкту"}).`
          : !usesPlace ? "Місце будівництва не задано."
          : state.own ? "У проєкті місце будівництва не задано, тому діє місце, вибране на карті."
          : "Місце будівництва не задано. Параметри, що залежать від місця, не підставлено, а вже введені лишилися без змін."));
      if (locked) out.push(line("Проєкт і об’єкт узято зі збереженого запису. Щоб вибрати інші, натисніть «Зберегти як новий розрахунок»."));
      else if (!saves) out.push(line("Цей калькулятор ще не зберігає розрахунків у «Проєкти». Вибір діє на цій сторінці та в тому, що ви з неї друкуєте чи завантажуєте."));
      else if (state.object && !state.objects.includes(state.object)) out.push(line("Новий об’єкт з’явиться в проєкті після збереження розрахунку."));
      return out;
    }
    function draw() {
      const { objects } = state, chosen = state.project;
      root.hidden = locked && !chosen;
      root.classList.toggle("quick-context", !chosen);
      fill(project, [["", "Швидкий розрахунок — без проєкту"], ...(locked && chosen ? [[chosen.id, chosen.name]] : state.projects.map((x) => [x.id, x.name]))], chosen?.id ?? "");
      project.disabled = locked || !state.ready || state.failed;
      objectField.hidden = !chosen;
      fill(object, [["", "Без об’єкта"], ...[...objects, ...(state.object && !objects.includes(state.object) ? [state.object] : [])].map((x) => [`=${x}`, x]), ...(locked ? [] : [[NEW, "Новий об’єкт…"]])], state.typing ? NEW : state.object && `=${state.object}`);
      object.disabled = locked;
      nameField.hidden = !chosen || !state.typing;
      name.maxLength = VKProjects.LIMITS.name;
      card.hidden = !chosen; card.href = cardUrl(); card.textContent = "Картка проєкту";
      put(info, describe());
      const text = field?.value.trim() ?? "";
      put(report, !locked && chosen && manual && state.object && text !== state.object ? [line(text ? `У звіті інша назва об’єкта: ${quoted(text)}, її введено вручну. ` : "Назву об’єкта зі звіту прибрано вручну. ", el("button", { type: "button", className: "link", onclick: renewName }, `Узяти ${quoted(state.object)}`))] : []);
    }

    /* ---------- Назва об'єкта у звіті ---------- */

    // Поле заповнюється саме, доки користувач не змінить його. Прив'язку до об'єкта проєкту текст у полі не змінює.
    const wanted = () => (state.project ? state.object : "");
    let writing = false;
    function write(text) {
      if (field.value === text) return;
      writing = true;
      field.value = text;
      field.dispatchEvent(new Event("input", { bubbles: true }));
      writing = false;
    }
    function remember() {
      try { if (state.project) sessionStorage.setItem(MEMORY, JSON.stringify({ manual, text: field.value })); else sessionStorage.removeItem(MEMORY); } catch { /* без пам'яті вкладки назва лише не переживе оновлення */ }
    }
    function named() {
      if (!field || locked) return;
      // Текст, введений ще до вибору об'єкта, теж ручний.
      if (!manual) manual = field.value.trim() !== "" && field.value !== filled && field.value !== wanted();
      if (!manual) write(filled = wanted());
      remember();
    }
    function renewName() {
      if (!field || locked) return;
      manual = false;
      write(filled = wanted());
      remember(); draw();
    }
    function recall() {
      let stored = null;
      try { stored = JSON.parse(sessionStorage.getItem(MEMORY)); } catch { /* немає або пошкоджено */ }
      if (typeof stored?.text !== "string") return;
      manual = stored.manual === true;
      if (manual) write(stored.text); else filled = stored.text;
    }
    field?.addEventListener("input", () => { if (writing || locked) return; manual = field.value.trim() !== wanted(); remember(); draw(); });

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
      // Перше повідомлення «проєкту й місця немає» калькулятору нічого не додає.
      const idle = sent === null && now.mode === "quick" && !now.place;
      sent = key;
      if (!idle) onChange(now);
    }
    function saveAddress() {
      if (locked) return;
      const { own } = state, params = new URLSearchParams({
        ...(own && { place: own.code, ...(own.point && { point: `${own.point.lat},${own.point.lon}` }), ...(own.decisions.length && { set: own.decisions.map((x) => `${x.id}:${x.value}`).join(";") }) }),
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
      // Сховище підвело вже після вибору: вибраного не втрачаємо.
      if (failed && id && state.project?.id === id) return true;
      Object.assign(state, { ready: true, failed, projects: projects.map(({ id, name }) => ({ id, name })), project: opened?.project ?? null, objects: opened ? objectsOf(opened.project, opened.calculations) : [], missing: Boolean(id && !opened && !failed) });
      if (!state.project) Object.assign(state, { object: "", typing: false });
      return true;
    }
    async function choose(id, wantedObject, own) {
      state.own = own;
      project.setAttribute("aria-busy", "true");
      const done = await load(id);
      if (!done) return false;
      project.removeAttribute("aria-busy");
      if (state.project) {
        state.object = wantedObject;
        // Посилання з картки проєкту несе і його місце. Воно не «вибране на карті», тому далі береться з проєкту.
        const site = place()?.site;
        if (own && site && site.code === own.code && samePoint(site.point, own.point)) state.own = null;
      }
      return true;
    }
    function apply() { named(); draw(); tell(); }
    async function fromAddress() {
      const { id, object, place } = readAddress();
      state.typing = false;
      if (!id) { state.own = place; Object.assign(state, { project: null, object: "", objects: [], missing: false }); tell(); }
      if (await choose(id, object, place)) apply();
    }
    function pickObject(text) {
      const typed = plain(text), same = (x) => x.toLocaleLowerCase("uk") === typed.toLocaleLowerCase("uk");
      // Та сама назва з іншими великими літерами чи пробілами — той самий об'єкт.
      Object.assign(state, { object: state.objects.find((x) => x === text) ?? state.objects.find(same) ?? typed, typing: false });
      saveAddress(); apply();
    }

    project.addEventListener("change", async () => {
      state.typing = false;
      if (await choose(project.value, "", state.own)) { saveAddress(); apply(); }
    });
    object.addEventListener("change", () => {
      if (object.value !== NEW) return pickObject(object.value.slice(1));
      state.typing = true; name.value = ""; draw(); name.focus();
    });
    name.addEventListener("change", () => pickObject(name.value));
    name.addEventListener("keydown", (event) => { if (event.key === "Enter") { event.preventDefault(); name.blur(); } else if (event.key === "Escape") { state.typing = false; draw(); object.focus(); } });

    async function reload() {
      if (locked || !state.ready) return;
      if (await load(state.project?.id ?? null)) apply();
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
    }

    const lines = () => (state.project ? [["Проєкт", state.project.name], ["Об’єкт", field ? field.value.trim() : state.object]].filter(([, text]) => text) : []);
    const fileLabel = () => lines().map(([, text]) => plain(text.replace(/[\\/:*?"<>|\u0000-\u001f]/g, " ")).slice(0, 60).trim().replace(/ /g, "_")).filter(Boolean).join("_");
    function show(record) {
      Object.assign(state, { ready: true, project: record.project, object: record.object, objects: record.object ? [record.object] : [] });
      draw();
    }

    draw();
    if (!locked) queueMicrotask(() => { if (readAddress().id) recall(); fromAddress(); });
    return Object.freeze({ current, lines, fileLabel, renewName, show, reload });
  }

  return Object.freeze({ connect });
})();
