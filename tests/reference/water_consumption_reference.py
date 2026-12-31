"""Контрольні числа водоспоживання за ДБН В.2.5-64:2012 зі Зміною № 1, окремо від калькулятора.

Код калькулятора тут не використовується, метод навмисно інший: доба проходиться по хвилинах (1440 кроків), а не за
проміжками між подіями, рухома година перебирається для кожної хвилини доби, і всі числа є точними дробами (Fraction), тому межі таблиць не залежать від похибки округлення.
Правила взято з паспорта calculators/data/water-consumption/METHOD_1.0.md зі змінами METHOD_1.1.md і METHOD_1.2.md, таблиці з data/library/.
Запуск із кореня репозиторію: python3 tests/reference/water_consumption_reference.py
Пише tests/data/water-consumption-reference.json: випадкові об'єкти зі сталим зерном і їхні результати,
і tests/data/water-consumption-boundary.json: граничні приклади, для яких відповідь пораховано ще й вручну
(docs/water-consumption/MANUAL_CHECKS_2026-12-29.md і MANUAL_CHECKS_2026-12-31.md для методики 1.2). Якщо програма з ручним числом не збігається, вона зупиняється.
Програму написав той самий автор за тим самим паспортом: вона підтверджує обчислення, а не тлумачення норми.
"""
import base64
import csv
import gzip
import json
import random
from fractions import Fraction as F
from itertools import accumulate
from multiprocessing import Pool

LIB = "data/library/normative/dbn-v2-5-64-"
S = ("tot", "hot", "cold")
DAY = 1440


def rows(name):
    return list(csv.DictReader(open(f"{LIB}{name}.csv", encoding="utf-8-sig")))


def f(x):
    return None if x in (None, "") else F(str(x))


A12 = {int(r["code"]): r for r in rows("tables-a1-a2")}
KD = [(int(r["units_from"]), int(r["units_to"]), [f(r[k]) for k in ("kd_q_lt_10", "kd_q_10_15", "kd_q_15_20", "kd_q_20_30", "kd_q_30_80", "kd_q_gt_80")]) for r in rows("table-a4")]
KMIN = [(r["kmax"], f(r["kmin"])) for r in rows("table-1")]
_t = json.loads(gzip.decompress(base64.b64decode(open(f"{LIB}tables-a5-a9.json.gz.b64").read())), parse_float=str)
A5 = {k: ([F(n) for n in t["n"]], [F(q) for q in t["q"]], [[f(v) for v in r] for r in t["v"]]) for k, t in _t["a5"].items()}
A69U = [F(u) for u in _t["a6a9"]["u"]]
A69 = {k: [[f(v) for v in r] for r in t] for k, t in _t["a6a9"]["tables"].items()}
A69["250"][0][3] = F("9.35")  # надруковане в А.8 число для одного мешканця, лише для U = 1

PEOPLE = {"мешканець", "ліжко", "місце", "дитина", "учень/студент і викладач", "працівник", "працівник/зміну або 20 м² торговельної зали",
          "працівник/зміну", "хворий", "робоче місце/зміну", "людина", "відвідувач", "особа"}


def place(nodes, x):
    """Нижній і верхній вузли з частками; x у межах nodes."""
    for i, n in enumerate(nodes):
        if n == x:
            return [(i, F(1))]
        if n > x:
            part = (x - nodes[i - 1]) / (n - nodes[i - 1])
            return [(i - 1, 1 - part), (i, part)]
    raise ValueError(x)


def a5(kind, q, n):
    """(значення, причина) за таблицею А.5. Менше 4 і понад 80 л/год діє крайній стовпець."""
    q = min(max(q, F(4)), F(80))
    ns, qs, v = A5[kind]
    total = F(0)
    for i, a in place(ns, F(n)):
        for j, b in place(qs, q):
            if v[i][j] is None:
                return None, "empty"
            total += a * b * v[i][j]
    return total, None


def a69(norm, u):
    t = A69["150" if norm < 150 else str(int(norm))]
    if norm == 250 and 1 < u < 4:  # між 1 і 4 від числа з Excel
        t = [t[0][:3] + [F("0.35")] + t[0][4:]] + t[1:]
    return [sum(a * t[i][c] for i, a in place(A69U, F(u))) for c in range(6)]


def kd(q, n):
    col = 0 if q < 10 else 1 if q < 15 else 2 if q < 20 else 3 if q < 30 else 4 if q <= 80 else 5
    for lo, hi, k in KD:
        if lo <= n <= hi:
            return (k[col], None) if k[col] is not None else (None, "kd-empty")
    return None, "kd-count"


def kmin(k):
    nodes = [(F(a), b) for a, b in KMIN if not a.startswith(">")]
    if k > nodes[-1][0]:
        return KMIN[-1][1]
    return sum(w * nodes[i][1] for i, w in place([a for a, _ in nodes], k))


def minute(text):
    return None if text is None else int(text[:2]) * 60 + int(text[3:])


def norm(code, climate, own=None):
    r = A12[code]
    zone = "zone_1" if climate == "1" else "zones_2_4"
    k = f(r["factor_zones_3_4"]) if climate in "34" and r["table"] == "А.2" else F(1)
    tot = F(own) if own is not None and r["calc_type"] == "RANGE" else f(r[f"total_l_day_{zone}"])
    return tot * k, f(r[f"hot_l_day_{zone}"]) * k


def food(x):
    """Кількість страв і тривалість: відома кількість або 2,2·n·m·T·ψ, округлена до цілого."""
    a = x.get("food")
    if not a:
        return x["qty"], x["hours"]
    return int(F(22, 10) * a["seats"] * F(str(a["m"])) * F(str(a["hours"])) * F(str(a["psi"])) + F(1, 2)), a["hours"]


def on(start, length, m):
    return start is None or (m - start) % DAY < length


def solve(case):
    climate, items = case["climate"], case["items"]
    users, baths, flows = [], [], []
    for x in items:
        if x["kind"] in ("consumer", "custom"):
            if x["kind"] == "consumer":
                (tot, hot), row = norm(x["code"], climate), A12[x["code"]]
                T0, unit, name = f(row["duration_h"]), row["unit"], row["consumer"]
                home = tot if row["calc_type"] == "A1" else None
            else:
                k = F(str(x["factor"] or 1))
                tot, hot, T0, unit, name, home = F(str(x["total"])) * k, F(str(x["hot"])) * k, None, x["unit"], x["name"], None
            qty, hours = food(x)
            shifts = x["shifts"] or [{"people": qty, "start": x["start"], "hours": hours}]
            n, known = x["n"], any(v is not None for v in x["n"].values())
            side = x["basis"] if case.get("specific", "each") == "each" else case["specific"]
            users.append(dict(name=x["title"] or name, norm=dict(tot=tot, hot=hot, cold=tot - hot), home=home, byN=side == "N",
                              group="N" if side == "N" and x["code"] != 54 else "люди" if unit in PEOPLE else unit,
                              known=known, n=dict(tot=n["tot"], hot=n["tot"] if n["hot"] is None else n["hot"], cold=n["tot"] if n["cold"] is None else n["cold"]),
                              shifts=[(s["people"], minute(s["start"]), F(str(s["hours"])) if s["hours"] else T0) for s in shifts]))
        elif x["kind"] == "showers":
            tot, hot = norm(54, climate)
            baths.append(dict(name=x["title"], n=x["installed"], norm=dict(tot=tot, hot=hot, cold=tot - hot), q0={s: f(x["q0"][s]) for s in S},
                              cycles=[(c["used"], c["together"] or c["used"], minute(c["start"]), c["minutes"]) for c in x["cycles"]]))
        else:
            if x["kind"] == "watering":
                V, length, times = norm(x["code"], climate, x["norm"])[0] * F(str(x["area"])) / 1000, x["minutes"], x["times"]
                starts = [minute(s) for s in x["starts"]]
            else:
                V, length, times, starts = F(str(x["volume"])) * F(str(x["percent"])) / 100, F(str(x["hours"])) * 60, 1, [minute(x["start"])]
            flows.append(dict(name=x["title"], V=V, times=times, starts=starts if len(starts) == times and None not in starts else [None], length=length, daily=x["daily"], peak=x["peak"]))

    out = {"mean": {}, "max": {}, "average": {}, "intensity": {}, "volume": {}, "second": {}, "hour": {}, "upper": {}, "min": {}}
    # Доба
    for s in S:
        total, best, lost = F(0), F(0), set()
        for g in sorted({u["group"] for u in users}):
            part = [u for u in users if u["group"] == g and u["norm"][s] > 0]
            if not part:
                continue
            Q = sum(u["norm"][s] * p / 1000 for u in part for p, _, _ in u["shifts"])
            if g == "N":
                hour, count = F(0), 0
                for u in part:
                    if u["n"][s] is None:  # приладів не введено: N = U, рахунок за споживачами
                        hour += sum(u["norm"][s] * p / T for p, _, T in u["shifts"])
                        count += sum(p for p, _, _ in u["shifts"])
                        continue
                    count += u["n"][s]
                    busy = sum(any(on(a, T * 60, m) for _, a, T in u["shifts"]) for m in range(DAY)) if all(a is not None for _, a, _ in u["shifts"]) else max(T for _, _, T in u["shifts"]) * 60
                    hour += sum(u["norm"][s] * p for p, _, _ in u["shifts"]) / (F(busy) / 60)
            else:
                hour, count = sum(u["norm"][s] * p / T for u in part for p, _, T in u["shifts"]), sum(p for u in part for p, _, _ in u["shifts"])
            k, why = kd(hour / count, count)
            total += Q
            if k is None:
                lost.add(why)
            else:
                best += Q * k
        if baths:
            Q = sum(b["norm"][s] * c[0] / 1000 for b in baths for c in b["cycles"])
            total += Q
            best += Q  # до душових kd не застосовується
        for w in flows:
            if w["daily"] and s != "hot":
                total += w["V"] * w["times"]
                best += w["V"] * w["times"]
        out["mean"][s], out["max"][s] = (total, set()), (best, lost)

    # Хвилини
    cache = {}

    def groups(m):
        key = tuple(tuple(on(a, T * 60, m) for _, a, T in u["shifts"]) for u in users)
        if key in cache:
            return cache[key]
        res = []
        for g in sorted({u["group"] for u, k in zip(users, key) if any(k)}):
            part = [(u, [x for x, y in zip(u["shifts"], k) if y]) for u, k in zip(users, key) if u["group"] == g and any(k)]
            r = {"key": g}
            homes = {u["home"] for u, _ in part}
            house = case["residential"] == "A6A9" and len(homes) == 1 and None not in homes and (g == "люди" or g == "N" and not any(u["known"] for u, _ in part))
            for i, s in enumerate(S):
                q = sum(u["norm"][s] * p / T / 1000 for u, sh in part for p, _, T in sh)
                if q == 0:
                    r[s] = (F(0), (F(0), None), (F(0), None), 0, 0)
                    continue
                lives = [(u["n"][s], sum(p for p, _, _ in sh)) for u, sh in part if u["norm"][s] > 0]
                rows5 = sum(p if d is None else d for d, p in lives)  # рядок А.5 завжди за приладами
                n = rows5 if g == "N" else sum(p for _, p in lives)  # знаменник за вибраною основою
                if house:
                    t = a69(homes.copy().pop(), n)
                    ls, m3 = (t[i], None), (t[i + 3], None)
                else:
                    w = "cold" if s == "cold" else "total"
                    ls, m3 = a5(w + "_ls", q * 1000 / n, rows5), a5(w + "_m3h", q * 1000 / n, rows5)
                if ls[0] is not None and ls[0] < q / F("3.6"):
                    ls = q / F("3.6"), None  # максимум не менший за середню витрату
                if m3[0] is not None and m3[0] < q:
                    m3 = q, None
                r[s] = (q, ls, m3, n, rows5)
            r["house"] = homes.copy().pop() if house else None
            res.append(r)
        cache[key] = res
        return res

    def crew(gs):
        """Склад споживачів: групи, їхня кількість і середня витрата. Кількома рядками введено чи одним, не має значення."""
        return tuple((g["key"], g["house"], *(g[s][0] for s in S), *(g[s][3] for s in S), *(g[s][4] for s in S)) for g in gs)

    crews = [crew(groups(m)) for m in range(DAY)]
    # Скільки хвилин підряд, починаючи з цієї, склад незмінний (досить 61).
    same = [next((k for k in range(1, 61) if crews[(m + k) % DAY] != crews[m]), 61) for m in range(DAY)]

    for i, s in enumerate(S):
        mean, inten, sec, rates, vol, low, partial = [], [], [], [], [], [], []
        why_sec, why_hour = set(), set()
        for m in range(DAY):
            gs = groups(m)
            a = sum(g[s][0] for g in gs)
            q2 = sum(g[s][1][0] or 0 for g in gs)
            why_sec |= {g[s][1][1] for g in gs} - {None}
            why_hour |= {g[s][2][1] for g in gs} - {None}
            gs = [g for g in gs if g["key"] != "душова сітка/зміну"]  # душові мінімальної годинної не мають
            if gs:  # спершу хвилини, де пораховано всі групи; якщо таких немає, часткове число за відомими групами
                (low if all(g[s][2][1] is None for g in gs) else partial).append(sum(g[s][0] * kmin(g[s][2][0] / g[s][0]) if g[s][0] and g[s][2][0] else 0 for g in gs))
            extra, rate = F(0), F(0)  # витрата за годину і об'єм за хвилину, що зводиться до години
            for b in baths:
                for used, together, start, length in b["cycles"]:
                    if on(start, length, m):
                        v = b["norm"][s] * used / 1000
                        extra += v * 60 / length
                        rate += v * min(F(60, length), F(1)) if start is None else v * 60 / length
                        q2 += b["q0"][s] * together
            if s != "hot":
                for w in flows:
                    for start in w["starts"] if w["peak"] else []:
                        if on(start, w["length"], m):
                            v = w["V"]
                            extra += v * 60 / w["length"]
                            rate += v * min(F(60) / w["length"], F(1)) if start is None else v * 60 / w["length"]
                            q2 += v / w["length"] * 60 / F("3.6")
            mean.append(a)
            inten.append(a + extra)
            sec.append(q2)
            rates.append(rate)
            vol.append(a + rate)

        def slide(x):
            p = [0, *accumulate(x + x[:60])]
            return [(p[k + 60] - p[k]) / 60 for k in range(DAY)]

        out["average"][s], out["intensity"][s] = (max(mean), set()), (max(inten), set())
        moving = slide(vol)
        out["volume"][s] = max(moving), set()
        if "window" in case:  # об'єм у фіксованій годині
            out.setdefault("fixed", {})[s] = moving[case["window"]], set()
        out["second"][s] = max(sec), why_sec
        # Максимальна годинна: табличне число повністю, лише для годин, коли склад незмінний. Для решти годин норма числа не дає:
        # якщо повні табличні максимуми разом з об'ємом душових, поливу й басейну могли б дати більше, результат неповний.
        extra_hour, best, upper = slide(rates), F(0), F(0)
        for k in range(DAY):
            if same[k] >= 60:
                best = max(best, extra_hour[k] + sum(g[s][2][0] or 0 for g in groups(k)))
            if same[k] < 61:  # година, що починається всередині цієї хвилини, захоплює 61 клітинку
                top = {}
                for m in range(k, k + 61):
                    if m == k or crews[m % DAY] != crews[(m - 1) % DAY]:
                        for g in groups(m % DAY):
                            top[g["key"]] = max(top.get(g["key"], F(0)), g[s][2][0] or F(0))
                upper = max(upper, sum(top.values()) + max(extra_hour[k], extra_hour[(k + 1) % DAY]))
        out["hour"][s] = best, why_hour | ({"mixed"} if upper > best else set())
        out["upper"][s] = (upper if upper > best else None), set()
        low = low or [x for x in partial if x > 0]
        out["min"][s] = (min(low), why_hour) if low else (None, why_hour)
    return out


def plain(out):
    return {k: {s: [None if v[0] is None else float(v[0]), sorted(v[1])] for s, v in d.items()} for k, d in out.items()}


KEYS = ("mean", "max", "average", "hour", "second", "min")
DRAINS = {int(r["code"]): f(r["drain_max_l_s"]) for r in rows("table-a3")}


def extra(case, out):
    """Рядки зведеної таблиці, їхня сума, тепло і спрощена оцінка стоків (методика 1.2). Кожен запис рахується окремим об'єктом."""
    h = case["heat"]
    warm = lambda q: F("1.16") * q * (F(str(h["hot"])) - F(str(h["winter"]))) * (1 + F(str(h["percent"])) / 100 if h["loss"] == "percent" else 1)
    pipes = F(0) if h["loss"] == "percent" else (F(str(h["lossK"])) * F(str(h["lengthK"])) + F(str(h["lossS"])) * F(str(h["lengthS"]))) / 1000
    rows_ = []
    for x in case["items"]:
        one, people_ = solve({**case, "items": [x]}), x["kind"] in ("consumer", "custom")
        skip = lambda k: k in ("average", "min") and not people_ or k == "min" and x.get("code") == 54 or k in ("mean", "max") and x.get("daily") is False or k in ("hour", "second") and x.get("peak") is False
        value = lambda k, s: None if skip(k) or one[k][s][1] and not one[k][s][0] else one[k][s][0]
        row = {k: {s: value(k, s) for s in S} for k in KEYS}
        row["heat"] = [None if row[k]["hot"] is None else warm(row[k]["hot"]) for k in ("average", "hour")]
        rows_.append(row)
    total = lambda values: sum(values) if (values := [v for v in values if v is not None]) else None
    more = {"rows": rows_, "sum": {k: {s: total([r[k][s] for r in rows_]) for s in S} for k in KEYS}}
    more["sum"]["heat"] = [None if (v := total([r["heat"][i] for r in rows_])) is None else v + pipes for i in (0, 1)]
    more["heat"] = [None if out[k]["hot"][1] and not out[k]["hot"][0] else warm(out[k]["hot"][0]) + pipes for k in ("average", "hour")]
    metered = [x for x in case["items"] if x["kind"] not in ("watering", "pool")]
    more["drain"] = None
    if metered:
        own, q0 = solve({**case, "items": metered}), DRAINS[case["drain"]]
        cell = lambda k: None if own[k]["tot"][1] and not own[k]["tot"][0] else own[k]["tot"][0]
        more["drain"] = {"q0": q0, "ls": None if cell("second") is None else cell("second") + q0, "average": cell("mean"), "maximum": cell("max"), "hour": cell("hour")}
    real = lambda v: {k: real(x) for k, x in v.items()} if isinstance(v, dict) else [real(x) for x in v] if isinstance(v, list) else None if v is None else float(v)
    return real(more)


def answer(case):
    out = solve(case)
    return plain(out), extra(case, out)


# ---------- Випадкові об'єкти ----------
R = random.Random(20261229)
CODES = [7, 8, 9, 13, 14, 15, 18, 20, 22, 25, 26, 27, 28, 31, 33, 35, 37, 39, 41, 46, 48, 50, 51, 52, 52, 52, 53, 53]


def clock():
    return f"{R.randrange(24):02d}:{R.choice((0, 0, 0, 15, 30, 45)):02d}"


def shifts():
    n = R.choice((1, 2, 2, 3))
    return [dict(people=R.choice((1, 5, 12, 40, 80, 100, 137, 250, 900)), start=clock(), hours=R.choice((None, 4, 6, 8, 8, 8, 12))) for _ in range(n)]


def fits(x):
    """Поливання однієї площі не накладаються, а сіток у роботі не більше, ніж установлено."""
    if x["kind"] == "watering":
        times, limit = [(minute(s), x["minutes"], 1) for s in x["starts"]], 1
    elif x["kind"] == "showers" and x["cycles"][0]["start"]:
        times, limit = [(minute(c["start"]), c["minutes"], c["used"]) for c in x["cycles"]], x["installed"]
    else:
        return True
    return all(sum(n for start, length, n in times if on(start, length, m)) <= limit for m in range(DAY))


def item(i):
    x = draft(i)
    while not fits(x):
        x = draft(i)
    return x


def draft(i):
    kind = R.choice(("consumer",) * 6 + ("custom", "showers", "showers", "watering", "pool"))
    base = dict(id=f"r{i}", kind=kind, title="" if kind in ("consumer", "custom") else f"{kind} {i}")
    if kind in ("consumer", "custom"):
        base.update(qty=R.choice((1, 7, 20, 60, 100, 333, 1500, 4000)), hours=None, start=None, shifts=[], basis="U", n=dict(tot=None, hot=None, cold=None), food=None)
        if R.random() < 0.6:
            base["shifts"] = shifts()
        elif R.random() < 0.3:
            base["start"] = clock()
        if R.random() < 0.4:
            n = R.choice((3, 10, 25, 60, 170))
            base.update(basis="N", n=dict(tot=n, hot=R.choice((None, max(1, n // 2))), cold=R.choice((None, n))))
        if kind == "consumer":
            base["code"] = R.choice(CODES + [1, 3, 4, 5, 6, 6])
            if not A12[base["code"]]["duration_h"]:  # T немає в таблиці: вводить користувач
                base["hours"] = 9
                for s in base["shifts"]:
                    s["hours"] = s["hours"] or 9
            if A12[base["code"]]["calc_type"] == "A1":
                base["shifts"], base["start"] = [], None
        else:
            total = R.choice((10, 60, 60, 120.5, 300))
            base.update(code=None, name=f"Власний {i}", unit=R.choice(("особа", "кг продукції", "зміна обладнання")), total=total, hot=R.choice((0, total / 2, total * 0.4)), source="ТЗ", factor=R.choice((None, None, 1.2)), hours=R.choice((5, 8, 10)))
            for s in base["shifts"]:
                s["hours"] = s["hours"] or 8
    elif kind == "showers":
        n, used = R.choice((4, 10, 12, 30)), 0
        base.update(installed=n, q0=dict(tot=0.2, hot=0.14, cold=0.14), cycles=[])
        many = R.choice((1, 1, 2, 3))
        for _ in range(many):
            used = R.choice((n, n, max(1, n // 2)))
            base["cycles"].append(dict(used=used, start=clock() if many > 1 or R.random() < 0.8 else None, minutes=R.choice((45, 45, 60, 90)), together=R.choice((None, None, 1))))
    elif kind == "watering":
        times = R.choice((1, 2))
        base.update(code=R.choice((56, 59, 60, 60)), area=R.choice((250, 1000, 5200)), norm=R.choice((3, 4.5, 6)), times=times, minutes=R.choice((30, 60, 150)),
                    starts=R.choice(([], [clock() for _ in range(times)])), daily=R.random() < 0.8, peak=R.random() < 0.7, ls=None)
    else:
        base.update(volume=R.choice((120, 500)), percent=R.choice((10, 5)), hours=R.choice((8, 4.5)), start=R.choice((None, clock())), daily=R.random() < 0.8, peak=R.random() < 0.7, ls=None, fillHours=None)
    return base


# Окремий генератор: вихідні дані 160 об'єктів лишаються тими самими, що були до методики 1.2, до них лише додано нові поля.
R2 = random.Random(20261231)


def options(case):
    for x in case["items"]:
        if x["kind"] in ("consumer", "custom") and x["basis"] == "U" and R2.random() < 0.5:
            n = R2.choice((2, 7, 22, 45, 130))
            x["n"] = dict(tot=R2.choice((n, n, None)), hot=R2.choice((None, n // 2 + 1)), cold=R2.choice((None, n)))
        if x.get("code") in (28, 29, 30) and not x["shifts"] and R2.random() < 0.7:
            x["food"] = dict(seats=R2.choice((40, 120)), m=R2.choice((2, 1.5)), hours=R2.choice((8, 12)), psi=R2.choice((0.45, 0.55)))
    return dict(climate=case["climate"], residential=case["residential"], specific=R2.choice(("U", "N", "each", "each")), drain=R2.choice((8, 8, 1, 5)),
                heat=dict(winter=R2.choice((5, 5, 8)), summer=None, hot=R2.choice((55, 55, 60)), loss=R2.choice(("percent", "pipes")), percent=R2.choice((10, 0, 20, 12.5)), lossK=11, lossS=7, lengthK=R2.choice((0, 200)), lengthS=R2.choice((0, 300))), items=case["items"])


# ---------- Граничні приклади з ручними відповідями ----------
def people(i, shifts, n=None, code=52, total=None, hot=None):
    x = dict(id=f"b{i}", kind="consumer", title="", code=code, qty=None, hours=None, start=None, basis="U" if n is None else "N", n=dict(tot=n, hot=None, cold=None), food=None,
             shifts=[dict(people=p, start=a, hours=h) for p, a, h in shifts])
    return x if total is None else {**x, "kind": "custom", "code": None, "name": f"Власний {i}", "unit": "особа", "total": total, "hot": hot, "source": "ТЗ", "factor": None}


def nets(i, *cycles, n=10):
    return dict(id=f"b{i}", kind="showers", title=f"Душові {i}", installed=n, q0=dict(tot=0.2, hot=0.14, cold=0.14), cycles=[dict(used=n, start=a, minutes=m, together=None) for a, m in cycles])


def lawn(i, area, starts, minutes, times=1, **more):
    return dict(id=f"b{i}", kind="watering", title=f"Полив {i}", code=60, area=area, norm=3, times=times, minutes=minutes, starts=starts, daily=True, peak=True, ls=None) | more


def basin(i, volume, start, hours, **more):
    return dict(id=f"b{i}", kind="pool", title=f"Басейн {i}", volume=volume, percent=10, hours=hours, start=start, daily=True, peak=True, ls=None, fillHours=24) | more


def table_nets(i, *shifts):
    """Душові сітки за таблицями А.4 і А.5: звичайний споживач із кодом 54, T вводить інженер."""
    return dict(id=f"b{i}", kind="consumer", title="Душові за таблицями", code=54, qty=None, hours=None, start=None, shifts=[dict(people=p, start=s, hours=h) for p, s, h in shifts], basis="U", n=dict(tot=None, hot=None, cold=None), food=None)


SHIFTS = [(100, "06:00", 8), (80, "14:00", 8)]
TWO = [{**people(1, [(17, "08:00", 12), (17, "20:00", 12)]), "n": dict(tot=7, hot=3, cold=7)}, {**people(2, [(69, "08:00", 12), (69, "20:00", 12)]), "n": dict(tot=22, hot=15, cold=22)}]
# (назва, записи, ручні відповіді для загальної води, причини неповної максимальної годинної)
BOUNDARY = [
    ("Сценарій 13: дві зміни, душові після кожної", [people(1, SHIFTS), nets(2, ("14:00", 45), ("22:00", 45))], {"fixed": F("5.25"), "volume": F("5.265625"), "hour": 5 + F("1.99"), "upper": 5 + F("2.38"), "second": 2 + F("0.95"), "max": F("4.5") * F("1.53") + 10}, {"mixed"}),
    ("Ті самі зміни, 10 приладів: година на зміні складу", [people(1, SHIFTS, 10), nets(2, ("14:00", 45), ("22:00", 45))], {"volume": F("5.265625"), "hour": 5 + F("1.32") + F("0.10") * 2 / 3, "upper": 5 + F("1.5675")}, {"mixed"}),
    ("Зміни перетинаються рівно на годину", [people(1, [(100, "06:00", 8), (80, "13:00", 8)], 10)], {"volume": F("0.5625"), "hour": F("1.9825"), "upper": None}, set()),
    ("Зміни перетинаються на 30 хв", [people(1, [(100, "06:00", 8), (80, "13:30", 8)], 10)], {"volume": F("0.4375"), "hour": F("1.5675"), "upper": F("1.9825")}, {"mixed"}),
    ("Зміни збігаються повністю", [people(1, [(100, "06:00", 8), (80, "06:00", 8)], 10)], {"volume": F("0.5625"), "hour": F("1.9825"), "upper": None}, set()),
    ("Споживач працює лише 30 хв", [people(1, [(100, "10:00", 0.5)], total=5, hot=2)], {"volume": F("0.5"), "hour": F(0), "upper": F("3.39")}, {"mixed"}),
    ("Нічна зміна через північ, душові о 05:45", [people(1, [(100, "22:00", 8), (50, "06:00", 8)], total=80, hot=32), nets(2, ("05:45", 45))], {"volume": F("5.75"), "hour": F("2.05") + F(10, 3), "upper": F("8.39")}, {"mixed"}),
    ("Душові 90 хв і полив через північ", [nets(1, ("23:30", 90)), lawn(2, 1000, ["00:15"], 30)], {"mean": F(8), "volume": 3 + F(10, 3), "hour": 3 + F(10, 3), "intensity": 6 + F(10, 3), "upper": None}, set()),
    ("Двоє душових і полив накладаються частково", [nets(1, ("14:00", 45)), nets(2, ("14:30", 45)), lawn(3, 1000, ["14:15"], 30)], {"volume": 8 + F(10, 3), "hour": 8 + F(10, 3), "second": 4 + F(5, 3)}, set()),
    ("Душові без часу початку й полив о 14:00", [nets(1, (None, 45)), lawn(2, 1000, ["14:00"], 30)], {"volume": F(8), "hour": F(8)}, set()),
    ("Довга подія: басейн 20 год через північ і короткий полив", [basin(1, 500, "12:00", 20), lawn(2, 1000, ["03:10"], 20)], {"mean": F(53), "max": F(53), "volume": F("5.5"), "hour": F("5.5")}, set()),
    ("Полив двічі: 6 м³ за добу", [lawn(1, 1000, ["06:00", "20:00"], 120, 2)], {"mean": F(6), "max": F(6), "volume": F("1.5"), "hour": F("1.5")}, set()),
    ("Полив і басейн лише в добовому балансі", [people(1, [(100, "06:00", 8)], 10), lawn(2, 1000, ["06:00"], 60, peak=False), basin(3, 500, "06:00", 8, peak=False)], {"mean": F("55.5"), "max": 53 + F("2.5") * F("1.17"), "hour": F("1.5675")}, set()),
    ("Полив і басейн лише в піку", [people(1, [(100, "06:00", 8)], 10), lawn(2, 1000, ["06:00"], 60, daily=False), basin(3, 500, "06:00", 8, daily=False)], {"mean": F("2.5"), "max": F("2.5") * F("1.17"), "hour": F("1.5675") + 3 + F("6.25")}, set()),
    # Методика 1.2, пояснення в MANUAL_CHECKS_2026-12-31.md. Дві зміни по 12 год, цехи А (17 осіб, 7 приладів) і Б (69 осіб, 22 прилади).
    ("Два цехи, питома на споживача: рядок А.5 за 29 приладами, стовпець 4", TWO, {"mean": F("4.3"), "max": F("4.3") * F("1.53"), "hour": F("0.92"), "second": F("0.53")}, set(), {"specific": "U"}),
    ("Два цехи, питома на прилад", TWO, {"mean": F("4.3"), "max": F("4.3") * F("1.77"), "hour": F("1.065") + (F(4300) / 24 / 29 - 6) / 2 * F("0.175"), "second": F("0.62") + (F(4300) / 24 / 29 - 6) / 2 * F("0.10")}, set(), {"specific": "N"}),
    ("Понад 80 л/год: стовпець 80", [people(1, [(1, None, 10)], 1, total=1000, hot=400)], {"average": F("0.1"), "hour": F("0.52"), "second": F("0.99")}, set()),
    ("Понад 80 л/год, табличне менше за середню: береться середня", [people(1, [(1, None, 10)], 1, total=6000, hot=2400)], {"average": F("0.6"), "hour": F("0.6"), "second": F("0.99")}, set()),
    ("Рівно 80 л/год: звичайне табличне число", [people(1, [(1, None, 10)], 1, total=800, hot=400)], {"average": F("0.08"), "hour": F("0.52"), "second": F("0.99")}, set()),
    ("Приладів не введено: у режимі «приладам» N = U", [people(1, [(100, None, 8)])], {"mean": F("2.5"), "max": F("2.5") * F("1.53"), "hour": F("2.38"), "second": F("1.10")}, set(), {"specific": "N"}),
    # Доповнення до ТЗ від 31.12.2026: другий спосіб для душових. А.5, стовпець 80: N = 10 дає 1,50 л/с і 2,24 м³/год, N = 12 дає 1,61 і 2,55.
    ("Душові за таблицями: 11 сіток, T = 1 год", [table_nets(1, (11, None, 1))], {"mean": F("5.5"), "max": F("5.5") * F("1.10"), "average": F("5.5"), "hour": F("5.5"), "second": (F("1.50") + F("1.61")) / 2}, set()),
    ("Душові за таблицями двічі на добу по 2 год", [table_nets(1, (11, "16:00", 2), (11, "00:00", 2))], {"mean": F(11), "max": 11 * F("1.10"), "average": F("2.75"), "hour": F("2.75"), "second": F("1.555")}, set()),
    ("Душові за таблицями в режимі «приладам»: сітки не змішуються з приладами цеху", [people(1, [(100, None, 8)], 10), table_nets(2, (11, None, 1))], {"mean": F(8), "max": F("2.5") * F("1.17") + F("6.05"), "hour": F("1.5675") + F("5.5")}, set(), {"specific": "N"}),
    ("Душові за таблицями й цех: дві окремі групи", [people(1, [(100, None, 8)], 10), table_nets(2, (11, None, 1))], {"mean": F(8), "max": F("2.5") * F("1.17") + F("6.05"), "hour": F("1.5675") + F("5.5")}, set()),
]


def boundary():
    cases = []
    for name, items, manual, why, *more in BOUNDARY:
        case = dict(climate="2", residential="A6A9", items=items) | (more[0] if more else {}) | ({"window": 14 * 60} if "fixed" in manual else {})
        found = plain(solve(case))
        for key, x in manual.items():
            got = found[key]["tot"][0]
            assert (got is None) == (x is None) and (x is None or abs(got - float(x)) < 1e-9), (name, key, got, x and float(x))
        assert set(found["hour"]["tot"][1]) == why, (name, found["hour"]["tot"])
        cases.append({"name": name, **case, "manual": {k: x if x is None else float(x) for k, x in manual.items()}, "expected": found})
    return cases


# ---------- Знеособлений об'єкт за розрахунком власника в Excel ----------
# Кількості, норми, T і прилади перенесено з книги. Години початку змін у ній не вказані: 08:00 і 20:00 тут є припущенням.
def post(i, title, code, qty, hours, start, n):
    return dict(id=f"p{i}", kind="consumer", title=title, code=code, qty=qty, hours=hours, start=start, shifts=[], basis="U", n=dict(zip(S, n)), food=None)


def works(meals, timed):
    """Активні позиції книги. meals: кількість страв введено (own) чи пораховано за приміткою 6 до таблиці А.2 (auto); timed: з годинами роботи чи без них."""
    at = lambda x: x if timed else None
    halls = [post(9, "Їдальня, обідній зал", 29, 898, 24, None, (200, 200, 200)), post(10, "Їдальня, страви на реалізацію", 30, 1150, 24, None, (200, 200, 200))]
    if meals == "auto":
        for x in halls:
            x["food"] = dict(seats=48, m=2, hours=24, psi=0.3)
    return [
        post(1, "Цех А, бригада 1, зміна 1", 52, 17, 12, at("08:00"), (7, 3, 7)), post(2, "Цех А, бригада 1, зміна 2", 52, 17, 12, at("20:00"), (7, 3, 7)),
        post(3, "Цех А, бригада 2, зміна 1", 52, 25, 12, at("08:00"), (7, 3, 7)), post(4, "Цех А, бригада 2, зміна 2", 52, 24, 12, at("20:00"), (7, 3, 7)),
        post(5, "Цех Б, зміна 1", 52, 69, 12, at("08:00"), (22, 15, 22)), post(6, "Цех Б, зміна 2", 52, 69, 12, at("20:00"), (22, 15, 22)),
        post(7, "Цех Б, 8 годин", 52, 25, 8, at("08:00"), (7, 5, 7)), post(8, "Офіс", 27, 50, 8, at("08:00"), (19, 12, 19)), *halls,
        {**nets(11, (at("20:00"), 45), n=11), "id": "p11", "title": "Душові"},
        post(12, "Пункт керування", 52, 16, 12, at("08:00"), (2, 1, 2)), post(14, "Адміністрація окремої будівлі", 27, 2, 8, at("08:00"), (2, 1, 2)),
        post(15, "Цех окремої будівлі", 52, 3, 8, at("08:00"), (2, 1, 2)), post(16, "Цілодобовий пост", 52, 2, 24, None, (5, 3, 2)),
    ]


def works_cases():
    heat = dict(winter=5, summer=None, hot=60, loss="percent", percent=10, lossK=11, lossS=7, lengthK=0, lengthS=0)  # як у книзі: 60 °С і 10 %
    return [dict(name=f"{specific}, {meals}, {'з годинами роботи' if timed else 'без годин роботи'}", climate="1", residential="A6A9", specific=specific, meals=meals, timed=timed, drain=8, heat=heat, items=works(meals, timed))
            for specific in ("U", "N") for meals in ("own", "auto") for timed in (True, False)]


if __name__ == "__main__":
    named = boundary()
    cases = []
    for c in range(160):
        case = dict(climate=R.choice("1234"), residential=R.choice(("A6A9", "A6A9", "A5")), items=[item(i) for i in range(R.choice((1, 2, 2, 3, 4, 6)))])
        cases.append(case)
    cases = [options(case) for case in cases]
    with Pool() as pool:  # перебір іде паралельно, порядок об'єктів той самий
        cases = [{**case, "expected": x, "more": more} for case, (x, more) in zip(cases, pool.map(answer, cases, 4))]
        objects = works_cases()
        objects = [{**case, "expected": x, "more": more} for case, (x, more) in zip(objects, pool.map(answer, objects, 1))]
    with open("tests/data/water-consumption-reference.json", "w", encoding="utf-8") as out:
        out.write("[\n" + ",\n".join(json.dumps(c, ensure_ascii=False, separators=(",", ":")) for c in cases) + "\n]\n")
    with open("tests/data/water-consumption-boundary.json", "w", encoding="utf-8") as out:
        out.write("[\n" + ",\n".join(json.dumps(c, ensure_ascii=False, separators=(",", ":")) for c in named) + "\n]\n")
    with open("tests/data/water-consumption-object.json", "w", encoding="utf-8") as out:
        out.write("[\n" + ",\n".join(json.dumps(c, ensure_ascii=False, separators=(",", ":")) for c in objects) + "\n]\n")
    print(len(objects), "варіантів знеособленого об'єкта")
    print(len(named), "граничних прикладів збіглися з ручними відповідями")
    known = sum(v[0] is not None and not v[1] for c in cases for d in c["expected"].values() for v in d.values())
    print(len(cases), "об'єктів,", known, "повних чисел")
