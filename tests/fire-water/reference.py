#!/usr/bin/env python3
"""Незалежна перевірка контрольних прикладів пожежного водопостачання (Етап А).

Це НЕ розрахункове ядро сайту. Програма:
1) має власні таблиці, набрані з друкованих сторінок ДБН окремо від CSV бібліотеки;
2) порівнює їх із кожною клітинкою data/library/normative/;
3) рахує кожну перевірку control-cases.json і порівнює з числом, яке пораховано вручну.

Запуск із кореня репозиторію: python3 tests/fire-water/reference.py
"""
import csv
import itertools
import json
import math
from pathlib import Path

HERE = Path(__file__).resolve().parent
LIB = HERE.parents[1] / "data/library/normative"
INF = math.inf


class Gap(str):
    """Клітинка без числа. Три різні стани, жоден не є нулем і не замінює інший."""


DASH = Gap("dash")              # у нормі надруковано прочерк
EMPTY = Gap("blank")            # у нормі клітинка порожня, навіть без прочерку
NOT_NORMED = Gap("not_normed")  # у нормі написано «не нормується»

# --- Таблиці, набрані зі сторінок ДБН ---------------------------------------------------------
# ДБН В.2.5-74, табл. 3: верхня межа (включно), пожеж, до 2 поверхів, 3 і вище
T3 = [(1e3, 1, 5, 10), (5e3, 1, 10, 10), (1e4, 1, 10, 15), (25e3, 2, 10, 15), (5e4, 2, 20, 25), (1e5, 2, 25, 35),
      (2e5, 3, NOT_NORMED, 40), (3e5, 3, NOT_NORMED, 55), (4e5, 3, NOT_NORMED, 70), (5e5, 3, NOT_NORMED, 80), (6e5, 3, NOT_NORMED, 85), (7e5, 3, NOT_NORMED, 90),
      (8e5, 3, NOT_NORMED, 95), (1e6, 3, NOT_NORMED, 100)]
T4_V = [1, 5, 25, 50, 150]
T4 = {"residential": {(1, 2): [10, 10, DASH, DASH, DASH], (3, 12): [10, 15, 15, 20, DASH],
                      (13, 16): [DASH, DASH, 20, 25, DASH], (17, 25): [DASH, DASH, DASH, 25, 30]},
      "public": {(1, 2): [10, 10, 15, DASH, DASH], (3, 6): [10, 15, 20, 25, 30],
                 (7, 12): [DASH, DASH, 25, 30, 35], (13, 16): [DASH, DASH, DASH, 30, 35]}}
T5_V = [3, 5, 20, 50, 200, 400, 600]
T5 = [("I II", "ГД", [10, 10, 10, 10, 15, 20, 25]), ("I II", "АБВ", [10, 10, 15, 20, 30, 35, 40]),
      ("III", "ГД", [10, 10, 15, 25, 35, DASH, DASH]), ("III", "В", [10, 15, 20, 30, 40, DASH, DASH]),
      ("IIIa", "ГД", [10, 10, 15, 15, 20, DASH, DASH]), ("IIIa", "АБВ", [15, 15, 20, 25, 35, DASH, DASH]),
      ("IIIb", "ГД", [15, 20, 25, 35, DASH, DASH, DASH]), ("IIIb", "В", [20, 25, 30, 45, DASH, DASH, DASH]),
      ("IV", "ГД", [10, 15, 20, 30, DASH, DASH, DASH]), ("IV V", "ВД", [15, 20, 25, 40, DASH, DASH, DASH]),
      ("IVa", "ГД", [20, 25, 30, 40, DASH, DASH, DASH]), ("IVa", "В", [25, 30, 35, 50, DASH, DASH, DASH])]
T6_V = [50, 100, 200, 300, 400, 500, 600, 700, 800]
T6 = [("I II", "АБВ", [20, 30, 40, 50, 60, 70, 80, 90, 100]), ("I II", "ГД", [10, 15, 20, 25, 30, 35, 40, 45, 50])]
T7 = [(30, 50, 15), (51, 100, 20), (100, 300, 25), (301, 1000, 40), (1001, INF, 50)]
# ДБН В.2.5-64, табл. 3: тип, H понад, H до, V від, V від включно, V до включно, струменів, л/с
I3 = [("residential", 26.5, 47, 0, 1, INF, 1, 2.5), ("residential", 47, 73.5, 0, 1, INF, 2, 2.5),
      ("dormitory_public", 0, 26.5, 5e3, 1, 25e3, 1, 2.5), ("dormitory_public", 0, 26.5, 25e3, 0, INF, 2, 2.5),
      ("dormitory_public", 26.5, 47, 0, 1, 25e3, 2, 2.5), ("dormitory_public", 26.5, 47, 25e3, 0, INF, 3, 2.5),
      ("dormitory_public", 47, 73.5, 0, 1, 5e4, 4, 5), ("dormitory_public", 47, 73.5, 5e4, 0, INF, 8, 5),
      ("administrative_amenity", 0, 47, 5e3, 1, 25e3, 1, 2.5), ("administrative_amenity", 0, 47, 25e3, 0, INF, 2, 2.5),
      ("administrative_amenity", 47, INF, 0, 1, 5e4, 4, 2.5), ("administrative_amenity", 47, INF, 5e4, 0, INF, 8, 2.5),
      ("multifunctional", 0, 26.5, 5e3, 1, 25e3, 2, 2.5), ("multifunctional", 0, 26.5, 25e3, 0, INF, 3, 2.5),
      ("multifunctional", 26.5, 47, 0, 1, 25e3, 3, 2.5), ("multifunctional", 26.5, 47, 25e3, 0, INF, 4, 2.5),
      ("multifunctional", 47, 73.5, 0, 1, 5e4, 4, 5), ("multifunctional", 47, 73.5, 5e4, 0, INF, 8, 5),
      ("trade", 0, INF, 5e3, 1, 25e3, 2, 2.5), ("trade", 0, INF, 25e3, 1, 5e4, 3, 2.5), ("trade", 0, INF, 5e4, 0, INF, 4, 2.5)]
I4_V = [.5, 5, 10, 50, 100, 200, 300, 400, 500]
A, B = (2, 2.5), (2, 5)
I4 = [("I II IIIa", "АБВ", [A, B, B, B, B, (3, 5), (3, 5), (4, 5)]), ("III", "В", [A, B, B, B, B, EMPTY, EMPTY, EMPTY]),
      ("III", "ГД", [DASH, A, A, A, A, DASH, DASH, DASH]), ("IIIb IV IVa V", "В", [A, B, B] + [DASH] * 5),
      ("IIIb IV IVa V", "ГД", [DASH, A, A] + [DASH] * 5)]
I5 = {50: {6: (DASH, 2.6, 3.4), 8: (DASH, 2.9, 4.1), 10: (DASH, 3.3, 4.6), 12: (2.6, 3.7, 5.2), 14: (2.8, 4.2, DASH),
           16: (3.2, 4.6, DASH), 18: (3.6, 5.1, DASH)},
      65: {6: (DASH, 2.6, 3.4), 8: (DASH, 2.9, 4.1), 10: (DASH, 3.3, 4.6), 12: (2.6, 3.7, 5.2), 14: (2.8, 4.2, 5.7),
           16: (3.2, 4.6, 6.3), 18: (3.6, 5.1, 7), 20: (4, 5.6, 7.5)}}
I6 = {"I": 150, "II": 120, "III": 120, "IIIa": 60, "IIIb": 30, "IV": 30, "IVa": 30, "V": 30}

# --- Стани (ТЗ, 7.1) ---------------------------------------------------------------------------
OK, DATA, DECISION, CONFLICT = "calculated", "need_data", "engineering_decision", "conflict"
NOT_REQUIRED = "not_required"


def res(status, **values):
    return {"status": status, **values}


def conflict(variants):
    """Норма дає два числа: показати обидва; більше – окремо, не як нормативний результат."""
    return res(CONFLICT, variants=sorted(variants), conservative_lps=max(variants))


def up(limits, x):
    """Номер діапазону з верхньою межею включно; None, якщо x вище таблиці."""
    return next((i for i, hi in enumerate(limits) if x <= hi), None)


def gap(value):
    return value is None or isinstance(value, Gap)


# --- Зовнішнє пожежогасіння, ДБН В.2.5-74, розд. 6.2 ---------------------------------------------
def supply_621(use, population=None, floors=None, area_m2=None, volume_m3=None, degree=None,
               category=None, flow_lps=None, in_settlement=None, industrial_goods=False, combustible_insulation=None,
               ring_main=True, hydrant_distance_m=None):
    """6.2.1: чи дозволено гасіння з ємностей (tank) і чи дозволено не передбачати водопостачання (omit)."""
    good = degree in ("I", "II")
    tank = {"settlement": (population or INF) <= 5000 or not ring_main,
            "public_detached": (volume_m3 or INF) <= 1000,
            "production": category in ("В", "Г", "Д") and flow_lps == 10,
            "fodder_store": (volume_m3 or INF) <= 1000, "fertilizer_store": (volume_m3 or INF) <= 5000,
            "radio": True, "cold_store": True, "vegetable_store": True,
            "fuel_station": in_settlement is False or (flow_lps or INF) <= 15}.get(use, False)
    omit = {"settlement": (population or INF) <= 50 and (floors or INF) <= 2 and (area_m2 or INF) <= 250,
            "catering": in_settlement is False and (volume_m3 or INF) <= 1000,
            "trade": in_settlement is False and (area_m2 or INF) <= 150 and not industrial_goods,
            "public_detached": in_settlement is True and good and (volume_m3 or INF) <= 250,
            "production": good and category == "Д" and (volume_m3 or INF) <= 1000 and combustible_insulation is False,
            "concrete_plant": good and in_settlement is True and (hydrant_distance_m or INF) <= 200,
            "seasonal_station": (volume_m3 or INF) <= 1000,
            "combustible_store": (area_m2 or INF) <= 50}.get(use, False)
    return res(OK, tank_allowed=tank, may_omit=omit)


def settlement(population, floors, max_building_lps=None, seismic=None, events=None):
    """Таблиця 3. events – витрата кожної одночасної пожежі; null означає забудову за таблицею 3."""
    if population is None or floors is None:
        return res(DATA)
    row = next((r for r in T3 if population <= r[0]), None)
    if row is None:
        return res(DECISION, reason="above_table")
    q = row[2] if floors <= 2 else row[3]
    if gap(q):
        return res(DECISION, fires=row[1], reason=q)
    top = max([q, max_building_lps or 0, *[e or 0 for e in events or []]])
    fires = row[1] + (1 if seismic == 9 and top > 15 else 0)             # 18.1.1.4, виняток до 15 л/с
    if events is not None:
        if len(events) != fires:
            return res(DATA, fires=fires)
        flows = [max(q, e or 0) for e in events]                       # табл. 3, прим. 1 і 5: не менше таблиці 3
        return res(OK, fires=fires, event_lps=flows, total_lps=sum(flows))
    if top > q and fires > 1:                                          # кому з пожеж належить більша витрата, не сказано
        return res(DECISION, fires=fires, table_lps=q, largest_lps=top, variants=[top + (fires - 1) * q, fires * top])
    return res(OK, fires=fires, flow_lps=top, total_lps=fires * top, raised_by_building=top > q)


def zones(items):
    """Табл. 3, прим. 2 і 4: кожна зона або кожен пункт групового водопроводу рахується окремо."""
    return res(OK, parts=[settlement(**z)["total_lps"] for z in items])


def civil(group, floors, volume_ths, mass=False, height=None):
    if volume_ths is None or floors is None:
        return res(DATA)
    if height is not None and height > 73.5:
        return res(DECISION, min_lps=35)                                # ДБН В.2.2-41, 10.1.10.10
    if group == "public" and mass and volume_ths > 25:
        return res(DECISION, reason="note_1")                            # табл. 4, прим. 1
    row = next((v for (a, b), v in T4[group].items() if a <= floors <= b), None)
    i = up(T4_V, volume_ths)
    if row is None or i is None:
        return res(DECISION, reason="above_table")
    return res(DECISION, reason=row[i]) if gap(row[i]) else res(OK, flow_lps=row[i])


def auxiliary(placement, floors, volume_ths, main_volume_ths=None, degree=None, category=None, width=None):
    """Табл. 5 і 6, прим. 2: окрема допоміжна будівля – табл. 4; вбудована – загальний об'єм і табл. 5."""
    if placement == "detached":
        return civil("public", floors, volume_ths)
    if placement == "built_in":
        return industrial(width, degree, category, main_volume_ths + volume_ths)
    return res(DATA)


def _by_degree(table, limits, degree, category, volume):
    i = up(limits, volume)
    if i is None:
        return []
    return [v[i] for d, c, v in table if degree in d.split() and category in c and not gap(v[i])]


def industrial(width, degree, category, volume_ths, lantern=False, agricultural=False, radio=False, food_cold=False,
               extra=None):
    if None in (width, degree, category, volume_ths):
        return res(DATA)
    if food_cold:
        category = "В"                                                  # прим. 5
    found = set()
    if width <= 60:
        found |= set(_by_degree(T5, T5_V, degree, category, volume_ths))
    if width >= 60 and not lantern:
        found |= set(_by_degree(T6, T6_V, degree, category, volume_ths))
    if agricultural and degree in ("I", "II") and category in "ГД" and volume_ths <= 5:
        found = {5}                                                     # 6.2.5
    if degree == "V" and category == "Д" and found:                      # Р1: рядок «IV та V – В, Д» під сумнівом
        return res(DECISION, reason="doubtful_row", printed_lps=sorted(found))
    if not found:
        return res(DECISION)
    if radio:
        found = {max(15, q) for q in found}                             # 6.2.5
    if extra and None in extra.values():
        return res(DATA)
    if extra and _special_626(**extra):
        found = {q + 10 for q in found}                                 # 6.2.6
    if len(found) > 1:
        return conflict(found)
    return res(OK, flow_lps=found.pop())


def _special_626(use, floors, height, steel_frame, fire_limit_min, sheet_cladding, combustible_insulation):
    return (floors <= (2 if use == "production" else 1) and height <= 18 and steel_frame and fire_limit_min >= 15
            and sheet_cladding and combustible_insulation)


def dry_risers(width, eaves):
    return res(OK, may_omit=width <= 24 and eaves <= 10)


def divided(kind, parts, degree, width):
    """6.2.5: стіна 1-го типу – окремі частини; перегородка – весь об'єм і найвища категорія."""
    if kind == "wall_type_1":
        r = [industrial(width, degree, c, v) for c, v in parts]
        return res(OK, flow_lps=max(x["flow_lps"] for x in r)) if all(x["status"] == OK for x in r) else res(DECISION)
    if kind == "partition":
        return industrial(width, degree, min(c for c, _ in parts), sum(v for _, v in parts))
    return res(DATA)


def containers(count):
    found = [q for a, b, q in T7 if a <= count <= b]
    if not found:
        return res(DECISION)
    if len(found) > 1:
        return conflict(found)
    return res(DECISION, min_lps=50) if count > 1000 else res(OK, flow_lps=found[0])


def enterprise_fires(area_ha, seismic=None, external_lps=None):
    n = 1 if area_ha <= 150 else 2
    if seismic == 9:
        if external_lps is None:
            return res(DATA)
        n += external_lps > 15                                          # 18.1.1.4, виняток до 15 л/с
    return res(OK, fires=n)


def enterprise(area_ha, buildings_lps, hours=3):
    n = 1 if area_ha <= 150 else 2
    q = sum(sorted(buildings_lps, reverse=True)[:n])
    return res(OK, fires=n, flow_lps=q, volume_m3=round(q * hours * 3.6, 3))


def fire_events(fires, buildings):
    """Будівлі обирають за зовнішньою витратою (табл. 5 і 6, прим. 1), внутрішні потоки додають до обраних (6.2.8).

    check_total_lps – найбільша повна сума серед будівель. Вона не змінює вибору, а лише попереджає.
    """
    if any(b["external"] is None or b["internal"] is None for b in buildings):
        return res(DATA)
    total = lambda b: b["external"] + b["internal"]
    chosen = sorted(buildings, key=lambda b: (b["external"], total(b)), reverse=True)[:fires]
    check = sum(sorted(map(total, buildings), reverse=True)[:fires])
    return res(OK, chosen=[b["id"] for b in chosen], external_lps=sum(b["external"] for b in chosen),
               total_lps=sum(map(total, chosen)), check_total_lps=check, warning=check > sum(map(total, chosen)))


def combined(population, area_ha, town_lps, enterprise_buildings_lps, enterprises=1):
    """6.2.12: населений пункт і підприємство поза ним, об'єднана система."""
    if enterprises > 1:
        return res(DECISION, reason="several_enterprises")
    e = sorted(enterprise_buildings_lps, reverse=True)
    own = [["підприємство", q] for q in e[:1 if area_ha <= 150 else 2]]
    if area_ha > 150 and len(own) < 2:
        return res(DATA)                                                # потрібна друга будівля підприємства
    both = lambda ev: sum(q for _, q in ev)
    if population > 25000:                                             # «таблиця 5» прочитана як таблиця 3: інтерпретація
        town = [["пункт", town_lps]] * next(r[1] for r in T3 if population <= r[0])
        a, b = both(town), both(own)
        return res(OK, flow_lps=max(a, b) + .5 * min(a, b), town_lps=a, enterprise_lps=b, interpretation="6.2.12→табл. 3")
    if area_ha > 150:
        events = max(own, [["пункт", town_lps]] * 2, key=both)
    elif population <= 10000:
        events = max(own, [["пункт", town_lps]], key=both)
    else:
        events = own + [["пункт", town_lps]]
    return res(OK, fires=len(events), flow_lps=both(events), events=events)


def other_demand(kind, items):
    """6.2.10: для підприємств і складів деякі потреби не враховують; на населені пункти це не поширюється."""
    if any(x["lps"] is None or x["use"] is None for x in items):
        return res(DATA)
    skip = ("household", "equipment_washing", "irrigation") if kind == "enterprise" else ()
    return res(OK, other_lps=sum(x["lps"] for x in items if x["use"] not in skip),
               excluded_lps=sum(x["lps"] for x in items if x["use"] in skip))


def foam_629(system_lps, table_lps):
    return res(OK, hydrants_lps=.25 * table_lps, total_lps=max(system_lps + .25 * table_lps, table_lps))


# --- Внутрішнє пожежогасіння, ДБН В.2.5-64, розд. 8 ----------------------------------------------
def internal_civil(kind, height, volume):
    if kind in ("culture_leisure_halls", "religious", "sports"):
        return res(DECISION)
    if height > 73.5 and kind in ("residential", "dormitory_public", "multifunctional"):
        limit = 100 if kind == "residential" else 150
        if height > limit or kind == "multifunctional":
            return res(DECISION)
        jets, q = (4, 2.5) if kind == "residential" else (8, 5)          # ДБН В.2.2-41, 10.1.10.5
        return res(DECISION, jets=jets, jet_lps=q, flow_lps=jets * q, duration_min=180)
    rows = [r for r in I3 if r[0] == kind and r[1] < height <= r[2]
            and (volume > r[3] or (r[4] and volume == r[3])) and volume <= r[5]]
    if not rows:
        return res(NOT_REQUIRED)                                        # 8.4 а
    if len(rows) > 1:
        return conflict([r[6] * r[7] for r in rows])
    return res(OK, jets=rows[0][6], jet_lps=rows[0][7], flow_lps=rows[0][6] * rows[0][7])


def internal_industrial(degree, category, volume_ths, height=10):
    if height > 47:                                                     # табл. 4, прим. 3; поріг 8 струменів не названо
        if degree in ("I", "II", "IIIa") and category in "ГД":
            return res(DECISION, reason="note_3_or_8.4e")                # примітка 3 проти 8.4 е: чисел не підставляти
        return res(DECISION, reason="threshold_not_given", variants=[20, 40])
    if degree in ("I", "II", "IIIa") and category in "ГД":
        return res(NOT_REQUIRED)                                        # 8.4 е
    if volume_ths < .5:
        return res(NOT_REQUIRED)                                        # 8.4 а
    if volume_ths > 500:
        return res(DECISION, reason="above_table")                       # прим. 5
    row = next((v for d, c, v in I4 if degree in d.split() and category in c), None)
    if row is None:
        return res(DECISION, reason="no_row")
    cells = [row[i] for i in range(8) if I4_V[i] <= volume_ths <= I4_V[i + 1]]
    if any(map(gap, cells)):
        return res(DECISION, reason=next(filter(gap, cells)))
    if len(set(cells)) > 1:
        return conflict([a * b for a, b in cells])
    return res(OK, jets=cells[0][0], jet_lps=cells[0][1], flow_lps=cells[0][0] * cells[0][1])


def exemption(use, volume_m3=None, boarding=False, sauna=False, water_hazard=False, has_water_supply=True,
              external_from_tanks=False, category=None, degree=None):
    """8.4 б–д, ж–и. Пункти «а» і «е» враховано в internal_civil та internal_industrial."""
    industrial_use = use in ("production", "warehouse")
    if use == "sauna" or (use == "bath" and sauna):
        return res(DECISION, dry_pipe=True)                              # в: сухотруб, витрати в нормі немає
    if use in ("bath", "summer_cinema") or (use == "school" and not boarding) or (industrial_use and water_hazard):
        return res(NOT_REQUIRED)                                        # б, в, г, д
    if (industrial_use or use in ("administrative_amenity", "vegetable_store", "cold_store")) \
            and not has_water_supply and external_from_tanks:
        return res(NOT_REQUIRED)                                        # ж
    if use in ("fodder_store", "pesticide_store", "fertilizer_store"):
        return res(NOT_REQUIRED if volume_m3 < 3000 else CONFLICT if volume_m3 == 3000 else "use_tables")   # з
    if use == "agri_processing" and category == "В" and degree in ("I", "II") and volume_m3 <= 5000:
        return res(NOT_REQUIRED)                                        # и
    return res("use_tables")


def jet(dn, height, nozzle):
    q = I5[dn].get(height, (DASH,) * 3)[{13: 0, 16: 1, 19: 2}[nozzle]]
    return res(DECISION, reason=q) if gap(q) else res(OK, flow_lps=q)


def cabinets(jets, min_lps, dn=None, height=None, nozzle=None):
    """8.3: остаточна витрата лише за таблицею 5; без насадки, діаметра й висоти число попереднє."""
    if None in (dn, height, nozzle):
        return res(DATA, preliminary_lps=jets * min_lps)
    q = jet(dn, height, nozzle)
    return q if q["status"] != OK else res(OK, flow_lps=jets * max(min_lps, q["flow_lps"]))


def cabinets_on_sprinkler(height, system, system_min):
    """8.9 і 8.16 ДБН В.2.5-64; 10.1.10.1 ДБН В.2.2-41. Окремі ПК і АСПГ понад 73,5 м цим не заборонено."""
    if height > 73.5:
        return res(CONFLICT, reason="В.2.2-41, 10.1.10.1")
    if system != "sprinkler":
        return res(DECISION, reason="8.16 говорить лише про спринклерні трубопроводи")
    return res(DATA) if system_min is None else res(OK, minutes=system_min)


# --- Тривалість, витрата, об'єм --------------------------------------------------------------------
def external_hours(degree, category, combustible_insulation):
    if combustible_insulation is None and degree in ("I", "II") and category in "ГД":
        return res(DATA)
    short = degree in ("I", "II") and category in "ГД" and not combustible_insulation
    return res(OK, hours=2 if short else 3)


def hydrant_cabinet_minutes(degree, highrise=False):
    return res(OK, minutes=180 if highrise else I6[degree])


ROLES = ("external", "cabinets", "suppression", "curtain", "special")


def balance(components, sources):
    """Реєстр потоків. Кожен потік: id, fire, role, lps, min, source, basis, covers, group.

    sources: ключ фізичного джерела → shared_reservoir | own_tank | network.
    covers: потоки, які вже містяться в цьому (агрегат); вони в суму не входять.
    group: потоки однієї пожежі з різними group не діють разом (взаємовиключні випадки); без group – діють завжди.
    """
    by_id = {c["id"]: c for c in components}
    if len(by_id) != len(components):
        return res(CONFLICT, reason="duplicate_id")
    covered = [x for c in components for x in c.get("covers", [])]
    if any(c["role"] not in ROLES for c in components):
        return res(CONFLICT, reason="role")
    if len(set(covered)) != len(covered):
        return res(CONFLICT, reason="included_twice")
    for c in components:
        parts = [by_id.get(x) for x in c.get("covers", [])]
        if None in parts or any(q.get("covers") or q is c or q.get("fire", 1) != c.get("fire", 1) for q in parts):
            return res(CONFLICT, reason="bad_covers")
        if parts and None not in (c["lps"], *[q["lps"] for q in parts]) and c["lps"] < sum(q["lps"] for q in parts):
            return res(CONFLICT, reason="aggregate_less_than_parts")
    live = [c for c in components if c["id"] not in covered]
    if any(c["lps"] is None for c in live):
        return res(DATA, total_lps=None)

    fires = sorted({c.get("fire", 1) for c in live})
    options = [sorted({c["group"] for c in live if c.get("fire", 1) == f and c.get("group")}) or [None] for f in fires]
    cases = [[c for c in live if not c.get("group") or dict(zip(fires, choice))[c.get("fire", 1)] == c["group"]]
             for choice in itertools.product(*options)]
    total = max(sum(c["lps"] for c in case) for case in cases)
    if any(c["min"] is None or sources.get(c.get("source")) is None for c in live):
        return res(DATA, total_lps=total)                                # невідомий час або джерело: об'єму немає
    if any(c["role"] in ("suppression", "curtain") and not c.get("basis")
           and sources[c["source"]] == "shared_reservoir" for c in live):
        return res(DECISION, total_lps=total, reason="13.1.4")           # спринклери, дренчери, завіси: потрібна підстава
    lps = {s: max(sum(c["lps"] for c in case if c["source"] == s) for case in cases) for s in sources}
    m3 = {s: max(sum(c["lps"] * c["min"] * .06 for c in case if c["source"] == s) for case in cases)
          for s, kind in sources.items() if kind != "network"}
    return res(OK, total_lps=total, source_lps=lps, source_m3=m3)


def reservoir_need(direct_supply):
    """13.1.3: пожежний об'єм потрібен, коли прямий відбір неможливий або недоцільний."""
    return res(DATA) if direct_supply is None else res(NOT_REQUIRED if direct_supply else OK)


def reservoir(streams, external_h, other_lps=0, other_period_h=None, refill_lps=None, refill_confirmed=False, category=None):
    """13.1.4 для одного спільного резервуара. streams: [л/с, хв], лише потоки цього резервуара.

    Запас – найбільша накопичена нестача від початку пожежі, а не різниця лише на кінець: потік, що триває одну годину,
    не можна покрити поповненням, яке надійде третьої години. Прийнято, що всі потоки починаються разом.
    """
    if other_lps is None:
        return res(DATA)
    fire = sum(q * t * .06 for q, t in streams)
    period = other_period_h
    if other_lps and period is None:
        options = sorted({external_h, max(t for _, t in streams) / 60})
        if len(options) > 1:                                           # Р9: норма не каже, який саме період
            return res(DECISION, fire_m3=fire, reason="other_period",
                       variants_m3=[fire + other_lps * h * 3.6 for h in options])
        period = options[0]
    flows = [(q, t / 60) for q, t in streams] + [(other_lps, period or 0)]
    gross = sum(q * h * 3.6 for q, h in flows)
    feed = refill_lps if refill_lps and refill_confirmed and category in ("I", "II") else 0
    need = level = start = 0
    for end in sorted({h for _, h in flows if h}):
        level += (sum(q for q, h in flows if h > start) - feed) * (end - start) * 3.6
        need, start = max(need, level), end
    values = dict(fire_m3=fire, other_m3=gross - fire, gross_m3=gross, refill_m3=gross - need, reservoir_m3=need)
    return res(DECISION, reason="13.1.3", **values) if need == 0 else res(OK, **values)


def seismic_volume(volume_1314_m3, seismic, one_source, drinking_m3h=None, production_m3h=None):
    """18.1.1.3: подвійний об'єм за 13.1.4 і, окремо, аварійний об'єм."""
    if one_source is None or seismic is None:
        return res(DATA)
    if seismic not in (8, 9) or not one_source:
        return res(OK, fire_m3=volume_1314_m3, emergency_m3=0, total_m3=volume_1314_m3)
    if drinking_m3h is None or production_m3h is None:
        return res(DATA, fire_m3=2 * volume_1314_m3)
    emergency = (.7 * drinking_m3h + production_m3h) * (8 if seismic == 8 else 12)
    return res(OK, fire_m3=2 * volume_1314_m3, emergency_m3=emergency, total_m3=2 * volume_1314_m3 + emergency)


def repair_hours(dn, depth_m, category, disinfection=False, in_settlement=False):
    """12.4, таблиця 37."""
    if in_settlement:
        return res(DECISION, reason="12.4")
    if disinfection and category != "I":
        return res(DECISION, reason="order_of_12h")                     # додавати до чи після множення, не сказано
    row = (8, 12) if dn <= 400 else (12, 18) if dn <= 1000 else (18, 24)
    return res(OK, hours=row[0 if depth_m <= 2 else 1] * {"I": 1, "II": 1.25, "III": 1.5}[category] + 12 * disinfection)


def one_main(volume_1314_m3, drinking_avg_m3h, production_m3h, repair_h, length_m, population=None, enterprise_external_lps=None):
    """13.1.6: один водовід. Аварійний об'єм і додатковий пожежний – різні величини."""
    if None in (drinking_avg_m3h, production_m3h, repair_h, length_m) or (population is None and enterprise_external_lps is None):
        return res(DATA)
    emergency = (.7 * drinking_avg_m3h + production_m3h) * repair_h
    if length_m <= 500 and population == 5000:
        return res(DECISION, emergency_m3=emergency, reason="«до 5 тис.» без «включно»")
    exempt = length_m <= 500 and ((population is not None and population < 5000)
                                  or (enterprise_external_lps is not None and enterprise_external_lps <= 40))
    return res(OK, emergency_m3=emergency, extra_fire_m3=0 if exempt else volume_1314_m3)


def tower(external_lps, internal_lps, other_lps):
    """13.1.5: 10 хв, найбільша з зовнішніх і найбільша з внутрішніх пожеж, навіть коли розрахункових пожеж дві."""
    return res(OK, volume_m3=(max(external_lps) + max(internal_lps) + other_lps) * .6)


def restore_hours(kind, category=None, external_lps=None):
    if kind == "settlement":
        return res(OK, max_hours=24)
    if kind in ("rural_settlement", "agricultural"):
        return res(OK, max_hours=72)
    if category is None or external_lps is None:
        return res(DATA)
    small = external_lps <= 20
    if category in "ГД":
        return res(OK, max_hours=48 if small else 36)
    return res(OK, max_hours=36 if small and category == "В" else 24)


def restore_mixed(items):
    """6.2.14: для змішаного випадку – найсуворіший строк із застосовних."""
    r = [restore_hours(**x) for x in items]
    return res(DATA) if any(x["status"] != OK for x in r) else res(OK, max_hours=min(x["max_hours"] for x in r))


def restore_flow(volume_m3, hours):
    return res(OK, m3_h=volume_m3 / hours, lps=volume_m3 / hours / 3.6)


def drinking_share(category):
    return res(OK, percent={"I": 70, "II": 70, "III": 50}[category])


def textbook_reservoir(fire_lps, hours, feed_m3h, other_m3):
    """Хоружий, Ткачук, 1993, формула (5.17): 3(3,6q – Q) + W."""
    return res(OK, volume_m3=hours * (3.6 * fire_lps - feed_m3h) + other_m3)


def scan(op, vary, values, **fixed):
    """Та сама функція для ряду значень одного поля; замість числа може бути стан."""
    got = [OPS[op](**fixed, **{vary: v}) for v in values]
    return res(OK, row=[g["flow_lps"] if g["status"] == OK else g["status"] for g in got])


OPS = {f.__name__: f for f in (
    supply_621, settlement, zones, civil, auxiliary, industrial, dry_risers, divided, containers, enterprise_fires, enterprise,
    fire_events, combined, other_demand, foam_629, internal_civil, internal_industrial, exemption, jet, cabinets,
    cabinets_on_sprinkler, external_hours, hydrant_cabinet_minutes, balance, reservoir_need, reservoir, seismic_volume,
    repair_hours, one_main, tower, restore_hours, restore_mixed, restore_flow, drinking_share, textbook_reservoir, scan)}


# --- Порівняння таблиць із бібліотекою ----------------------------------------------------------------
def lib(name):
    with open(LIB / name, encoding="utf-8", newline="") as f:
        rows = list(csv.DictReader(f))
    assert all(None not in r and None not in r.values() for r in rows), f"{name}: зайва або пропущена кома"
    return rows


def n(s):
    return float(s) if s else None


def cell(x, column, state="state"):
    return n(x[column]) if x[state] in ("value", "minimum") else Gap(x[state])


def ranges(limits, first=0):
    return list(zip([first, *limits[:-1]], limits))


def compare_library():
    cells = 0

    def same(name, got, mine):
        nonlocal cells
        assert len(got) == len(mine), f"{name}: {len(got)} і {len(mine)} рядків"
        for g, m in zip(got, mine):
            assert g == m, f"{name}: у бібліотеці {g}, у перевірці {m}"
        cells += len(got)

    roman = lambda s: " ".join(s.split("; "))
    letters = lambda s: s.replace("; ", "")
    r = lib("dbn-v2-5-74-table-3.csv")
    same("T3", [(n(x["population_from_excl"]), n(x["population_to_incl"]), int(x["simultaneous_fires"]),
                 cell(x, "flow_up_to_2_floors_l_s", "state_up_to_2_floors"), n(x["flow_3_floors_and_more_l_s"])) for x in r],
         [(lo, hi, *t[1:]) for (lo, hi), t in zip(ranges([t[0] for t in T3]), T3)])
    r = lib("dbn-v2-5-74-table-4.csv")
    same("T4", [(x["building_group"], int(x["floors_from"]), int(x["floors_to"]), n(x["volume_from_excl_ths_m3"]),
                 n(x["volume_to_incl_ths_m3"]), cell(x, "flow_l_s")) for x in r],
         [(g, a, b, lo, hi, q) for g, t in T4.items() for (a, b), v in t.items() for (lo, hi), q in zip(ranges(T4_V), v)])
    for name, table, limits in (("5", T5, T5_V), ("6", T6, T6_V)):
        r = lib(f"dbn-v2-5-74-table-{name}.csv")
        same("T" + name, [(roman(x["fire_resistance"]), letters(x["category"]), n(x["volume_from_excl_ths_m3"]),
                           n(x["volume_to_incl_ths_m3"]), cell(x, "flow_l_s")) for x in r],
             [(d, c, lo, hi, q) for d, c, v in table for (lo, hi), q in zip(ranges(limits), v)])
    r = lib("dbn-v2-5-74-table-7.csv")
    same("T7", [(n(x["containers_from_incl"]), n(x["containers_to_incl"]) or INF, n(x["flow_l_s"])) for x in r], T7)
    r = [x for x in lib("dbn-v2-5-64-table-3.csv") if x["state"] == "value"]
    same("I3", [(x["building_type"], n(x["conditional_height_from_excl_m"]) or 0, n(x["conditional_height_to_incl_m"]) or INF,
                 n(x["volume_from_m3"]) or 0, x["volume_from_included"] != "no", n(x["volume_to_incl_m3"]) or INF,
                 int(x["jets"]), n(x["jet_flow_min_l_s"])) for x in r], I3)
    r = lib("dbn-v2-5-64-table-4.csv")
    same("I4", [(roman(x["fire_resistance"]), letters(x["category"]), n(x["volume_from_ths_m3"]), n(x["volume_to_ths_m3"]),
                 (int(x["jets"]), n(x["jet_flow_min_l_s"])) if x["jets"] else Gap(x["state"])) for x in r],
         [(d, c, I4_V[i], I4_V[i + 1], v[i]) for d, c, v in I4 for i in range(8)])
    r = lib("dbn-v2-5-64-table-5.csv")
    same("I5", [(int(x["valve_dn_mm"]), int(x["compact_jet_height_m"]), int(x["nozzle_mm"]), cell(x, "jet_flow_l_s")) for x in r],
         [(dn, h, z, q) for dn, t in I5.items() for h, v in t.items() for z, q in zip((13, 16, 19), v)])
    r = lib("dbn-v2-5-64-table-6.csv")
    same("I6", [(d, n(x["duration_min"])) for x in r for d in x["fire_resistance"].split("; ")], list(I6.items()))
    lib("fire-water-table-notes.csv")
    return cells


def close(got, want):
    if isinstance(want, (int, float)) and not isinstance(want, bool):
        return isinstance(got, (int, float)) and abs(got - want) <= 1e-6 * max(1, abs(want))
    if isinstance(want, dict):
        return isinstance(got, dict) and all(close(got.get(k), v) for k, v in want.items())
    if isinstance(want, list):
        return isinstance(got, list) and len(got) == len(want) and all(close(a, b) for a, b in zip(got, want))
    return got == want


def main():
    cells = compare_library()
    data = json.loads((HERE / "control-cases.json").read_text(encoding="utf-8"))
    count, failed, ids = 0, [], set()
    for case in data["cases"]:
        for check in case["checks"]:
            count += 1
            assert check["id"] not in ids, check["id"]
            ids.add(check["id"])
            got = OPS[check["op"]](**check["input"])
            bad = {k: (got.get(k), v) for k, v in check["expected"].items()
                   if not (abs((got.get(k) or 0) - v) <= check["tolerance"] if "tolerance" in check and k != "status"
                           else close(got.get(k), v))}
            if bad:
                failed.append(f"{check['id']}: (програма, вручну) {bad}")
    print(f"Клітинок і рядків таблиць порівняно: {cells}. Сценаріїв: {len(data['cases'])}. Перевірок: {count}. Розбіжностей: {len(failed)}.")
    print("\n".join(failed))
    raise SystemExit(bool(failed))


if __name__ == "__main__":
    main()
