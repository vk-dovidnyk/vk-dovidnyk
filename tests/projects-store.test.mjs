// Сховище «Проєктів» (assets/projects.js): записи, конфлікти, чернетки, кошик, файли, мережева ізоляція.
// Потрібен Playwright. Запуск: node --test tests/projects-store.test.mjs
// Інший браузер: BROWSER=firefox або BROWSER=webkit перед командою.
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";

const engine = createRequire(import.meta.url)("playwright")[process.env.BROWSER || "chromium"];
const root = new URL("../", import.meta.url);
const source = readFileSync(new URL("assets/projects.js", root), "utf8");
const data = (name) => readFileSync(new URL("tests/data/projects/" + name, root), "utf8");
const vectors = JSON.parse(data("jcs-vectors.json"));
const sample = JSON.parse(data("zrazok-v1.vk-project.json"));
const [first, second] = sample.payload.revisions.map((x) => x.snapshot);
const inNode = new Function(source + "\nreturn VKProjects;")();
const PAYLOAD = `"'><img src=x onerror="window.hacked=1"><script>window.hacked=1</script>`;
const ADDRESS = "https://projects.test/";
const SITE = { code: "UA46020110010055555", name: "Східниця", category: "селище", region: "Львівська область", raion: "Дрогобицький район", hromada: "Східницька громада", lat: 49.2243, lon: 23.3548, point: { lat: 49.22, lon: 23.36 }, dataset: "GEO-KATOTTG", verified: "2026-12-28", decisions: [{ id: "arch-climate", value: "IIIА", text: "Район IIIА" }] };
let browser;

before(async () => { browser = await engine.launch(); });
after(async () => { await browser?.close(); });

// Порожня сторінка з модулем. Сервера немає: відповіді дає сам тест, решту запитів відхиляє.
async function prepare(context, requests = []) {
  context.on("request", (x) => requests.push(x.url()));
  await context.route("**/*", (route) => {
    const { pathname, origin } = new URL(route.request().url());
    if (origin + "/" !== ADDRESS) return route.abort();
    if (pathname === "/assets/projects.js") return route.fulfill({ contentType: "text/javascript", body: source });
    return pathname === "/" ? route.fulfill({ contentType: "text/html", body: "<!doctype html><meta charset='utf-8'><title>Проба</title><script src='/assets/projects.js'></script>" }) : route.abort();
  });
}
async function openPage(context, connect = true) {
  const page = await context.newPage();
  page.errors = [];
  page.on("pageerror", (e) => page.errors.push(e.message));
  await page.goto(ADDRESS);
  await page.evaluate(() => {
    window.code = (promise) => promise.then(() => "немає помилки", (e) => e.code ?? "не ProjectsError: " + e);
    window.dump = () => new Promise((resolve, reject) => {
      const request = indexedDB.open("vk-projects");
      request.onerror = () => reject(request.error);
      request.onsuccess = async () => {
        const db = request.result, out = {};
        const tx = db.transaction([...db.objectStoreNames]);
        for (const name of db.objectStoreNames) out[name] = await new Promise((ok) => { tx.objectStore(name).getAll().onsuccess = (e) => ok(e.target.result); });
        db.close();
        resolve(out);
      };
    });
    window.toFile = (value) => new Blob([typeof value === "string" ? value : JSON.stringify(value)]);
    // Файл із новою правильною сумою після навмисної зміни даних.
    window.sealed = async (file) => ({ ...file, checksum: { ...file.checksum, value: await VKProjects.sha256(VKProjects.canonicalJson(file.payload)) } });
    window.draftOf = (project, calculation, snapshot) => ({ draftId: VKProjects.newId(), calculationId: calculation?.id ?? null, projectId: project?.id ?? null, calculatorId: "water-pressure", calculationTitle: calculation?.title ?? "Чернетка", object: "", system: "", baseRevisionId: calculation?.currentRevisionId ?? null, items: snapshot.items, editing: { itemId: null, inputs: snapshot.items[0].inputs, changed: true } });
  });
  if (connect) await page.evaluate(async () => { window.store = await VKProjects.open(); });
  return page;
}
async function start(options) {
  const context = await browser.newContext(), requests = [];
  await prepare(context, requests);
  const page = await openPage(context, options?.connect);
  return { context, page, requests };
}
async function finish({ context, page }) {
  assert.deepEqual(page.errors, []);
  await context.close();
}
// Проєкт із розрахунком у двох редакціях.
const seed = (page, name = "Селище") => page.evaluate(async ({ first, second, name }) => {
  const { project } = await store.createProject({ name });
  const { calculation, revision } = await store.createCalculation({ projectId: project.id, title: "В1", object: "Майданчик", system: "В1", snapshot: first });
  const next = await store.saveRevision({ calculationId: calculation.id, baseRevisionId: revision.id, snapshot: second });
  return { projectId: project.id, calculationId: calculation.id, r1: revision.id, r2: next.revision.id };
}, { first, second, name });

test("контрольна сума: приклади RFC 8785 збігаються в Node і браузері", async () => {
  const run = (api, { cases, numbers }) => Promise.all([
    ...cases.map(async (x) => { const text = api.canonicalJson(JSON.parse(x.input)); return [text, await api.sha256(text)]; }),
    ...numbers.map((x) => { const view = new DataView(new ArrayBuffer(8)); view.setBigUint64(0, BigInt("0x" + x.ieee754)); return api.canonicalJson(view.getFloat64(0)); })
  ]);
  const expected = [...vectors.cases.map((x) => [x.canonical, x.sha256]), ...vectors.numbers.map((x) => x.canonical)];
  assert.deepEqual(await run(inNode, vectors), expected);
  const s = await start({ connect: false });
  assert.deepEqual(await s.page.evaluate(`(${run})(VKProjects, ${JSON.stringify(vectors)})`), expected);
  for (const bad of [NaN, Infinity, undefined, { a: undefined }, "\ud800", { "\udc00": 1 }]) assert.throws(() => inNode.canonicalJson(bad), inNode.ProjectsError);
  await finish(s);
});

test("погоджені приклади файлів відкриваються, зіпсовані відхиляються без жодного запису", async () => {
  const s = await start(), ids = await seed(s.page);
  await s.page.evaluate(async ({ ids, second }) => { const { project, calculations } = await store.getProject(ids.projectId); await store.saveDraft(draftOf(project, calculations[0], second)); }, { ids, second });
  const good = ["zrazok-v1.vk-project.json", "zrazok-v1.vk-workspace-part.json", "zrazok-v1-chastyna-1.vk-workspace-part.json", "zrazok-v1.vk-recovery.json"];
  for (const name of good) {
    assert.equal((await inNode.readFile(new Blob([data(name)]))).fileId, JSON.parse(data(name)).fileId, name);
    assert.equal(await s.page.evaluate(async (text) => (await VKProjects.readFile(toFile(text))).formatId, data(name)), "vk-dovidnyk-projects", name);
  }
  const before = await s.page.evaluate(() => dump());
  assert.deepEqual([before.projects.length, before.revisions.length, before.drafts.length, before.imports.length], [1, 2, 1, 0]);
  assert.equal(await s.page.evaluate(() => code(store.importFile({ size: 1, arrayBuffer: () => Promise.reject(new DOMException("", "NotReadableError")) }))), "unreadable");
  const refuse = async (text, code, name) => assert.equal(await s.page.evaluate((x) => code(store.importFile(toFile(x))), text), code, name);
  await refuse(data("zipsovanyi-chyslo-zmineno.vk-recovery.json"), "checksum");
  await refuse(data("zipsovanyi-novisha-versiia.vk-recovery.json"), "newer-version");
  await refuse(data("zipsovanyi-obirvanyi.vk-recovery.json"), "bad-file");
  await refuse("", "bad-file");
  await refuse("null", "bad-file");
  await refuse('{"formatId":"інше"}', "bad-file");
  await refuse('{"formatId":"vk-dovidnyk-projects","formatVersion":1}', "checksum");
  // Кожна зміна має правильну суму, тому спрацьовує саме перевірка вмісту.
  const project = data("zrazok-v1.vk-project.json"), part = data("zrazok-v1.vk-workspace-part.json"), recovery = data("zrazok-v1.vk-recovery.json");
  const cases = [
    ["зайве поле", project, "structure", (f) => { f.payload.projects[0].extra = 1; }],
    ["поле __proto__", project, "structure", (f) => { Object.defineProperty(f.payload.projects[0], "__proto__", { value: {}, enumerable: true }); }],
    ["немає поля", project, "structure", (f) => { delete f.payload.calculations[0].system; }],
    ["число замість тексту", project, "structure", (f) => { f.payload.projects[0].code = 5; }],
    ["текст замість числа", project, "structure", (f) => { f.payload.revisions[0].snapshot.items[0].results.Q = "1"; }],
    ["порожня назва", project, "empty-field", (f) => { f.payload.projects[0].name = " "; }],
    ["задовга назва", project, "too-long", (f) => { f.payload.projects[0].name = "я".repeat(301); }],
    ["задовга примітка", project, "too-long", (f) => { f.payload.projects[0].note = "я".repeat(5001); }],
    ["хибний ID", project, "structure", (f) => { f.payload.projects[0].id = "1"; }],
    ["однакові ID", project, "structure", (f) => { f.payload.calculations[0].id = f.payload.projects[0].id; }],
    ["хибна дата", project, "structure", (f) => { f.payload.projects[0].createdAt = "2026-13-45T10:00:00.000Z"; }],
    ["пропущена редакція", project, "structure", (f) => { f.payload.revisions[1].number = 3; }],
    ["чинна редакція не остання", project, "structure", (f) => { f.payload.calculations[0].currentRevisionId = f.payload.revisions[0].id; }],
    ["редакція без розрахунку", project, "structure", (f) => { f.payload.revisions[0].calculationId = f.fileId; }],
    ["редакція відновлена із себе", project, "structure", (f) => { const r = f.payload.revisions[0]; r.restoredFromRevisionId = r.id; }],
    ["редакція відновлена з майбутньої", project, "structure", (f) => { const [a, b] = f.payload.revisions; a.restoredFromRevisionId = b.id; }],
    ["розрахунок без проєкту", project, "structure", (f) => { f.payload.calculations[0].projectId = f.fileId; }],
    ["розрахунок без редакцій", project, "structure", (f) => { f.payload.revisions = []; }],
    ["кошик у файлі проєкту", project, "structure", (f) => { f.payload.calculations[0].trashedAt = f.exportedAt; }],
    ["чернетка у файлі проєкту", project, "structure", (f) => { f.payload.drafts = JSON.parse(f.other).payload.drafts; }],
    ["новіший знімок", project, "newer-version", (f) => { f.payload.revisions[0].snapshot.snapshotVersion = 2; }],
    ["невідомий калькулятор", project, "newer-version", (f) => { f.payload.calculations[0].calculatorId = "new"; }],
    ["сховане поле форми", project, "structure", (f) => { f.payload.revisions[0].snapshot.items[0].inputs.steelStandard = "x"; }],
    ["повторна ділянка", project, "structure", (f) => { const x = f.payload.revisions[1].snapshot.items; x[1].itemId = x[0].itemId; }],
    ["частина без переліку", part, "structure", (f) => { delete f.payload.backupSet; }],
    ["неповний перелік частин", part, "structure", (f) => { f.payload.backupSet.parts.pop(); }],
    ["порожній перелік частин", part, "structure", (f) => { f.payload.backupSet.parts = []; f.payload.backupSet.partCount = 0; }],
    ["хибна кількість частин", part, "structure", (f) => { f.payload.backupSet.partCount = 3; }],
    ["частина без проєктів", part, "structure", (f) => { f.payload.backupSet.parts[0].projects = []; }],
    ["той самий проєкт у різних частинах", part, "structure", (f) => { const { parts } = f.payload.backupSet; parts[0].projects.push(parts[1].projects[0]); }],
    ["проєкт двічі в одній частині", part, "structure", (f) => { const { projects } = f.payload.backupSet.parts[0]; projects.push(projects[0]); }],
    ["повтор замість другого проєкту", part, "structure", (f) => { const { projects } = f.payload.backupSet.parts[1]; projects.push(projects[0]); f.payload.projects.push({ ...f.payload.projects[0], id: f.fileId }); }],
    ["partId від іншої частини", part, "structure", (f) => { f.payload.backupSet.partId = f.payload.backupSet.parts[0].partId; }],
    ["partIndex від іншої частини", part, "structure", (f) => { f.payload.backupSet.partIndex = 1; }],
    ["partId немає в переліку", part, "structure", (f) => { f.payload.backupSet.partId = f.fileId; }],
    ["однаковий partId двох частин", part, "structure", (f) => { const { parts } = f.payload.backupSet; parts[0].partId = parts[1].partId; }],
    ["частини не за порядком", part, "structure", (f) => { f.payload.backupSet.parts.reverse(); }],
    ["інша назва проєкту в переліку", part, "structure", (f) => { f.payload.backupSet.parts[1].projects[0].name = "Інша"; }],
    ["зайвий проєкт у файлі", part, "structure", (f) => { f.payload.projects.push({ ...f.payload.projects[0], id: f.fileId }); }],
    ["чужий проєкт у переліку", part, "structure", (f) => { f.payload.backupSet.parts[1].projects = f.payload.backupSet.parts[0].projects; }],
    ["аварійний файл із двома чернетками", recovery, "structure", (f) => { f.payload.drafts.push({ ...f.payload.drafts[0], draftId: f.fileId }); }],
    ["аварійна чернетка з редакцією без розрахунку", recovery, "structure", (f) => { f.payload.drafts[0].baseRevisionId = f.fileId; }],
    ["аварійний файл під виглядом повної копії", recovery, "structure", (f) => { f.kind = "workspace"; }],
    ["забагато рівнів", recovery, "structure", (f) => { let x = []; for (let i = 0; i < 25; i++) x = [x]; f.payload.deep = x; }]
  ];
  for (const [name, text, code, change] of cases) {
    const [got, writes] = await s.page.evaluate(async ({ text, other, change }) => {
      const file = { ...JSON.parse(text), other };
      new Function("f", `(${change})(f)`)(file);
      delete file.other;
      const canonical = await sealed(file).catch(() => file);
      // Відмова має статися до відкриття транзакції запису.
      const real = IDBDatabase.prototype.transaction;
      let writes = 0;
      IDBDatabase.prototype.transaction = function (stores, mode, ...rest) { if (mode === "readwrite") writes++; return real.call(this, stores, mode, ...rest); };
      try { return [await code(store.importFile(toFile(canonical))), writes]; } finally { IDBDatabase.prototype.transaction = real; }
    }, { text, other: recovery, change: String(change) });
    assert.deepEqual([got, writes], [code, 0], name);
  }
  assert.deepEqual(await s.page.evaluate(() => dump()), before, "наявні дані не змінилися");
  await finish(s);
});

test("проєкт, розрахунок і редакції: старі редакції не змінюються, лічильники рахують зміни", async () => {
  const s = await start(), ids = await seed(s.page);
  const r = await s.page.evaluate(async ({ ids, second }) => {
    const before = await store.getSnapshot(ids.r1);
    const same = await store.saveRevision({ calculationId: ids.calculationId, baseRevisionId: ids.r2, snapshot: second });
    const restored = await store.restoreRevision({ calculationId: ids.calculationId, baseRevisionId: ids.r2, revisionId: ids.r1, comment: "Повернення" });
    const list = await store.listRevisions(ids.calculationId), { project, calculations } = await store.getProject(ids.projectId);
    await store.setRevisionComment(ids.r2, "Помилкова");
    const renamed = await store.updateCalculation(ids.calculationId, 1, { title: "В1 нова", object: "Інший" });
    const copy = await store.copyCalculation(ids.calculationId, { title: "Копія" });
    return {
      same: [same.saved, same.revision.id === ids.r2], restored: [restored.saved, restored.revision.number, restored.revision.restoredFromRevisionId === ids.r1],
      list: list.map((x) => [x.number, x.previousRevisionId === ids.r1, x.calcVersion]), calculations: calculations.map((x) => [x.title, x.object, x.revisionCount, x.summary.itemCount, x.metaVersion]),
      version: project.projectDataVersion, before, after: await store.getSnapshot(ids.r1), current: await store.getSnapshot(restored.revision.id),
      comment: (await store.listRevisions(ids.calculationId)).find((x) => x.id === ids.r2).comment, renamed: [renamed.calculation.metaVersion, renamed.calculation.currentRevisionId === restored.revision.id],
      copy: [copy.revision.number, copy.revision.previousRevisionId, copy.calculation.order, (await store.listRevisions(copy.calculation.id)).length],
      final: (await store.getProject(ids.projectId)).project.projectDataVersion, workspace: (await store.workspace()).workspaceDataVersion, count: (await store.listProjects()).map((x) => [x.name, x.calculationCount])
    };
  }, { ids, second });
  assert.deepEqual(r.same, [false, true], "без змін редакція не створюється");
  assert.deepEqual(r.restored, [true, 3, true]);
  assert.deepEqual(r.list, [[3, false, "0.5.1"], [2, true, "0.5.1"], [1, false, "0.5.1"]]);
  assert.deepEqual(r.calculations, [["В1", "Майданчик", 3, 1, 1]]);
  assert.deepEqual(r.before, first);
  assert.deepEqual(r.after, first);
  assert.deepEqual(r.current, first);
  assert.equal(r.comment, "Помилкова");
  assert.deepEqual(r.renamed, [2, true]);
  assert.deepEqual(r.copy, [1, null, 2, 1]);
  assert.equal(r.version, 4, "створення, розрахунок, дві редакції");
  assert.equal(r.final, 7, "коментар, назва, копія");
  assert.equal(r.workspace, 7);
  assert.deepEqual(r.count, [["Селище", 2]]);
  await finish(s);
});

test("текст не обрізається: помилка називає поле, довжину й межу", async () => {
  const s = await start();
  const r = await s.page.evaluate(async ({ first, PAYLOAD }) => {
    const error = await store.createProject({ name: "П", note: "я".repeat(5001) }).catch((e) => ({ code: e.code, message: e.message, details: e.details }));
    const { project, replaced } = await store.createProject({ name: PAYLOAD, code: "a\ud800b", note: "я".repeat(5000) });
    const many = structuredClone(first);
    many.items = Array.from({ length: 2001 }, () => ({ ...first.items[0], itemId: VKProjects.newId() }));
    many.summary.itemCount = 2001;
    return { error, name: project.name, code: project.code, note: project.note.length, replaced, many: await code(store.createCalculation({ projectId: project.id, title: "Т", snapshot: many })), empty: await code(store.updateProject(project.id, 1, { name: "" })), extra: await code(store.updateProject(project.id, 1, { trashedAt: null })), hacked: window.hacked, projects: (await store.listProjects()).length };
  }, { first, PAYLOAD });
  assert.equal(r.error.code, "too-long");
  assert.match(r.error.message, /«Примітка» містить 5001 символів, дозволено не більше 5000/);
  assert.deepEqual(r.error.details, { path: "project.note", length: 5001, limit: 5000 });
  assert.equal(r.name, PAYLOAD, "код у назві зберігається як звичайний текст");
  assert.deepEqual([r.code, r.note, r.replaced], ["a\ufffdb", 5000, ["Шифр"]]);
  assert.deepEqual([r.many, r.empty, r.extra, r.hacked, r.projects], ["too-many", "empty-field", "structure", undefined, 1]);
  await finish(s);
});

test("дві вкладки не перезаписують одна одну", async () => {
  const s = await start(), ids = await seed(s.page), other = await openPage(s.context);
  const save = (page, base, n) => page.evaluate(async ({ ids, base, second, n }) => {
    const snapshot = structuredClone(second);
    snapshot.items[0].title = "Ділянка " + n;
    return code(store.saveRevision({ calculationId: ids.calculationId, baseRevisionId: base, snapshot }));
  }, { ids, base, second, n });
  const answers = await Promise.all([save(s.page, ids.r2, 1), save(other, ids.r2, 2)]);
  assert.deepEqual(answers.sort(), ["conflict", "немає помилки"], "зберегла лише одна вкладка");
  const r = await other.evaluate(async ({ ids, second }) => {
    const list = await store.listRevisions(ids.calculationId), before = JSON.stringify(await dump());
    const calls = [
      await code(store.updateProject(ids.projectId, 9, { name: "Х" })), await code(store.updateCalculation(ids.calculationId, 9, { title: "Х" })),
      await code(store.setProjectTrashed(ids.projectId, 9, true)), await code(store.setCalculationTrashed(ids.calculationId, 9, true)),
      await code(store.deleteProjectForever(ids.projectId)), await code(store.deleteCalculationForever(ids.calculationId))
    ];
    const unchanged = before === JSON.stringify(await dump());
    const copy = await store.createCalculation({ projectId: ids.projectId, title: "Свої зміни", snapshot: second });
    return { list: list.map((x) => x.number), calls, unchanged, copy: copy.revision.number };
  }, { ids, second });
  assert.deepEqual(r, { list: [3, 2, 1], calls: ["conflict", "conflict", "conflict", "conflict", "not-in-trash", "not-in-trash"], unchanged: true, copy: 1 });
  await finish(s);
});

test("чернетки вкладок окремі; збереження видаляє лише свою", async () => {
  const s = await start(), ids = await seed(s.page), other = await openPage(s.context);
  const saveDraft = (page) => page.evaluate(async ({ ids, second }) => {
    const { project, calculations } = await store.getProject(ids.projectId);
    window.draft = draftOf(project, calculations[0], second);
    await store.saveDraft(draft);
    window.lock = await VKProjects.holdEditor(ids.calculationId, draft.draftId);
    return { draftId: draft.draftId, elsewhere: lock.openedElsewhere, supported: lock.supported };
  }, { ids, second });
  const a = await saveDraft(s.page), b = await saveDraft(other);
  assert.notEqual(a.draftId, b.draftId);
  if (a.supported) {
    assert.deepEqual([a.elsewhere, b.elsewhere], [false, true]);
    assert.deepEqual(new Set(await s.page.evaluate(async () => [...await VKProjects.activeDrafts()])), new Set([a.draftId, b.draftId]));
  }
  const r = await s.page.evaluate(async ({ ids, first }) => {
    const version = (await store.getProject(ids.projectId)).project.projectDataVersion;
    const created = (await store.getDraft(draft.draftId)).createdAt;
    await store.saveDraft({ ...draft, calculationTitle: "Змінено" });
    const again = await store.getDraft(draft.draftId);
    const wrongBase = await code(store.saveDraft({ ...draft, baseRevisionId: null })), noProject = await code(store.saveDraft({ ...draft, projectId: null, calculationId: null, baseRevisionId: null }));
    const result = await store.saveRevision({ calculationId: ids.calculationId, baseRevisionId: ids.r2, snapshot: first, draftId: draft.draftId });
    lock.release();
    return { version, afterDrafts: result.saved, again: [again.createdAt === created, again.calculationTitle], wrongBase, noProject, projectVersion: (await store.getProject(ids.projectId)).project.projectDataVersion, left: (await store.listDrafts({ calculationId: ids.calculationId })).map((x) => x.draftId) };
  }, { ids, first });
  assert.deepEqual([r.version, r.projectVersion], [3, 4], "чернетка не змінює лічильник проєкту, редакція змінює");
  assert.deepEqual([r.again, r.wrongBase, r.noProject], [[true, "Змінено"], "not-found", "structure"]);
  assert.deepEqual(r.left, [b.draftId], "чернетка іншої вкладки лишилася");
  await other.close();
  // Після закриття вкладки чернетка лишається, і її забирає лише одна вкладка.
  const c = await s.page.evaluate(async (old) => {
    for (let i = 0; i < 40 && (await VKProjects.activeDrafts())?.has(old); i++) await new Promise((ok) => setTimeout(ok, 50));
    const active = (await VKProjects.activeDrafts())?.has(old) ?? false;
    const both = await Promise.allSettled([store.continueDraft(old), store.continueDraft(old)]);
    const mine = both.find((x) => x.status === "fulfilled").value;
    const state = [both.map((x) => x.status).sort(), mine.draftId !== old, (await store.listDrafts()).length];
    await store.discardDraft(mine.draftId);
    await store.discardDraft(mine.draftId);
    return { active, state, left: (await store.listDrafts()).length, list: (await store.listRevisions(mine.calculationId)).length };
  }, b.draftId);
  assert.deepEqual(c, { active: false, state: [["fulfilled", "rejected"], true, 1], left: 0, list: 3 });
  await finish(s);
});

test("кошик: відновлення без втрат, остаточне видалення прибирає лише своє", async () => {
  const s = await start(), ids = await seed(s.page), keep = await seed(s.page, "Інший");
  const r = await s.page.evaluate(async ({ ids, keep, second }) => {
    const alone = await store.copyCalculation(ids.calculationId, { title: "Видалений раніше" });
    await store.setCalculationTrashed(alone.calculation.id, 1, true);
    const before = await dump();
    await store.setProjectTrashed(ids.projectId, 1, true);
    const inTrash = [
      await code(store.createCalculation({ projectId: ids.projectId, title: "Х", snapshot: second })), await code(store.saveRevision({ calculationId: ids.calculationId, baseRevisionId: ids.r2, snapshot: second })),
      await code(store.setCalculationTrashed(alone.calculation.id, 2, false)), await code(store.updateProject(ids.projectId, 2, { name: "Х" }))
    ];
    const lists = [(await store.listProjects()).map((x) => x.name), (await store.listProjects({ trashed: true })).map((x) => x.name), (await store.listTrashedCalculations()).map((x) => [x.title, x.projectTrashed])];
    await store.setProjectTrashed(ids.projectId, 2, false);
    const after = await dump(), active = (await store.getProject(ids.projectId)).calculations.map((x) => [x.title, x.trashedAt === null]);
    const kept = ["calculations", "revisions", "snapshots", "drafts"].every((x) => JSON.stringify(before[x]) === JSON.stringify(after[x]));
    await store.deleteCalculationForever(alone.calculation.id);
    const { project, calculations } = await store.getProject(ids.projectId);
    await store.saveDraft(draftOf(project, calculations[0], second));
    await store.setProjectTrashed(ids.projectId, 3, true);
    await store.deleteProjectForever(ids.projectId);
    const end = await dump();
    return { inTrash, lists, active, kept, end: ["projects", "calculations", "revisions", "snapshots", "drafts"].map((x) => end[x].length), left: end.projects[0].id === keep.projectId };
  }, { ids, keep, second });
  assert.deepEqual(r.inTrash, ["in-trash", "in-trash", "in-trash", "in-trash"]);
  assert.deepEqual(r.lists, [["Інший"], ["Селище"], [["Видалений раніше", true]]]);
  assert.deepEqual(r.active, [["В1", true], ["Видалений раніше", false]], "окремо видалений розрахунок лишається в кошику");
  assert.equal(r.kept, true);
  assert.deepEqual([r.end, r.left], [[1, 1, 2, 2, 0], true]);
  await finish(s);
});

test("збій запису: база лишається цілою, «збережено» не повертається", async () => {
  const s = await start(), ids = await seed(s.page);
  const r = await s.page.evaluate(async ({ ids, first, file }) => {
    const before = JSON.stringify(await dump()), add = IDBObjectStore.prototype.add, out = {};
    const failing = async (error, work) => {
      IDBObjectStore.prototype.add = function (value) { if (this.name === "snapshots") throw error; return add.call(this, value); };
      try { return await code(work()); } finally { IDBObjectStore.prototype.add = add; }
    };
    const save = () => store.saveRevision({ calculationId: ids.calculationId, baseRevisionId: ids.r2, snapshot: first });
    out.quota = await failing(new DOMException("", "QuotaExceededError"), save);
    out.other = await failing(new DOMException("", "UnknownError"), save);
    out.create = await failing(new Error("збій"), () => store.createCalculation({ projectId: ids.projectId, title: "Х", snapshot: first }));
    out.import = await failing(new Error("збій"), () => store.importFile(toFile(file)));
    out.unchanged = before === JSON.stringify(await dump());
    // Браузер без режиму strict: запис виконується у звичайному режимі.
    const transaction = IDBDatabase.prototype.transaction, asked = [];
    IDBDatabase.prototype.transaction = function (stores, mode, options) { asked.push([mode, options?.durability ?? null]); if (options) throw new TypeError("не підтримується"); return transaction.call(this, stores, mode); };
    try { out.fallback = (await save()).revision.number; } finally { IDBDatabase.prototype.transaction = transaction; }
    out.asked = asked;
    const modes = [];
    IDBDatabase.prototype.transaction = function (stores, mode, options) { modes.push([mode, options?.durability ?? null]); return transaction.call(this, stores, mode, options); };
    try {
      const { project, calculations } = await store.getProject(ids.projectId);
      await store.saveDraft(draftOf(project, calculations[0], first));
      await store.updateProject(ids.projectId, 1, { note: "x" });
    } finally { IDBDatabase.prototype.transaction = transaction; }
    out.modes = modes;
    store.close();
    out.closed = await code(store.listProjects());
    return out;
  }, { ids, first, file: data("zrazok-v1.vk-project.json") });
  assert.deepEqual(r, {
    quota: "quota", other: "storage", create: "storage", import: "storage", unchanged: true, fallback: 3,
    asked: [["readwrite", "strict"], ["readwrite", null]], modes: [["readonly", null], ["readwrite", null], ["readwrite", "strict"]], closed: "closed"
  });
  await finish(s);
});

test("після раптового закриття браузера немає наполовину записаних редакцій", async () => {
  const folder = mkdtempSync(join(tmpdir(), "vk-projects-"));
  let context;
  try {
    context = await engine.launchPersistentContext(folder);
    await prepare(context);
    let page = await openPage(context);
    const ids = await seed(page);
    await page.evaluate(({ ids, first, second }) => {
      window.saved = 0;
      (async () => {
        for (let base = ids.r2, n = 0; ; n++) {
          const { revision } = await store.saveRevision({ calculationId: ids.calculationId, baseRevisionId: base, snapshot: n % 2 ? second : first });
          base = revision.id;
          window.saved = revision.number;
        }
      })();
    }, { ids, first, second });
    await page.waitForFunction(() => window.saved > 20);
    const seen = await page.evaluate(() => window.saved);
    await context.close();
    context = await engine.launchPersistentContext(folder);
    await prepare(context);
    page = await openPage(context);
    const r = await page.evaluate(async (ids) => {
      const list = (await store.listRevisions(ids.calculationId)).reverse(), all = await dump();
      return { count: list.length, numbers: list.every((x, i) => x.number === i + 1), current: all.calculations[0].currentRevisionId === list.at(-1).id, snapshots: all.snapshots.length, version: all.projects[0].projectDataVersion, first: await store.getSnapshot(ids.r1) };
    }, ids);
    assert.ok(r.count >= seen, "усе підтверджене збережено");
    assert.deepEqual([r.numbers, r.current, r.snapshots], [true, true, r.count]);
    // Обірваний запис може збільшити лічильник без нової редакції, але відстати лічильник не має.
    assert.ok([1, 2].includes(r.version - r.count), `редакцій ${r.count}, лічильник ${r.version}`);
    assert.deepEqual(r.first, first);
  } finally {
    await context?.close();
    rmSync(folder, { recursive: true, force: true });
  }
});

// Firefox, якщо закрити весь браузер у мить запису, інколи зберігає лише початок транзакції.
// Тут кожну дію обривають після кожного її запису, а потім сховище відкривають знову.
test("обірваний на будь-якому місці запис не псує проєкти й не губить роботи", async () => {
  const s = await start({ connect: false });
  const files = { project: data("zrazok-v1.vk-project.json"), workspace: data("zrazok-v1.vk-workspace-part.json"), recovery: data("zrazok-v1.vk-recovery.json") };
  const done = await s.page.evaluate(async ({ first, second, files, site }) => {
    let left = Infinity, cuts = 0;
    for (const name of ["add", "put", "delete"]) {
      const real = IDBObjectStore.prototype[name];
      IDBObjectStore.prototype[name] = function (...args) { if (left > 0) { left--; return real.apply(this, args); } cuts++; return this.count(); };
    }
    const same = (a, b) => VKProjects.canonicalJson(a) === VKProjects.canonicalJson(b), check = (ok, text) => { if (!ok) throw new Error(text); };
    const draft = async (s, project, calculation, base) => { const x = { ...draftOf(project, calculation, second), baseRevisionId: base }; await s.saveDraft(x); return x.draftId; };
    const actions = {
      createProject: (s) => s.createProject({ name: "Новий" }),
      updateProject: (s, x) => s.updateProject(x.project.id, 1, { name: "Інша назва" }),
      setSite: (s, x) => s.setSite(x.project.id, 1, { site }),
      updateCalculation: (s, x) => s.updateCalculation(x.a.id, 1, { title: "Інша назва" }),
      "новий розрахунок із чернетки": (s, x) => s.createCalculation({ projectId: x.project.id, title: "Із чернетки", snapshot: second, draftId: x.free }),
      "новий розрахунок у новому проєкті": (s, x) => s.createCalculation({ newProject: { name: "Новий" }, title: "Із чернетки", snapshot: second, draftId: x.free }),
      "нова редакція з чернетки": (s, x) => s.saveRevision({ calculationId: x.a.id, baseRevisionId: x.a2, snapshot: first, comment: "нова", draftId: x.own }),
      restoreRevision: (s, x) => s.restoreRevision({ calculationId: x.a.id, baseRevisionId: x.a2, revisionId: x.a1 }),
      setRevisionComment: (s, x) => s.setRevisionComment(x.a1, "інший"),
      copyCalculation: (s, x) => s.copyCalculation(x.a.id),
      setCalculationTrashed: (s, x) => s.setCalculationTrashed(x.a.id, 1, true),
      setProjectTrashed: (s, x) => s.setProjectTrashed(x.project.id, 1, true),
      deleteCalculationForever: (s, x) => s.deleteCalculationForever(x.gone.id),
      deleteProjectForever: (s, x) => s.deleteProjectForever(x.old.id),
      saveDraft: (s, x) => draft(s, x.project, null, null),
      continueDraft: (s, x) => s.continueDraft(x.free),
      discardDraft: (s, x) => s.discardDraft(x.free),
      ...Object.fromEntries(Object.entries(files).map(([name, text]) => ["import " + name, (s) => s.importFile(toFile(text))]))
    };
    const done = {};
    for (const [name, act] of Object.entries(actions)) for (let k = 0; ; k++) {
      const place = `${name}, після запису ${k}: `;
      left = Infinity;
      await new Promise((ok, no) => { const q = indexedDB.deleteDatabase("vk-projects"); q.onsuccess = ok; q.onerror = q.onblocked = no; });
      let s = await VKProjects.open();
      const x = { project: (await s.createProject({ name: "Селище" })).project, old: (await s.createProject({ name: "Старий" })).project };
      const add = (project, title) => s.createCalculation({ projectId: project.id, title, snapshot: first });
      const { calculation: a, revision } = await add(x.project, "А");
      Object.assign(x, { a, a1: revision.id, a2: (await s.saveRevision({ calculationId: a.id, baseRevisionId: revision.id, snapshot: second })).revision.id, gone: (await add(x.project, "Зайвий")).calculation });
      x.free = await draft(s, x.project, null, null);
      x.own = await draft(s, x.project, a, x.a2);
      await draft(s, x.project, x.gone, x.gone.currentRevisionId);
      await s.setCalculationTrashed(x.gone.id, 1, true);
      await draft(s, x.old, (await add(x.old, "Б")).calculation, null).catch(() => {});
      await s.setProjectTrashed(x.old.id, 1, true);
      const before = await dump();
      left = k; cuts = 0;
      await act(s, x);
      left = Infinity;
      const cut = cuts > 0;
      s.close();
      s = await VKProjects.open();
      const after = await dump(), by = (list, key = "id") => new Map(list.map((v) => [v[key], v])), projects = by(after.projects), calculations = by(after.calculations), snapshots = by(after.snapshots, "revisionId");
      // Усі зв'язки цілі, зайвих записів немає.
      check(after.revisions.length === after.snapshots.length && after.revisions.every((v) => snapshots.has(v.id) && calculations.has(v.calculationId)), place + "редакції та знімки");
      for (const c of after.calculations) {
        const chain = after.revisions.filter((v) => v.calculationId === c.id).sort((p, q) => p.number - q.number);
        check(projects.has(c.projectId) && chain.length && chain.every((v, i) => v.number === i + 1) && chain.at(-1).id === c.currentRevisionId, place + "ланцюжок редакцій");
      }
      check(after.drafts.every((d) => projects.has(d.projectId) && (d.calculationId === null || calculations.has(d.calculationId))), place + "чернетки");
      // Попередні дані на місці, крім тих, які саме видаляли назавжди.
      const lost = (now, old, key) => old.filter((v) => !now.has(v[key]));
      if (!/Forever/.test(name)) check(!lost(projects, before.projects, "id").length && !lost(calculations, before.calculations, "id").length && !lost(snapshots, before.snapshots, "revisionId").length, place + "зникли давні записи");
      else check(calculations.has(x.a.id) && snapshots.has(x.a1) && snapshots.has(x.a2), place + "зникли сторонні записи");
      // Чернетка зникає лише тоді, коли її вміст уже збережено.
      const drafts = by(after.drafts, "draftId");
      if (/чернетки/.test(name)) check(drafts.has(x.free) && drafts.has(x.own) || after.revisions.length === before.revisions.length + 1, place + "роботу втрачено");
      if (name === "continueDraft") check(after.drafts.length >= before.drafts.length, place + "чернетку втрачено");
      // Лічильник не відстає: інакше сторінка сказала б, що після резервного файла змін не було.
      const content = ({ meta, imports, projects, ...rest }) => ({ ...rest, projects: projects.map(({ projectDataVersion, updatedAt, ...v }) => v) });
      const of = (all, id) => { const { projects, calculations, revisions } = content(all), mine = calculations.filter((v) => v.projectId === id); return { projects: projects.filter((v) => v.id === id), mine, revisions: revisions.filter((v) => mine.some((c) => c.id === v.calculationId)) }; };
      const version = (all) => all.meta[0].workspaceDataVersion;
      check(same(content(before), content(after)) || version(after) > version(before), place + "лічильник кабінету");
      for (const old of before.projects) if (projects.has(old.id)) check(same(of(before, old.id), of(after, old.id)) || projects.get(old.id).projectDataVersion > old.projectDataVersion, place + "лічильник проєкту");
      // Далі все працює: списки, збереження й файл, який сайт сам приймає.
      await Promise.all([s.listProjects(), s.listProjects({ trashed: true }), s.listTrashedCalculations(), ...after.projects.map((v) => s.getProject(v.id))]);
      for (const c of after.calculations) if (c.trashedAt === null && projects.get(c.projectId).trashedAt === null) {
        const { items } = snapshots.get(c.currentRevisionId).snapshot, next = same(items, first.items) ? second : first;
        check((await s.saveRevision({ calculationId: c.id, baseRevisionId: c.currentRevisionId, snapshot: next })).saved, place + "наступна редакція");
      }
      await VKProjects.readFile((await s.exportWorkspace()).files[0].blob);
      s.close();
      if (!cut) { done[name] = k; break; }
    }
    return done;
  }, { first, second, files, site: SITE });
  assert.equal(Object.keys(done).length, 20);
  // Кожну дію справді обривали хоча б раз, а складні кілька разів.
  assert.ok(Object.values(done).every((k) => k >= 1) && done["нова редакція з чернетки"] >= 6, JSON.stringify(done));
  await finish(s);
});

test("оновлення бази: послідовно, а помилка не чіпає старих даних", async () => {
  const s = await start(), ids = await seed(s.page);
  const r = await s.page.evaluate(async () => {
    const before = JSON.stringify(await dump()), steps = [], out = {};
    const two = (db) => { steps.push(2); db.createObjectStore("attachments", { keyPath: "id" }); }, broken = () => { steps.push(3); throw new Error("збій"); };
    store.close();
    out.failed = await code(VKProjects.open({ migrations: [...VKProjects.MIGRATIONS, two, broken] }));
    out.unchanged = before === JSON.stringify(await dump());
    window.store = await VKProjects.open();
    out.works = (await store.listProjects()).length;
    // Стара вкладка зберігає чернетку, звільняє базу й просить оновити сторінку.
    const events = [];
    window.old = await VKProjects.open({ onVersionChange: async () => { await old.createProject({ name: "Остання зміна" }); events.push("чернетку збережено"); }, onClosed: (text) => events.push(text) });
    store.close();
    steps.length = 0;
    const three = (db, tx) => { steps.push(3); tx.objectStore("projects").createIndex("name", "name"); };
    const next = await VKProjects.open({ migrations: [...VKProjects.MIGRATIONS, two, three] });
    out.steps = steps;
    out.events = events;
    out.projects = (await next.listProjects()).map((x) => x.name).sort();
    out.oldTab = await code(old.listProjects());
    out.oldSite = await code(VKProjects.open());
    return out;
  });
  assert.deepEqual([r.failed, r.unchanged, r.works], ["migration", true, 1]);
  assert.deepEqual(r.steps, [2, 3]);
  assert.deepEqual([r.events[0], /Оновіть сторінку/.test(r.events[1])], ["чернетку збережено", true]);
  assert.deepEqual([r.projects, r.oldTab, r.oldSite], [["Остання зміна", "Селище"], "closed", "newer-version"]);
  assert.ok(ids.projectId);
  await finish(s);
});

test("оновлення чекає на вкладку, яка не звільняє базу, і пояснює чому", async () => {
  const s = await start({ connect: false });
  const r = await s.page.evaluate(async () => {
    const hold = await new Promise((ok) => { const q = indexedDB.open("vk-projects", 1); q.onupgradeneeded = () => VKProjects.MIGRATIONS[0](q.result); q.onsuccess = () => ok(q.result); });
    let message = "";
    const next = await VKProjects.open({ migrations: [...VKProjects.MIGRATIONS, () => {}], onBlocked: (text) => { message = text; hold.close(); } });
    const off = Object.getOwnPropertyDescriptor(globalThis, "indexedDB") ?? Object.getOwnPropertyDescriptor(Object.getPrototypeOf(globalThis), "indexedDB");
    Object.defineProperty(globalThis, "indexedDB", { configurable: true, get() { throw new DOMException("", "SecurityError"); } });
    const unavailable = await code(VKProjects.open());
    Object.defineProperty(globalThis, "indexedDB", off);
    return { message, works: (await next.listProjects()).length, unavailable };
  });
  assert.match(r.message, /Закрийте інші вкладки/);
  assert.deepEqual([r.works, r.unavailable], [0, "unavailable"]);
  await finish(s);
});

// Записи новішої версії сайту: інший калькулятор або новіша структура даних знайомого. Перетворює просто в базі, бо сховище таких не створює.
const fromFuture = (page, calculationId, kind) => page.evaluate(({ calculationId, kind }) => new Promise((resolve, reject) => {
  const request = indexedDB.open("vk-projects");
  request.onsuccess = () => {
    const db = request.result, tx = db.transaction([...db.objectStoreNames], "readwrite"), s = (name) => tx.objectStore(name);
    const mark = (x) => (kind === "calculator" ? { ...x, calculatorId: "future-calc", adapterDataVersion: 1 } : { ...x, adapterDataVersion: 2 });
    const each = (name, work) => { s(name).openCursor().onsuccess = (e) => { const c = e.target.result; if (!c) return; const next = work(c.value); if (next) c.update(next); c.continue(); }; };
    each("calculations", (x) => x.id === calculationId && kind === "calculator" && { ...x, calculatorId: "future-calc" });
    each("drafts", (x) => x.calculationId === calculationId && mark({ ...x, items: [{ future: true }], editing: { itemId: null, values: {} } }));
    s("revisions").index("calculationId").getAll(calculationId).onsuccess = (e) => {
      for (const x of e.target.result) {
        s("revisions").put({ ...x, adapterDataVersion: kind === "calculator" ? 1 : 2, methods: [{ id: "future", version: "1.0" }] });
        s("snapshots").get(x.id).onsuccess = ({ target: { result: { revisionId, snapshot } } }) => s("snapshots").put({ revisionId, snapshot: mark({ ...snapshot, methods: [], items: snapshot.items.map(({ display, adopted, ...item }) => ({ ...item, parameters: [{ key: "n1", text: "0,014" }] })) }) });
      }
    };
    tx.oncomplete = () => { db.close(); resolve(); };
    tx.onabort = () => { db.close(); reject(tx.error); };
  };
}), { calculationId, kind });

for (const [kind, name] of [["calculator", "калькулятор"], ["data", "структура даних"]]) test(`розрахунок новішої версії сайту (${name}): видно, але не змінюється й не потрапляє у файл частково`, async () => {
  const a = await start(), { page } = a, ids = await seed(page);
  await page.evaluate(async ({ ids, second }) => {
    const { project, calculations } = await store.getProject(ids.projectId);
    await store.saveDraft(draftOf(project, calculations[0], second));
    await store.createCalculation({ projectId: ids.projectId, title: "Знайомий", snapshot: second });
    store.close();
  }, { ids, second });
  await fromFuture(page, ids.calculationId, kind);
  const r = await page.evaluate(async ({ ids, first }) => {
    const before = await dump();
    window.store = await VKProjects.open();
    const { project, calculations } = await store.getProject(ids.projectId), { calculation, revision } = await store.getCalculation(ids.calculationId);
    const [draft] = await store.listDrafts(), old = (await store.listRevisions(ids.calculationId)).at(-1), view = VKProjects.viewSnapshot(await store.getSnapshot(revision.id));
    const base = { calculationId: ids.calculationId, baseRevisionId: revision.id };
    const refused = {};
    for (const [what, work] of Object.entries({
      rename: () => store.updateCalculation(ids.calculationId, calculation.metaVersion, { title: "Інша" }), copy: () => store.copyCalculation(ids.calculationId),
      save: () => store.saveRevision({ ...base, snapshot: first }), restore: () => store.restoreRevision({ ...base, revisionId: old.id }),
      comment: () => store.setRevisionComment(revision.id, "Примітка"), draft: () => store.continueDraft(draft.draftId, VKProjects.newId()),
      exportProject: () => store.exportProject(ids.projectId), exportWorkspace: () => store.exportWorkspace()
    })) refused[what] = await work().then(() => "немає помилки", (e) => [e.code, /Оновіть сторінку/.test(e.message)].join());
    const untouched = VKProjects.canonicalJson(await dump()) === VKProjects.canonicalJson(before);
    // Опис проєкту, сусідній розрахунок і кошик працюють; вміст невідомого розрахунку той самий.
    await store.updateProject(ids.projectId, project.metaVersion, { place: "Київ" });
    await store.updateCalculation(calculations[1].id, calculations[1].metaVersion, { title: "Перейменований" });
    const trashed = await store.setCalculationTrashed(ids.calculationId, calculation.metaVersion, true), inTrash = await store.listTrashedCalculations();
    const withoutIt = await store.exportProject(ids.projectId).then((x) => x.files.length), wholeRefused = await code(store.exportWorkspace());
    await store.setCalculationTrashed(ids.calculationId, trashed.metaVersion, false);
    const after = await dump(), own = (all) => VKProjects.canonicalJson([all.revisions.filter((x) => x.calculationId === ids.calculationId), all.snapshots.filter((x) => all.revisions.some((y) => y.id === x.revisionId && y.calculationId === ids.calculationId)), all.drafts]);
    return { supported: calculations.map((x) => [x.title, x.supported]), draft: [draft.supported, draft.itemCount], view, refused, untouched, inTrash: inTrash.map((x) => x.supported), withoutIt, wholeRefused, same: own(after) === own(before) };
  }, { ids, first });
  assert.deepEqual(r.supported.map((x) => x[1]), [false, true]);
  assert.deepEqual(r.draft, [false, 1]);
  assert.deepEqual(r.view.table, second.table);
  assert.deepEqual(r.view.items.map((x) => x.rows), second.items.map((x) => x.rows));
  assert.deepEqual(r.refused, Object.fromEntries(["rename", "copy", "save", "restore", "comment", "draft", "exportProject", "exportWorkspace"].map((x) => [x, "newer-version,true"])));
  assert.equal(r.untouched, true, "відкриття, перегляд і відмови нічого не записали");
  assert.deepEqual([r.inTrash, r.withoutIt, r.wholeRefused, r.same], [[false], 1, "newer-version", true]);
  await finish(a);
});

test("обірваний запис: невідомий розрахунок впорядковується лише за ключами, його дані не змінюються", async () => {
  const a = await start(), { page } = a, ids = await seed(page);
  await page.evaluate(() => store.close());
  await fromFuture(page, ids.calculationId, "calculator");
  const r = await page.evaluate(async (ids) => {
    const before = await dump();
    // Чинною лишилася попередня редакція, поруч є знімок без редакції.
    await new Promise((resolve) => {
      const request = indexedDB.open("vk-projects");
      request.onsuccess = () => {
        const db = request.result, tx = db.transaction(["calculations", "snapshots"], "readwrite");
        tx.objectStore("calculations").put({ ...before.calculations[0], currentRevisionId: before.revisions.find((x) => x.number === 1).id });
        tx.objectStore("snapshots").add({ revisionId: VKProjects.newId(), snapshot: {} });
        tx.oncomplete = () => { db.close(); resolve(); };
      };
    });
    (await VKProjects.open()).close();
    const after = await dump(), text = VKProjects.canonicalJson;
    return [after.calculations[0].currentRevisionId === before.calculations[0].currentRevisionId, after.calculations[0].calculatorId, text(after.revisions) === text(before.revisions), text(after.snapshots) === text(before.snapshots)];
  }, ids);
  assert.deepEqual(r, [true, "future-calc", true, true]);
  await finish(a);
});

test("файл із новішою структурою даних калькулятора відхиляється без жодного запису", async () => {
  const a = await start();
  const r = await a.page.evaluate(async (sample) => {
    const newer = structuredClone(sample);
    for (const x of newer.payload.revisions) x.snapshot.adapterDataVersion = 2;
    const before = await dump(), refused = await store.importFile(toFile(await sealed(newer))).catch((e) => [e.code, /Оновіть сторінку/.test(e.message)]);
    return [refused, VKProjects.canonicalJson(await dump()) === VKProjects.canonicalJson(before)];
  }, sample);
  assert.deepEqual(r, [["newer-version", true], true]);
  await finish(a);
});

test("файл проєкту: без кошика й чернеток, у новому профілі дані ті самі", async () => {
  const a = await start(), ids = await seed(a.page, "Мережа: 1/2");
  const out = await a.page.evaluate(async ({ ids, second }) => {
    const { calculation } = await store.copyCalculation(ids.calculationId, { title: "У кошику" });
    await store.setCalculationTrashed(calculation.id, 1, true);
    const { project, calculations } = await store.getProject(ids.projectId);
    await store.saveDraft(draftOf(project, calculations[0], second));
    const { files: [file], noted, trashedCalculations } = await store.exportProject(ids.projectId);
    const after = (await store.getProject(ids.projectId)).project;
    return { name: file.name, text: await file.blob.text(), noted, trashedCalculations, workspaceId: (await store.workspace()).workspaceId, saved: after.lastExport.dataVersion === after.projectDataVersion && after.lastExport.fileId === file.fileId, snapshots: await Promise.all([ids.r1, ids.r2].map(store.getSnapshot)) };
  }, { ids, second });
  assert.deepEqual([out.name, out.noted, out.trashedCalculations, out.saved], ["Мережа- 1-2.vk-project.json", true, 1, true]);
  const { payload } = JSON.parse(out.text);
  assert.deepEqual([payload.projects.length, payload.calculations.length, payload.revisions.length, payload.drafts.length], [1, 1, 2, 0]);
  const b = await start();
  const r = await b.page.evaluate(async ({ text, ids }) => {
    const { projects: [project], kind } = await store.importFile(toFile(text)), { calculations } = await store.getProject(project.id);
    const list = (await store.listRevisions(calculations[0].id)).reverse(), again = await store.importFile(toFile(text)).catch((e) => ({ code: e.code, message: e.message, projects: e.details.projects.length }));
    const repeated = await store.importFile(toFile(text), { repeat: true }), all = await dump();
    const fresh = [project.id, calculations[0].id, ...list.map((x) => x.id)].every((x) => !text.includes(x));
    return { kind, name: project.name, origin: [project.originWorkspaceId, project.originProjectId === ids.projectId], fresh, numbers: list.map((x) => [x.number, x.previousRevisionId]), first: list[0].id, snapshots: await Promise.all(list.map((x) => store.getSnapshot(x.id))), again, second: repeated.projects[0].id !== project.id, imports: all.imports.map((x) => x.projectIds.length), projects: all.projects.length };
  }, { text: out.text, ids });
  assert.deepEqual([r.kind, r.name, r.origin, r.fresh], ["project", "Мережа: 1/2", [out.workspaceId, true], true]);
  assert.deepEqual(r.numbers, [[1, null], [2, r.first]]);
  assert.deepEqual(r.snapshots, out.snapshots);
  assert.deepEqual([r.again.code, r.again.projects, r.second, r.imports, r.projects], ["repeat", 1, true, [2], 2]);
  await finish(a);
  await finish(b);
});

test("місце будівництва: запис, місце об'єкта, конфлікт вкладок, помилкові дані", async () => {
  const s = await start(), ids = await seed(s.page);
  const r = await s.page.evaluate(async ({ ids, site, PAYLOAD }) => {
    const get = async () => { const { project: { site, objectSites, metaVersion } } = await store.getProject(ids.projectId); return { site, objectSites, metaVersion }; };
    const calculations = async () => VKProjects.canonicalJson((await store.getProject(ids.projectId)).calculations), was = await calculations(), empty = await get(), set = (version, x) => store.setSite(ids.projectId, version, x);
    await set(1, { site });
    const whole = await get(), stale = await code(set(1, { site: null }));
    await set(2, { object: "Майданчик", site: { ...site, name: "Ужгород", point: null, decisions: [] } });
    const own = await get(), untouched = await calculations() === was;
    // Єдиний розрахунок об'єкта перейменовано: місце переходить разом із назвою.
    await store.updateCalculation(ids.calculationId, 1, { object: "Котельня" });
    const renamed = await get();
    const bad = [];
    for (const x of [{ ...site, code: "UA1" }, { ...site, lat: 90 }, { ...site, lon: "23" }, { ...site, point: { lat: 49 } }, { ...site, extra: 1 }, { ...site, name: "" }, { ...site, decisions: [site.decisions[0], site.decisions[0]] }]) bad.push(await code(set(3, { site: x })));
    const kept = await get();
    await set(kept.metaVersion, { object: "Котельня", site: null });
    await set(kept.metaVersion + 1, { site: { ...site, name: PAYLOAD } });
    const text = (await get()).site.name;
    await set(kept.metaVersion + 2, { site: null });
    return { empty, whole, stale, own, untouched, renamed, bad, same: VKProjects.canonicalJson(kept) === VKProjects.canonicalJson(renamed), text, last: await get() };
  }, { ids, site: SITE, PAYLOAD });
  assert.deepEqual([r.empty.site, r.empty.objectSites, r.whole.site, r.stale], [undefined, undefined, SITE, "conflict"]);
  assert.deepEqual([r.own.site, r.own.objectSites.map((x) => [x.object, x.site.name])], [SITE, [["Майданчик", "Ужгород"]]]);
  assert.equal(r.untouched, true, "збережених розрахунків місце не змінює");
  assert.deepEqual(r.renamed.objectSites.map((x) => x.object), ["Котельня"]);
  assert.ok(r.bad.every((x) => x !== "немає помилки" && !x.startsWith("не ProjectsError")), JSON.stringify(r.bad));
  assert.equal(r.same, true, "відхилене нічого не змінило");
  assert.deepEqual([r.text, r.last.site, r.last.objectSites], [PAYLOAD, undefined, undefined]);
  await finish(s);
});

test("місце будівництва у файлі: переноситься повністю, а файл без місця лишається без нього", async () => {
  const a = await start(), ids = await seed(a.page);
  const files = await a.page.evaluate(async ({ ids, site }) => {
    const text = async () => { const { files: [file] } = await store.exportProject(ids.projectId); return file.blob.text(); };
    const without = await text();
    await store.setSite(ids.projectId, 1, { site });
    await store.setSite(ids.projectId, 2, { object: "Майданчик", site: { ...site, point: null } });
    return { without, withSite: await text(), copy: await (await store.exportWorkspace()).files[0].blob.text() };
  }, { ids, site: SITE });
  const [without, withSite] = [files.without, files.withSite].map((x) => JSON.parse(x));
  assert.ok(!("site" in without.payload.projects[0]) && !("objectSites" in without.payload.projects[0]), "склад файла без місця той самий, що й раніше");
  assert.deepEqual([Object.keys(withSite), withSite.formatVersion], [Object.keys(without), 1], "версію формату не змінено");
  const b = await start();
  const read = await b.page.evaluate(async ({ files, sample }) => {
    const out = [];
    for (const text of [files.without, files.withSite, files.copy, sample]) { const { projects: [project] } = await store.importFile(toFile(text), { repeat: true }), saved = (await store.getProject(project.id)).project; out.push([saved.site ?? null, saved.objectSites ?? null]); }
    const spoiled = JSON.parse(files.withSite);
    spoiled.payload.projects[0].site.point.lat = 1000;
    return { out, spoiled: await code(store.importFile(toFile(await sealed(spoiled)))) };
  }, { files, sample: data("zrazok-v1.vk-project.json") });
  const both = [SITE, [{ object: "Майданчик", site: { ...SITE, point: null } }]];
  assert.deepEqual(read.out, [[null, null], both, both, [null, null]]);
  assert.notEqual(read.spoiled, "немає помилки");
  await finish(a);
  await finish(b);
});

test("повна копія відновлює проєкти, редакції, чернетки й кошик", async () => {
  const a = await start(), ids = await seed(a.page), trashed = await seed(a.page, "У кошику");
  const text = await a.page.evaluate(async ({ ids, trashed, second }) => {
    const { project, calculations } = await store.getProject(ids.projectId);
    await store.saveDraft(draftOf(project, calculations[0], second));
    await store.setProjectTrashed(trashed.projectId, 1, true);
    const { files } = await store.exportWorkspace();
    if (files.length !== 1 || files[0].kind !== "workspace") throw new Error("очікувався один файл");
    const meta = await store.workspace();
    if (meta.lastExport.dataVersion !== meta.workspaceDataVersion) throw new Error("хибний лічильник копії");
    return files[0].blob.text();
  }, { ids, trashed, second });
  // Порівняння без внутрішніх ID і службових лічильників, але з усіма зв'язками.
  const shape = (page) => page.evaluate(async () => {
    const all = await dump(), n = new Map(), name = (id) => id === null ? null : n.get(id);
    all.projects.forEach((x) => n.set(x.id, x.name));
    all.calculations.forEach((x) => n.set(x.id, name(x.projectId) + "/" + x.title));
    all.revisions.forEach((x) => n.set(x.id, name(x.calculationId) + "/" + x.number));
    const sorted = (list) => list.map((x) => VKProjects.canonicalJson(x)).sort();
    return {
      projects: sorted(all.projects.map(({ id, metaVersion, projectDataVersion, lastExport, originWorkspaceId, originProjectId, ...x }) => x)),
      calculations: sorted(all.calculations.map(({ id, metaVersion, ...x }) => ({ ...x, projectId: name(x.projectId), currentRevisionId: name(x.currentRevisionId) }))),
      revisions: sorted(all.revisions.map(({ id, ...x }) => ({ ...x, calculationId: name(x.calculationId), previousRevisionId: name(x.previousRevisionId) }))),
      snapshots: sorted(all.snapshots.map((x) => ({ ...x, revisionId: name(x.revisionId) }))),
      drafts: sorted(all.drafts.map(({ draftId, ...x }) => ({ ...x, projectId: name(x.projectId), calculationId: name(x.calculationId), baseRevisionId: name(x.baseRevisionId) })))
    };
  });
  const b = await start();
  await b.page.evaluate((x) => store.importFile(toFile(x)), text);
  const [was, now] = [await shape(a.page), await shape(b.page)];
  assert.deepEqual([was.projects.length, was.revisions.length, was.drafts.length], [2, 4, 1]);
  assert.deepEqual(now, was);
  await finish(a);
  await finish(b);
});

test("велика копія ділиться на незалежні частини, завеликий проєкт не експортується", async () => {
  const s = await start();
  for (const name of ["Перший", "Другий", "Третій"]) await seed(s.page, name);
  const parts = await s.page.evaluate(async () => {
    const { files: [whole] } = await store.exportWorkspace();
    window.limit = Math.ceil(whole.blob.size * 0.75);
    store.close();
    window.store = await VKProjects.open({ maxFileBytes: limit });
    const { files } = await store.exportWorkspace(), fits = files.every((x) => x.blob.size <= limit);
    if (!fits) throw new Error("частина більша за ліміт");
    return Promise.all(files.map(async (x) => ({ name: x.name, text: await x.blob.text() })));
  });
  assert.equal(parts.length, 2);
  assert.match(parts[0].name, /^VK-usi-proekty-\d{4}-\d\d-\d\d-1-z-2\.vk-workspace-part\.json$/);
  assert.deepEqual(JSON.parse(parts[0].text).payload.backupSet.parts.map((x) => x.projects.map((p) => p.name)), [["Перший", "Другий"], ["Третій"]]);
  const b = await start();
  const r = await b.page.evaluate(async (texts) => {
    const last = await store.importFile(toFile(texts[1])), repeat = await code(store.importFile(toFile(texts[1])));
    // Та сама частина з іншим fileId теж розпізнається.
    const twin = await code(store.importFile(toFile({ ...JSON.parse(texts[1]), fileId: VKProjects.newId() })));
    const first = await store.importFile(toFile(texts[0]));
    return { missing: last.missingParts, repeat, twin, left: first.missingParts, projects: (await store.listProjects()).map((x) => x.name).sort() };
  }, parts.map((x) => x.text));
  assert.deepEqual(r, { missing: [{ partIndex: 1, partCount: 2, projects: ["Перший", "Другий"] }], repeat: "repeat", twin: "repeat", left: [], projects: ["Другий", "Перший", "Третій"] });
  const large = await s.page.evaluate(async () => {
    const before = JSON.stringify(await dump()), [project] = await store.listProjects(), out = [];
    store.close();
    window.store = await VKProjects.open({ maxFileBytes: 20000 });
    for (const work of [() => store.exportWorkspace(), () => store.exportProject(project.id), () => store.importFile(new Blob([" ".repeat(20001)]))]) out.push(await work().catch((e) => [e.code, e.details.projects?.length ?? 0]));
    return { out, unchanged: before === JSON.stringify(await dump()) };
  });
  assert.deepEqual(large, { out: [["project-too-large", 3], ["project-too-large", 1], ["file-too-large", 0]], unchanged: true });
  await finish(s);
  await finish(b);
});

test("аварійний файл: нова чернетка без редакцій, розрахунок лише після збереження", async () => {
  const s = await start({ connect: false });
  const r = await s.page.evaluate(async ({ second, sampleText }) => {
    // Файл формується без сховища: саме тоді він і потрібен.
    const file = await VKProjects.recoveryFile({ draft: { ...draftOf(null, null, second), draftVersion: 1, createdAt: new Date().toISOString(), savedAt: new Date().toISOString(), calculationTitle: "Втрачений" } });
    const databases = (await indexedDB.databases?.())?.length ?? 0;
    window.store = await VKProjects.open();
    const { kind, projects: [project] } = await store.importFile(file.blob), [draft] = await store.listDrafts({ projectId: project.id });
    const before = { calculations: (await store.getProject(project.id)).calculations.length, draft: [draft.calculationTitle, draft.calculationId, draft.baseRevisionId, draft.unfinishedItem] };
    await store.saveDraft(await store.getDraft(draft.draftId));
    const saved = await store.createCalculation({ projectId: project.id, title: draft.calculationTitle, snapshot: second, draftId: draft.draftId });
    const fromSample = await store.importFile(toFile(sampleText));
    return { name: file.name, databases, kind, project: project.name, before, number: saved.revision.number, drafts: (await store.listDrafts({ projectId: project.id })).length, sample: fromSample.projects[0].name };
  }, { second, sampleText: data("zrazok-v1.vk-recovery.json") });
  assert.deepEqual(r, { name: "Втрачений.vk-recovery.json", databases: 0, kind: "recovery", project: "Відновлена чернетка", before: { calculations: 0, draft: ["Втрачений", null, null, true] }, number: 1, drafts: 0, sample: "Відновлена чернетка" });
  // Якщо проєкт відомий, створюється його окрема копія, а сам він не змінюється.
  const ids = await seed(s.page);
  const known = await s.page.evaluate(async ({ ids, second }) => {
    const { project, calculations } = await store.getProject(ids.projectId), at = new Date().toISOString();
    const file = await VKProjects.recoveryFile({ project, workspaceId: (await store.workspace()).workspaceId, draft: { ...draftOf(project, calculations[0], second), draftVersion: 1, createdAt: at, savedAt: at } });
    const { projects: [copy] } = await store.importFile(file.blob);
    return { name: copy.name, other: copy.id !== project.id, origin: copy.originProjectId === project.id, same: JSON.stringify(project) === JSON.stringify((await store.getProject(ids.projectId)).project), calculations: (await store.getProject(copy.id)).calculations.length };
  }, { ids, second });
  assert.deepEqual(known, { name: "Селище", other: true, origin: true, same: true, calculations: 0 });
  await finish(s);
});

test("мережева ізоляція: проєкти працюють без мережі й нічого не надсилають", async (t) => {
  // Код модуля не містить засобів передавання даних, виконання коду чи показу HTML.
  const code = source.replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, "");
  for (const word of ["fetch", "XMLHttpRequest", "sendBeacon", "WebSocket", "WebTransport", "EventSource", "RTCPeerConnection", "importScripts", "Worker", "innerHTML", "outerHTML", "insertAdjacentHTML", "document", "eval", "location", "history", "localStorage", "sessionStorage", "postMessage", "BroadcastChannel", "cookie"]) assert.doesNotMatch(code, new RegExp("\\b" + word + "\\b"), word);
  assert.doesNotMatch(code, /https?:|\bimport\s*\(|new Function/);
  const s = await start(), sockets = [];
  s.page.on("websocket", (x) => sockets.push(x.url()));
  assert.deepEqual(s.requests.filter((x) => !x.endsWith("/favicon.ico")), [ADDRESS, ADDRESS + "assets/projects.js"]);
  s.requests.length = 0;
  await s.context.setOffline(true);
  // Режим «без мережі» в тестовому WebKit забороняє читати навіть Blob із пам'яті. Тоді мережу вмикаємо, а відсутність запитів перевіряємо так само.
  if (!await s.page.evaluate(() => new Blob(["x"]).arrayBuffer().then(() => true, () => false))) {
    t.diagnostic("цей браузер у тестовому режимі без мережі не читає Blob із пам'яті");
    await s.context.setOffline(false);
  }
  await s.page.evaluate(() => { localStorage.setItem("vk-water-pressure-history-v1", "[1]"); window.sent = []; for (const [owner, name] of [[window, "fetch"], [navigator, "sendBeacon"], [XMLHttpRequest.prototype, "open"]]) { const real = owner[name]; owner[name] = function (...args) { sent.push(name); return real.apply(this, args); }; } });
  const ids = await seed(s.page, "ТАЄМНИЙ ПРОЄКТ " + PAYLOAD);
  const r = await s.page.evaluate(async ({ ids, second }) => {
    const { project, calculations } = await store.getProject(ids.projectId), draft = draftOf(project, calculations[0], second);
    await store.updateProject(project.id, 1, { client: "ТАЄМНИЙ ЗАМОВНИК" });
    await store.saveDraft(draft);
    const lock = await VKProjects.holdEditor(calculations[0].id, draft.draftId);
    // Без очікування: Firefox відповідає лише після рішення користувача.
    void VKProjects.requestPersistence();
    await VKProjects.storageEstimate();
    const files = [...(await store.exportProject(project.id)).files, ...(await store.exportWorkspace()).files];
    for (const x of files) await store.importFile(x.blob);
    await store.setProjectTrashed(project.id, 2, true);
    await store.deleteProjectForever(project.id);
    lock.release();
    await new Promise((ok) => setTimeout(ok, 300));
    return { sent, address: location.href, title: document.title, cookie: document.cookie, local: { ...localStorage }, session: sessionStorage.length, resources: performance.getEntriesByType("resource").map((x) => x.name).filter((x) => !x.endsWith("/favicon.ico")), hacked: window.hacked, files: files.length };
  }, { ids, second });
  assert.deepEqual(r, { sent: [], address: ADDRESS, title: "Проба", cookie: "", local: { "vk-water-pressure-history-v1": "[1]" }, session: 0, resources: [ADDRESS + "assets/projects.js"], hacked: undefined, files: 2 });
  assert.deepEqual(s.requests.filter((x) => !x.endsWith("/favicon.ico")), [], "жодного запиту під час роботи з проєктами");
  assert.deepEqual(sockets, []);
  await finish(s);
});
