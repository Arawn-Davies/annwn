"""The made-up island's ground: every height of it worked out here, none surveyed (island.py puts the roads, houses and
fields on it). Metres east (x) and north (y) of the island's middle; numpy only, so it runs with or without GDAL.

The land is one grid, made at any spacing: 4 m to plan on, 1 m for the rasters the pipeline builds from (made.py)."""

import math

import numpy as np

from .parallel import LIGHT, parallel_map, workers_wanted

SEED = 7411
HALF_E, HALF_N = 7424, 5120  # the map's box, whole tiles of 256 m
SEA_BED = -3.0  # (the pipeline's own: open sea this deep is left out of the game's download)

COAST_A, COAST_B = 6100.0, 3850.0  # the big island's half length and half breadth
# the small ones off it: name, x, y, how far out their shores are, height
ISLETS = (("Seal Island", -2600.0, -4330.0, 330.0, 24.0), ("Gull Island", 4350.0, 3780.0, 300.0, 32.0), ("The Twins", 6330.0, 1950.0, 200.0, 22.0),
          ("The Twins", 6680.0, 1560.0, 160.0, 18.0), ("Tide Island", -6480.0, 2150.0, 270.0, 26.0))
# where the sea comes further in: x, y, how wide, how far
BAYS = ((-5750.0, -1250.0, 620.0, 620.0), (2150.0, -3700.0, 620.0, 480.0), (5650.0, 1350.0, 560.0, 560.0), (-3000.0, 3300.0, 560.0, 480.0), (1300.0, 3950.0, 520.0, 560.0), (-1500.0, -3900.0, 520.0, 420.0))
# name, x, y, reach, height: the range across the north west
MOUNTAINS = (("White Cairn", -1700.0, 1150.0, 2000.0, 760.0), ("Dragon's Crest", -2950.0, 1450.0, 1450.0, 590.0), ("Windy Fell", -450.0, 1900.0, 1300.0, 480.0), ("Crow Head", -3950.0, 800.0, 1150.0, 410.0), ("Giant's Hill", -2350.0, -480.0, 1000.0, 300.0))
HILLS = (("Cuckoo Hill", 2700.0, 1700.0, 1150.0, 180.0), ("Great Cliff", -4850.0, 1650.0, 800.0, 130.0), ("Carrow Down", 4200.0, 380.0, 950.0, 165.0), ("Gorse Hill", 1750.0, -1250.0, 850.0, 115.0),
         ("Red Ridge", -1250.0, -1750.0, 900.0, 95.0), ("Little Down", 3050.0, -1500.0, 700.0, 75.0), ("Sun Ridge", 1150.0, 2500.0, 650.0, 90.0))
# name, x, y, half length, half breadth (each one's level is the land's own, round it: LEVELS)
LAKES = (("Cauldron Lake", 330.0, 330.0, 520.0, 260.0), ("Dragon Tarn", -2230.0, 640.0, 170.0, 105.0), ("Mirror Lake", 3420.0, -330.0, 260.0, 150.0), ("Cuckoo Mere", 2050.0, 2420.0, 210.0, 120.0), ("Windy Tarn", -1050.0, 2380.0, 130.0, 85.0))
RIVER_HALF = 8.0  # half the water's width
# each from its lake to the sea: name, which lake, its course
RIVERS = (
    ("River Cauldron", 0, ((330.0, 200.0), (400.0, -60.0), (330.0, -420.0), (470.0, -800.0), (330.0, -1250.0), (420.0, -1650.0), (150.0, -2050.0), (20.0, -2450.0), (-150.0, -2850.0), (-130.0, -3250.0), (-190.0, -3650.0), (-200.0, -4150.0))),
    ("River White", 1, ((-2280.0, 610.0), (-2600.0, 380.0), (-3000.0, 100.0), (-3450.0, -160.0), (-3900.0, -380.0), (-4350.0, -330.0), (-4800.0, -480.0), (-5250.0, -400.0), (-5700.0, -450.0), (-6050.0, -420.0), (-6500.0, -450.0))),
    ("River Carrow", 2, ((3420.0, -400.0), (3560.0, -720.0), (3790.0, -1050.0), (3700.0, -1450.0), (3850.0, -1850.0), (3760.0, -2250.0), (3950.0, -2600.0), (3980.0, -3300.0))),
    ("River Gull", 3, ((2110.0, 2460.0), (2380.0, 2640.0), (2480.0, 2900.0), (2660.0, 3150.0), (2700.0, 3750.0))),
)
RUNWAY = ((-4350.0, -2050.0), (-3000.0, -2050.0))
AIRFIELD_LEVEL = 13.0
CASTLE = (5560.0, -1280.0, 30.0)  # x, y, the crag's height over the land round it
RAIL_GRADE = 0.018
RAIL_BACK = 62.0  # how far behind a town's last street the railway runs


class Town:
    """A town of straight streets on ground evened out for it: `u` metres along its long streets, `v` across them, away from
    the sea (or, inland, uphill)."""

    def __init__(self, name, x, y, turn, half, streets, bow=0.0, shore=None, level=None):
        self.name, self.x, self.y, self.turn, self.half = name, x, y, math.radians(turn), half
        self.streets, self.bow_by, self.shore, self.level = streets, bow, shore, level
        self.low, self.high = streets[0], streets[-1]

    def bow(self, u):
        """How far the long streets are off straight, `u` metres along them: nothing at the town's ends."""
        return self.bow_by * np.cos(np.clip(np.asarray(u, dtype=np.float64) / self.half, -1, 1) * math.pi / 2) ** 2

    def angle(self, u):
        """Which way the long streets run there."""
        return self.turn + math.atan(float(self.bow(u + 0.5) - self.bow(u - 0.5)))

    def straight(self, x, y):
        dx, dy, c, s = np.asarray(x) - self.x, np.asarray(y) - self.y, math.cos(self.turn), math.sin(self.turn)
        return dx * c + dy * s, dy * c - dx * s

    def of(self, x, y):
        """Metres along and across the town's own streets."""
        u, v = self.straight(x, y)
        return u, v - self.bow(u)

    def at(self, u, v):
        c, s = math.cos(self.turn), math.sin(self.turn)
        v = v + float(self.bow(u))
        return self.x + u * c - v * s, self.y + u * s + v * c

    def off(self, x, y, pad=0.0):
        """How far outside the town's ground a place is (nought: in it)."""
        u, v = self.of(x, y)
        return np.hypot(np.maximum(np.abs(u) - self.half - 45 - pad, 0.0), np.maximum(np.abs(v - (self.low + self.high) / 2 - 37) - (self.high - self.low) / 2 - 75 - pad, 0.0))


PORT = Town("Port Avalon", 600.0, -3380.0, 5.0, 525, (-225, -150, -75, 0, 75, 150, 225, 300), -30.0, shore=-300.0, level=7.5)
WHITMOUTH = Town("Whitmouth", -5700.0, 330.0, -90.0, 300, (-150, -75, 0, 75, 150), 18.0, shore=-225.0, level=7.0)
LAKEBURY = Town("Lakebury", 1560.0, 560.0, 14.0, 300, (-150, -75, 0, 75, 150), -20.0)
CARROW = Town("Carrow", 4720.0, -930.0, 20.0, 225, (-150, -75, 0, 75), 14.0)
GULLHAVEN = Town("Gullhaven", 3300.0, 2830.0, 180.0, 150, (-75, 0, 75), -8.0, shore=-150.0, level=7.0)
TOWNS = (PORT, WHITMOUTH, LAKEBURY, CARROW, GULLHAVEN)
# stone arms out into the sea, a harbour between each two
PIERS = tuple([town.at(u, v) for u, v in line] for town, line in (
    (PORT, ((-505, -262), (-505, -430), (-430, -545), (-330, -590))), (PORT, ((-190, -262), (-190, -440), (-235, -500))),
    (WHITMOUTH, ((-60, -185), (-60, -330), (-10, -420), (60, -455))), (WHITMOUTH, ((190, -185), (190, -330), (150, -375))), (GULLHAVEN, ((60, -112), (60, -215), (10, -260))),
))
PIER_HALF, PIER_TOP = 5.0, 3.7


def _behind(town, start, stop):
    return [town.at(u, town.high + RAIL_BACK) for u in np.linspace(start, stop, round((stop - start) / 60) + 1)]


# the railway: Whitmouth, the airfield's halt, Port Avalon, Carrow, the east side, Gullhaven
RAIL = tuple([*_behind(WHITMOUTH, -330, 520), (-5370.0, -560.0), (-5130.0, -960.0), (-4750.0, -1420.0), (-4300.0, -1700.0), (-3650.0, -1780.0), (-2950.0, -1760.0), (-2350.0, -2060.0), (-1750.0, -2480.0), (-1100.0, -2800.0), (-560.0, -3010.0),
              *_behind(PORT, -720, 740), (1780.0, -2860.0), (2350.0, -2560.0), (2950.0, -2350.0), (3500.0, -2080.0), (3860.0, -1780.0), (4060.0, -1330.0), *_behind(CARROW, -350, 350), (5290.0, -420.0), (5340.0, -20.0), (5220.0, 480.0), (5010.0, 960.0),
              (4860.0, 1420.0), (4660.0, 1900.0), (4440.0, 2300.0), (4080.0, 2590.0), *_behind(GULLHAVEN, -330, 190)])


def smooth(lo, hi, v):
    t = np.clip((v - lo) / (hi - lo), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def _lattice(i, j, salt):
    """A number in [0, 1) for each corner of a grid: whole-number sums, the same on every machine."""
    h = (i.astype(np.int64) * 73856093) ^ (j.astype(np.int64) * 19349663) ^ (salt * 83492791 + SEED)
    h = ((h ^ (h >> 13)) & 0xFFFFFFFF) * 0x5BD1E995 & 0xFFFFFFFF
    h = (h ^ (h >> 15)) * 0x27D4EB2D & 0xFFFFFFFF
    return ((h ^ (h >> 14)) & 0xFFFF) / 65536.0


def noise(x, y, size, salt):
    """Smooth bumps about `size` metres across, -1 to 1 (a slope at each corner of a grid, turned a different way for
    each `salt` so no two sets line up; heights at the corners instead gave the mountain square shoulders)."""
    turn = 0.5 + salt * 1.1
    c, s = math.cos(turn), math.sin(turn)
    x, y = np.asarray(x, dtype=np.float64), np.asarray(y, dtype=np.float64)
    u, v = (x * c + y * s) / size, (y * c - x * s) / size
    i, j = np.floor(u).astype(np.int64), np.floor(v).astype(np.int64)
    fu, fv = u - i, v - j

    def corner(di, dj):
        angle = _lattice(i + di, j + dj, salt) * 2 * math.pi
        return np.cos(angle) * (fu - di) + np.sin(angle) * (fv - dj)

    su, sv = fu * fu * fu * (fu * (fu * 6 - 15) + 10), fv * fv * fv * (fv * (fv * 6 - 15) + 10)
    top = corner(0, 0) * (1 - su) + corner(1, 0) * su
    bottom = corner(0, 1) * (1 - su) + corner(1, 1) * su
    return np.clip((top * (1 - sv) + bottom * sv) * 1.5, -1.0, 1.0)


def _over(x, y, cx, cy, reach):
    """Whether any of a patch of ground is within `reach` of a place."""
    return x.min() < cx + reach and x.max() > cx - reach and y.min() < cy + reach and y.max() > cy - reach


def _by_town(town, x, y):
    """How much of the coast there is the town's own, straight along its front: 1 in front of it, nought well off it."""
    u, v = town.straight(x, y)
    return smooth(town.half + 520, town.half + 60, np.abs(u)) * smooth(900, 450, np.abs(v - town.shore)), v - town.shore


def inland(x, y):
    """Metres in from the coast, near enough (below nought: out to sea)."""
    x, y = np.asarray(x, dtype=np.float64), np.asarray(y, dtype=np.float64)
    d = (1.0 - np.hypot(x / COAST_A, y / COAST_B)) * 4500.0
    d = d + 430 * noise(x, y, 2700, 1) + 230 * noise(x, y, 1050, 2) + 80 * noise(x, y, 420, 3) + 24 * noise(x, y, 140, 10)
    d = d + 620 * np.exp(-((x - CASTLE[0] - 60.0) ** 2 + (y - CASTLE[1]) ** 2) / 480.0**2)  # (the castle's headland, whole)
    for bx, by, wide, deep in BAYS:
        d = d - deep * np.exp(-((x - bx) ** 2 + (y - by) ** 2) / wide**2)
    for town in TOWNS:
        if town.shore is not None:
            share, own = _by_town(town, x, y)
            d = d + (own + 6 * noise(x, y, 120, 11) - d) * share
    for _, ix, iy, r, _ in ISLETS:
        d = np.maximum(d, r - np.hypot(x - ix, y - iy) + 0.32 * r * noise(x, y, r * 1.1, 12) + 14 * noise(x, y, 90, 13))
    return d


def cliffs(x, y):
    """How much of a cliff the coast is, 0 (a beach) to 1: the north, the headland under the castle, the small islands' backs."""
    x, y = np.asarray(x, dtype=np.float64), np.asarray(y, dtype=np.float64)
    c = smooth(900.0, 2100.0, y + 0.18 * np.abs(x) + 500 * noise(x, y, 1500, 14))
    c = np.maximum(c, 1.0 - smooth(420.0, 820.0, np.hypot(x - CASTLE[0] - 160.0, y - CASTLE[1])))
    c = np.maximum(c, 0.9 * smooth(2600, 3200, -y - 0.55 * x) * smooth(-900, -1500, x) * smooth(0.0, 0.5, noise(x, y, 900, 15) + 0.2))
    for town in TOWNS:
        if town.shore is not None:
            c = c * (1 - _by_town(town, x, y)[0])
    for _, ix, iy, r, _ in ISLETS:
        c = np.where(np.hypot(x - ix, y - iy) < 1.6 * r, smooth(-0.3 * r, 0.3 * r, y - iy) * 0.8, c)
    return c


def _raw(x, y):
    """The land before the lakes, the rivers, the railway and the flat places are cut into it."""
    d = inland(x, y)
    c = cliffs(x, y)
    low = 2.6 + 9.0 * smooth(20, 260, d) + 0.012 * np.clip(d - 200, 0, 3200)
    low = low + (5.5 * noise(x, y, 340, 4) + 2.2 * noise(x, y, 120, 5)) * smooth(60, 320, d) + 15 * noise(x, y, 1250, 16) * smooth(250, 1100, d)
    beach = np.where(d < 60, 0.055 * d, 3.3)
    shore = np.where(d < 60, beach, beach + (np.maximum(low, 3.6) - beach) * smooth(60, 160, d))
    high = low + (30.0 + 8.0 * noise(x, y, 260, 6) + 14.0 * noise(x, y, 900, 17)) * smooth(1500, 500, d)
    face = np.where(d < 0, 0.12 * d, high * smooth(-4, 22, d))
    h = shore * (1 - c) + face * c
    # (the mountains joined by ridges: high where any is, and higher where two are)
    tops = np.zeros(np.broadcast(x, y).shape)
    body = np.zeros(tops.shape)
    for _, mx, my, reach, top in MOUNTAINS:
        if _over(x, y, mx, my, reach):
            one = np.maximum(1.0 - np.hypot(x - mx, (y - my) * 1.1) / reach, 0.0)
            tops += (top * one**1.5) ** 2.6
            body = np.maximum(body, one)
    if body.any():
        ridges = 1.0 - 1.6 * np.abs(noise(x, y, 620, 7))
        crag = 1.0 - 1.6 * np.abs(noise(x, y, 170, 8))
        peak = smooth(0.82, 1.0, body)
        h = h + smooth(0, 160, d) * tops ** (1 / 2.6) * (0.74 + 0.27 * ridges * (1 - peak) + 0.09 * (1.0 - 1.6 * np.abs(noise(x, y, 290, 18))) * smooth(0.08, 0.4, body) * (1 - peak) + 0.26 * peak + 0.055 * crag * smooth(0.2, 0.5, body) * (1 - peak))
    for _, hx, hy, hr, ht in HILLS:
        if _over(x, y, hx, hy, hr):
            h = h + smooth(0, 160, d) * ht * smooth(1.0, 0.0, np.hypot(x - hx, y - hy) / hr) * (0.88 + 0.16 * noise(x, y, 230, 9))
    for _, ix, iy, r, top in ISLETS:
        if _over(x, y, ix, iy, 1.6 * r):
            h = h + (top - 8) * smooth(20, 0.8 * r, d) * (np.hypot(x - ix, y - iy) < 1.6 * r) * (1 - 0.6 * c)
    cr = np.hypot(x - CASTLE[0], y - CASTLE[1])
    return h + CASTLE[2] * smooth(150, 62, cr) * smooth(0, 60, d)


def points_along(line, step):
    """A line's points every `step` metres or a little less, its own among them, and how far along each is."""
    out, along = [np.asarray(line[0], dtype=np.float64)], [0.0]
    for a, b in zip(np.asarray(line, dtype=np.float64), np.asarray(line, dtype=np.float64)[1:]):
        size = math.hypot(*(b - a))
        n = max(1, math.ceil(size / step))
        for k in range(1, n + 1):
            out.append(a + (b - a) * k / n)
            along.append(along[-1] + size / n)
    return np.array(out), np.array(along)


def curved(line, times=3):
    """A line's corners rounded (Chaikin), its ends kept."""
    p = [tuple(map(float, q)) for q in line]
    for _ in range(times):
        q = [p[0]]
        for a, b in zip(p, p[1:]):
            q += [(a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25), (a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75)]
        p = q + [p[-1]]
    return p


def lake_reach(x, y, which=None):
    """1 at a lake's edge, less inside it, more outside: of the nearest lake, or of one of them."""
    out = None
    for k, (_, lx, ly, a, b) in enumerate(LAKES):
        if which is not None and k != which:
            continue
        dx, dy = np.asarray(x) - lx, np.asarray(y) - ly
        angle = np.arctan2(dy / b, dx / a)
        q = np.hypot(dx / a, dy / b) / (1.0 + 0.10 * np.sin(3 * angle + 0.7 + k) + 0.05 * np.sin(5 * angle))
        out = q if out is None else np.minimum(out, q)
    return out


def _lake_level(k):
    """A lake's level: the lowest land a little back from its shore, so none stands proud of what's round it."""
    _, lx, ly, a, b = LAKES[k]
    t = np.linspace(0, 2 * math.pi, 48, endpoint=False)
    ring = _raw(lx + 1.45 * a * np.cos(t), ly + 1.45 * b * np.sin(t))
    return round(float(np.percentile(ring, 6)) - 1.0, 1)


LEVELS = tuple(_lake_level(k) for k in range(len(LAKES)))


def _lay_lakes(h, x, y):
    for k, (_, lx, ly, a, _b) in enumerate(LAKES):
        if _over(x, y, lx, ly, 2.4 * a):
            q = lake_reach(x, y, k)
            basin = np.where(q < 1, LEVELS[k] - 7.0 * (1 - q * q), LEVELS[k] + 6.0 * (q - 1))
            h = basin + (h - basin) * smooth(1.12, 2.0, q)
    return h


for _town in TOWNS:
    if _town.level is None:
        _town.level = round(float(np.median(_lay_lakes(_raw(*(_p := np.array([_town.at(u, v) for u in (-150, 0, 150) for v in _town.streets]).T)), *_p))), 1)


def _shaped(x, y):
    """The land with its flat places: the lakes' basins, the towns' ground, the airfield."""
    x, y = np.asarray(x, dtype=np.float64), np.asarray(y, dtype=np.float64)
    h = _lay_lakes(_raw(x, y), x, y)
    for town in TOWNS:
        if _over(x, y, town.x, town.y, town.half + 700):
            v = town.of(x, y)[1]
            ground = town.level + 0.018 * (np.clip(v, town.low - 40, town.high + 120) - (town.low if town.shore is not None else 0))
            # (down to the sea quicker than up to the hills: a sea wall, not a slope)
            down = 38.0 if town.shore is not None else 150.0
            h = ground + (h - ground) * np.where(v < town.low, smooth(0, down, town.off(x, y)), smooth(0, 150, town.off(x, y)))
    (ax, ay), (bx, _) = RUNWAY
    if _over(x, y, (ax + bx) / 2, ay, 1100):
        off = np.hypot(np.maximum(np.abs(x - (ax + bx) / 2) - (bx - ax) / 2 - 40, 0.0), np.maximum(np.abs(y - ay + 55) - 125, 0.0))
        h = AIRFIELD_LEVEL + (h - AIRFIELD_LEVEL) * smooth(0, 170, off)
    return h


def _swept(line, reach):
    """A line's bends eased as a train needs them: each point the middle of the line `reach` metres either side of it."""
    p, along = points_along(line, 10)
    even = np.linspace(0, along[-1], round(along[-1] / 10) + 1)
    p = np.stack([np.interp(even, along, p[:, k]) for k in (0, 1)], axis=1)
    n = round(reach / 10)
    # (past its ends it runs straight on, so they stay where they are)
    padded = np.concatenate([p[0] + (p[0] - p[n:0:-1]), p, p[-1] + (p[-1] - p[-2 : -n - 2 : -1])])
    return [(float(np.mean(padded[k : k + 2 * n + 1, 0])), float(np.mean(padded[k : k + 2 * n + 1, 1]))) for k in range(0, len(p), 2)]


RAIL_LINE = _swept(curved(RAIL), 90)
RIVER_LINES = tuple(curved(course) for _, _, course in RIVERS)


def distance_to(line, values, x, y, reach, pieces=None):
    """How far each point of a grid (its columns `x`, its rows `y`) is from a line, and the line's value there
    (`values`: one for each of its points); infinite past `reach`."""
    far = np.full((y.size, x.size), np.inf)
    val = np.zeros((y.size, x.size))
    up = y.size > 1 and y[1] > y[0]
    for k in range(len(line) - 1) if pieces is None else pieces:
        a, b, va, vb = line[k], line[k + 1], values[k], values[k + 1]
        i0, i1 = np.searchsorted(x, [min(a[0], b[0]) - reach, max(a[0], b[0]) + reach])
        lo, hi = min(a[1], b[1]) - reach, max(a[1], b[1]) + reach
        j0, j1 = np.searchsorted(y, [lo, hi]) if up else y.size - np.searchsorted(y[::-1], [hi, lo])
        if i0 >= i1 or j0 >= j1:
            continue
        xx, yy = x[i0:i1][None, :], y[j0:j1][:, None]
        dx, dy = b[0] - a[0], b[1] - a[1]
        t = np.clip(((xx - a[0]) * dx + (yy - a[1]) * dy) / ((dx * dx + dy * dy) or 1.0), 0, 1)
        d = np.hypot(xx - a[0] - dx * t, yy - a[1] - dy * t)
        window = far[j0:j1, i0:i1]
        nearer = d < window
        window[nearer] = d[nearer]
        val[j0:j1, i0:i1][nearer] = (va + (vb - va) * t)[nearer]
    far[far > reach] = np.inf
    return far, val


def _river_bed(k):
    """A river's points every 10 m, and the water's height at each: falling all the way, lake to sea, a little below the
    land it goes through."""
    p, along = points_along(RIVER_LINES[k], 10)
    h = _shaped(p[:, 0], p[:, 1]) - 2.4
    n = 12
    padded = np.concatenate([np.full(n, h[0]), h, np.full(n, h[-1])])
    h = np.convolve(padded, np.ones(2 * n + 1) / (2 * n + 1), "valid")
    lake = LEVELS[RIVERS[k][1]]
    h[lake_reach(p[:, 0], p[:, 1], RIVERS[k][1]) < 1.15] = lake - 0.2
    h = np.maximum(np.minimum.accumulate(np.minimum(h, lake - 0.2)), 0.0)
    padded = np.concatenate([np.full(n, h[0]), h, np.full(n, h[-1])])
    h = np.convolve(padded, np.ones(2 * n + 1) / (2 * n + 1), "valid")
    # (steep below a lake, the average runs out above the hillside: never higher than the land it's in)
    land_there = np.where(lake_reach(p[:, 0], p[:, 1], RIVERS[k][1]) < 1.15, lake - 0.2, np.maximum(_shaped(p[:, 0], p[:, 1]) - 0.8, 0.0))
    return p, np.minimum.accumulate(np.minimum(h, land_there)) - 0.0003 * along


BEDS = tuple(_river_bed(k) for k in range(len(RIVERS)))


def _graded(h, along):
    """The lowest line over all of `h` that's nowhere steeper than a train climbs."""
    h = h.copy()
    for k in range(1, h.size):
        h[k] = max(h[k], h[k - 1] - RAIL_GRADE * (along[k] - along[k - 1]))
    for k in range(h.size - 2, -1, -1):
        h[k] = max(h[k], h[k + 1] - RAIL_GRADE * (along[k + 1] - along[k]))
    return h


def _rail_level():
    """The railway's points every 10 m, and the height of the ground it's laid on: the land's, evened out, no steeper
    than a train climbs, clear over the rivers, and easing from one slope to the next."""
    p, along = points_along(RAIL_LINE, 10)
    h = _shaped(p[:, 0], p[:, 1])

    def eased(v, n):
        padded = np.concatenate([np.full(n, v[0]), v, np.full(n, v[-1])])
        return np.convolve(padded, np.ones(2 * n + 1) / (2 * n + 1), "valid")

    h = np.maximum(eased(h, 25), 5.0)
    # (half as bank and half as cutting, then raised where a river has to go under)
    h = (_graded(h, along) - _graded(-h, along)) / 2
    for town in TOWNS:
        if town is not LAKEBURY:
            # (level with the platform at each town's station, whatever it has to climb either side)
            x, y = town.at(0, town.high + RAIL_BACK)
            k = int(np.argmin(np.hypot(p[:, 0] - x, p[:, 1] - y)))
            there, free = float(_shaped(np.array([x]), np.array([y]))[0]), RAIL_GRADE * 0.9 * np.maximum(np.abs(along - along[k]) - 160, 0)
            h = np.clip(h, there - free, there + free)
    for bed, level in BEDS:
        gap = np.hypot(p[:, None, 0] - bed[None, :, 0], p[:, None, 1] - bed[None, :, 1])
        over = gap.min(axis=1) < 45
        h[over] = np.maximum(h[over], level[gap.argmin(axis=1)][over] + 6.0)
    return p, eased(_graded(h, along), 9)


RAIL_BED = _rail_level()


class _Laid:
    """Something laid along a line, and which of its stretches come near a patch of ground."""

    def __init__(self, line, values, reach):
        self.line, self.values, self.reach = [tuple(map(float, p)) for p in line], [float(v) for v in values], reach
        a, b = np.array(self.line[:-1]), np.array(self.line[1:])
        self.low, self.high = np.minimum(a, b) - reach, np.maximum(a, b) + reach

    def near(self, x, y):
        """How far each cell is from it and its value there, or None if it's nowhere near."""
        pieces = np.nonzero((self.high[:, 0] >= x.min()) & (self.low[:, 0] <= x.max()) & (self.high[:, 1] >= y.min()) & (self.low[:, 1] <= y.max()))[0]
        return distance_to(self.line, self.values, x, y, self.reach, pieces) if pieces.size else None


_RAIL = _Laid(*RAIL_BED, 64.0)
_BEDS = tuple(_Laid(p, level, 130.0) for p, level in BEDS)
_PIERS = tuple(_Laid(line, [0.0] * len(line), 14.0) for line in PIERS)


def _patch(x, y):
    """The ground over a small grid."""
    out = _shaped(*np.meshgrid(x, y))
    if laid := _RAIL.near(x, y):
        d, bed = laid
        near = np.isfinite(d)
        out[near] = (bed + (out - bed) * smooth(5, 46, d))[near]
    for river in _BEDS:
        if laid := river.near(x, y):
            d, bed = laid
            near = np.isfinite(d)
            d, bed, was = d[near], bed[near], out[near]
            bank = bed + 1.3 * smooth(RIVER_HALF + 1.5, RIVER_HALF + 5, d)
            # (the deeper it's cut the wider its valley)
            wide = np.clip(30 + 4.0 * np.maximum(was - bank, 0), 30, 100)
            cut = np.where(d < 24, bank, bank + (was - bank) * smooth(24, 24 + wide, d))
            out[near] = np.where(was < bed, was, cut)  # (past the shore it's the sea's bed already: no banks built out over it)
    for pier in _PIERS:
        if laid := pier.near(x, y):
            end = pier.line[-1]
            d = np.minimum(laid[0], np.hypot(x[None, :] - end[0], y[:, None] - end[1]) - 4.0)  # (rounder at its end, for the light)
            near = d < 12
            out[near] = np.maximum(out, PIER_TOP - 2.2 * np.maximum(d - PIER_HALF, 0))[near]
    return np.maximum(out, SEA_BED)


def _square(xs, ys):
    """One square of the ground, or None where it's open sea."""
    few = lambda v: v[np.unique(np.linspace(0, v.size - 1, 9).astype(int))]
    return _patch(xs, ys).astype(np.float32) if inland(*np.meshgrid(few(xs), few(ys))).max() > -420 else None


def _square_of(job):
    return _square(*job)


def land(x, y, workers=None):
    """The ground's height over a grid: its columns `x` (rising), its rows `y` (rising or falling). A square at a time,
    the open sea left as it is (at 1 m the whole is 150 million cells), over `workers` processes (none given: the
    machine's cores less two, or just this one for a few squares)."""
    x, y = np.asarray(x, dtype=np.float64), np.asarray(y, dtype=np.float64)
    out = np.full((y.size, x.size), SEA_BED, dtype=np.float32)
    at = [(j, i) for j in range(0, y.size, 256) for i in range(0, x.size, 256)]
    if workers is None:
        workers = workers_wanted(LIGHT) if len(at) > 16 else 1
    for (j, i), square in zip(at, parallel_map(_square_of, [(x[i : i + 256], y[j : j + 256]) for j, i in at], workers, chunksize=4)):
        if square is not None:
            out[j : j + 256, i : i + 256] = square
    return out


class Ground:
    """The land's heights every `step` metres over the map, to ask one at a time."""

    def __init__(self, step=4):
        self.step = step
        self.x, self.y = np.arange(-HALF_E, HALF_E + 1, step, dtype=np.float64), np.arange(-HALF_N, HALF_N + 1, step, dtype=np.float64)
        self.h = land(self.x, self.y)

    def at(self, x, y):
        u, v = (np.asarray(x) + HALF_E) / self.step, (np.asarray(y) + HALF_N) / self.step
        i, j = np.clip(np.floor(u).astype(int), 0, self.x.size - 2), np.clip(np.floor(v).astype(int), 0, self.y.size - 2)
        fu, fv = np.clip(u - i, 0, 1), np.clip(v - j, 0, 1)
        g = self.h
        return (g[j, i] * (1 - fu) + g[j, i + 1] * fu) * (1 - fv) + (g[j + 1, i] * (1 - fu) + g[j + 1, i + 1] * fu) * fv
