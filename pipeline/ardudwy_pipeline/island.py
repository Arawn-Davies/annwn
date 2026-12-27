"""A made-up island, small enough to come with the game: its roads, houses, shops, fields, woods, railway, airfield
and castle, laid out here on the ground island_land.py makes, and written as the snapshots the pipeline reads for the
real regions (regions/afallon/). Nothing on it is taken from a map: every name and outline is this file's.

    python -m ardudwy_pipeline.island [PACK_DIR]     (numpy only: no GDAL, no network)

The same every time it's run on one machine; what it wrote is committed, and the build reads that (made.py)."""

import hashlib
import heapq
import json
import math
import sys
from pathlib import Path

import numpy as np

from . import island_land as land

ID = "afallon"
ORIGIN_E, ORIGIN_N = 200000, 320000  # where the grid has it: open sea, west of Llŷn, clear of every real region
FIRST_ID = 900_000_000_000  # (past any OpenStreetMap way's, short of its relations': osm.py RELATION_ID_BASE)
LICENCE = "Made for this game"
CELL = 20  # metres: the grid the roads are found over

# the High Street's shops, west to east, each side: what it is (OpenStreetMap's word), its name
SHOPS = (
    ("bank", "Banc Afallon"), ("bakery", "Popty'r Porth"), ("butcher", "Morgan & Daughters"), ("cafe", "Caffi'r Angor"), ("hairdresser", "Shear Delight"),
    ("jewelry", "Gemwaith Glas"), ("pub", "The Drowned Bell"), ("clothes", "Oilskin & Wool"), ("pharmacy", "Fferyllfa Afallon"), ("bookmaker", "Lucky Limpet"),
    ("fast_food", "Codfather's Chippy"), ("newsagent", "Papur Ddoe"), ("hardware", "Nuts, Bolts & Buckets"), ("greengrocer", "Yr Afal Aur"), ("post_office", "Swyddfa'r Post"),
    ("restaurant", "The Salt Marsh"), ("alcohol", "Harbour Wines"), ("florist", "Blodau Branwen"), ("charity", "Second Tide"), ("estate_agent", "Isle & Dry"),
    ("pawnbroker", "Quick Cash Afallon"), ("bar", "Bar Môr"), ("optician", "Eyeland Opticians"), ("furniture", "Sit Down Furniture"), ("bicycle", "Beics Afallon"),
    ("bank", "Island Mutual"), ("fast_food", "Kebab Isle"), ("books", "The Dry Page"), ("shoes", "Sole Survivor"), ("confectionery", "Rock Bottom Sweets"),
    ("mobile_phone", "One Bar Mobile"), ("tattoo", "Inkwell"), ("cafe", "Second Breakfast"), ("travel_agency", "Anywhere Else Travel"), ("jewelry", "Penhaligan's Clocks"),
    ("toys", "Tegan's Toys"), ("pub", "Tafarn yr Afal"), ("bakery", "Crumb Island"), ("gift", "Wish You Were Here"), ("fast_food", "Wok This Way"),
    ("charity", "Lifeboat Shop"), ("electronics", "Sparks"), ("pet", "Fin & Feather"), ("tailor", "A Stitch in Tide"),
)
STREETS = {150: "Station Road", 75: "Chapel Street", 0: "High Street", -75: "Net Loft Lane", -150: "Harbour Street", -225: "Promenade"}
CROSS = {-300: "West Parade", -150: "Cooper's Row", 0: "Bridge Street", 150: "Orchard Street", 300: "Riverside"}


def rectangle(x, y, along, across, angle):
    c, s = math.cos(angle), math.sin(angle)
    ring = [(x + u * c - v * s, y + u * s + v * c) for u, v in ((-along / 2, -across / 2), (along / 2, -across / 2), (along / 2, across / 2), (-along / 2, across / 2))]
    return ring + ring[:1]


def _apart(a, b, gap):
    """Whether two rectangles stand at least `gap` metres apart (a line between them, square to a side of one)."""
    for ring in (a, b):
        for p, q in zip(ring, ring[1:3]):
            nx, ny = q[1] - p[1], p[0] - q[0]
            size = math.hypot(nx, ny)
            pa, pb = [(x * nx + y * ny) / size for x, y in a], [(x * nx + y * ny) / size for x, y in b]
            if min(pb) - max(pa) >= gap or min(pa) - max(pb) >= gap:
                return True
    return False


def _nearest(p, line):
    """How far a point is from a line, and the nearest place on it."""
    best = (math.inf, None)
    for a, b in zip(line, line[1:]):
        dx, dy = b[0] - a[0], b[1] - a[1]
        t = max(0.0, min(1.0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / ((dx * dx + dy * dy) or 1.0)))
        q = (a[0] + dx * t, a[1] + dy * t)
        best = min(best, (math.hypot(p[0] - q[0], p[1] - q[1]), q))
    return best


def _crossing(a, b, c, d):
    """Where two stretches cross, if they do."""
    rx, ry, sx, sy = b[0] - a[0], b[1] - a[1], d[0] - c[0], d[1] - c[1]
    k = rx * sy - ry * sx
    if abs(k) < 1e-9:
        return None
    t, u = ((c[0] - a[0]) * sy - (c[1] - a[1]) * sx) / k, ((c[0] - a[0]) * ry - (c[1] - a[1]) * rx) / k
    return (a[0] + rx * t, a[1] + ry * t) if 0 <= t <= 1 and 0 <= u <= 1 else None


class Island:
    """Everything on the island, in the order it's laid out: each thing keeps clear of what was there before it."""

    def __init__(self):
        self.ground = land.Ground(4)
        self.ways, self.places, self.businesses = [], [], {}
        self.roads = []  # (line, half width), everything a house keeps off
        self.blocks = {}  # rectangles standing, by 64 m square
        self.next = FIRST_ID
        self._grid()
        self.airfield()
        self.town()
        self.ring()
        self.castle()
        self.village()
        self.lanes()
        self.farms()
        self.water()
        self.woods()
        self.fields()
        self.shore()
        self.railway()
        self.names()

    # --- laying things down

    def add(self, tags, points):
        self.next += 1
        self.ways.append({"id": self.next, "tags": tags, "points": points})
        return self.next

    def road(self, kind, points, name=None, **tags):
        half = {"primary": 3.3, "secondary": 3.0, "tertiary": 2.8, "residential": 2.5, "unclassified": 2.3, "service": 1.5, "track": 1.3, "footway": 0.8, "path": 0.5}[kind]
        self.roads.append((points, half))
        self.add({"highway": kind, **({"name": name} if name else {}), **tags}, points)

    def clear(self, ring, gap=1.0, off_road=1.5):
        """Whether there's room for a rectangle: nothing standing there, no road, rail, river or lake, and level enough."""
        cx, cy = sum(p[0] for p in ring[:4]) / 4, sum(p[1] for p in ring[:4]) / 4
        reach = max(math.hypot(p[0] - cx, p[1] - cy) for p in ring[:4])
        i, j = math.floor(cx / 64), math.floor(cy / 64)
        for other in (r for di in (-1, 0, 1) for dj in (-1, 0, 1) for r in self.blocks.get((i + di, j + dj), ())):
            if not _apart(ring, other, gap):
                return False
        tries = [(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t) for a, b in zip(ring, ring[1:]) for t in (0, 0.25, 0.5, 0.75)] + [(cx, cy)]
        for line, half in (*self.roads, (land.RAIL_LINE, 7.0), (land.RIVER_LINE, 22.0)):
            if _nearest((cx, cy), line)[0] < reach + half + off_road and any(_nearest(p, line)[0] < half + off_road for p in tries):
                return False
        xs, ys = np.array([p[0] for p in tries]), np.array([p[1] for p in tries])
        h = self.ground.at(xs, ys)
        return bool(land.lake_reach(xs, ys).min() > 1.12 and h.min() > 3.5 and np.ptp(h) < 0.13 * reach * 2 + 0.6)

    def build(self, kind, x, y, along, across, angle, height, name=None, trade=None, gap=1.0, sure=False, off_road=1.5):
        """A building, if there's room for it (`sure`: it's part of the plan, and has to fit)."""
        ring = rectangle(x, y, along, across, angle)
        if not self.clear(ring, gap, off_road):
            if sure:
                raise ValueError(f"no room for {name or kind} at {x:.0f}, {y:.0f}")
            return None
        for i in range(math.floor((x - along) / 64), math.floor((x + along) / 64) + 1):
            for j in range(math.floor((y - along) / 64), math.floor((y + along) / 64) + 1):
                self.blocks.setdefault((i, j), []).append(ring)
        way = self.add({"building": kind, "height": f"{height:g}", **({"name": name} if name else {})}, ring)
        if trade:
            self.businesses[str(way)] = [trade, name]
        return way

    # --- finding a way over the ground

    def _grid(self):
        self.gx, self.gy = np.arange(-land.HALF_E, land.HALF_E + 1, CELL, dtype=np.float64), np.arange(-land.HALF_N, land.HALF_N + 1, CELL, dtype=np.float64)
        xx, yy = np.meshgrid(self.gx, self.gy)
        self.gh = self.ground.at(xx, yy)
        d = land.inland(xx, yy)
        cost = np.where((d < 45) | (self.gh < 3.6) | (land.lake_reach(xx, yy) < 1.22), np.inf, 1.0) + 2.0 * land.smooth(110, 45, d)
        river, _ = land.distance_to(land.RIVER_LINE, [0] * len(land.RIVER_LINE), self.gx, self.gy, 60)
        rail, _ = land.distance_to(land.RAIL_LINE, [0] * len(land.RAIL_LINE), self.gx, self.gy, 40)
        cost[river < 40] = np.inf
        cost[rail < 34] *= 7  # (over it square, never along it)
        (ax, ay), (bx, _) = land.RUNWAY
        cost[(xx > ax - 60) & (xx < bx + 60) & (np.abs(yy - ay + 50) < 125)] = np.inf
        u, v = land.to_town(xx, yy)
        cost[(np.abs(u) < 296) & (v > -240) & (v < 165)] = np.inf
        self.cost = cost

    def cell(self, p):
        return round((p[1] + land.HALF_N) / CELL), round((p[0] + land.HALF_E) / CELL)

    def way_over(self, a, b, steep=60.0, join=False):
        """The easiest way from a to b, or (`join`) to whatever road is met first: round the hills rather than over
        them (`steep`: how much rather), as points rounded off."""
        start, end = self.cell(a), self.cell(b)
        goals = {end}
        if join:
            joinable = [line for line, half in self.roads if half > 1]  # (a lane doesn't end on a footpath)
            goals = {self.cell(p) for line in joinable for p in land.points_along(line, 15)[0]}
        best, came, todo = {start: 0.0}, {}, [(0.0, start)]
        rows, cols = self.cost.shape
        while todo:
            f, at = heapq.heappop(todo)
            if at in goals:
                end = at
                break
            if f > best[at] + 1e-9 + (0 if join else self._left(at, end)):
                continue
            for dj, di in ((0, 1), (0, -1), (1, 0), (-1, 0), (1, 1), (1, -1), (-1, 1), (-1, -1), (1, 2), (2, 1), (-1, 2), (-2, 1), (1, -2), (2, -1), (-1, -2), (-2, -1)):
                to = (at[0] + dj, at[1] + di)
                if not (0 <= to[0] < rows and 0 <= to[1] < cols) or (not math.isfinite(self.cost[to]) and to not in goals):
                    continue
                size = math.hypot(dj, di) * CELL
                slope = abs(self.gh[to] - self.gh[at]) / size
                c = self.cost[to] if math.isfinite(self.cost[to]) else 1.0
                g = best[at] + size * c * (1 + steep * slope * slope + (200 if slope > 0.22 else 0))
                if g < best.get(to, math.inf):
                    best[to], came[to] = g, at
                    heapq.heappush(todo, (g + (0 if join else self._left(to, end)), to))
        else:
            raise ValueError(f"no way from {a} to {b}")
        cells = [end]
        while cells[-1] != start:
            cells.append(came[cells[-1]])
        line = [(float(self.gx[i]), float(self.gy[j])) for j, i in reversed(cells)]
        line[0] = tuple(a)
        line[-1] = min((_nearest(line[-1], road) for road in joinable), key=lambda n: n[0])[1] if join else tuple(b)
        # (every other cell let go, then its corners rounded: the grid's zigzag isn't a road)
        kept = [line[0], *line[2:-2:2], line[-1]] if len(line) > 5 else line
        return land.curved(kept, 2)

    @staticmethod
    def _left(at, end):
        return math.hypot(at[0] - end[0], at[1] - end[1]) * CELL

    def meet(self, p):
        """The road at `p` given a corner there, for the one that ends on it to join."""
        for way in self.ways:
            if way["tags"].get("highway") in (None, "path"):
                continue
            line = way["points"]
            for k, (a, b) in enumerate(zip(line, line[1:])):
                if _nearest(p, [a, b])[0] < 0.05:
                    if min(math.dist(p, a), math.dist(p, b)) > 0.05:
                        line.insert(k + 1, tuple(p))
                    return

    def houses(self, line, every, back, kinds, off=None, start=0.0):
        """Houses along both sides of a road, facing it, wherever there's room."""
        p, along = land.points_along(line, 2)
        k = 0
        for at in np.arange(start + every / 2, along[-1] - every / 2, every):
            i = int(np.searchsorted(along, at))
            i = min(max(i, 1), len(p) - 1)
            dx, dy = p[i] - p[i - 1]
            angle = math.atan2(dy, dx)
            for side in (1, -1):
                k += 1
                kind, w, d, h = kinds[(k * 7 + k // 5) % len(kinds)]
                set_back = back + d / 2 + (k * 5 % 4) * 0.4
                self.build(kind, p[i][0] - math.sin(angle) * side * set_back, p[i][1] + math.cos(angle) * side * set_back, w, d, angle, h, gap=2.0)

    # --- the places

    def airfield(self):
        (ax, ay), (bx, by) = land.RUNWAY
        self.add({"aeroway": "runway", "width": "30", "surface": "asphalt", "ref": "09/27"}, [(ax, ay), (bx, by)])
        taxi = ay - 75
        self.add({"aeroway": "taxiway", "width": "12"}, [(ax + 20, ay), (ax + 20, taxi), (bx - 20, taxi), (bx - 20, by)])
        self.add({"aeroway": "taxiway", "width": "12"}, [(-1470.0, ay), (-1470.0, taxi)])
        self.add({"aeroway": "apron", "surface": "asphalt"}, rectangle(-1330, taxi - 34, 300, 56, 0))
        self.add({"aeroway": "aerodrome", "name": "Afallon Airfield", "name:cy": "Maes Awyr Afallon"}, rectangle((ax + bx) / 2, ay - 50, bx - ax + 90, 250, 0))
        for k, x in enumerate((-1600.0, -1550.0)):
            self.build("hangar", x, taxi - 45, 38, 32, 0, 9.5, name=f"Hangar {k + 1}", sure=True)
        self.build("office", -1140, taxi - 38, 34, 14, 0, 7.0, name="Afallon Airfield Terminal", sure=True)
        self.build("tower", -1105, taxi - 36, 8, 8, 0, 15.0, name="Control Tower", sure=True)

    def town(self):
        turned = land.TOWN[2]
        at = land.from_town
        crossings = sorted(CROSS)
        for v, name in STREETS.items():
            kind = {0: "secondary", -225: "tertiary"}.get(v, "residential")
            self.road(kind, [at(u, v) for u in range(-300, 301, 25)], name, surface="asphalt", lanes="2")
        for u, name in CROSS.items():
            self.road("tertiary" if u in (-300, 300) else "residential", [at(u, v) for v in sorted(STREETS)], name, surface="asphalt")
        self.add({"landuse": "residential", "name": "Porth Afallon"}, rectangle(*at(0, -35), 690, 440, turned))
        self.add({"landuse": "retail"}, [at(u, -22) for u in range(-150, 151, 25)] + [at(u, 22) for u in range(150, -151, -25)] + [at(-150, -22)])

        def put(kind, u, v, along, across, height, name=None, trade=None, **more):
            return self.build(kind, *at(u, v), along, across, land.town_angle(u), height, name=name, trade=trade, sure=True, **more)

        # the big things first, each with a block's side to itself
        put("retail", -262, 180, 48, 34, 7.0, "Porth Supermarket", "supermarket")
        self.add({"amenity": "parking", "surface": "asphalt"}, rectangle(*at(-205, 181), 48, 40, turned))
        put("retail", 262, 178, 16, 11, 4.2, "Llanw Petrol", "fuel")
        self.add({"amenity": "parking", "surface": "asphalt"}, rectangle(*at(236, 178), 26, 30, turned))
        put("hospital", 80, 181, 56, 20, 10.5, "Porth Afallon Hospital")
        put("train_station", 0, 201, 34, 10, 6.5, "Porth Afallon Station")
        put("school", -115, 183, 60, 18, 7.5, "Ysgol Porth Afallon")
        put("garage", 185, 178, 24, 15, 5.5, "Rusty Anchor Motors", "car_repair")
        put("church", 38, 95, 30, 13, 13.0, "St Branwen's Church", off_road=2)
        put("public", -40, 95, 26, 15, 11.0, "Porth Afallon Town Hall", off_road=2)
        put("civic", -185, 95, 28, 15, 8.0, "Porth Afallon Police Station", off_road=2)
        put("fire_station", 190, 95, 24, 16, 7.5, "Porth Afallon Fire Station", off_road=2)
        put("library", 110, 95, 20, 13, 7.0, "Porth Afallon Library", off_road=2)
        put("hotel", -75, -207, 46, 15, 13.5, "Grand Hotel Afallon", "hotel")
        put("hotel", 90, -207, 30, 14, 11.0, "The Sands Guest House", "guest_house")
        put("commercial", 225, -207, 32, 14, 9.0, "Penny Falls Amusements", "amusement_arcade")
        put("cinema", -225, -207, 34, 16, 11.0, "The Regal Cinema", "cinema")
        # the High Street: shops wall to wall
        shops = iter(SHOPS)
        for side in (1, -1):
            for lo, hi in ((-150, 0), (0, 150)):
                u, k = lo + 9.0, 0
                while u < hi - 9 - 8:
                    wide = (10.5, 12.0, 9.5, 13.0, 11.0)[k % 5]
                    wide = min(wide, hi - 9 - u)
                    trade, name = next(shops, ("convenience", "Corner Shop"))
                    put("retail", u + wide / 2, side * 12.6, wide - 0.05, 13.0, (8.5, 9.4, 8.0, 10.2)[(k + (side > 0)) % 4], name, trade, gap=-0.4)  # (the bend: the backs of two a little into each other)
                    u, k = u + wide, k + 1
        # and houses along every other side: terraces near the middle, pairs further out
        for v in STREETS:
            for a, b in zip(crossings, crossings[1:]):
                for side in (1, -1):
                    if v == -225 and side < 0:
                        continue  # (the Promenade's other side is the beach)
                    terrace = abs(v) == 75 and a in (-150, 0)
                    wide, gap = (6.0, -0.4) if terrace else (7.4, -0.4)
                    u, k = a + 11.0, 0
                    while u + wide < b - 10:
                        back = 9.2 if terrace else 11.5
                        self.build("terrace" if terrace else "semidetached_house", *at(u + wide / 2, v + side * back), wide - 0.05, 9.0 if terrace else 8.4, land.town_angle(u + wide / 2), 7.6 if terrace else 7.2, gap=gap)
                        u, k = u + wide, k + 1
                        if not terrace and k % 2 == 0:
                            u += 4.5
        # the works, out by the line on the way to the airfield
        self.works = at(-420, 60)
        self.road("tertiary", [at(-300, 0), at(-470, 0)], "Airfield Road", surface="asphalt")
        self.road("service", [at(-470, 0), at(-470, 110)], "Boatyard Way", surface="asphalt")
        self.meet(at(-470, 0))
        self.add({"landuse": "industrial"}, rectangle(*at(-425, 62), 160, 96, turned))
        for k, (u, v, wide, deep, name, trade) in enumerate(((-440, 30, 36, 24, "Afallon Boatyard", None), (-440, 64, 36, 24, "Salt & Slate Ltd", None), (-440, 98, 36, 24, "Island Cold Store", None), (-390, 40, 34, 26, "Tide Motors", "car"), (-390, 80, 34, 26, "Timber & Trade", "trade"))):
            put("industrial", u, v, wide, deep, 7.0 + k % 3, name, trade)
        self.add({"leisure": "park", "name": "Apple Tree Park"}, rectangle(*at(225, 112), 110, 30, turned))

    def ring(self):
        """The road round the island: the High Street, over the river, the castle, the village, the north cliffs, the
        west side and the airfield, and back."""
        west, east = land.from_town(-470, 0), land.from_town(300, 0)
        p = land.points_along(land.RIVER_LINE, 5)[0]
        k = int(np.argmin(np.abs((p - np.array(east)) @ np.array([-math.sin(land.TOWN[2]), math.cos(land.TOWN[2])]) - 6)))
        along = p[k + 3] - p[k - 3]
        square = np.array([-along[1], along[0]]) / math.hypot(*along)
        square = square if square[0] > 0 else -square
        a, b = tuple(p[k] - square * 34), tuple(p[k] + square * 34)
        self.bridge = (a, b)
        self.road("secondary", [east, ((east[0] * 2 + a[0]) / 3, (east[1] * 2 + a[1]) / 3), a], "High Street", ref="A1", surface="asphalt")
        self.road("secondary", [a, b], "Pont y Pair", ref="A1", bridge="yes", layer="1", surface="asphalt")
        stops = [(b, (1420.0, -640.0), "Castle Road"), ((1420.0, -640.0), land.VILLAGE, "Castle Road"), (land.VILLAGE, (420.0, 1080.0), "Cliff Road"),
                 ((420.0, 1080.0), (-1500.0, 760.0), "Cliff Road"), ((-1500.0, 760.0), (-940.0, -330.0), "Ffordd y Mynydd"), ((-940.0, -330.0), west, "Airfield Road")]
        for start, end, name in stops:
            self.road("secondary", self.way_over(start, end), name, ref="A1", surface="asphalt")
        # to the airfield's door
        self.road("tertiary", [(-1140.0, -508.0), *self.way_over((-1140.0, -570.0), (0, 0), join=True)], "Terminal Road", surface="asphalt")
        self.meet(self.roads[-1][0][-1])

    def castle(self):
        x, y, _ = land.CASTLE
        n = 8
        ring = [(x + 34 * math.cos(math.radians(22.5 + 45 * k)), y + 34 * math.sin(math.radians(22.5 + 45 * k))) for k in range(n)]
        self.add({"historic": "castle", "name": "Caer Siddi", "name:cy": "Caer Siddi"}, ring + ring[:1])
        line = self.way_over((x - 175.0, y - 40.0), (0, 0), join=True)
        self.road("unclassified", line, "Castle Approach", surface="asphalt")
        self.meet(line[-1])
        self.add({"amenity": "parking", "surface": "gravel"}, rectangle(x - 178, y - 62, 44, 24, 0.0))
        self.road("path", [(x - 175.0, y - 40.0), (x - 120.0, y - 15.0), (x - 70.0, y - 5.0), (x - 36.0, y)], "Caer Siddi Path")

    def village(self):
        x, y = land.VILLAGE
        self.build("pub", x + 32, y + 30, 18, 11, 0.3, 7.5, "The Hanged Smuggler", "pub")
        kinds = (("cottage", 9.5, 7.0, 6.0), ("house", 10.0, 8.0, 7.0), ("cottage", 11.0, 6.5, 5.8), ("bungalow", 12.5, 8.5, 4.8), ("house", 9.0, 8.5, 7.3))
        near = [(line, half) for line, half in self.roads if min(math.dist(p, land.VILLAGE) for p in line) < 40]
        ends = []
        for dx, dy, name in ((-190.0, -70.0, "Chapel Lane"), (150.0, 90.0, "Well Lane"), (60.0, -200.0, "Orchard Lane")):
            line = self.way_over((x + dx, y + dy), (0, 0), join=True)
            self.road("residential", line, name, surface="asphalt")
            self.meet(line[-1])
            ends.append(line)
        cx, cy = ends[0][len(ends[0]) // 2]
        for dx, dy in ((0, 20), (0, -20), (20, 0), (-20, 0), (25, 25), (-25, -25)):
            if self.build("chapel", cx + dx, cy + dy, 15, 9.5, 0.4, 8.5, "Capel Seion"):
                break
        else:
            raise ValueError("no room for the village's chapel")
        self.village_shop = None
        for line, _ in near:
            i = min(range(1, len(line)), key=lambda k: abs(math.dist(line[k], land.VILLAGE) - 45))
            a, b = line[i - 1], line[i]
            angle = math.atan2(b[1] - a[1], b[0] - a[0])
            for side in (1, -1):
                if self.village_shop is None:
                    self.village_shop = self.build("retail", b[0] - math.sin(angle) * side * 13, b[1] + math.cos(angle) * side * 13, 12, 9, angle, 6.5, "Siop y Pentref", "convenience")
        for line in ends:
            self.houses(line, 17, 7, kinds)
        for line, _ in near:
            i = min(range(len(line)), key=lambda k: math.dist(line[k], land.VILLAGE))
            part = [p for p in line if math.dist(p, land.VILLAGE) < 260] or line[max(0, i - 4) : i + 5]
            if len(part) > 1:
                self.houses(part, 18, 8, kinds)
        self.add({"landuse": "residential", "name": "Pentre Siddi"}, self.blob(x, y, 215, 165, 21))

    def lanes(self):
        """The mountain's car park and the path to its top, the lake's lane, the beaches' and the headlands'."""
        mx, my = land.MOUNTAIN[:2]
        for start, name, kind in (((250.0, 330.0), "Lôn y Llyn", "unclassified"), ((-60.0, -60.0), "Mountain Lane", "unclassified"), ((-1240.0, -1080.0), "Dunes Lane", "unclassified"),
                                  ((1000.0, 1010.0), "Lighthouse Lane", "unclassified"), ((-1760.0, 520.0), "Lôn y Clogwyn", "unclassified"), ((1250.0, -1010.0), "Cove Lane", "unclassified")):
            start = self.dry(start)
            line = self.way_over(start, (0, 0), join=True)
            self.road(kind, line, name, surface="asphalt")
            self.meet(line[-1])
            self.add({"amenity": "parking", "surface": "gravel"}, rectangle(*start, 26, 18, 0.2))
        self.road("path", self.way_over(self.dry((-60.0, -60.0)), (mx, my), steep=12.0), "Llwybr y Copa")
        lx, ly, a, b, _ = land.LAKE
        shore = [(lx + a * 1.32 * math.cos(t), ly + b * 1.42 * math.sin(t)) for t in np.linspace(math.radians(-40), math.radians(265), 60)]
        self.road("path", shore, "Lake Path")
        top = (1080.0, 1090.0)
        self.build("lighthouse", *self.dry(top), 7, 7, 0.4, 19.0, "Goleudy Afallon")

    def dry(self, p):
        """The nearest place to `p` a road can start: level, off the shore and the water."""
        j, i = self.cell(p)
        reach = sorted((math.hypot(dj, di), dj, di) for dj in range(-12, 13) for di in range(-12, 13))
        for _, dj, di in reach:
            if 0 <= j + dj < self.cost.shape[0] and 0 <= i + di < self.cost.shape[1] and self.cost[j + dj, i + di] < 2.5:
                return float(self.gx[i + di]), float(self.gy[j + dj])
        raise ValueError(f"nowhere dry near {p}")

    def farms(self):
        self.farmyards = []
        names = iter(("Fferm yr Afal", "Hen Fferm", "Tŷ Gwyn Farm", "Marsh Farm", "Bryn Farm", "Ridge Farm", "Weir Farm", "Cae Mawr"))
        for x, y in ((-520.0, -430.0), (180.0, -520.0), (-1050.0, 80.0), (1050.0, -250.0), (430.0, -640.0), (900.0, 420.0), (-700.0, -1050.0), (1500.0, 330.0)):
            x, y = self.dry((x, y))
            line = self.way_over((x, y), (0, 0), join=True)
            name = next(names)
            self.road("track", line, surface="gravel")
            self.meet(line[-1])
            away = math.atan2(line[0][1] - line[min(3, len(line) - 1)][1], line[0][0] - line[min(3, len(line) - 1)][0])
            fx, fy = x + math.cos(away) * 26, y + math.sin(away) * 26
            for kind, du, dv, w, d, h, called in (("farm", 0, 14, 13, 8, 7.0, name), ("barn", 6, -16, 24, 12, 7.5, None), ("barn", 30, 2, 18, 11, 6.5, None), ("shed", -16, -12, 8, 6, 3.2, None)):
                self.build(kind, fx + du * math.cos(away) - dv * math.sin(away), fy + du * math.sin(away) + dv * math.cos(away), w, d, away, h, called, gap=2.0)
            self.add({"landuse": "farmyard"}, rectangle(fx + 8 * math.cos(away), fy + 8 * math.sin(away), 66, 50, away))
            self.farmyards.append((fx, fy))

    def water(self):
        lx, ly, a, b, _ = land.LAKE
        ring = []
        for t in np.linspace(0, 2 * math.pi, 72, endpoint=False):
            r = 1.0 + 0.10 * math.sin(3 * t + 0.7) + 0.05 * math.sin(5 * t)
            ring.append((lx + a * r * math.cos(t), ly + b * r * math.sin(t)))
        self.add({"natural": "water", "water": "lake", "name": "Llyn y Pair"}, ring + ring[:1])
        # the river: a pool to every 30 m of it, each a little lower than the last (still water is all the game draws)
        p, _ = land.points_along(land.RIVER_LINE, 10)
        dry = [k for k in range(len(p)) if land.lake_reach(*p[k]) > 1.02 and land.inland(*p[k]) > 25]
        first, last = dry[0], dry[-1]
        cut = list(range(first, last, 3))
        sides = []
        for k in cut:
            d = p[min(k + 1, len(p) - 1)] - p[max(k - 1, 0)]
            across = np.array([-d[1], d[0]]) / math.hypot(*d) * land.RIVER_HALF
            sides.append((tuple(p[k] + across), tuple(p[k] - across)))
        for (l0, r0), (l1, r1) in zip(sides, sides[1:]):
            self.add({"natural": "water", "water": "river", "name": "Afon Pair"}, [l0, r0, r1, l1, l0])

    def blob(self, x, y, a, b, salt, points=44):
        """A rough round outline: a wood's, a marsh's, a village's."""
        ring = []
        for t in np.linspace(0, 2 * math.pi, points, endpoint=False):
            r = 1.0 + 0.30 * float(land.noise(x + a * 1.6 * math.cos(t), y + b * 1.6 * math.sin(t), max(a, b) * 0.8, salt))
            ring.append((x + a * r * math.cos(t), y + b * r * math.sin(t)))
        return ring + ring[:1]

    def woods(self):
        self.wooded = []
        for x, y, a, b, name in ((300.0, 740.0, 330.0, 220.0, "Coed Afallon"), (-60.0, 290.0, 200.0, 130.0, "Coed y Pair"), (-1080.0, 760.0, 250.0, 210.0, "Coed y Gogledd"), (1000.0, 30.0, 150.0, 190.0, "Weir Wood"),
                                (-330.0, -560.0, 150.0, 85.0, "Coed Bach"), (920.0, 860.0, 150.0, 130.0, "Ridge Wood"), (-1180.0, -880.0, 150.0, 75.0, "Pine Dunes")):
            ring = self.blob(x, y, a, b, 31 + len(self.wooded))
            self.wooded.append(ring)
            self.add({"natural": "wood", "name": name}, ring)
        mx, my = land.MOUNTAIN[:2]
        self.add({"natural": "heath", "name": "Carn Gwyn"}, self.blob(mx, my, 620, 500, 41, 64))
        for x, y, a, b in ((-760.0, 170.0, 120.0, 70.0), (-1500.0, 460.0, 160.0, 120.0), (690.0, 1130.0, 190.0, 70.0), (1560.0, -240.0, 110.0, 80.0)):
            self.add({"natural": "scrub"}, self.blob(x, y, a, b, 51 + len(self.ways) % 7))
        self.add({"natural": "wetland", "name": "Morfa'r Pair"}, self.blob(1010.0, -1130.0, 110.0, 150.0, 61))
        self.add({"natural": "scree"}, self.blob(mx + 150, my - 190, 130, 80, 62))

    def fields(self):
        """Fields wherever it's level and free, hedged; the hedges stop for whatever crosses them."""
        turn = math.radians(-14)
        c, s = math.cos(turn), math.sin(turn)
        wide, deep = 128.0, 96.0

        def at(i, j):
            # (its corners pulled about, so it isn't graph paper)
            u, v = i * wide, j * deep
            u += 22 * float(land.noise(u, v, 300, 71))
            v += 18 * float(land.noise(u, v, 300, 72))
            return u * c - v * s, u * s + v * c

        kept = {}
        for i in range(-22, 23):
            for j in range(-24, 25):
                ring = [at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)]
                inner = [(ring[0][0] + (ring[1][0] - ring[0][0]) * u + (ring[3][0] - ring[0][0]) * v, ring[0][1] + (ring[1][1] - ring[0][1]) * u + (ring[3][1] - ring[0][1]) * v) for u in (0, 0.25, 0.5, 0.75, 1) for v in (0, 0.25, 0.5, 0.75, 1)]
                xs, ys = np.array([p[0] for p in inner]), np.array([p[1] for p in inner])
                h = self.ground.at(xs, ys)
                u, v = land.to_town(xs, ys)
                (ax, ay), (bx, _) = land.RUNWAY
                if (land.inland(xs, ys).min() < 95 or np.ptp(h) > 20 or h.max() > 105 or land.lake_reach(xs, ys).min() < 1.25
                        or ((np.abs(u) < 350) & (np.abs(v + 20) < 240)).any() or ((np.abs(u + 425) < 90) & (np.abs(v - 60) < 60)).any()
                        or ((xs > ax - 60) & (xs < bx + 60) & (np.abs(ys - ay + 50) < 140)).any()
                        or (np.hypot(xs - land.VILLAGE[0], ys - land.VILLAGE[1]) < 190).any() or (np.hypot(xs - land.CASTLE[0], ys - land.CASTLE[1]) < 170).any()
                        or any(self._in(ring_, xs, ys).mean() > 0.12 for ring_ in self.wooded)):
                    continue
                kept[(i, j)] = ring
                self.add({"landuse": "meadow" if (i * 3 + j * 5) % 7 < 4 else "farmland"}, ring + ring[:1])
        for (i, j), ring in kept.items():
            for k, other in ((0, (i, j - 1)), (1, (i + 1, j)), (2, (i, j + 1)), (3, (i - 1, j))):
                if other in kept and k in (1, 2):
                    continue  # (one hedge between two fields, not two)
                a, b = ring[k], ring[(k + 1) % 4]
                self.hedge(a, b, "hedge" if (i + 2 * j + k) % 5 else "wall")

    @staticmethod
    def _in(ring, xs, ys):
        odd = np.zeros(xs.shape, dtype=bool)
        for (x1, y1), (x2, y2) in zip(ring, ring[1:]):
            if y1 != y2:
                odd ^= ((y1 > ys) != (y2 > ys)) & (xs < x1 + (ys - y1) * (x2 - x1) / (y2 - y1))
        return odd

    def hedge(self, a, b, kind):
        n = max(2, math.ceil(math.dist(a, b) / 4))
        run, gate = [], n // 2
        for k in range(n + 1):
            p = (a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n)
            free = k != gate and all(_nearest(p, line)[0] > half + 3.5 for line, half in (*self.roads, (land.RAIL_LINE, 5.0), (land.RIVER_LINE, 14.0)) if self._may(p, line)) and not any(math.dist(p, f) < 48 for f in self.farmyards)
            if free:
                run.append(p)
            if (not free or k == n) and run:
                if len(run) > 2:
                    self.add({"barrier": kind}, [run[0], run[-1]])
                run = []

    def _may(self, p, line):
        box = self._boxes.get(id(line)) if hasattr(self, "_boxes") else None
        if box is None:
            if not hasattr(self, "_boxes"):
                self._boxes = {}
            xs, ys = [q[0] for q in line], [q[1] for q in line]
            box = self._boxes[id(line)] = (min(xs) - 25, min(ys) - 25, max(xs) + 25, max(ys) + 25)
        return box[0] < p[0] < box[2] and box[1] < p[1] < box[3]

    def shore(self):
        """The beaches: the ground from the tide's edge to the grass, a stretch at a time, where the coast is no cliff."""
        def edge(angle, depth):
            lo, hi = 0.0, 3000.0  # (out from the middle, the last place that's `depth` in from the sea)
            for _ in range(26):
                mid = (lo + hi) / 2
                if land.inland(mid * math.cos(angle), mid * math.sin(angle)) > depth:
                    lo = mid
                else:
                    hi = mid
            return lo * math.cos(angle), lo * math.sin(angle)

        names = {212: "Traeth y Gorllewin", 268: "Porth Sands", 300: "Traeth Bach"}
        for start, stop in ((183, 212), (212, 240), (240, 268), (268, 296), (300, 322)):
            angles = [math.radians(t) for t in np.linspace(start, stop, 30)]
            ring = [edge(t, -20) for t in angles] + [edge(t, 62) for t in reversed(angles)]
            self.add({"natural": "beach", "surface": "sand", **({"name": names[start]} if start in names else {})}, ring + ring[:1])

    def railway(self):
        line, _ = land.points_along(land.RAIL_LINE, 15)
        line = [tuple(p) for p in line]
        river = land.RIVER_LINE
        over = [k for k, p in enumerate(line) if _nearest(p, river)[0] < 34]
        lo, hi = over[0] - 1, over[-1] + 1
        # the town's passing loop: a second road beside the first, in and out of it at the same two points
        middle = min(range(len(line)), key=lambda k: math.dist(line[k], land.from_town(0, 212)))
        a, b = middle - 8, middle + 8
        aside = []
        for k in range(a, b + 1):
            dx, dy = line[k + 1][0] - line[k - 1][0], line[k + 1][1] - line[k - 1][1]
            out = 4.2 * float(land.smooth(0, 3, min(k - a, b - k)))
            aside.append((line[k][0] - dy / math.hypot(dx, dy) * out, line[k][1] + dx / math.hypot(dx, dy) * out))
        aside[0], aside[-1] = line[a], line[b]
        self.rails = [{"points": line[: a + 1]}, {"points": line[a : b + 1], "ref": "Up Loop"}, {"points": aside, "ref": "Down Loop"}, {"points": line[b : lo + 1]},
                      {"points": line[lo : hi + 1], "bridge": True}, {"points": line[hi:]}]
        self.stations, self.platforms = [], []
        for name, near in (("Afallon Airfield", land.RAIL[0]), ("Porth Afallon", land.from_town(0, 212)), ("Caer Siddi", (1290.0, -260.0)), ("Pentre Siddi", land.RAIL[-1])):
            k = min(max(min(range(len(line)), key=lambda q: math.dist(line[q], near)), 5), len(line) - 6)
            self.stations.append({"name": name, "point": line[k]})
            side = []
            for q in range(k - 3, k + 4):
                dx, dy = line[q + 1][0] - line[q - 1][0], line[q + 1][1] - line[q - 1][1]
                nx, ny = dy / math.hypot(dx, dy), -dx / math.hypot(dx, dy)
                side.append(((line[q][0] + nx * 1.7, line[q][1] + ny * 1.7), (line[q][0] + nx * 4.7, line[q][1] + ny * 4.7)))
            ring = [s[0] for s in side] + [s[1] for s in reversed(side)]
            self.platforms.append({"points": ring + ring[:1]})
        self.crossings = []
        for way in self.ways:
            if "highway" in way["tags"] and way["tags"].get("bridge") != "yes":
                for a, b in zip(way["points"], way["points"][1:]):
                    for c, d in zip(line, line[1:]):
                        if (p := _crossing(a, b, c, d)) and all(math.dist(p, q) > 6 for q in self.crossings):
                            self.crossings.append(p)

    def names(self):
        lx, ly = land.LAKE[:2]
        self.places = [
            ("Porth Afallon", "town", land.TOWN[:2]), ("Pentre Siddi", "village", land.VILLAGE), ("Carn Gwyn", "peak", land.MOUNTAIN[:2]), ("Bryn y Gog", "peak", land.HILLS[0][:2]),
            ("Clogwyn Mawr", "peak", land.HILLS[1][:2]), ("Llyn y Pair", "water", (lx, ly)), ("Afon Pair", "river", land.RIVER[4]), ("Coed Afallon", "wood", (300.0, 740.0)), ("Caer Siddi", "landmark", land.CASTLE[:2]),
            ("Trwyn Siddi", "cape", (1800.0, -520.0)), ("Porth Sands", "bay", (200.0, -1650.0)), ("Ynys Afallon", "island", (0.0, 0.0)),
        ]


# --- written out as the snapshots the pipeline reads

def _grid_ref(p):
    return [round(float(ORIGIN_E + p[0]), 2), round(float(ORIGIN_N + p[1]), 2)]


def snapshots(isle: Island) -> dict[str, dict]:
    """The pack's data files, by name."""
    head = {"crs": "EPSG:27700", "licence": LICENCE, "source": "Made up: pipeline/ardudwy_pipeline/island.py", "osm_base": "", "retrieved": ""}
    margin = 60
    cover = [ORIGIN_E - land.HALF_E - margin, ORIGIN_N - land.HALF_N - margin, ORIGIN_E + land.HALF_E + margin, ORIGIN_N + land.HALF_N + margin]
    n = [FIRST_ID + 500_000]

    def number():
        n[0] += 1
        return n[0]

    ways = [{"id": w["id"], "tags": dict(sorted(w["tags"].items())), "points": [_grid_ref(p) for p in w["points"]]} for w in isle.ways]
    for w in ways:  # (a ring that began and ended on one point still does, to the last decimal)
        assert len(w["points"]) >= 2, w
    places = [{"id": number(), "name": name, "place": kind, "point": _grid_ref(p), **({"ele": round(float(isle.ground.at(*p)))} if kind == "peak" else {})} for name, kind, p in isle.places]
    return {
        "osm/osm.json": {**head, "coverage_bng": cover, "ways": ways},
        "osm/osm-places.json": {**head, "places": places},
        "osm/osm-railway.json": {
            **head,
            "rails": [{"id": number(), **r, "points": [_grid_ref(p) for p in r["points"]]} for r in isle.rails],
            "sidings": [],
            "platforms": [{"id": number(), "points": [_grid_ref(p) for p in r["points"]]} for r in isle.platforms],
            "stations": [{"id": number(), "name": s["name"], "point": _grid_ref(s["point"])} for s in isle.stations],
            "crossings": [_grid_ref(p) for p in isle.crossings],
        },
    }


def sources_toml(pack: Path) -> str:
    """The pack's datasets: its rasters, made not fetched (made.py), and the snapshot beside them."""
    from .made import checksum

    window = [ORIGIN_E - land.HALF_E, ORIGIN_N - land.HALF_N, ORIGIN_E + land.HALF_E, ORIGIN_N + land.HALF_N]
    out = ["# Made by python -m ardudwy_pipeline.island: nothing here is downloaded (docs/data-sources.md)."]
    snapshot = pack / "osm" / "osm.json"
    for name, kind, url in (("island-dtm", "dtm", f"made:{snapshot.as_posix()}"), ("island-dsm", "dsm", f"made:{snapshot.as_posix()}"), ("island-far", "terrain50", f"made:{snapshot.as_posix()}")):
        out += ["", "[[source]]", f'name = "{name}"', f'kind = "{kind}"', f'url = "{url}"', *([f"window = {window}"] if kind != "terrain50" else []), f'sha256 = "{checksum(kind, snapshot)}"', f'licence = "{LICENCE}"', 'attribution = "Ynys Afallon is made up."']
    out += ["", "[[source]]", 'name = "island-osm"', 'kind = "osm"', f'url = "{snapshot.as_posix()}"', f'sha256 = "{hashlib.sha256(snapshot.read_bytes()).hexdigest()}"', f'licence = "{LICENCE}"', 'attribution = "Ynys Afallon is made up."', ""]
    return "\n".join(out)


def write_pack(pack: Path) -> Island:
    isle = Island()
    (pack / "osm").mkdir(parents=True, exist_ok=True)
    for name, data in snapshots(isle).items():
        (pack / name).write_text(json.dumps(data, ensure_ascii=False, sort_keys=True, separators=(",", ":")) + "\n", encoding="utf-8")
    rows = ",\n".join(f'"{k}":{json.dumps(v, ensure_ascii=False, separators=(",", ":"))}' for k, v in isle.businesses.items())
    (pack / "businesses.json").write_text("{\n" + rows + "\n}\n", encoding="utf-8")
    (pack / "sources.toml").write_text(sources_toml(pack), encoding="utf-8")
    return isle


if __name__ == "__main__":
    pack = Path(sys.argv[1]) if len(sys.argv) > 1 else Path("regions") / ID
    made = write_pack(pack)
    kinds = {}
    for w in made.ways:
        k = next((f"{t}={w['tags'][t]}" if t in ("natural", "aeroway") else t for t in ("highway", "building", "barrier", "landuse", "natural", "aeroway", "amenity", "historic", "leisure") if t in w["tags"]), "?")
        kinds[k] = kinds.get(k, 0) + 1
    print(f"{len(made.ways)} ways, {len(made.businesses)} businesses written to {pack}: {kinds}")
