"""Контрольні числа для дощового стоку з покрівлі, окремо від калькулятора.

Формули (21)-(23) і п. 22.1.12 ДБН В.2.5-64:2012 зі Зміною № 1 набрано заново, K зчитується з бібліотечного
файла оцифрованого рисунка 1 через numpy.interp. Код калькулятора тут не використовується.
Запуск із кореня репозиторію: python3 tests/reference/roof_runoff_reference.py
Пише tests/data/roof-runoff-k.csv (сітка K) і calculators/data/roof-runoff/calculation-tests.csv (приклади зон).
"""
import csv
import math
import numpy as np

FIGURE = "data/library/normative/dbn-v2-5-64-figure-1-k.csv"
curves, vertical = {}, {}
for row in csv.DictReader(open(FIGURE, encoding="utf-8")):
    k, n, b = float(row["K"]), float(row["n"]), float(row["B"])
    if row["part"] == "vertical":
        vertical[k] = n
    else:
        curves.setdefault(k, ([], []))
        curves[k][0].append(n)
        curves[k][1].append(b)
v_k = sorted(vertical)
v_n = [vertical[k] for k in v_k]
v_top = [curves[k][1][0] for k in v_k]


def k_of(b, n):
    """K за рисунком 1 або None, якщо графік його не дає."""
    if not (0.66 <= n <= 0.76 and 0 <= b <= 4500):
        return None
    lines = sorted((float(np.interp(n, x, y)), k) for k, (x, y) in curves.items() if n >= x[0])
    if b >= lines[-1][0]:
        return 1.0
    if b >= lines[0][0]:
        return float(np.interp(b, [x[0] for x in lines], [x[1] for x in lines]))
    if n < v_n[0]:
        return None
    cap, top = float(np.interp(n, v_n, v_k)), float(np.interp(n, v_n, v_top))
    if b <= top or lines[0][0] <= top:
        return cap
    return float(np.interp(b, [top, lines[0][0]], [cap, lines[0][1]]))


def zone(roof, wall, length, slope, kr, q20, n):
    area = roof + 0.3 * wall
    b = 100 * length * length / (slope * q20 * math.sqrt(q20))
    k = k_of(b, n)
    if k is None:
        return area, b, None, None, None
    k = math.floor(k * 100 + 0.5 + 1e-7) / 100
    r = k * q20 / 10000
    return area, b, k, r, kr * area * r


# Назва, Fк, Fст, L, I, kR, q20, n. Назви без ком: тест читає файл простим поділом. Метеодані Києва й Ужгорода: таблиця А.1 ДБН В.2.5-75:2013.
ZONES = [
    ("Київ: плоска покрівля з Excel за n3", 17600, 0, 20, 2, 1, 104, 0.69),
    ("Стіни додають 30 %", 1000, 200, 12, 2.5, 1, 104, 0.69),
    ("Категорія II", 1000, 200, 12, 2.5, 1.5, 104, 0.69),
    ("Категорія III", 1000, 200, 12, 2.5, 2, 104, 0.69),
    ("Категорія IV", 1000, 200, 12, 2.5, 3, 104, 0.69),
    ("Ужгород: довгий стік", 850.5, 64.2, 45, 1.5, 1, 94.2, 0.70),
    ("Крута скатна", 320, 0, 9, 60, 1.5, 104, 0.69),
    ("Перехід між вертикалями й кривою", 500, 0, 23.5, 2, 1, 104, 0.69),
    ("Дуже довгий стік: B понад 1000", 5000, 0, 130, 1, 1, 104, 0.69),
    ("Верх графіка: K = 1", 5000, 0, 215, 1, 1, 104, 0.69),
    ("B понад 4500", 5000, 0, 230, 1, 1, 104, 0.69),
    ("n3 = 0.65: графік не дає K", 600, 0, 40, 2, 1, 104, 0.65),
    ("n3 = 0.66 і мале B: графік не дає K", 600, 0, 10, 2, 1, 104, 0.66),
    ("n3 = 0.66 і достатнє B", 600, 0, 40, 2, 1, 104, 0.66),
]

if __name__ == "__main__":
    text = lambda x: "" if x is None else repr(round(x, 10))
    with open("tests/data/roof-runoff-k.csv", "w", newline="", encoding="utf-8") as f:
        out = csv.writer(f, lineterminator="\n")
        out.writerow(["n", "B", "K"])
        for n in [0.65, 0.66, 0.6637, 0.6688, 0.67, 0.6853, 0.6871, 0.69, 0.7, 0.7005, 0.71, 0.7152, 0.72, 0.7296, 0.73, 0.743, 0.7481, 0.75, 0.7564, 0.758, 0.76, 0.761]:
            for b in [0, 5, 18.857, 22.5, 24, 25.7, 26, 27.5, 28.5, 29.7, 31.4, 33, 40, 55, 80, 120, 199, 200, 201, 260, 400, 777, 999, 1001, 1500, 2600, 4000, 4170, 4185, 4500, 4500.1]:
                out.writerow([n, b, text(k_of(b, n))])
    with open("calculators/data/roof-runoff/calculation-tests.csv", "w", newline="", encoding="utf-8") as f:
        out = csv.writer(f, lineterminator="\n")
        out.writerow(["name", "roof_area_m2", "wall_area_m2", "length_m", "slope_percent", "kr", "q20_l_s_ha", "n3", "F_m2", "B", "K", "r_l_s_m2", "Q_l_s"])
        for name, *data in ZONES:
            out.writerow([name, *data, *map(text, zone(*data))])
