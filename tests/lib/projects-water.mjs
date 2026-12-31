// Спільне для тестів водоспоживання в «Проєктах»: той самий код, що на сторінці, але поза браузером.
import vm from "node:vm";
import { data, files, read, water } from "./water-consumption.mjs";

const load = (path, name) => { globalThis[name] = vm.runInThisContext(`(() => {${read(path)}\nreturn ${name};})()`, { filename: path }); return globalThis[name]; };
globalThis.WaterConsumption = water;
export const R = load("assets/water-consumption-report.js", "WaterReport");
export const P = load("assets/projects.js", "VKProjects");
load("assets/projects-calculator.js", "VKProjectCalculator");
export const V = load("assets/projects-water-consumption-dbn-64.js", "VKWaterConsumption");

export const HOST = { CALC_VERSION: "0.4.0", METHOD_VERSION: water.METHOD_VERSION };
export const SETS = Object.values(water.DATASETS).map((x) => ({ ...x, sha256: "0123456789abcdef" }));
export const HEAT = { winter: 5, summer: null, hot: 55, loss: "pipes", percent: 10, lossK: 11, lossS: 7, lengthK: null, lengthS: null };
const plain = (x) => JSON.parse(JSON.stringify(x));

// Введене → запис знімка. ID записів стабільні, тому результат порівнянний.
export function itemOf(items, { climate = "2", residential = "A6A9", specific = "each", drain = 8, heat = HEAT, site = null, saved = null, itemId = P.newId(), text = `${["I", "II", "III", "IV"][climate - 1]}.`, tables = data } = {}) {
  const inputs = plain({ climate, site, residential, specific, drain, heat: { ...HEAT, ...heat }, items });
  const shot = R.snapshot({ climate: { row: climate }, residential, specific, drain, heat: inputs.heat, items: inputs.items }, tables, { calculator: HOST.CALC_VERSION, object: "", climate: { row: climate, text }, place: site, datasets: SETS });
  return plain(V.SPEC.toItem({ itemId, inputs, saved, shot, sets: SETS }, HOST));
}
export function snapshotOf(item) {
  const { SPEC } = V, items = [item];
  return plain({ snapshotVersion: 1, calculatorId: SPEC.calculatorId, adapterDataVersion: SPEC.dataVersion, ...SPEC.snapshotExtras(items, HOST), calcVersion: HOST.CALC_VERSION, methodVersion: HOST.METHOD_VERSION, datasets: SPEC.usedDatasets(items), summary: SPEC.summaryOf(items),
    table: { columns: SPEC.table.map(([title, unit]) => ({ title, unit })), rows: items.map((x) => SPEC.table.map(([, , value]) => value(x) ?? "—")) }, items });
}
// Файл проєкту з одним розрахунком. Контрольна сума правильна, тому перевіряється саме вміст.
export async function fileOf(snapshots, { project = {}, name = "Тестовий проєкт", calculation = {} } = {}) {
  const at = "2026-12-29T08:00:00.000Z", projectId = P.newId(), calculationId = P.newId(), list = [snapshots].flat(), ids = list.map(() => P.newId());
  const payload = {
    workspaceId: P.newId(), projects: [{ id: projectId, name, code: "", client: "", place: "", author: "", note: "", createdAt: at, updatedAt: at, trashedAt: null, originWorkspaceId: null, originProjectId: null, ...project }],
    calculations: [{ id: calculationId, projectId, calculatorId: list[0].calculatorId, title: "Водоспоживання", object: "", system: "", order: 0, currentRevisionId: ids.at(-1), createdAt: at, updatedAt: at, trashedAt: null, ...calculation }],
    revisions: list.map((snapshot, i) => ({ id: ids[i], calculationId, number: i + 1, previousRevisionId: i ? ids[i - 1] : null, restoredFromRevisionId: null, createdAt: at, comment: "", snapshot })), drafts: []
  };
  const canonical = P.canonicalJson(payload);
  return JSON.stringify({ formatId: "vk-dovidnyk-projects", formatVersion: 1, kind: "project", fileId: P.newId(), exportedAt: at, payload, checksum: { algorithm: "SHA-256", canonicalization: "RFC8785", value: await P.sha256(canonical) } });
}
export const readBack = async (snapshot) => (await P.readFile(new Blob([await fileOf(snapshot)]))).payload.revisions[0].snapshot;
export { data, files, read, water };
