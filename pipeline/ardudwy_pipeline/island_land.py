"""The made-up island's ground: every height of it worked out here, none surveyed (island.py puts the roads, houses and
fields on it). Metres east (x) and north (y) of the island's middle; numpy only, so it runs with or without GDAL.

The land is one grid, made at any spacing: 4 m to plan on, 1 m for the rasters the pipeline builds from (made.py)."""

import math

import numpy as np

SEED = 7411
HALF_E, HALF_N = 2560, 2048  # the map's box, whole tiles of 256 m
SEA_BED = -3.0  # (the pipeline's own: open sea this deep is left out of the game's download)

COAST_A, COAST_B = 2150.0, 1550.0  # the island's half length and half breadth
MOUNTAIN = (-450.0, 600.0, 980.0, 400.0)  # x, y, reach, height
HILLS = ((760.0, 860.0, 620.0, 105.0), (-1450.0, 480.0, 520.0, 70.0), (1650.0, 200.0, 420.0, 30.0))
LAKE = (520.0, 230.0, 235.0, 130.0, 22.0)  # x, y, half length, half breadth, level
RIVER = ((640.0, 122.0), (700.0, -40.0), (690.0, -230.0), (770.0, -430.0), (790.0, -640.0), (770.0, -860.0), (810.0, -1060.0), (850.0, -1260.0), (885.0, -1530.0))
RIVER_HALF = 8.0  # half the water's width
TOWN = (230.0, -1170.0, math.radians(6.0))  # its middle, and how far it's turned
RUNWAY = ((-1930.0, -380.0), (-1010.0, -380.0))
AIRFIELD_LEVEL = 9.0
CASTLE = (1610.0, -470.0, 27.0)  # x, y, the crag's height over the land round it
VILLAGE = (1290.0, 600.0)
# the railway: the airfield's halt, the town, over the river, the castle's halt, the village
RAIL = ((-1180.0, -640.0), (-900.0, -700.0), (-560.0, -800.0), (-250.0, -925.0), (0.0, -975.0), (230.0, -951.0), (460.0, -927.0), (700.0, -880.0), (900.0, -800.0), (1100.0, -640.0), (1240.0, -420.0), (1310.0, -160.0), (1330.0, 120.0), (1350.0, 330.0), (1390.0, 520.0))
RAIL_GRADE = 0.015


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


def inland(x, y):
    """Metres in from the coast, near enough (below nought: out to sea)."""
    x, y = np.asarray(x, dtype=np.float64), np.asarray(y, dtype=np.float64)
    wobble = 0.17 * noise(x, y, 1100, 1) + 0.09 * noise(x, y, 460, 2) + 0.025 * noise(x, y, 140, 3)
    head = 0.13 * np.exp(-((x - CASTLE[0] - 130.0) ** 2 + (y - CASTLE[1] + 60.0) ** 2) / 330.0**2)  # (the castle's headland, whole)
    return (1.0 - np.hypot(x / COAST_A, y / COAST_B) + wobble + head) * 1750.0


def cliffs(x, y):
    """How much of a cliff the coast is, 0 (a beach) to 1: the north, and the headland under the castle."""
    north = smooth(350.0, 950.0, np.asarray(y) + 0.18 * np.abs(x))
    head = 1.0 - smooth(260.0, 520.0, np.hypot(np.asarray(x) - CASTLE[0] - 160.0, np.asarray(y) - CASTLE[1]))
    return np.maximum(north, head)


TOWN_BOW = -24.0  # metres the town's long streets bow towards the sea at their middle


def bow(u):
    """How far the long streets are off straight, `u` metres along them: nothing at the town's ends."""
    return TOWN_BOW * np.cos(np.clip(np.asarray(u, dtype=np.float64) / 300.0, -1, 1) * math.pi / 2) ** 2


def town_angle(u):
    """Which way the long streets run there."""
    return TOWN[2] + math.atan(float(bow(u + 0.5) - bow(u - 0.5)))


def to_town(x, y):
    """Metres along and across the town's own streets."""
    dx, dy, c, s = np.asarray(x) - TOWN[0], np.asarray(y) - TOWN[1], math.cos(TOWN[2]), math.sin(TOWN[2])
    u = dx * c + dy * s
    return u, -dx * s + dy * c - bow(u)


def from_town(u, v):
    c, s = math.cos(TOWN[2]), math.sin(TOWN[2])
    v = v + float(bow(u))
    return TOWN[0] + u * c - v * s, TOWN[1] + u * s + v * c


def _box_distance(u, v, half_u, half_v):
    return np.hypot(np.maximum(np.abs(u) - half_u, 0.0), np.maximum(np.abs(v) - half_v, 0.0))


def _raw(x, y):
    """The land before the lake, the river, the railway and the flat places are cut into it."""
    d = inland(x, y)
    c = cliffs(x, y)
    low = 2.6 + 9.0 * smooth(20, 260, d) + 0.012 * np.maximum(d - 200, 0)
    low = low + (5.5 * noise(x, y, 340, 4) + 2.2 * noise(x, y, 120, 5)) * smooth(60, 320, d)
    beach = np.where(d < 60, 0.055 * d, 3.3)
    shore = np.where(d < 60, beach, beach + (low - beach) * smooth(60, 160, d))
    high = low + 30.0 + 8.0 * noise(x, y, 260, 6)
    face = np.where(d < 0, 0.12 * d, high * smooth(-4, 22, d))
    h = shore * (1 - c) + face * c
    mx, my, reach, top = MOUNTAIN
    r = np.hypot(x - mx, (y - my) * 1.12) / reach
    ridges = 1.0 - 1.6 * np.abs(noise(x, y, 520, 7))
    crag = 1.0 - 1.6 * np.abs(noise(x, y, 170, 8))
    body = np.maximum(1.0 - r, 0.0)
    h = h + smooth(0, 160, d) * top * body**1.55 * (0.72 + 0.26 * ridges * smooth(1.0, 0.82, body) + 0.26 * smooth(0.82, 1.0, body) + 0.05 * crag * smooth(0.2, 0.5, body) * smooth(1.0, 0.8, body))
    for hx, hy, hr, ht in HILLS:
        h = h + smooth(0, 160, d) * ht * smooth(1.0, 0.0, np.hypot(x - hx, y - hy) / hr) * (0.9 + 0.1 * noise(x, y, 180, 9))
    cr = np.hypot(x - CASTLE[0], y - CASTLE[1])
    h = h + CASTLE[2] * smooth(150, 62, cr) * smooth(0, 60, d)
    return h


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


RAIL_LINE = curved(RAIL)
RIVER_LINE = curved(RIVER)


def distance_to(line, values, x, y, reach):
    """How far each point of a grid (its columns `x`, its rows `y`) is from a line, and the line's value there
    (`values`: one for each of its points); infinite past `reach`."""
    far = np.full((y.size, x.size), np.inf)
    val = np.zeros((y.size, x.size))
    up = y.size > 1 and y[1] > y[0]
    for (a, b), va, vb in zip(zip(line, line[1:]), values, values[1:]):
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


def river_bed():
    """The river's points every 10 m, and the water's height at each: falling all the way, lake to sea."""
    p, along = points_along(RIVER_LINE, 10)
    t = along / along[-1]
    return p, LAKE[4] - 0.2 - (LAKE[4] - 0.1) * (0.55 * t + 0.45 * smooth(0, 1, t))


def _graded(h, along):
    """The lowest line over all of `h` that's nowhere steeper than a train climbs."""
    h = h.copy()
    for k in range(1, h.size):
        h[k] = max(h[k], h[k - 1] - RAIL_GRADE * (along[k] - along[k - 1]))
    for k in range(h.size - 2, -1, -1):
        h[k] = max(h[k], h[k + 1] - RAIL_GRADE * (along[k + 1] - along[k]))
    return h


def rail_level():
    """The railway's points every 10 m, and the height of the ground it's laid on: the land's, evened out, no steeper
    than a train climbs, and clear over the river."""
    p, along = points_along(RAIL_LINE, 10)
    h = _shaped(p[:, 0], p[:, 1])
    n = 25
    padded = np.concatenate([np.full(n, h[0]), h, np.full(n, h[-1])])
    h = np.maximum(np.convolve(padded, np.ones(2 * n + 1) / (2 * n + 1), "valid"), 5.0)
    bed, level = river_bed()
    gap = np.hypot(p[:, None, 0] - bed[None, :, 0], p[:, None, 1] - bed[None, :, 1])
    over = gap.min(axis=1) < 45
    # (half as bank and half as cutting, then raised where the river has to go under)
    h = (_graded(h, along) - _graded(-h, along)) / 2
    h[over] = np.maximum(h[over], level[gap.argmin(axis=1)][over] + 5.0)
    return p, _graded(h, along)


def lake_reach(x, y):
    """1 at the lake's edge, less inside it, more outside."""
    lx, ly, a, b, _ = LAKE
    dx, dy = np.asarray(x) - lx, np.asarray(y) - ly
    angle = np.arctan2(dy / b, dx / a)
    return np.hypot(dx / a, dy / b) / (1.0 + 0.10 * np.sin(3 * angle + 0.7) + 0.05 * np.sin(5 * angle))


def _shaped(x, y):
    """The land with its flat places: the lake's basin, the town's ground, the airfield, the castle's top."""
    x, y = np.asarray(x, dtype=np.float64), np.asarray(y, dtype=np.float64)
    h = _raw(x, y)
    q = lake_reach(x, y)
    basin = np.where(q < 1, LAKE[4] - 7.0 * (1 - q * q), LAKE[4] + 6.0 * (q - 1))
    h = basin + (h - basin) * smooth(1.12, 1.9, q)
    u, v = to_town(x, y)
    ground = 7.5 + 0.018 * (v + 225.0)
    h = ground + (h - ground) * smooth(0, 130, _box_distance(u, v, 345, 262))
    (ax, ay), (bx, _) = RUNWAY
    off = _box_distance(x - (ax + bx) / 2, y - (ay - 55), (bx - ax) / 2 + 40, 125)
    h = AIRFIELD_LEVEL + (h - AIRFIELD_LEVEL) * smooth(0, 150, off)
    return h


def land(x, y):
    """The ground's height over a grid: its columns `x` (rising), its rows `y` (rising or falling)."""
    x, y = np.asarray(x, dtype=np.float64), np.asarray(y, dtype=np.float64)
    out = np.empty((y.size, x.size))
    for k in range(0, y.size, 256):  # (a strip at a time: the whole at 1 m is 21 million cells, many times over)
        xx, yy = np.meshgrid(x, y[k : k + 256])
        out[k : k + 256] = _shaped(xx, yy)
    p, level = rail_level()
    d, bed = distance_to(p, level, x, y, 60.0)
    near = np.isfinite(d)
    out[near] = (bed + (out - bed) * smooth(5, 42, d))[near]
    p, level = river_bed()
    d, bed = distance_to(p, level, x, y, 60.0)
    near = np.isfinite(d)
    bank = bed + 1.3 * smooth(RIVER_HALF + 1.5, RIVER_HALF + 5, d)
    cut = np.where(d < 24, bank, bank + (out - bank) * smooth(24, 52, d))
    cut = np.where(out < bed, out, cut)  # (past the shore it's the sea's bed already: no banks built out over it)
    out[near] = cut[near]
    return np.maximum(out, SEA_BED)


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
