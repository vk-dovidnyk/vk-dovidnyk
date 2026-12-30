// Спільна частина калькуляторів у «Проєктах»: панель проєкту, вікно збереження, чернетки, конфлікт вкладок,
// аварійний файл і порівняння в ізольованій копії сторінки. Формул і полів окремих калькуляторів тут немає.
// Увесь введений текст виводиться через textContent, а не як розмітка.
//
// connect(spec, host): spec описує калькулятор, host дає доступ до його сторінки.
//   spec.calculatorId, title        ID у сховищі та назва, якщо ділянки без назв
//   spec.segmentField               ID поля з назвою ділянки
//   spec.versionChanges             зміни, від яких могли змінитися числа: [{ calcVersion, methodVersion, text }]
//   spec.values                     величини для порівняння: [[ключ у results, назва, абсолютний допуск, множник для показу]]
//   spec.addedLater                 величини, яких немає в старих записах
//   spec.toItem(record, host), toRecord(item)   запис відомості ↔ ділянка знімка
//   spec.usedDatasets(items), summaryOf(items)  набори даних і головний результат
//   spec.table                      стовпці таблиці: [[назва, одиниця, (ділянка) => текст]]
// Необов'язкове:
//   spec.dataVersion                версія структури даних калькулятора (adapterDataVersion)
//   spec.snapshotExtras(items, host) спільні для редакції поля знімка: паспорти методики, джерела
//   spec.resultRequired             без результату вікно збереження лише пояснює, чого бракує, і не пропонує додати ділянку
//   spec.live                       окремої відомості немає: усі записи завжди відкриті у формі, тому host має setRecords(records) і keepSaved(false)
//   spec.problem(items, host)       чому таку відомість ще не можна зберегти; порожній рядок — можна
//   spec.words                      як називати ділянку і відомість, див. WORDS
//   host.showProject({ project, labels })  проєкт відкрито: сторінка може показати місце будівництва
//   spec.reasonsOf(item, host)      чому збережені числа могли розійтися, крім змін версії калькулятора
//   host.recalculate(item)          перераховує збережений запис чистою функцією, тому ізольована копія сторінки не потрібна: { ok, unsupported, results, checks, status }.
//                                   Тоді порівняння виконується за кожного відкриття, а сторінка й далі показує збережені числа, доки користувач не візьме поточних
//   host.context                    панель «Контекст розрахунку» (assets/projects-context.js): вибрані на ній проєкт і об'єкт пропонуються у вікні збереження
//   host.suggestedObject()          назва об'єкта, якою заповнити вікно збереження
const VKProjectCalculator = (() => {
  "use strict";

  const RELATIVE = 1e-9;
  // Чи відкрито чернетку в іншій вкладці: true — так, false — ні, null — браузер не вміє цього перевірити.
  const draftActivity = async (draftId) => { const active = await VKProjects.activeDrafts().catch(() => null); return active && active.has(draftId); };
  const DRAFT_OPENED = "Чернетку зараз відкрито в іншій вкладці, тому її не змінено. Збережіть там зміни або закрийте ту вкладку й повторіть.";
  const DRAFT_UNCHECKED = "Цей браузер не дає перевірити, чи чернетку відкрито в іншій вкладці.";
  // Відкриття прихованої копії може завмерти через зв'язок або браузер, тому друга спроба починається вже через 10 секунд.
  const COMPARE_TIMEOUT = 20000, COMPARE_LOADS = [10000, COMPARE_TIMEOUT], COMPARE_BATCH = 50, DRAFT_DELAY = 800;


  const WORDS = { one: "ділянка", few: "ділянки", many: "ділянок", title: "Ділянка", whole: "всю відомість", home: "звичайної відомості", unchanged: "Числа у відомості не змінилися" };
  const versionParts = (version) => version.split(".").map(Number);
  const isNewer = (a, b) => { const x = versionParts(a), y = versionParts(b), i = x.findIndex((v, k) => v !== y[k]); return i >= 0 && x[i] > y[i]; };
  const changesSince = (changes, version, current) => changes.filter((x) => isNewer(x.calcVersion, version) && !isNewer(x.calcVersion, current)).map((x) => x.text);

  const versionOf = ({ dataVersion }) => dataVersion ? { adapterDataVersion: dataVersion } : {};
  const textOf = (value) => value === undefined || value === null ? "" : String(value);
  const textOrNull = (value) => value === undefined || value === null ? null : String(value);
  const numberOrNull = (value) => Number.isFinite(value) ? value : null;

  /* ---------- Порівняння зі збереженим ---------- */

  const sameNumber = (a, b, absolute) => a === b || (a !== null && b !== null && Math.abs(a - b) <= Math.max(absolute, RELATIVE * Math.max(Math.abs(a), Math.abs(b))));

  // Перевірки зіставляються за сталим id, а де його немає, за порядком.
  function pairChecks(before, now) {
    if (![...before, ...now].every((x) => x.id)) return Array.from({ length: Math.max(before.length, now.length) }, (_, i) => [before[i], now[i]]);
    return [...before.map((a) => [a, now.find((b) => b.id === a.id)]), ...now.filter((b) => !before.some((a) => a.id === b.id)).map((b) => [undefined, b])];
  }

  function compareItem(item, now, host, spec) {
    const base = { itemId: item.itemId, title: item.title, savedVersion: item.calcVersion, values: [], checks: [], reasons: [], message: "" };
    if (!item.inputs) return { ...base, state: "unavailable", message: "Порівняння недоступне: бракує вихідних даних." };
    if (!item.results) return { ...base, state: "unavailable", message: "Порівняння недоступне: у цій версії зберігалися округлені значення." };
    if (now.unsupported.length) return { ...base, state: "unsupported", message: `Лише перегляд: поточна версія не приймає полів ${now.unsupported.map(host.fieldLabel).join(", ")}.` };
    if (!now.ok) return { ...base, state: "error", message: `Поточна версія не дає результату: ${now.status}` };
    // Порожній перелік reasons означає «Причину не вказано».
    // Число, якого старий запис не мав, не є розбіжністю.
    const values = spec.values.filter(([key, , absolute]) => !(spec.addedLater.includes(key) && item.results[key] === null) && !sameNumber(item.results[key], now.results[key], absolute))
      .map(([key, label, , scale = 1]) => ({ key, label, before: item.results[key] && item.results[key] * scale, after: now.results[key] && now.results[key] * scale }));
    const title = (x) => x ? x.title : "перевірки не було", checks = [];
    let wording = item.checks.length === now.checks.length && item.status !== now.status;
    for (const [a, b] of pairChecks(item.checks, now.checks)) {
      if (!a || !b || a.cls !== b.cls || a.title !== b.title) checks.push({ label: (a ?? b).label, before: title(a), after: title(b) });
      else if (a.label !== b.label || a.detail !== b.detail || a.source !== b.source) wording = true;
    }
    if (!values.length && !checks.length) return { ...base, state: wording ? "wording" : "same", message: wording ? "Змінено формулювання." : "" };
    const reasons = [...(item.calcVersion ? changesSince(spec.versionChanges, item.calcVersion, host.CALC_VERSION) : []), ...(spec.reasonsOf?.(item, host) ?? [])];
    return { ...base, state: "different", values, checks, reasons };
  }

  // Прихована ізольована копія сторінки. Дозволено лише виконання її коду: ні сховища, ні форми, ні навігації.
  // Режим вмикають разом ?compare і #compare. Параметр потрібен ще й тому, що браузер може не відкрити всередині сторінки ту саму адресу.
  async function calculateIsolated(items, { calculatorId, ...spec }) {
    const nonce = VKProjects.newId(), out = [];
    let frame = null;
    const create = () => {
      frame?.remove();
      frame = document.createElement("iframe");
      frame.setAttribute("sandbox", "allow-scripts");
      frame.hidden = true;
      frame.title = "Порівняння чисел";
      frame.src = location.pathname + "?compare#compare";
    };
    const wait = (start, limit = COMPARE_TIMEOUT) => new Promise((resolve, reject) => {
      const timer = setTimeout(() => finish(reject, new Error("Порівняння не вдалося: немає відповіді.")), limit);
      const finish = (done, value) => { clearTimeout(timer); removeEventListener("message", receive); done(value); };
      const receive = (event) => {
        if (event.source === frame.contentWindow && VKProjects.isCompareMessage("result", calculatorId, event.data) && event.data.nonce === nonce) finish(resolve, event.data);
      };
      addEventListener("message", receive);
      start(() => finish(resolve));
    });
    try {
      for (const [i, limit] of COMPARE_LOADS.entries()) {
        create();
        try { await wait((ready) => { frame.onload = ready; document.body.append(frame); }, limit); break; } catch (error) { if (i === COMPARE_LOADS.length - 1) throw error; }
      }
      for (let i = 0; i < items.length; i += COMPARE_BATCH) {
        const part = items.slice(i, i + COMPARE_BATCH);
        const answer = await wait(() => frame.contentWindow.postMessage({ type: "vk-compare", protocol: 1, nonce, ...versionOf(spec), items: part.map(({ itemId, inputs }) => ({ itemId, inputs })) }, "*"));
        if (answer.items.length !== part.length || answer.items.some((x, k) => x.itemId !== part[k].itemId)) throw new Error("Порівняння не вдалося: неповна відповідь.");
        out.push(...answer.items);
      }
      return new Map(out.map((x) => [x.itemId, x]));
    } finally { frame.remove(); }
  }

  // Бік ізольованої копії: рахує надіслані ділянки по одній і повертає лише числа й висновки.
  function answerComparisons(host, spec) {
    let nonce = null;
    addEventListener("message", ({ source, data }) => {
      if (source !== parent || !VKProjects.isCompareMessage("request", spec.calculatorId, data) || (nonce !== null && data.nonce !== nonce)) return;
      nonce = data.nonce;
      const items = data.items.map(({ itemId, inputs }) => {
        const unsupported = host.restoreInputs(inputs), result = host.result(), item = result && spec.toItem(result, host);
        return { itemId, ok: !!item && !unsupported.length, unsupported, results: item?.results ?? null, checks: item?.checks ?? [], status: item?.status ?? host.statusText() };
      });
      parent.postMessage({ type: "vk-compare-result", protocol: 1, nonce, calcVersion: host.CALC_VERSION, methodVersion: host.METHOD_VERSION, items }, "*");
    });
  }

  /* ---------- Перехідник ---------- */

  function createAdapter(host, editor, spec) {
    return Object.freeze({
      calculatorId: spec.calculatorId,
      // Уся відомість і форма разом із незавершеною ділянкою.
      captureDraft: () => ({ calculatorId: spec.calculatorId, ...versionOf(spec), items: editor.items(), editing: { itemId: host.editingKey(), inputs: host.captureInputs(), changed: host.formChanged() } }),
      // Повертає назви полів, які не вдалося відновити.
      restoreDraft({ items, editing }) {
        if (spec.live) { editor.setItems(items); host.startEditing(editing.itemId, true); return []; }
        host.stopEditing();
        host.markFormClean();
        editor.setItems(items);
        if (editing.itemId !== null) host.startEditing(editing.itemId, true);
        const rejected = host.restoreInputs(editing.inputs);
        if (!editing.changed) host.markFormClean();
        return rejected.map(host.fieldLabel);
      },
      createSnapshot() {
        const items = editor.items();
        return {
          snapshotVersion: 1, calculatorId: spec.calculatorId, ...versionOf(spec), ...spec.snapshotExtras?.(items, host), calcVersion: host.CALC_VERSION, methodVersion: host.METHOD_VERSION,
          datasets: spec.usedDatasets(items), summary: spec.summaryOf(items),
          table: { columns: spec.table.map(([title, unit]) => ({ title, unit })), rows: items.map((x) => spec.table.map(([, , value]) => value(x) ?? "—")) }, items
        };
      },
      // Знімок, форма й відомість не змінюються.
      async compareWithCurrent(snapshot) {
        const ready = snapshot.items.filter((x) => x.inputs && x.results), now = !ready.length ? new Map() : host.recalculate ? new Map(await Promise.all(ready.map(async (x) => [x.itemId, await host.recalculate(x)]))) : await calculateIsolated(ready, spec);
        return { calcVersion: host.CALC_VERSION, methodVersion: host.METHOD_VERSION, items: snapshot.items.map((x) => compareItem(x, now.get(x.itemId), host, spec)) };
      }
    });
  }

  /* ---------- Сторінка ---------- */

  const $ = (id) => document.getElementById(id);
  // Діти-рядки додаються як текст, тому введені чи відкриті з файла назви не стають розміткою.
  const el = (tag, props = {}, ...children) => { const node = Object.assign(document.createElement(tag), props); node.append(...children.filter((x) => x !== null && x !== "")); return node; };
  const button = (text, onclick, primary = false) => el("button", { type: "button", className: primary ? "btn primary" : "btn", onclick }, text);
  const when = (date) => new Date(date).toLocaleString("uk-UA", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
  const quoted = (text) => `«${text}»`;
  const addressOf = (kind, id) => `#${kind}=${id}`;
  const projectLink = (project, text) => el("a", { href: `../projects.html#project=${project.id}` }, text);

  // Вікно збереження однакове для всіх калькуляторів. Це сталий текст: даних користувача в ньому немає.
  const DIALOG = `<dialog class="dialog" id="saveDialog" aria-labelledby="saveTitle"><form id="saveForm" novalidate>
<h2 id="saveTitle">Зберегти в проєкт</h2>
<p class="small" id="saveContent"></p>
<div class="dialog-note" id="savePending" hidden><p id="savePendingText"></p><button class="btn" type="button" id="savePendingAdd"></button></div>
<div class="dialog-fields" id="saveFields">
<div class="field"><label for="saveProject">Проєкт</label><select id="saveProject"></select></div>
<div class="field" id="saveProjectNameField"><label for="saveProjectName">Назва нового проєкту</label><input id="saveProjectName" autocomplete="off"></div>
<div class="field"><label for="saveCalculationTitle">Назва розрахунку</label><input id="saveCalculationTitle" autocomplete="off"></div>
<div class="field half"><label for="saveObject">Об’єкт, необов’язково</label><input id="saveObject" list="saveObjects" placeholder="Наприклад, Будинок 1" autocomplete="off"><datalist id="saveObjects"></datalist></div>
<div class="field half"><label for="saveSystem">Система, необов’язково</label><input id="saveSystem" list="saveSystems" placeholder="Наприклад, В1" autocomplete="off"><datalist id="saveSystems"></datalist></div>
</div>
<div class="field"><label for="saveComment">Коментар до редакції, необов’язково</label><input id="saveComment" autocomplete="off"></div>
<div class="dialog-error" id="saveError" role="alert" hidden></div>
<div class="actions"><button class="btn primary" type="submit" id="saveSubmit">Зберегти</button><button class="btn" type="button" id="saveCancel">Скасувати</button></div>
</form></dialog>`;

  function connect(spec, host) {
    if (host.COMPARE_MODE) { answerComparisons(host, spec); return null; }
    document.body.insertAdjacentHTML("beforeend", DIALOG);
    const words = spec.words ?? WORDS, count = (n) => `${n} ${n % 10 === 1 && n % 100 !== 11 ? words.one : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? words.few : words.many}`;

    // calculation === null: звичайна відомість або чернетка, з якої ще немає збереженої редакції.
    const state = { project: null, calculation: null, revision: null, baseItems: [], items: [], draftId: VKProjects.newId(), labels: { title: "", object: "", system: "" }, draftSavedAt: null, draftError: "", changeNo: 0, writtenNo: 0, drafts: [], openedElsewhere: false, stopped: "", notice: "", confirmDraft: null, ready: false, leaving: false };
    const itemByRecord = new WeakMap();
    let storePromise = null, lock = null, draftTimer = 0, draftWork = Promise.resolve();

    const itemOf = (record) => { if (!itemByRecord.has(record)) itemByRecord.set(record, spec.toItem(record, host)); return itemByRecord.get(record); };
    const editor = {
      items() {
        if (host.PROJECT_MODE && !spec.live) return state.items;
        // Звичайна відомість щоразу читається заново; у пошкодженій копії ID могли повторитися.
        const seen = new Set();
        return host.getHistory().map((x) => { const item = spec.toItem(x, host); if (seen.has(item.itemId)) item.itemId = VKProjects.newId(); seen.add(item.itemId); return item; });
      },
      setItems(items) {
        if (spec.live) return host.setRecords(items.map(spec.toRecord));
        state.items = items;
        host.projectSheet.records = items.map((x) => { const record = spec.toRecord(x); itemByRecord.set(record, x); return record; });
        host.renderHistory();
      }
    };
    const adapter = createAdapter(host, editor, spec);
    if (host.projectSheet) host.projectSheet.save = (records) => editor.setItems(records.map(itemOf));

    // Проєкт і об'єкт відкритого запису: їх показують панель контексту й сама сторінка.
    function showProject(project, labels) { host.context?.show({ project, object: labels.object }); host.showProject?.({ project, labels }); }
    // Картку проєкту могли змінити в іншій вкладці, доки розрахунок відкрито. Оновлюємо лише назву, об'єкт і місце; збереженого та введеного це не чіпає.
    let refreshing = false;
    async function refreshProject() {
      if (!state.project || state.leaving || refreshing || busy || dialog.open) return;
      const { project: before, calculation, labels } = state;
      refreshing = true;
      try {
        let found = null;
        try { found = await (await openStore()).getProject(before.id); } catch (error) { if (error.code !== "not-found") return; }
        if (state.project !== before || busy) return;
        if (!found || found.project.trashedAt) return host.context?.show({ project: before, object: labels.object, gone: true });
        const now = found.calculations.find((x) => x.id === calculation?.id), { title, object, system } = now ?? labels, key = (x, y) => JSON.stringify([x.name, x.site, x.objectSites, y.title, y.object, y.system]);
        host.context?.show({ project: before, object: labels.object });
        if (key(before, labels) === key(found.project, { title, object, system })) return;
        Object.assign(state, { project: found.project, labels: { title, object, system } });
        showProject(state.project, state.labels);
        render();
      } finally { refreshing = false; }
    }

    const openStore = () => storePromise ??= VKProjects.open({
      onBlocked: (message) => { state.notice = message; render(); },
      onVersionChange: flushDraft,
      onClosed: (message) => { state.stopped = message; storePromise = null; render(); }
    }).catch((error) => { storePromise = null; throw error; });

    // Ділянку з пошкодженим символом порівняти не можна: вважаємо її зміненою, а символ замінить сховище.
    const differs = (a, b) => { try { return VKProjects.canonicalJson(a) !== VKProjects.canonicalJson(b); } catch { return true; } };
    const sheetChanged = () => { const items = editor.items(); return items.length !== state.baseItems.length || items.some((x, i) => x !== state.baseItems[i] && differs(x, state.baseItems[i])); };
    const unsaved = () => host.PROJECT_MODE && state.ready && (sheetChanged() || host.formChanged());

    /* ----- Чернетка ----- */

    const draftNow = () => ({
      draftId: state.draftId, calculationId: state.calculation?.id ?? null, projectId: state.project?.id ?? null,
      calculationTitle: state.labels.title, object: state.labels.object, system: state.labels.system, baseRevisionId: state.revision?.id ?? null, ...adapter.captureDraft()
    });
    // Записи чернетки йдуть один за одним. Якщо всі зміни скасовано, чернетка вкладки зникає.
    // Сховище відповідає лише після завершення транзакції, тому draftSavedAt і writtenNo — це останній підтверджений стан.
    function writeDraft() {
      clearTimeout(draftTimer);
      draftTimer = 0;
      return draftWork = draftWork.then(async () => {
        if (!state.ready || state.stopped) return;
        try {
          const store = await openStore(), changeNo = state.changeNo;
          if (unsaved() || !state.calculation) state.draftSavedAt = (await store.saveDraft(draftNow())).savedAt;
          else if (state.draftSavedAt) { await store.discardDraft(state.draftId); state.draftSavedAt = null; }
          state.draftError = "";
          state.writtenNo = changeNo;
        } catch (error) { state.draftError = explain(error); }
        render();
      });
    }
    const draftWritten = () => state.changeNo === state.writtenNo;
    // Викликати, коли зміни вже не можна відкладати: вкладку приховують, закривають або база оновлюється.
    function flushDraft() { return draftTimer ? writeDraft() : draftWork; }
    function changed() {
      if (!host.PROJECT_MODE || !state.ready) return;
      state.notice = "";
      state.changeNo++;
      clearTimeout(draftTimer);
      draftTimer = setTimeout(writeDraft, DRAFT_DELAY);
      render();
    }

    // Помилка в ділянці називає її номер, інакше незрозуміло, де виправляти.
    function explain(error) {
      const row = /items\[(\d+)\]/.exec(error?.details?.path ?? "");
      return row ? `${words.title} ${Number(row[1]) + 1}. ${error.message}` : error instanceof VKProjects.ProjectsError ? error.message : `Несподівана помилка: ${error?.message ?? error}`;
    }

    async function saveRecoveryFile() {
      const draft = { ...draftNow(), draftVersion: 1, createdAt: new Date().toISOString(), savedAt: new Date().toISOString() };
      if (!draft.calculationTitle) draft.calculationTitle = $("saveCalculationTitle").value.trim() || suggestedTitle();
      const file = await VKProjects.recoveryFile({ draft, project: state.project }), url = URL.createObjectURL(file.blob);
      const link = el("a", { href: url, download: file.name });
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      return `Сформовано файл «${file.name}», браузер почав завантаження. Перевірте, чи він з’явився у ваших завантаженнях.`;
    }
    const recoveryButton = (show) => button("Зберегти аварійний файл", () => saveRecoveryFile().then(show, (error) => show(explain(error))));

    /* ----- Панель проєкту ----- */

    function statusText() {
      const time = state.draftSavedAt && new Date(state.draftSavedAt).toLocaleTimeString("uk-UA", { hour: "2-digit", minute: "2-digit" });
      if (state.draftError) return `Чернетку не записано. ${state.draftError}` + (time ? ` Останній вдалий запис о ${time}.` : "");
      // «Записано» пишемо, лише коли підтверджений запис містить останню зміну.
      const pending = !draftWritten(), earlier = time ? ` Попередній запис о ${time}.` : "";
      const saved = pending ? (state.stopped ? " Останні зміни в чернетку не записано." : " Записую чернетку…") + earlier : time ? ` Чернетку записано о ${time}.` : "";
      if (!state.calculation) return "Це чернетка: збереженої редакції ще немає." + saved;
      if (sheetChanged()) return "Є незбережені зміни." + saved;
      return host.formChanged() ? "Ділянку у формі змінено, але до відомості не внесено." + saved : "Незбережених змін немає.";
    }
    const line = (className, ...children) => el("p", { className }, ...children);

    function render() {
      if (!host.PROJECT_MODE) return;
      const { project, calculation, revision, labels } = state, bar = $("projectBar");
      bar.hidden = false;
      $("saveToProject").disabled = !state.ready;
      if (!project) return bar.replaceChildren(line("", state.notice || "Відкриваю розрахунок…"), ...(state.notice ? [el("div", { className: "actions" }, ...(state.confirmDraft ? [button("Інші вкладки закрито, продовжити", state.confirmDraft, true)] : []), leave())] : []));
      const place = [labels.object && `об’єкт ${labels.object}`, labels.system && `система ${labels.system}`].filter(Boolean).join(", ");
      const head = el("div", { className: "project-name" },
        el("p", { className: "small" }, "Проєкт ", projectLink(project, quoted(project.name))),
        el("h2", {}, labels.title || "Розрахунок без назви"),
        line("small", revision ? `Редакція ${revision.number} від ${when(revision.createdAt)}` : "Чернетка", place && ` · ${place}`));
      const unsavedNow = unsaved();
      const status = line("project-status" + (state.draftError ? " bad" : unsavedNow ? " warn" : ""), statusText());
      status.setAttribute("role", "status");
      const actions = el("div", { className: "actions" });
      if (state.stopped) actions.append(button("Оновити сторінку", () => { state.leaving = draftWritten(); location.reload(); }, true), ...(unsavedNow ? [recoveryButton(notify)] : []));
      else {
        const save = button(calculation ? "Зберегти зміни" : "Зберегти в проєкт", () => openDialog(calculation ? "revision" : "new"), true);
        save.disabled = !!calculation && !unsavedNow;
        actions.append(save);
        if (calculation) actions.append(button("Зберегти як новий розрахунок", () => openDialog("copy")));
        if (state.draftError) actions.append(recoveryButton(notify));
      }
      actions.append(leave());
      const notes = [state.stopped, state.notice, !state.stopped && state.openedElsewhere && "Цей розрахунок відкрито ще в одній вкладці. Якщо там збережуть нову редакцію, свої зміни тут можна буде зберегти лише як новий розрахунок."].filter(Boolean).map((x) => line("project-note", x));
      // Без видимих змін панель не чіпаємо, щоб не збивати фокус клавіатури й не повторювати озвучення.
      const next = el("section", {}, head, status, ...notes, ...draftNotes(), actions);
      if (next.innerHTML !== bar.innerHTML) bar.replaceChildren(...next.childNodes);
    }
    const leave = () => button(`Повернутися до ${words.home}`, leaveProject);
    function notify(message) { state.notice = message; render(); }

    // Чернетки, що лишилися після закриття чи збою. Чернетку з іншої відкритої вкладки не чіпаємо.
    function draftNotes() {
      return state.drafts.map((x) => {
        const text = `Є незбережена чернетка від ${when(x.savedAt)}: ${count(x.itemCount)}${x.unfinishedItem ? " і незавершена ділянка у формі" : ""}.` + (x.active === null ? ` ${DRAFT_UNCHECKED} Спершу закрийте інші вкладки цього проєкту.` : "");
        return el("div", { className: "project-note draft" }, el("p", {}, text), el("div", { className: "actions" },
          button("Продовжити чернетку", () => continueDraft(x.draftId)), button("Відкинути", () => discardDraft(x.draftId))));
      });
    }
    async function loadDrafts() {
      const store = await openStore(), active = await VKProjects.activeDrafts().catch(() => null), drafts = await store.listDrafts({ calculationId: state.calculation.id });
      state.drafts = drafts.filter((x) => x.draftId !== state.draftId && !active?.has(x.draftId)).map((x) => ({ ...x, active: active ? false : null }));
    }
    // Стан перевіряється в мить натискання: перелік на екрані міг застаріти. Коли перевірити неможливо, вирішує людина, окремою згодою.
    async function mayTakeDraft(draftId) {
      const activity = await draftActivity(draftId);
      if (activity === null) return confirm(`${DRAFT_UNCHECKED} Підтвердьте, що інші вкладки цього проєкту закрито. Інакше зміни в них можуть загубитися.`);
      if (activity) { await loadDrafts(); notify(DRAFT_OPENED); }
      return !activity;
    }
    async function discardDraft(draftId) {
      if (!await mayTakeDraft(draftId) || !confirm("Відкинути цю чернетку назавжди? Збережені редакції лишаться.")) return;
      try { await (await openStore()).discardDraft(draftId); await loadDrafts(); render(); } catch (error) { notify(explain(error)); }
    }
    async function continueDraft(draftId) {
      if (!await mayTakeDraft(draftId)) return;
      if (unsaved() && !confirm("У цій вкладці вже є незбережені зміни. Замінити їх чернеткою?")) return;
      try {
        clearTimeout(draftTimer);
        await draftWork;
        const store = await openStore(), old = state.draftId, draft = await store.continueDraft(draftId);
        await store.discardDraft(old);
        await applyDraft(store, draft);
        await loadDrafts();
        render();
      } catch (error) { notify(explain(error)); keepUnfinished(); }
    }
    async function applyDraft(store, draft) {
      state.ready = false;
      state.draftId = draft.draftId;
      state.draftSavedAt = draft.savedAt;
      state.writtenNo = state.changeNo;
      if (draft.baseRevisionId) {
        state.revision = (await store.listRevisions(draft.calculationId)).find((x) => x.id === draft.baseRevisionId);
        state.baseItems = (await store.getSnapshot(draft.baseRevisionId)).items;
      }
      const rejected = adapter.restoreDraft(draft), outdated = state.calculation && state.calculation.currentRevisionId !== draft.baseRevisionId;
      state.notice = [rejected.length && `Не вдалося відновити поля: ${rejected.join(", ")}.`, outdated && `Чернетку почато від редакції ${state.revision.number}, а після неї вже збережено новішу. Зміни можна зберегти як новий розрахунок.`].filter(Boolean).join(" ");
      state.ready = true;
      await takeLock();
    }
    async function takeLock() {
      lock?.release();
      lock = await VKProjects.holdEditor(state.calculation?.id ?? null, state.draftId);
      state.openedElsewhere = lock.openedElsewhere;
    }

    /* ----- Відкриття ----- */

    async function openProjectPage(othersClosed = false) {
      const [, kind, id] = /^#(calculation|draft)=(.*)$/.exec(location.hash);
      Object.assign(state, { notice: "", confirmDraft: null });
      render();
      try {
        const store = await openStore(), opened = kind === "calculation" ? await store.getCalculation(id) : await openDraft(store, id, othersClosed);
        if (opened) await showCalculation(store, opened);
        else await takeLock();
        render();
      } catch (error) {
        state.project = null;
        state.notice = explain(error);
        render();
      }
    }
    async function showCalculation(store, { project, calculation, revision }) {
      if (!VKProjects.supports({ calculatorId: calculation.calculatorId, adapterDataVersion: revision.adapterDataVersion })) throw new VKProjects.ProjectsError("newer-version", VKProjects.NEWER_CALCULATION);
      const { items } = await store.getSnapshot(revision.id);
      Object.assign(state, { project, calculation, revision, baseItems: items, labels: { title: calculation.title, object: calculation.object, system: calculation.system } });
      editor.setItems(items);
      showProject(project, state.labels);
      // Єдину ділянку одразу показуємо у формі: тоді на екрані видно її дані й результат.
      host.markFormClean();
      if (!spec.live && items.length === 1 && items[0].inputs) host.startEditing(items[0].itemId, true);
      await takeLock();
      await loadDrafts();
      state.ready = true;
      showComparison(items);
    }
    // Чернетка без збереженої редакції, наприклад з аварійного файла. Після перезавантаження стара вкладка може ще тримати позначку.
    async function openDraft(store, id, othersClosed = false) {
      let activity;
      for (let i = 0; (activity = await draftActivity(id)); i++) {
        if (i === 5) throw new VKProjects.ProjectsError("opened", DRAFT_OPENED);
        await new Promise((resolve) => setTimeout(resolve, 200));
      }
      if (activity === null && !othersClosed) {
        await store.getDraft(id);
        state.notice = `${DRAFT_UNCHECKED} Закрийте інші вкладки цього проєкту, потім підтвердьте це кнопкою. Доти чернетку не буде змінено.`;
        state.confirmDraft = () => openProjectPage(true);
        return null;
      }
      const draft = await store.continueDraft(id), { project } = await store.getProject(draft.projectId);
      state.project = project;
      state.labels = { title: draft.calculationTitle, object: draft.object, system: draft.system };
      showProject(project, state.labels);
      if (draft.calculationId) { const { calculation } = await store.getCalculation(draft.calculationId); state.calculation = calculation; }
      await applyDraft(store, draft);
      setAddress();
      if (state.calculation) await loadDrafts();
      return null;
    }
    function setAddress() { history.replaceState(null, "", state.calculation ? addressOf("calculation", state.calculation.id) : addressOf("draft", state.draftId)); }
    async function leaveProject() {
      await flushDraft();
      if (unsaved() && !confirm(draftWritten() && state.draftSavedAt ? `Незбережені зміни лишаться чернеткою в цьому розрахунку. Повернутися до ${words.home}?` : `Останні зміни в чернетку не записано, і вони зникнуть. Повернутися до ${words.home}?`)) return;
      state.leaving = true;
      history.replaceState(null, "", location.pathname);
      location.reload();
    }

    /* ----- Порівняння збереженого з поточною версією ----- */

    async function showComparison(items) {
      const panel = $("projectCompare"), newer = items.some((x) => x.calcVersion !== host.CALC_VERSION), old = host.recalculate ? items : items.filter((x) => x.calcVersion !== host.CALC_VERSION);
      panel.hidden = true;
      if (!old.length) return;
      const title = el("h2", {}, `Порівняння з поточною версією ${host.CALC_VERSION}`), body = el("div", { className: "compare" }, line("small", `Перераховую збережені ${words.few}…`));
      panel.replaceChildren(title, body);
      panel.hidden = !!host.recalculate;
      let compared;
      try { compared = await adapter.compareWithCurrent({ items: old }); }
      catch (error) { panel.hidden = false; return body.replaceChildren(line("", `${error.message} Збережені числа доступні й не змінені.`), button("Повторити порівняння", () => showComparison(items))); }
      // Версія та сама й усе збіглося: повідомляти нема про що.
      panel.hidden = !newer && compared.items.every((x) => x.state === "same" || x.state === "wording");
      const nameOf = (x) => { const i = items.findIndex((y) => y.itemId === x.itemId); return `${words.title} ${i + 1}${x.title ? ` ${quoted(x.title)}` : ""}`; };
      const same = compared.items.filter((x) => x.state === "same"), different = compared.items.filter((x) => x.state === "different"), other = new Map();
      for (const x of compared.items) if (!["same", "different"].includes(x.state)) other.set(x.message, [...other.get(x.message) ?? [], nameOf(x)]);
      const show = (value, precise) => value === null ? "немає" : typeof value === "string" ? value : precise ? String(value).replace(".", ",").replace("-", "−") : host.formatNumber(value);
      const row = ({ label, before, after }) => { const precise = show(before) === show(after); return el("tr", {}, el("th", { scope: "row" }, label), el("td", {}, show(before, precise)), el("td", {}, show(after, precise))); };
      body.replaceChildren(
        line("", different.length ? `Числа або висновки відрізняються: ${count(different.length)}. ` : "Розбіжностей у числах і висновках не знайдено. ", same.length ? `Без змін: ${count(same.length)}.` : ""),
        ...different.map((x) => el("details", { open: different.length <= 3 }, el("summary", {}, nameOf(x)),
          el("div", { className: "table-wrap" }, el("table", { className: "compare-table" },
            el("thead", {}, el("tr", {}, el("th", {}, "Величина"), el("th", {}, `Збережено, версія ${x.savedVersion ?? "невідома"}`), el("th", {}, `Зараз, версія ${compared.calcVersion}`))),
            el("tbody", {}, ...x.values.map(row), ...x.checks.map(row)))),
          line("small", x.reasons.length ? `Причина: ${x.reasons.join(" ")}` : "Причину не вказано."))),
        ...[...other].map(([message, names]) => line("", `${message} ${names.join(", ")}.`)),
        ...(!spec.live ? [line("small", "Збережені числа не змінено. Щоб узяти поточні, натисніть «Змінити» біля ділянки, оновіть її та збережіть нову редакцію.")]
          : [line("small", host.recalculate ? "Нижче на сторінці показано збережені числа, їх не змінено. Щоб узяти поточні, натисніть кнопку й збережіть нову редакцію." : "Збережені числа не змінено. На сторінці нижче розрахунок показано за поточною версією. Щоб записати його в проєкт, візьміть поточні числа й збережіть нову редакцію."),
            button("Взяти поточні числа", () => { host.keepSaved(false); panel.hidden = true; changed(); })]));
    }

    /* ----- Вікно збереження ----- */

    const dialog = $("saveDialog"), NEW_PROJECT = "new";
    let mode = "new", busy = false;
    // Проєкт і об'єкт, вибрані на панелі контексту: у вікні збереження вони вже стоять. Назва для звіту прив'язки не замінює.
    const picked = () => { const x = host.context?.current(); return !host.PROJECT_MODE && x?.project ? x : null; };
    const suggestedTitle = () => { const items = editor.items(), title = items.find((x) => x.title)?.title ?? spec.title; return spec.live ? spec.title : items.length > 1 ? `${title}, ${count(items.length)}` : title; };

    async function openDialog(kind) {
      mode = kind;
      $("saveTitle").textContent = { new: "Зберегти в проєкт", copy: "Зберегти як новий розрахунок", revision: "Зберегти зміни" }[mode];
      $("saveFields").hidden = mode === "revision";
      $("saveComment").value = "";
      if (mode !== "revision") {
        const known = state.labels.title;
        $("saveCalculationTitle").value = known ? (mode === "copy" ? `${known}, копія` : known) : suggestedTitle();
        $("saveObject").value = state.labels.object || (picked() ? picked().object : host.suggestedObject?.()) || "";
        $("saveSystem").value = state.labels.system;
        $("saveProjectName").value = "";
      }
      showError(null);
      renderDialog();
      if (!dialog.open) dialog.showModal();
      if (mode !== "revision") await fillProjects();
    }
    // Незавершену ділянку не губимо мовчки: її видно тут, і її можна одразу внести до відомості.
    function renderDialog() {
      const items = editor.items(), n = items.length, problem = spec.problem?.(items, host) ?? "", pending = host.formChanged(), editing = host.editingKey() !== null, note = $("savePending"), name = $(spec.segmentField).value.trim();
      $("saveContent").textContent = !n ? "У відомості ще немає ділянок." : mode === "revision" ? `Буде створено редакцію ${state.revision.number + 1}: ${count(n)}. Попередні редакції лишаться.` : `Буде збережено ${words.whole}: ${count(n)}.`;
      note.hidden = !pending && n > 0;
      const label = name ? ` ${quoted(name)}` : "";
      $("savePendingText").textContent = !pending ? "Додайте до відомості хоча б одну ділянку." : editing ? `Зміни ділянки${label} ще не внесено до відомості. Без цього вони не збережуться в редакції.` : `Ділянку${label} з форми ще не додано до відомості. Без цього вона не збережеться в редакції.`;
      $("savePendingAdd").textContent = editing ? "Оновити ділянку" : "Додати ділянку з форми";
      $("savePendingAdd").disabled = !host.result();
      if (spec.resultRequired) {
        $("savePendingAdd").hidden = !host.result();
        if (pending && !host.result()) $("savePendingText").textContent = `Ділянка${label} у формі ще не має результату, тому додати її не можна. ${host.statusText()}`;
      }
      if (problem) { note.hidden = false; $("savePendingText").textContent = problem; $("savePendingAdd").hidden = true; }
      $("saveSubmit").disabled = busy || !n || !!problem;
      $("saveSubmit").textContent = busy ? "Зберігаю…" : "Зберегти";
      $("saveCancel").disabled = busy;
    }
    async function fillProjects() {
      const select = $("saveProject");
      select.replaceChildren(el("option", { value: NEW_PROJECT }, "Новий проєкт"));
      select.disabled = true;
      try {
        const projects = await (await openStore()).listProjects();
        select.replaceChildren(...projects.map((x) => el("option", { value: x.id }, x.name)), el("option", { value: NEW_PROJECT }, "Новий проєкт…"));
        const own = projects.find((x) => x.id === (state.project?.id ?? picked()?.project.id)) ?? projects[0];
        select.value = own?.id ?? NEW_PROJECT;
      } catch (error) { showError(error); }
      select.disabled = false;
      await projectPicked();
    }
    async function projectPicked() {
      const id = $("saveProject").value, isNew = id === NEW_PROJECT, lists = { saveObjects: "object", saveSystems: "system" };
      $("saveProjectNameField").hidden = !isNew;
      let calculations = [];
      if (!isNew) try { ({ calculations } = await (await openStore()).getProject(id)); } catch { /* підказки необов'язкові */ }
      for (const [list, key] of Object.entries(lists)) $(list).replaceChildren(...[...new Set(calculations.map((x) => x[key]).filter(Boolean))].map((value) => el("option", { value })));
    }

    const FIELD_OF = { name: "saveProjectName", title: "saveCalculationTitle", object: "saveObject", system: "saveSystem", comment: "saveComment" };
    function showError(error) {
      const box = $("saveError");
      for (const id of Object.values(FIELD_OF)) $(id).removeAttribute("aria-invalid");
      box.hidden = !error;
      if (!error) return box.replaceChildren();
      const actions = [], say = (message) => box.querySelector("p").textContent = message, { code, details } = error;
      if (["conflict", "in-trash", "not-found"].includes(code) && mode === "revision") {
        actions.push(button("Зберегти як новий розрахунок", () => openDialog("copy")));
        if (code === "conflict") actions.push(button("Відкрити актуальну редакцію", async () => {
          await writeDraft();
          if (!draftWritten()) return say(`Зміни не записано в чернетку, тому сторінку не оновлено. ${state.draftError}`);
          state.leaving = true;
          location.reload();
        }));
      } else if (!["conflict", "in-trash", "not-found", "too-long", "empty-field", "too-many"].includes(code)) actions.push(recoveryButton(say));
      const path = details?.path ?? "", field = !path.includes("items[") && $(FIELD_OF[path.split(".").pop()]);
      if (field) { field.setAttribute("aria-invalid", "true"); field.focus(); }
      box.replaceChildren(line("", explain(error)), ...(actions.length ? [el("div", { className: "actions" }, ...actions)] : []));
    }

    async function submit(event) {
      event.preventDefault();
      if (busy || !editor.items().length || spec.problem?.(editor.items(), host)) return;
      busy = true;
      showError(null);
      renderDialog();
      try {
        // Відкладений запис чернетки не повинен повернути її після збереження редакції.
        clearTimeout(draftTimer);
        await draftWork;
        const store = await openStore(), snapshot = adapter.createSnapshot(), comment = $("saveComment").value, draftId = host.PROJECT_MODE ? state.draftId : null;
        if (mode === "revision") finishRevision(await store.saveRevision({ calculationId: state.calculation.id, baseRevisionId: state.revision.id, comment, snapshot, draftId }), snapshot);
        else {
          const id = $("saveProject").value, target = id === NEW_PROJECT ? { newProject: { name: $("saveProjectName").value } } : { projectId: id };
          await finishCreation(store, await store.createCalculation({ ...target, title: $("saveCalculationTitle").value, object: $("saveObject").value.trim(), system: $("saveSystem").value.trim(), comment, snapshot, draftId }), snapshot);
        }
        // Відповіді не чекаємо: браузер може питати дозволу в користувача.
        VKProjects.requestPersistence();
        busy = false;
        dialog.close();
      } catch (error) {
        busy = false;
        showError(error);
        // Відкладений запис скасовано на початку збереження; без повтору останні зміни не потрапили б і в чернетку.
        keepUnfinished();
      }
      renderDialog();
      render();
    }
    const replacedNote = (replaced) => replaced.length ? ` Пошкоджені символи замінено в полях: ${[...new Set(replaced)].join(", ")}.` : "";
    function finishRevision({ saved, revision, calculation, replaced }, snapshot) {
      Object.assign(state, { revision, calculation, baseItems: snapshot.items, draftSavedAt: saved ? null : state.draftSavedAt, draftError: "" });
      state.notice = (saved ? `Збережено, редакція ${revision.number}.` : `${words.unchanged}, тому нову редакцію не створено.`) + replacedNote(replaced);
      keepUnfinished();
    }
    async function finishCreation(store, { project, calculation, revision, replaced }, snapshot) {
      if (!host.PROJECT_MODE) return showSaved(project, calculation, revision, replaced);
      const kept = state.calculation && `Попередній розрахунок ${quoted(state.labels.title)} лишився без змін. `;
      Object.assign(state, { project, calculation, revision, baseItems: snapshot.items, draftSavedAt: null, draftError: "", labels: { title: calculation.title, object: calculation.object, system: calculation.system } });
      showProject(project, state.labels);
      state.notice = `Збережено як новий розрахунок, редакція ${revision.number}. ${kept || ""}`.trim() + replacedNote(replaced);
      setAddress();
      await takeLock();
      await loadDrafts();
      keepUnfinished();
    }
    // Записує в чернетку те, що ще не збережено: незавершену ділянку після збереження редакції або всі зміни після невдалого.
    function keepUnfinished() { clearTimeout(draftTimer); draftTimer = setTimeout(writeDraft, 0); }
    // Звичайна відомість лишається на місці; розрахунок у проєкті відкривається окремою дією.
    function showSaved(project, calculation, revision, replaced) {
      host.context?.reload();
      $("projectSaved").replaceChildren(line("", `Збережено, редакція ${revision.number}: ${count(revision.summary.itemCount)}. Проєкт `, projectLink(project, quoted(project.name)), `, розрахунок ${quoted(calculation.title)}.${replacedNote(replaced)}`),
        button("Відкрити розрахунок у проєкті", () => {
          if (host.formChanged() && !confirm("Ділянку у формі не додано до відомості, і вона зникне. Відкрити розрахунок?")) return;
          location.hash = addressOf("calculation", calculation.id);
        }));
      $("projectSaved").hidden = false;
    }

    $("saveForm").addEventListener("submit", submit);
    $("saveCancel").addEventListener("click", () => dialog.close());
    dialog.addEventListener("cancel", (event) => { if (busy) event.preventDefault(); });
    $("saveProject").addEventListener("change", projectPicked);
    $("savePendingAdd").addEventListener("click", () => {
      const untitled = $("saveCalculationTitle").value === suggestedTitle() || !editor.items().length;
      host.addToSheet();
      if (untitled && mode !== "revision" && !state.labels.title) $("saveCalculationTitle").value = suggestedTitle();
      renderDialog();
    });
    $("saveToProject").addEventListener("click", () => openDialog(state.calculation ? "revision" : "new"));
    $("saveToProject").textContent = host.PROJECT_MODE && location.hash.startsWith("#calculation=") ? "Зберегти зміни" : "Зберегти в проєкт";
    $("saveToProject").hidden = false;
    host.watch(changed);

    // Посилання «До розрахунку» та рядок результату змінюють адресу. Повертаємо її, щоб після оновлення відкрився той самий розрахунок.
    addEventListener("hashchange", () => {
      if (/^#(calculation|draft)=/.test(location.hash)) location.reload();
      else if (host.PROJECT_MODE && state.project) setAddress();
    });
    if (host.PROJECT_MODE) {
      document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") flushDraft(); else refreshProject(); });
      addEventListener("focus", refreshProject);
      addEventListener("pagehide", flushDraft);
      // Запис під час закриття браузер може перервати, тому починаємо його якомога раніше.
      addEventListener("beforeunload", (event) => { flushDraft(); if (unsaved() && !state.leaving) event.preventDefault(); });
      openProjectPage();
    }
    return adapter;
  }

  return Object.freeze({ connect, textOf, textOrNull, numberOrNull });
})();
