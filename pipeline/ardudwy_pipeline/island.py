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

# the capital's High Street, west to east, each side: what it is (OpenStreetMap's word), its name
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
# and what the rest of them are called: a trade, and what goes after (or round) whose it is
TRADES = (
    ("bakery", "{}'s Bakery"), ("cafe", "Caffi {}"), ("butcher", "{} & Son, Butchers"), ("convenience", "Siop {}"), ("hairdresser", "{}'s Barbers"), ("pub", "The {} Arms"), ("fast_food", "{}'s Fish & Chips"),
    ("clothes", "{} Outfitters"), ("bank", "Banc {}"), ("newsagent", "{} News"), ("pharmacy", "Fferyllfa {}"), ("hardware", "{} Ironmongers"), ("jewelry", "{} Jewellers"), ("restaurant", "Bwyty {}"),
    ("alcohol", "{} Wines"), ("florist", "Blodau {}"), ("bookmaker", "{} Bets"), ("charity", "{} Hospice Shop"), ("pawnbroker", "{} Pawnbrokers"), ("furniture", "{} Beds & Sofas"), ("optician", "{} Opticians"),
    ("greengrocer", "{} Fruit & Veg"), ("estate_agent", "{} & Partners"), ("books", "Llyfrau {}"), ("bar", "Bar {}"), ("gift", "{} Gifts"), ("shoes", "{} Shoes"), ("bicycle", "Beics {}"),
)
OWNERS = ("Tegid", "Morfudd", "Gwilym", "Nesta", "Pryderi", "Olwen", "Macsen", "Heledd", "Idris", "Luned", "Caradog", "Ffion", "Emrys", "Tangwen", "Rhodri", "Non", "Gethin", "Eluned", "Iorwerth", "Mabli", "Cadfan", "Gwenllian", "Dyfrig",
          "Seren", "Ithel", "Rhiannon", "Taliesin", "Angharad", "Peredur", "Lowri", "Bedwyr", "Enid", "Gwion")

# what else each town has, street by street, and what its streets are called. A row: (kind, name, trade, along the street,
# back from it, height, whether there's a car park beside it)
LAYOUTS = {
    land.PORTH: {
        "streets": ("Promenade", "Harbour Street", "Net Loft Lane", "High Street", "Chapel Street", "Orchard Row", "Penny Lane West", "Station Road"),
        "crosses": ("West Parade", "Riverside", "Cooper's Row", "Bridge Street", "Market Street", "Orchard Street", "Abbey Street", "East Parade"),
        "shops": (-375, 375), "gate": 375, "station": "Porth Afallon Station",
        "back": (("school", "Ysgol Porth Afallon", None, 60, 18, 7.5, False), ("garage", "Rusty Anchor Motors", "car_repair", 24, 15, 5.5, False), ("retail", "Porth Supermarket", "supermarket", 48, 34, 7.0, True), ("hospital", "Porth Afallon Hospital", None, 64, 22, 13.5, True),
                 ("retail", "Llanw Petrol", "fuel", 16, 11, 4.2, True), ("retail", "Bargain Bay", "supermarket", 40, 30, 7.0, True)),
        "mid": (("public", "Amgueddfa Afallon", None, 28, 15, 9.0, False), ("civic", "Porth Afallon Police Station", None, 28, 15, 8.0, False), ("public", "Porth Afallon Town Hall", None, 26, 15, 11.0, False), ("church", "St Branwen's Church", None, 30, 13, 13.0, False),
                ("library", "Porth Afallon Library", None, 20, 13, 7.0, False), ("fire_station", "Porth Afallon Fire Station", None, 24, 16, 7.5, False), ("public", "Baddon Afallon", None, 34, 18, 8.0, False)),
        "front": (("hotel", "Grand Hotel Afallon", "hotel", 46, 15, 16.5, False), ("cinema", "The Regal Cinema", "cinema", 34, 16, 11.0, False), ("hotel", "The Sands Guest House", "guest_house", 30, 14, 11.0, False), ("commercial", "Penny Falls Amusements", "amusement_arcade", 32, 14, 9.0, False),
                  ("retail", "Bwyty'r Môr", "restaurant", 22, 12, 7.0, False), ("hotel", "Gwesty'r Goleudy", "hotel", 38, 14, 14.0, False), ("commercial", "Winkle's Arcade", "amusement_arcade", 26, 14, 8.0, False), ("hotel", "The Bay View", "guest_house", 28, 14, 10.5, False)),
        "greens": ((300, 187, 128, 46, "Apple Tree Park", "park"), (-300, 187, 100, 46, "Cae Porth", "pitch"), (150, 37, 40, 20, "Sgwâr Branwen", "park")),
        "works": (1, (("Afallon Boatyard", None), ("Salt & Slate Ltd", None), ("Island Cold Store", None), ("Tide Motors", "car"), ("Timber & Trade", "trade"), ("Porth Joinery", None))),
    },
    land.ABERWEN: {
        "streets": ("Y Cei", "Rope Walk", "Stryd Fawr", "Capel Row", "Railway Terrace"), "crosses": ("Slip Street", "Smithy Street", "Stryd y Bont", "Lifeboat Street", "River Street"),
        "shops": (-150, 150), "gate": None, "station": "Aberwen Station",
        "back": (("school", "Ysgol Aberwen", None, 44, 16, 7.0, False), ("retail", "Aberwen Fuel", "fuel", 16, 11, 4.2, True), ("garage", "Wen Autos", "car_repair", 22, 14, 5.5, False), ("retail", "Aberwen Foodhall", "supermarket", 36, 28, 6.5, True)),
        "mid": (("church", "St Tegid's Church", None, 26, 12, 12.0, False), ("civic", "Aberwen Police Station", None, 22, 13, 7.0, False), ("public", "Aberwen Institute", None, 22, 13, 8.5, False)),
        "front": (("hotel", "The Harbour Light", "hotel", 32, 14, 12.0, False), ("pub", "Yr Angor", "pub", 18, 12, 7.5, False), ("commercial", "Aberwen Fish Market", None, 30, 15, 7.0, False), ("retail", "The Crab Pot", "restaurant", 18, 12, 6.5, False)),
        "greens": ((232, -112, 84, 34, "Cae Aberwen", "pitch"),),
        "works": (-1, (("Wen Shipwrights", None), ("Gwymon Foods", None), ("Aberwen Cannery", None), ("Quayside Cars", "car"), ("Island Marine", "trade"))),
    },
    land.PAIR: {
        "streets": ("Lake Street", "Weaver's Lane", "Stryd y Farchnad", "Church Street", "Hill Street"), "crosses": ("Stryd y Llyn", "Tanner Street", "Cauldron Street", "Mart Street", "East Street"),
        "shops": (-150, 150), "gate": 0, "south": 0,
        "back": (("school", "Ysgol Tre'r Pair", None, 44, 16, 7.0, False), ("industrial", "Mart Tre'r Pair", None, 46, 26, 7.0, True), ("retail", "Pair Service Station", "fuel", 16, 11, 4.2, True), ("retail", "Lakeland Stores", "supermarket", 36, 28, 6.5, True)),
        "mid": (("church", "St Ceridwen's Church", None, 32, 13, 14.0, False), ("civic", "Tre'r Pair Police Station", None, 22, 13, 7.0, False), ("public", "Neuadd y Farchnad", None, 26, 14, 10.0, False), ("hotel", "The Cauldron Hotel", "hotel", 28, 14, 10.5, False)),
        "greens": ((225, -112, 96, 40, "Cae Pair", "pitch"),),
    },
    land.SIDDI: {
        "streets": ("Moat Lane", "Archer Street", "Castle Street", "Station Terrace"), "crosses": ("Westgate", "Keep Street", "Gwalia Street", "Eastgate"),
        "shops": (-75, 75), "gate": None, "station": "Siddi Station",
        "back": (("school", "Ysgol Siddi", None, 36, 14, 6.5, False), ("retail", "Siddi Garage", "fuel", 16, 11, 4.2, True)),
        "mid": (("church", "Eglwys y Porth Du", None, 28, 12, 12.0, False), ("civic", "Siddi Police House", None, 16, 12, 7.0, False), ("hotel", "The Portcullis", "hotel", 26, 14, 10.0, False)),
    },
    land.WYLAN: {
        "streets": ("Yr Harbwr", "Stryd Wylan", "Pen y Lôn"), "crosses": ("Gull Street", "Net Street", "Oyster Street"), "shops": (0, 150), "gate": None, "station": "Porth Wylan Station",
        "back": (("retail", "Wylan Pumps", "fuel", 14, 10, 4.2, True),), "mid": (("chapel", "Capel y Bae", None, 18, 11, 9.0, False),),
        "front": (("pub", "The Laughing Gull", "pub", 18, 12, 7.5, False), ("hotel", "Gwesty'r Bae", "guest_house", 26, 13, 10.0, False)),
    },
}
# name, x, y, its pub, its chapel, its lanes
VILLAGES = (
    ("Pentre Siddi", 5520.0, 430.0, "The Hanged Smuggler", "Capel Seion", ("Chapel Lane", "Well Lane", "Orchard Lane")),
    ("Llan y Cawr", -1330.0, -620.0, "The Sleeping Giant", "Eglwys y Cawr", ("Lôn y Cawr", "Church Lane", "Sheepfold Lane")),
    ("Rhyd Wen", -4180.0, -900.0, "The White Ford", "Capel Rhyd", ("Ford Lane", "Lôn Wen", "Mill Lane")),
    ("Morfa Bach", -1480.0, -3020.0, "Y Llong", "Capel Morfa", ("Marsh Lane", "Lôn y Môr", "Heron Lane")),
    ("Traeth y Gwin", 2680.0, -2800.0, "The Wrecker's Barrel", "Capel y Traeth", ("Cellar Lane", "Lôn y Gwin", "Sandy Lane")),
    ("Nant y Gwynt", 860.0, 1830.0, "The Weathercock", "Capel Nant", ("Windmill Lane", "Lôn y Nant", "Drovers' Lane")),
    ("Pentre Gog", 2650.0, 450.0, "The Early Cuckoo", "Capel Gog", ("Cuckoo Lane", "Lôn y Bryn", "Hazel Lane")),
    ("Clogwyn Bach", -3850.0, 2330.0, "The Last House", "Capel Clogwyn", ("Cliff Lane", "Lôn y Clogwyn", "Raven Lane")),
    ("Pen y Gogledd", 250.0, 3020.0, "Y Morfil", "Capel y Gogledd", ("North Lane", "Lôn y Gogledd", "Whale Lane")),
    ("Melin Eithin", 1560.0, -2130.0, "The Miller's Thumb", "Capel Eithin", ("Mill Street", "Lôn Eithin", "Gorse Lane")),
)
# where a road can cross each river: near enough where, the bridge's name
BRIDGES = ((-140.0, -3440.0, "Pont y Pair"), (430.0, -900.0, "Pont y Cawr"), (-5760.0, -450.0, "Pont Aberwen"), (-4350.0, -330.0, "Pont Rhyd Wen"), (3790.0, -2350.0, "Pont y Gwin"), (3600.0, -780.0, "Pont Siddi"), (2480.0, 2900.0, "Pont Wylan"))
FARMS = ("Fferm yr Afal", "Hen Fferm", "Tŷ Gwyn Farm", "Marsh Farm", "Bryn Farm", "Ridge Farm", "Weir Farm", "Cae Mawr", "Hafod Las", "Tyddyn Du", "Gorse Farm", "Plas Uchaf", "Plas Isaf", "Ty'n y Coed", "Beudy Bach", "Long Acre", "Cae'r Gog", "Hendre Wen",
         "Stone Barn Farm", "Tŷ Newydd", "Pant Glas", "Rookery Farm", "Cefn Farm", "Ffynnon Oer", "Lower Meadow", "Upper Meadow", "Bwlch Farm", "Drover's Rest", "Tyddyn Mawr", "Swallow Farm", "Llety'r Bugail", "Gelli Aur", "Nant Farm", "Black Ox Farm", "Maes y Dref",
         "Hafod Uchaf", "Cwm Farm", "Three Gates", "Penrhiw", "Orchard End")
LANES = ("Lôn Fain", "Bramble Lane", "Lôn Las", "Primrose Hill", "Lôn y Felin", "Kiln Lane", "Ffordd y Parc", "Meadow Drive", "Lôn Goed", "Sycamore Road", "Heol y Bryn", "Blackberry Lane", "Lôn Isaf", "Beacon Road", "Ffordd Newydd", "Quarry Hill", "Lôn Uchaf", "Skylark Way", "Heol Dewin", "Thistle Road",
         "Lôn y Ffynnon", "Pottery Lane", "Ffordd y Rhos", "Cherry Tree Road", "Lôn Gefn", "Whin Lane", "Heol y Waun", "Curlew Drive")
FORESTS = (("Fforest y Ddraig", -3650.0, 60.0, 430.0, 210.0), ("Fforest y Gwynt", 330.0, 1330.0, 330.0, 260.0), ("Fforest Fawr", -2500.0, -1250.0, 420.0, 180.0), ("Fforest y Gogledd", -1250.0, 2830.0, 380.0, 150.0), ("Fforest Eithin", 2350.0, -1500.0, 330.0, 220.0))
WOODS = ("Coed Afallon", "Coed y Pair", "Coed y Gogledd", "Weir Wood", "Coed Bach", "Ridge Wood", "Hangman's Wood", "Coed y Dylluan", "Fox Covert", "Coed Eithin", "Badger Wood", "Coed y Cawr", "Nightingale Wood", "Coed Siddi", "Long Copse", "Coed Du", "Bluebell Wood", "Coed Wylan", "Alder Carr", "Coed y Wern")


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
        self.ways, self.by_id, self.places, self.businesses = [], {}, [], {}
        self.roads = []  # (line, half width), everything a house keeps off
        self.lines = {}  # every road's, rail's and river's stretches, by the 64 m squares they're in
        self.blocks = {}  # rectangles standing, by 64 m square
        self.farmyards, self.wooded = [], []
        self.next = FIRST_ID
        self.used = set()  # (shops' names given out)
        for line, kind in ((land.RAIL_LINE, "rail"), *((r, "river") for r in land.RIVER_LINES)):
            self._index(land.points_along(line, 40)[0], 0.0, kind, None)
        self._grid()
        self.crossing_places()
        self.airfield()
        for town in land.TOWNS:
            self.streets(town)
        self.main_roads()
        for town in land.TOWNS:
            self.fill(town)
        self.castle()
        for village in VILLAGES:
            self.village(*village)
        self.outskirts()
        self.lanes()
        self.farms()
        self.seaside()
        self.small_islands()
        self.junctions()
        self.pull_down()
        self.water()
        self.woods()
        self.fields()
        self.shore()
        self.railway()
        self.names()

    # --- laying things down

    def add(self, tags, points):
        self.next += 1
        way = {"id": self.next, "tags": tags, "points": points}
        self.ways.append(way)
        self.by_id[self.next] = way
        return self.next

    def _index(self, line, half, kind, way):
        for a, b in zip(line, line[1:]):
            one = (float(a[0]), float(a[1]), float(b[0]), float(b[1]), half, kind, way)
            for i in range(math.floor(min(a[0], b[0]) / 64), math.floor(max(a[0], b[0]) / 64) + 1):
                for j in range(math.floor(min(a[1], b[1]) / 64), math.floor(max(a[1], b[1]) / 64) + 1):
                    self.lines.setdefault((i, j), []).append(one)

    def near(self, x0, y0, x1, y1):
        """The stretches of road, rail and river in the squares a box touches."""
        return {one for i in range(math.floor(x0 / 64), math.floor(x1 / 64) + 1) for j in range(math.floor(y0 / 64), math.floor(y1 / 64) + 1) for one in self.lines.get((i, j), ())}

    def road(self, kind, points, name=None, **tags):
        half = {"primary": 3.3, "secondary": 3.0, "tertiary": 2.8, "residential": 2.5, "unclassified": 2.3, "service": 1.5, "track": 1.3, "footway": 0.8, "path": 0.5}[kind]
        points = [(float(p[0]), float(p[1])) for p in points]
        self.roads.append((points, half))
        way = self.add({"highway": kind, **({"name": name} if name else {}), **tags}, points)
        self._index(points, half, "bridge" if tags.get("bridge") else "road" if half > 1 else "path", way)
        if half > 1 and not tags.get("bridge"):
            for p in land.points_along(points, 15)[0]:
                self.joins.add(self.cell(p))
                j, i = self.cell(p)
                self.beside[max(0, j - 1) : j + 2, max(0, i - 1) : i + 2] = 3.0  # (a new road leaves an old one's side as soon as it can)
        return points

    def stand(self, ring):
        """That there's something there: nothing else is built on it."""
        xs, ys = [p[0] for p in ring], [p[1] for p in ring]
        for i in range(math.floor(min(xs) / 64), math.floor(max(xs) / 64) + 1):
            for j in range(math.floor(min(ys) / 64), math.floor(max(ys) / 64) + 1):
                self.blocks.setdefault((i, j), []).append(ring)

    def closed(self, ring):
        """That no road's found across it."""
        from .made import _inside

        self.cost[_inside(ring, self.gx, self.gy)] = np.inf

    def clear(self, ring, gap=1.0, off_road=1.5):
        """Whether there's room for a rectangle: nothing standing there, no road, rail, river or lake, and level enough."""
        cx, cy = sum(p[0] for p in ring[:4]) / 4, sum(p[1] for p in ring[:4]) / 4
        reach = max(math.hypot(p[0] - cx, p[1] - cy) for p in ring[:4])
        x0, y0, x1, y1 = cx - reach, cy - reach, cx + reach, cy + reach
        seen = set()
        for i in range(math.floor(x0 / 64), math.floor(x1 / 64) + 1):
            for j in range(math.floor(y0 / 64), math.floor(y1 / 64) + 1):
                for other in self.blocks.get((i, j), ()):
                    if id(other) not in seen:
                        seen.add(id(other))
                        if not _apart(ring, other, gap):
                            return False
        tries = [(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t) for a, b in zip(ring, ring[1:]) for t in (0, 0.25, 0.5, 0.75)] + [(cx, cy)]
        for ax, ay, bx, by, half, kind, _ in self.near(x0 - 26, y0 - 26, x1 + 26, y1 + 26):
            keep = 7.0 + off_road if kind == "rail" else 22.0 + off_road if kind == "river" else half + off_road
            if _nearest((cx, cy), [(ax, ay), (bx, by)])[0] < reach + keep and any(_nearest(p, [(ax, ay), (bx, by)])[0] < keep for p in tries):
                return False
        xs, ys = np.array([p[0] for p in tries]), np.array([p[1] for p in tries])
        h = self.ground.at(xs, ys)
        return bool(h.min() > 3.5 and np.ptp(h) < 0.13 * reach * 2 + 0.6 and land.lake_reach(xs, ys).min() > 1.12)

    def build(self, kind, x, y, along, across, angle, height, name=None, trade=None, gap=1.0, sure=False, off_road=1.5):
        """A building, if there's room for it (`sure`: it's part of the plan, and has to fit)."""
        ring = rectangle(x, y, along, across, angle)
        if not self.clear(ring, gap, off_road):
            if sure:
                raise ValueError(f"no room for {name or kind} at {x:.0f}, {y:.0f}")
            return None
        self.stand(ring)
        self.beside[self.cell((x, y))] = max(4.0, self.beside[self.cell((x, y))])  # (a later road goes round it if it can)
        way = self.add({"building": kind, "height": f"{height:g}", **({"name": name} if name else {})}, ring)
        if trade:
            self.businesses[str(way)] = [trade, name]
        return way

    # --- finding a way over the ground

    def _grid(self):
        self.gx, self.gy = np.arange(-land.HALF_E, land.HALF_E + 1, CELL, dtype=np.float64), np.arange(-land.HALF_N, land.HALF_N + 1, CELL, dtype=np.float64)
        xx, yy = np.meshgrid(self.gx, self.gy)
        self.gh = self.ground.at(xx, yy)
        d = self.gd = land.inland(xx, yy)
        lakes = self.glake = land.lake_reach(xx, yy)
        cost = np.where((d < 45) | (self.gh < 3.6) | (lakes < 1.22), np.inf, 1.0) + 2.0 * land.smooth(110, 45, d)
        rail, _ = land.distance_to(land.RAIL_LINE, [0] * len(land.RAIL_LINE), self.gx, self.gy, 40)
        cost[rail < 34] *= 7  # (over it square, never along it)
        for line in land.RIVER_LINES:
            river, _ = land.distance_to(line, [0] * len(line), self.gx, self.gy, 60)
            cost[river < 40] = np.inf
        (ax, ay), (bx, _) = land.RUNWAY
        cost[(xx > ax - 60) & (xx < bx + 60) & (np.abs(yy - ay + 50) < 125)] = np.inf
        self.built_up = np.zeros(cost.shape, dtype=bool)
        for town in land.TOWNS:
            u, v = town.of(xx, yy)
            back = 100 if LAYOUTS[town].get("station") else 50
            inside = (np.abs(u) < town.half - 4) & (v > town.low - 12) & (v < town.high + back)
            cost[inside] = np.inf
            self.built_up |= (np.abs(u) < town.half + 60) & (v > town.low - 60) & (v < town.high + back + 15)
        self.cost, self.beside, self.joins, self.over = cost, np.ones(cost.shape), set(), {}

    def crossing_places(self):
        """The bridges: a straight 68 m over the water, square to it, that a road's way can take."""
        self.bridges = {}
        for x, y, name in BRIDGES:
            line = min(land.RIVER_LINES, key=lambda r: _nearest((x, y), r)[0])
            p = land.points_along(line, 5)[0]
            k = int(np.argmin(np.hypot(p[:, 0] - x, p[:, 1] - y)))
            along = p[k + 4] - p[k - 4]
            square = np.array([-along[1], along[0]]) / math.hypot(*along)
            ends = [tuple(map(float, p[k] - square * 34)), tuple(map(float, p[k] + square * 34))]
            for q, far, way in ((ends[0], ends[1], -1), (ends[1], ends[0], 1)):
                self.over[self.cell(q)] = (self.cell(far), name)
                self.bridges[self.cell(q)] = q
                for out in (0, 14, 28, 42):
                    j, i = self.cell((q[0] + square[0] * way * out, q[1] + square[1] * way * out))
                    self.cost[j, i] = 1.0
        self.crossed = set()

    def cell(self, p):
        return round((p[1] + land.HALF_N) / CELL), round((p[0] + land.HALF_E) / CELL)

    def way_over(self, a, b, steep=60.0, join=False):
        """The easiest way from a to b, or (`join`) to whatever road is met first: round the hills rather than over
        them (`steep`: how much rather), as points rounded off. A list of them: one more for each bridge taken."""
        start, end = self.cell(a), self.cell(b)
        best, came, todo, done = {start: 0.0}, {}, [(0.0, start)], set()
        rows, cols = self.cost.shape
        cost, beside, gh, joins = self.cost, self.beside, self.gh, self.joins
        while todo:
            _, at = heapq.heappop(todo)
            if (at in joins) if join else (at == end):
                end = at
                break
            if at in done:
                continue
            done.add(at)
            here, h0 = best[at], float(gh[at])
            if at in self.over:
                to = self.over[at][0]
                g = here + 90
                if g < best.get(to, math.inf):
                    best[to], came[to] = g, at
                    heapq.heappush(todo, (g + (0 if join else self._left(to, end)), to))
            for dj, di, size in STEPS:
                to = (at[0] + dj, at[1] + di)
                if not (0 <= to[0] < rows and 0 <= to[1] < cols):
                    continue
                c = float(cost[to])
                if c == math.inf:
                    if not (to in joins if join else to == end):
                        continue
                    c = 1.0
                slope = abs(float(gh[to]) - h0) / size
                g = here + size * c * (1.0 if join and beside[to] < 4 else float(beside[to])) * (1 + steep * slope * slope + (200 if slope > 0.22 else 0))
                if g < best.get(to, math.inf):
                    best[to], came[to] = g, at
                    heapq.heappush(todo, (g + (0 if join else self._left(to, end)), to))
        else:
            raise ValueError(f"no way from {a} to {b}")
        cells = [end]
        while cells[-1] != start:
            cells.append(came[cells[-1]])
        cells.reverse()
        runs, names = [[cells[0]]], []
        for p, r in zip(cells, cells[1:]):
            if p in self.over and self.over[p][0] == r and abs(p[0] - r[0]) + abs(p[1] - r[1]) > 2:
                names.append(self.over[p][1])
                runs.append([r])
            else:
                runs[-1].append(r)
        out = []
        for k, run in enumerate(runs):
            line = [(float(self.gx[i]), float(self.gy[j])) for j, i in run]
            line[0] = tuple(map(float, a)) if k == 0 else self.bridges[run[0]]
            if k < len(runs) - 1:
                line[-1] = self.bridges[run[-1]]
            elif join:
                line[-1] = self.onto(line[-1])
            else:
                line[-1] = tuple(map(float, b))
            if len(line) == 1:
                line = [line[0], self.bridges[run[-1]] if k < len(runs) - 1 else self.onto(line[0]) if join else tuple(map(float, b))]
            # (every other cell let go, then its corners rounded: the grid's zigzag isn't a road)
            kept = [line[0], *line[2:-2:2], line[-1]] if len(line) > 5 else line
            out.append(land.curved(kept, 2))
        return out, names

    @staticmethod
    def _left(at, end):
        return math.hypot(at[0] - end[0], at[1] - end[1]) * CELL

    def onto(self, p):
        """The nearest place on a road a car drives on."""
        found = [_nearest(p, [(s[0], s[1]), (s[2], s[3])]) for s in self.near(p[0] - 64, p[1] - 64, p[0] + 64, p[1] + 64) if s[5] == "road"]
        q = min(found, key=lambda n: n[0])[1]
        # (a corner it has already, if there's one right by)
        ends = [e for s in self.near(q[0] - 2, q[1] - 2, q[0] + 2, q[1] + 2) if s[5] == "road" for e in (s[:2], s[2:4]) if math.dist(e, q) < 1.5]
        return min(ends, key=lambda e: math.dist(e, q)) if ends else q

    def meet(self, p):
        """The road at `p` given a corner there, for the one that ends on it to join."""
        for way in sorted({s[6] for s in self.near(p[0] - 1, p[1] - 1, p[0] + 1, p[1] + 1) if s[5] == "road"}):
            line = self.by_id[way]["points"]
            for k, (a, b) in enumerate(zip(line, line[1:])):
                if _nearest(p, [a, b])[0] < 0.05:
                    if min(math.dist(p, a), math.dist(p, b)) > 0.05:
                        line.insert(k + 1, tuple(p))
                    return

    def route(self, kind, a, b=None, name=None, steep=60.0, **tags):
        """A road from a to b, or to the nearest road there is; with the bridges on its way. Its first piece."""
        runs, names = self.way_over(a, b or (0, 0), steep, join=b is None)
        for k, line in enumerate(runs):
            if len(line) > 1 and math.dist(line[0], line[-1]) + len(line) > 2.5:
                self.road(kind, line, name, **tags)
            if k < len(names) and names[k] not in self.crossed:
                self.crossed.add(names[k])
                self.road(kind, [line[-1], runs[k + 1][0]], names[k], bridge="yes", layer="1", **tags)
        if b is None:
            self.meet(runs[-1][-1])
        return runs[0]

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

    def shop(self, k):
        """The next shop's trade and name, each name used once."""
        for n in range(len(OWNERS)):
            trade, name = TRADES[k % len(TRADES)]
            name = name.format(OWNERS[(k * 5 + k // len(TRADES) + n) % len(OWNERS)])
            if name not in self.used:
                self.used.add(name)
                return trade, name
        raise ValueError("out of names for shops")

    # --- the places

    def airfield(self):
        (ax, ay), (bx, by) = land.RUNWAY
        self.add({"aeroway": "runway", "width": "30", "surface": "asphalt", "ref": "09/27"}, [(ax, ay), (bx, by)])
        taxi, mid = ay - 75, (ax + bx) / 2
        self.add({"aeroway": "taxiway", "width": "12"}, [(ax + 20, ay), (ax + 20, taxi), (bx - 20, taxi), (bx - 20, by)])
        self.add({"aeroway": "taxiway", "width": "12"}, [(mid, ay), (mid, taxi)])
        self.add({"aeroway": "apron", "surface": "asphalt"}, rectangle(bx - 380, taxi - 34, 380, 56, 0))
        self.add({"aeroway": "aerodrome", "name": "Afallon Airfield", "name:cy": "Maes Awyr Afallon"}, rectangle(mid, ay - 50, bx - ax + 90, 250, 0))
        for k in range(4):
            self.build("hangar", bx - 780 + k * 52, taxi - 45, 38, 32, 0, 9.5, name=f"Hangar {k + 1}", sure=True)
        self.build("office", bx - 150, taxi - 38, 44, 15, 0, 7.5, name="Afallon Airfield Terminal", sure=True)
        self.build("tower", bx - 112, taxi - 36, 8, 8, 0, 15.0, name="Control Tower", sure=True)
        self.door = (bx - 150, taxi - 53)

    def streets(self, town):
        """A town's streets, its ends for the main roads to start from, and its works' road."""
        plan, at = LAYOUTS[town], town.at
        crosses = [float(u) for u in range(-town.half, town.half + 1, 150)]
        for v, name in zip(town.streets, plan["streets"]):
            kind = "secondary" if v == 0 else "tertiary" if v == town.low else "residential"
            self.road(kind, [at(u, v) for u in range(-town.half, town.half + 1, 25)], name, surface="asphalt", lanes="2", **({"ref": "A2" if town is land.PAIR else "A1"} if v == 0 else {}))
        for u, name in zip(crosses, plan["crosses"]):
            self.road("tertiary" if abs(u) == town.half else "residential", [at(u, v) for v in town.streets], name, surface="asphalt")
        self.ends = getattr(self, "ends", {})
        self.ends[town, -1], self.ends[town, 1] = at(-town.half, 0), at(town.half, 0)
        if plan.get("gate") is not None:
            out = 118 if plan.get("station") else 62
            self.ends[town, "back"] = at(plan["gate"], town.high + out)
            self.road("tertiary", [at(plan["gate"], v) for v in range(town.high, town.high + out - 9, 13)] + [at(plan["gate"], town.high + out)], "Station Hill" if plan.get("station") else "Pen y Bryn", surface="asphalt")
        if plan.get("south") is not None:
            self.ends[town, "front"] = at(plan["south"], town.low - 40)
            self.road("tertiary", [at(plan["south"], town.low), at(plan["south"], town.low - 20), at(plan["south"], town.low - 40)], "Lake Road", surface="asphalt")
        if "works" in plan:
            side, _ = plan["works"]
            u = side * town.half
            self.road("secondary", [at(u, 0), at(u + side * 90, 0), at(u + side * 180, 0)], "Works Road", ref="A1", surface="asphalt")
            self.road("service", [at(u + side * 90, 0), at(u + side * 90, 60), at(u + side * 90, 116)], "Boatyard Way", surface="asphalt")
            self.closed(rectangle(*at(u + side * 90, 66), 176, 116, town.turn))
            self.ends[town, side] = at(u + side * 180, 0)

    def fill(self, town):
        """What stands along a town's streets."""
        plan, at = LAYOUTS[town], town.at
        crosses = [float(u) for u in range(-town.half, town.half + 1, 150)]
        self.add({"landuse": "residential", "name": town.name}, [at(u, town.low - 15) for u in range(-town.half - 25, town.half + 26, 25)] + [at(u, town.high + 40) for u in range(town.half + 25, -town.half - 26, -25)] + [at(-town.half - 25, town.low - 15)])
        lo, hi = plan["shops"]
        self.add({"landuse": "retail"}, [at(u, -22) for u in range(lo, hi + 1, 25)] + [at(u, 22) for u in range(hi, lo - 1, -25)] + [at(lo, -22)])

        def put(kind, u, v, along, across, height, name=None, trade=None, **more):
            return self.build(kind, *at(u, v), along, across, town.angle(u), height, name=name, trade=trade, sure=True, **more)

        def row(items, v, blocked):
            """Things side by side along the street at `v`, stepping over what's `blocked`; spread to fill it."""
            spare = 2 * town.half - 24 - sum(i[3] + 12 + (34 if i[6] else 0) for i in items) - sum(b - a for a, b in blocked if a > -town.half and b < town.half)
            u, gap = -town.half + 12.0, max(0.0, spare / max(1, len(items)) * 0.75)
            for kind, name, trade, along, across, height, parking in items:
                wide = along + (34 if parking else 0)
                moved = True
                while moved:
                    moved = False
                    for a, b in blocked:
                        if u < b and u + wide > a:
                            u, moved = b + 0.5, True
                put(kind, u + along / 2, v + 9.5 + across / 2, along, across, height, name, trade, off_road=1.5)
                if parking:
                    lot = rectangle(*at(u + along + 18, v + 9.5 + min(across, 30) / 2 + 2), 28, min(max(across, 22), 32), town.turn)
                    self.add({"amenity": "parking", "surface": "asphalt"}, lot)
                    self.stand(lot)
                u += wide + 12 + gap

        for u, v, wide, deep, name, kind in plan.get("greens", ()):
            ring = rectangle(*at(u, v), wide, deep, town.angle(u))
            self.add({"leisure": kind, "name": name}, ring)
            self.stand(ring)
        if plan.get("station"):
            put("train_station", 0, town.high + 45, 34, 9, 6.5, plan["station"])
            yard = rectangle(*at(0, town.high + 27), 46, 24, town.turn)
            self.add({"amenity": "parking", "surface": "asphalt"}, yard)
            self.stand(yard)
        gates = [(plan["gate"] - 13.0, plan["gate"] + 13.0)] if plan.get("gate") is not None else []
        row(plan["back"], town.high, [(-32.0, 32.0)] * bool(plan.get("station")) + gates)
        corners = [(u - 12.0, u + 12.0) for u in crosses]
        row(plan["mid"], 75 if town.high > 75 else -75 if town.low < -75 else 0, corners + ([(lo, hi)] if not town.high > 75 and not town.low < -75 else []))
        if "front" in plan:
            row(plan["front"], town.low, corners)
        # the High Street: shops wall to wall
        first = iter(SHOPS) if town is land.PORTH else iter(())
        self.shops = land.TOWNS.index(town) * len(TRADES)  # (each starting the list again: a bank, a pub and a corner shop in every one)
        for side in (1, -1):
            for a, b in zip(crosses, crosses[1:]):
                if a < lo or b > hi:
                    continue
                u, k = a + 9.0, 0
                while u < b - 9 - 8:
                    wide = min((10.5, 12.0, 9.5, 13.0, 11.0)[(k + int(a) // 150) % 5], b - 9 - u)
                    trade, name = next(first, None) or self.shop(self.shops)
                    # (the bend: the backs of two a little into each other)
                    if self.build("retail", *at(u + wide / 2, side * 12.6), wide - 0.05, 13.0, town.angle(u + wide / 2), (8.5, 9.4, 8.0, 10.2)[(k + (side > 0)) % 4], name=name, trade=trade, gap=-0.4):
                        self.shops += 1
                    u, k = u + wide, k + 1
        # and houses along every other side: terraces near the middle, pairs further out, villas at the edges
        for v in town.streets:
            for a, b in zip(crosses, crosses[1:]):
                for side in (1, -1):
                    if v == town.low and side < 0 and town.shore is not None:
                        continue  # (the other side of it is the beach)
                    middle = abs(a + 75) < 0.45 * town.half
                    terrace = middle and abs(v) == 75
                    villa = not middle and (v >= town.high - 75 or v == town.low) and town.half > 200
                    wide = 6.0 if terrace else 11.0 if villa else 7.4
                    u, k = a + 11.0, 0
                    while u + wide < b - 10:
                        back = 9.2 if terrace else 13.5 if villa else 11.5
                        self.build("terrace" if terrace else "detached" if villa else "semidetached_house", *at(u + wide / 2, v + side * back), wide - 0.05, 9.0 if terrace else 9.6 if villa else 8.4, town.angle(u + wide / 2), 7.6 if terrace else 7.9 if villa else 7.2, gap=-0.4)
                        u, k = u + wide, k + 1
                        if villa:
                            u += 6.0
                        elif not terrace and k % 2 == 0:
                            u += 4.5
        if "works" in plan:
            side, firms = plan["works"]
            u = side * town.half
            self.add({"landuse": "industrial"}, rectangle(*at(u + side * 90, 64), 172, 108, town.turn))
            for k, (name, trade) in enumerate(firms):
                self.build("industrial", *at(u + side * (62 if k % 2 else 118), 26 + 33 * (k // 2)), 36, 24, town.turn, 7.0 + k % 3, name, trade)

    def main_roads(self):
        """The road round the island, the ones across it, and the villages they go through."""
        T, end = land, self.ends
        v = {name: (x, y) for name, x, y, *_ in VILLAGES}
        for start, stop, name in (
            (end[T.PORTH, -1], v["Morfa Bach"], "Airfield Road"), (v["Morfa Bach"], (T.RUNWAY[1][0] + 160, T.RUNWAY[1][1] - 260), "Airfield Road"), ((T.RUNWAY[1][0] + 160, T.RUNWAY[1][1] - 260), end[T.ABERWEN, 1], "Ffordd y Gorllewin"),
            (end[T.ABERWEN, -1], v["Clogwyn Bach"], "Ffordd y Clogwyn"), (v["Clogwyn Bach"], v["Pen y Gogledd"], "Cliff Road"), (v["Pen y Gogledd"], end[T.WYLAN, 1], "Cliff Road"),
            (end[T.WYLAN, -1], v["Pentre Siddi"], "Ffordd y Dwyrain"), (v["Pentre Siddi"], end[T.SIDDI, 1], "Castle Road"), (end[T.SIDDI, -1], v["Traeth y Gwin"], "Ffordd y De"), (v["Traeth y Gwin"], end[T.PORTH, 1], "Ffordd y De"),
        ):
            self.route("secondary", start, stop, name, ref="A1", surface="asphalt")
        for start, stop, name, ref in (
            (end[T.PORTH, "back"], v["Melin Eithin"], "Ffordd y Felin", "A2"), (v["Melin Eithin"], end[T.PAIR, "front"], "Lake Road", "A2"), (end[T.PAIR, "back"], v["Nant y Gwynt"], "Ffordd y Gwynt", "A2"), (v["Nant y Gwynt"], None, "Ffordd y Gwynt", "A2"),
            (end[T.PAIR, 1], v["Pentre Gog"], "Cuckoo Road", "A3"), (v["Pentre Gog"], None, "Ffordd Siddi", "A3"),
            (end[T.PAIR, -1], v["Llan y Cawr"], "Bwlch y Cawr", "A4"), (v["Llan y Cawr"], v["Rhyd Wen"], "Bwlch y Cawr", "A4"), (v["Rhyd Wen"], None, "Ffordd Wen", "A4"),
            (v["Llan y Cawr"], None, "Giant's Road", "B12"), (v["Pentre Gog"], (3300.0, -1050.0), "Llyn Siddi Road", "B15"), ((3300.0, -1050.0), None, "Moel Fach Road", "B15"), (v["Nant y Gwynt"], (1750.0, 2050.0), "Gog Road", "B9"), ((1750.0, 2050.0), None, "Gog Road", "B9"),
        ):
            if ref in ("B12", "B15", "B9") or stop is None:
                # (from what's already there to whatever's next: not straight back on to the road it starts from)
                stop = stop or self.other_road(start, ref)
            self.route("tertiary" if ref[0] == "B" else "secondary", start, stop, name, ref=ref, surface="asphalt")
        self.road("tertiary", [self.door, (self.door[0], self.door[1] - 30)], "Terminal Road", surface="asphalt")
        self.joins -= {self.cell((self.door[0], self.door[1] - k)) for k in range(0, 31, 5)}
        self.route("tertiary", (self.door[0], self.door[1] - 30), None, "Terminal Road", surface="asphalt")
        lot = rectangle(self.door[0] + 42, self.door[1] - 18, 50, 28, 0)
        self.add({"amenity": "parking", "surface": "asphalt"}, lot)
        self.stand(lot)

    def other_road(self, start, ref):
        """Where a road that's to end on another should: the nearest place on the A1, or, for the lanes over the hills, on
        a road that doesn't start where it does."""
        found = []
        for way in self.ways:
            t = way["tags"]
            if t.get("highway") != "secondary" or t.get("bridge") or t.get("ref") == ref or (t.get("ref") != "A1" and ref[0] == "A"):
                continue
            if min(math.dist(start, way["points"][0]), math.dist(start, way["points"][-1])) < 60:
                continue
            found.append(_nearest(start, way["points"]))
        p = min(found, key=lambda n: n[0])[1]
        self.meet(p)
        return p

    def junctions(self):
        """Every two roads that cross given a corner where they do: the game takes that for a junction."""
        done = set()
        for square in list(self.lines.values()):
            roads = [s for s in square if s[5] == "road"]
            for i, s in enumerate(roads):
                for t in roads[i + 1 :]:
                    if s[6] == t[6] or (s, t) in done:
                        continue
                    done.add((s, t))
                    p = _crossing(s[:2], s[2:4], t[:2], t[2:4])
                    if p is None:
                        continue
                    for way in (s[6], t[6]):
                        line = self.by_id[way]["points"]
                        k = min(range(len(line) - 1), key=lambda k: _nearest(p, line[k : k + 2])[0])
                        if min(math.dist(p, line[k]), math.dist(p, line[k + 1])) > 0.05:
                            line.insert(k + 1, p)

    def pull_down(self):
        """The houses a later road has come through, or right up to the door of, gone."""
        gone = set()
        for way in self.ways:
            if way["tags"].get("building", "lighthouse") == "lighthouse":
                continue
            ring = way["points"]
            xs, ys = [p[0] for p in ring], [p[1] for p in ring]
            for s in self.near(min(xs) - 5, min(ys) - 5, max(xs) + 5, max(ys) + 5):
                line = [s[:2], s[2:4]]
                if s[5] in ("road", "bridge", "path") and (any(_nearest(p, line)[0] < max(1.6, s[4] + 0.4) for p in ring) or any(_crossing(a, b, *line) for a, b in zip(ring, ring[1:]))):
                    gone.add(way["id"])
                    break
        assert not any(str(w) in self.businesses for w in gone), "a road through a shop"
        self.ways = [w for w in self.ways if w["id"] not in gone]

    def castle(self):
        x, y, _ = land.CASTLE
        n = 8
        ring = [(x + 34 * math.cos(math.radians(22.5 + 45 * k)), y + 34 * math.sin(math.radians(22.5 + 45 * k))) for k in range(n)]
        self.add({"historic": "castle", "name": "Caer Siddi", "name:cy": "Caer Siddi"}, ring + ring[:1])
        self.stand(rectangle(x, y, 90, 90, 0))
        self.route("unclassified", (x - 175.0, y - 40.0), None, "Castle Approach", surface="asphalt")
        lot = rectangle(x - 178, y - 62, 44, 24, 0.0)
        self.add({"amenity": "parking", "surface": "gravel"}, lot)
        self.stand(lot)
        self.road("path", [(x - 175.0, y - 40.0), (x - 120.0, y - 15.0), (x - 70.0, y - 5.0), (x - 36.0, y)], "Caer Siddi Path")

    def village(self, name, x, y, pub, chapel, lanes):
        middle = (x, y)
        kinds = (("cottage", 9.5, 7.0, 6.0), ("house", 10.0, 8.0, 7.0), ("cottage", 11.0, 6.5, 5.8), ("bungalow", 12.5, 8.5, 4.8), ("house", 9.0, 8.5, 7.3))
        near = [line for line, half in self.roads if half > 1 and min(math.dist(p, middle) for p in line) < 40]
        ends = []
        turn = (self.next % 7) * 0.4
        for k, lane in enumerate(lanes):
            a = turn + k * 2.1
            start = self.dry((x + 185 * math.cos(a), y + 185 * math.sin(a)))
            ends.append(self.route("residential", start, None, lane, surface="asphalt"))

        def beside(line, far, kind, along, across, height, called, trade=None):
            """Something by the road, about `far` from the village's middle; whether it fitted."""
            for i in sorted(range(1, len(line)), key=lambda k: abs(math.dist(line[k], middle) - far))[:14]:
                (ax, ay), (bx, by) = line[i - 1], line[i]
                angle = math.atan2(by - ay, bx - ax)
                for side in (1, -1):
                    for back in (7.5, 11.0):
                        off = side * (back + across / 2)
                        if self.build(kind, (ax + bx) / 2 - math.sin(angle) * off, (ay + by) / 2 + math.cos(angle) * off, along, across, angle, height, called, trade):
                            return True
            return False

        lines = [*near, *ends]
        for far, *what in ((25, "pub", 18, 11, 7.5, pub, "pub"), (40, "retail", 12, 9, 6.5, "Siop " + name, "convenience"), (70, "chapel", 15, 9.5, 8.5, chapel)):
            if not any(beside(line, far, *what) for line in lines):
                raise ValueError(f"no room for {name}'s {what[4]}")
        for line in ends:
            self.houses(line, 17, 7, kinds)
        for line in near:
            i = min(range(len(line)), key=lambda k: math.dist(line[k], middle))
            part = [p for p in line if math.dist(p, middle) < 260] or line[max(0, i - 4) : i + 5]
            if len(part) > 1:
                self.houses(part, 18, 8, kinds)
        self.add({"landuse": "residential", "name": name}, self.blob(x, y, 215, 165, 21 + self.next % 5))

    def outskirts(self):
        """The lanes that wander off round each town, with the houses built along them since."""
        kinds = (("house", 9.5, 8.2, 7.2), ("bungalow", 12.0, 8.5, 4.9), ("detached", 11.0, 9.4, 7.8), ("house", 8.8, 8.4, 7.0), ("semidetached_house", 14.6, 8.4, 7.2), ("cottage", 9.5, 7.0, 6.0))
        for t, town in enumerate(land.TOWNS):
            wide, deep = town.half + 45, (town.high - town.low) / 2 + 60
            mid = (town.low + town.high) / 2 + 20
            many = round(town.half / 18)
            for k in range(many):
                # (points round it, some near, some further out; none over the railway or in the sea)
                a = 2 * math.pi * (k + 0.6 * self.chance(t, k, 221)) / many
                far = 90 + 230 * self.chance(t, k, 222)
                x, y = town.at(max(-wide, min(wide, 1.5 * wide * math.cos(a))) + far * math.cos(a), mid + max(-deep, min(deep, 1.5 * deep * math.sin(a))) + far * math.sin(a))
                j, i = self.cell((x, y))
                if not math.isfinite(self.cost[j, i]) or self.gd[j, i] < 90 or _nearest((x, y), land.RAIL_LINE)[0] < 60 or (LAYOUTS[town].get("station") and town.of(x, y)[1] > town.high + 50):
                    continue
                if any(s[5] == "road" and _nearest((x, y), [s[:2], s[2:4]])[0] < 75 for s in self.near(x - 75, y - 75, x + 75, y + 75)):
                    continue  # (a lane from there would be over as soon as it began)
                name = LANES[(t * 11 + k) % len(LANES)]
                line = self.route("residential", (x, y), None, name, surface="asphalt")
                self.houses(line, 15.5, 7, kinds)
                # and a close off the longer ones
                if len(line) > 12:
                    p, q = line[len(line) // 2], line[len(line) // 2 + 1]
                    size = math.dist(p, q)
                    side = 1 if self.chance(t, k, 223) > 0.5 else -1
                    n = ((p[1] - q[1]) / size * side, (q[0] - p[0]) / size * side)
                    bend = [(p[0] + n[0] * s + (q[0] - p[0]) / size * s * s / 260, p[1] + n[1] * s + (q[1] - p[1]) / size * s * s / 260) for s in (0, 12, 25, 40, 55, 70, 85, 100)]
                    cells = [self.cell(b) for b in bend[2:]]
                    if all(math.isfinite(self.cost[c]) and self.gh[c] > 5 for c in cells) and not any(s[5] != "path" and _crossing(s[:2], s[2:4], b, c) for b, c in zip(bend[1:], bend[2:]) for s in self.near(min(b[0], c[0]) - 5, min(b[1], c[1]) - 5, max(b[0], c[0]) + 5, max(b[1], c[1]) + 5)):
                        self.road("residential", bend, name.split()[-1] + " Close", surface="asphalt")
                        self.houses(bend, 15.5, 7, kinds, start=8)

    def lanes(self):
        """The mountain's car parks and the paths to the tops, the lakes' lanes, the beaches' and the headlands'."""
        for start, name in (
            ((-100.0, 560.0), "Lôn y Llyn"), ((-900.0, 200.0), "Mountain Lane"), ((-3400.0, -2750.0), "Dunes Lane"), ((4350.0, 2850.0), "Lighthouse Lane"), ((-5200.0, 1700.0), "Lôn y Clogwyn"), ((3300.0, -3000.0), "Cove Lane"),
            ((3050.0, -250.0), "Lôn Llyn Siddi"), ((1950.0, 2700.0), "Lôn y Gog"), ((1150.0, -3500.0), "Cockle Lane"), ((-700.0, -3450.0), "Golf Lane"), ((5650.0, -350.0), "Lôn y Trwyn"), ((-2900.0, -950.0), "Quarry Road"),
            ((-5450.0, -1700.0), "Sands Lane"), ((1650.0, 3150.0), "Lôn Traeth Oer"), ((4800.0, 1900.0), "Dyffryn Lane"), ((4550.0, -2150.0), "Lôn y Graig"), ((-1700.0, 2750.0), "Lôn y Môr Mawr"), ((600.0, -1600.0), "Weir Lane"), ((-500.0, -2100.0), "Cefn Lane"),
        ):
            start = self.dry(start)
            self.route("unclassified", start, None, name, surface="asphalt")
            lot = rectangle(*start, 26, 18, 0.2)
            self.add({"amenity": "parking", "surface": "gravel"}, lot)
            self.stand(lot)
        for name, x, y, *_ in (*land.MOUNTAINS, *land.HILLS):
            self.route("path", (x, y), None, "Llwybr " + name, steep=12.0)
        for name, lx, ly, a, b in land.LAKES:
            if a > 190:
                # (round the shore, but for where the river leaves it)
                out = next((math.atan2((c[2][1] - ly) / b, (c[2][0] - lx) / a) for _, k, c in land.RIVERS if land.LAKES[k][0] == name), 0.0)
                self.road("path", [(lx + a * 1.32 * math.cos(out + t), ly + b * 1.42 * math.sin(out + t)) for t in np.linspace(0.35, 2 * math.pi - 0.35, 70)], "Llwybr " + name)
        self.light((4450.0, 3000.0), "Goleudy Afallon", 19.0)

    def light(self, p, name, height):
        """A lighthouse, as near to `p` as there's level ground."""
        for far in range(0, 400, 12):
            for k in range(12):
                if self.build("lighthouse", p[0] + far * math.cos(k * math.pi / 6), p[1] + far * math.sin(k * math.pi / 6), 7, 7, 0.4, height, name):
                    return
        raise ValueError(f"nowhere for {name}")

    def dry(self, p):
        """The nearest place to `p` a road can start: level, off the shore and the water."""
        j, i = self.cell(p)
        reach = sorted((math.hypot(dj, di), dj, di) for dj in range(-14, 15) for di in range(-14, 15))
        for _, dj, di in reach:
            if 0 <= j + dj < self.cost.shape[0] and 0 <= i + di < self.cost.shape[1] and self.cost[j + dj, i + di] < 2.5:
                return float(self.gx[i + di]), float(self.gy[j + dj])
        raise ValueError(f"nowhere dry near {p}")

    @staticmethod
    def chance(i, j, salt):
        return float(land._lattice(np.asarray(i), np.asarray(j), salt))

    def taken(self, x, y, reach):
        """Whether a town, a village, the airfield or the castle is within `reach` of a place."""
        (ax, ay), (bx, _) = land.RUNWAY
        return (any(float(t.off(x, y)) < reach for t in land.TOWNS) or any(math.hypot(x - v[1], y - v[2]) < 200 + reach for v in VILLAGES)
                or (ax - 90 - reach < x < bx + 90 + reach and abs(y - ay + 50) < 140 + reach) or math.hypot(x - land.CASTLE[0], y - land.CASTLE[1]) < 170 + reach)

    def farms(self):
        names = iter(FARMS)
        for i in range(-8, 9):
            for j in range(-5, 6):
                x, y = 780.0 * (i + 0.7 * self.chance(i, j, 201) - 0.35), 780.0 * (j + 0.7 * self.chance(i, j, 202) - 0.35)
                jj, ii = self.cell((x, y))
                if not (0 < jj < self.cost.shape[0] - 1 and 0 < ii < self.cost.shape[1] - 1) or self.gd[jj, ii] < 180 or self.gh[jj, ii] > 190 or self.glake[jj, ii] < 1.6 or self.taken(x, y, 60) or any(math.hypot(x - n[1], y - n[2]) < 1.7 * n[3] for n in land.ISLETS) or np.ptp(self.gh[jj - 1 : jj + 2, ii - 1 : ii + 2]) > 5:
                    continue
                x, y = self.dry((x, y))
                line = self.route("track", (x, y), None, surface="gravel")
                k = min(3, len(line) - 1)
                away = math.atan2(line[0][1] - line[k][1], line[0][0] - line[k][0])
                fx, fy = x + math.cos(away) * 26, y + math.sin(away) * 26
                name, stood = next(names, None), False
                for kind, du, dv, w, d, h in (("farm", 0, 14, 13, 8, 7.0), ("barn", 6, -16, 24, 12, 7.5), ("barn", 30, 2, 18, 11, 6.5), ("shed", -16, -12, 8, 6, 3.2)):
                    stood |= bool(self.build(kind, fx + du * math.cos(away) - dv * math.sin(away), fy + du * math.sin(away) + dv * math.cos(away), w, d, away, h, name if kind == "farm" else None, gap=2.0))
                if stood:
                    self.add({"landuse": "farmyard"}, rectangle(fx + 8 * math.cos(away), fy + 8 * math.sin(away), 66, 50, away))
                    self.farmyards.append((fx, fy))

    def seaside(self):
        """A golf course, a holiday park, a quarry, and the harbours' walks and lights."""
        x, y = -750.0, -3260.0
        self.golf = self.blob(x, y, 420, 170, 81, 60)
        self.add({"leisure": "golf_course", "name": "Clwb Golff Afallon"}, self.golf)
        for k in range(9):
            a = k * 2 * math.pi / 9
            gx, gy = x + 270 * math.cos(a), y + 105 * math.sin(a)
            self.add({"golf": "green"}, self.blob(gx, gy, 13, 10, 82, 16))
            self.add({"golf": "bunker"}, self.blob(gx + 21, gy + 8, 5, 3.5, 83, 12))
        self.near_road((x, y), "commercial", 24, 12, 6.0, "Clwb Golff Afallon")
        px, py = self.dry((1850.0, -3020.0))
        for k in range(5):
            self.road("service", [(px - 105, py + k * 34), (px + 105, py + k * 34)], surface="gravel")
            for n in range(12):
                self.build("static_caravan", px - 96 + n * 17.5, py + k * 34 + 9, 11.0, 4.0, 0.0, 3.1, gap=1.5)
        self.road("service", [(px - 105, py + k * 34) for k in range(5)], "Traeth Afallon Holiday Park", surface="gravel")
        self.joins -= {self.cell(p) for k in range(5) for p in land.points_along([(px - 105, py + k * 34), (px + 105, py + k * 34)], 5)[0]} | {self.cell(p) for p in land.points_along([(px - 105, py), (px - 105, py + 136)], 5)[0]}
        self.route("service", (px - 105, py + 68), None, "Holiday Lane", surface="gravel")
        qx, qy = self.dry((-2900.0, -950.0))
        self.add({"natural": "scree", "name": "Chwarel y Cawr"}, self.blob(qx + 90, qy + 120, 130, 95, 84))
        self.near_road((qx, qy), "industrial", 30, 16, 8.0, "Chwarel y Cawr")
        for k, line in enumerate(land.PIERS):
            self.road("path", line, ("Morglawdd y Gorllewin", "Morglawdd y Dwyrain", "Cei Aberwen", "Cei Bach", "Cei Wylan")[k])
            if k in (0, 2, 4):
                self.add({"building": "lighthouse", "height": ("11", "", "10", "", "8")[k], "name": ("Porth Light", "", "Aberwen Light", "", "Wylan Light")[k]}, rectangle(*line[-1], 4.4, 4.4, 0.3))

    def near_road(self, p, kind, along, across, height, name):
        """Something with a name by the nearest road to a place, where it fits."""
        for far in range(0, 700, 20):
            for k in range(16):
                q = (p[0] + far * math.cos(k * math.pi / 8), p[1] + far * math.sin(k * math.pi / 8))
                found = [_nearest(q, [(s[0], s[1]), (s[2], s[3])])[0] for s in self.near(q[0] - 30, q[1] - 30, q[0] + 30, q[1] + 30) if s[5] == "road"]
                if found and 9 < min(found) < 26 and self.build(kind, *q, along, across, 0.3, height, name):
                    return
        raise ValueError(f"nowhere for {name}")

    def small_islands(self):
        for k, (name, x, y, r, _) in enumerate(land.ISLETS):
            if k == 0:
                self.light((x, y), "Goleudy'r Morloi", 17.0)
            elif r > 180:
                self.build("cottage", x + 30, y - 25, 10, 7, 0.5, 5.5, f"Bwthyn {name.split()[-1]}")
            self.road("path", [(x + 0.45 * r * math.cos(t), y + 0.45 * r * math.sin(t)) for t in np.linspace(0, 2 * math.pi, 24)], "Llwybr " + name)
            self.add({"natural": "heath"}, self.blob(x, y, 0.62 * r, 0.62 * r, 85 + k))

    def water(self):
        for k, (name, lx, ly, a, b) in enumerate(land.LAKES):
            ring = []
            for t in np.linspace(0, 2 * math.pi, 72, endpoint=False):
                r = 1.0 + 0.10 * math.sin(3 * t + 0.7 + k) + 0.05 * math.sin(5 * t)
                ring.append((lx + a * r * math.cos(t), ly + b * r * math.sin(t)))
            self.add({"natural": "water", "water": "lake", "name": name}, ring + ring[:1])
        # the rivers: a pool to every 30 m of each, each a little lower than the last (still water is all the game draws)
        for (name, lake, _), line in zip(land.RIVERS, land.RIVER_LINES):
            p, _ = land.points_along(line, 10)
            dry = np.nonzero((land.lake_reach(p[:, 0], p[:, 1], lake) > 1.02) & (land.inland(p[:, 0], p[:, 1]) > 25))[0]
            sides, bed = [], land.BEDS[land.RIVER_LINES.index(line)][1]
            cut = [int(dry[0])]
            while cut[-1] + 1 < dry[-1]:
                # (shorter where it falls fast: water lying down a slope isn't drawn)
                k = cut[-1]
                cut.append(next((k + n for n in (3, 2) if k + n <= dry[-1] and bed[k] - bed[k + n] < 1.6), k + 1))
            for k in cut:
                d = p[min(k + 1, len(p) - 1)] - p[max(k - 1, 0)]
                across = np.array([-d[1], d[0]]) / math.hypot(*d) * land.RIVER_HALF
                sides.append((tuple(p[k] + across), tuple(p[k] - across)))
            for (l0, r0), (l1, r1) in zip(sides, sides[1:]):
                self.add({"natural": "water", "water": "river", "name": name}, [l0, r0, r1, l1, l0])

    def blob(self, x, y, a, b, salt, points=44):
        """A rough round outline: a wood's, a marsh's, a village's."""
        t = np.linspace(0, 2 * math.pi, points, endpoint=False)
        r = 1.0 + 0.30 * land.noise(x + a * 1.6 * np.cos(t), y + b * 1.6 * np.sin(t), max(a, b) * 0.8, salt)
        ring = [(float(p), float(q)) for p, q in zip(x + a * r * np.cos(t), y + b * r * np.sin(t))]
        return ring + ring[:1]

    def woods(self):
        self.named_woods = []
        for k, (name, x, y, a, b) in enumerate(FORESTS):
            ring = self.blob(x, y, a, b, 121 + k, 60)
            self.wooded.append(ring)
            self.add({"natural": "wood", "name": name}, ring)
            self.named_woods.append((name, (x, y)))
        names = iter(WOODS)
        for i in range(-10, 11):
            for j in range(-6, 7):
                if self.chance(i, j, 211) > 0.55:
                    continue
                x, y = 600.0 * (i + 0.8 * self.chance(i, j, 212) - 0.4), 600.0 * (j + 0.8 * self.chance(i, j, 213) - 0.4)
                a, b = 80 + 190 * self.chance(i, j, 214) ** 1.6, 70 + 120 * self.chance(i, j, 215) ** 1.4
                jj, ii = self.cell((x, y))
                if not (0 <= jj < self.gd.shape[0] and 0 <= ii < self.gd.shape[1]) or self.gd[jj, ii] < a + 60 or not 8 < self.gh[jj, ii] < 330 or self.taken(x, y, a * 0.8) or self.glake[jj, ii] < 1.35 or _nearest((x, y), self.golf)[0] < a or any(math.dist((x, y), f) < a + 40 for f in self.farmyards) or any(math.hypot((x - f[1]) / (f[3] + a), (y - f[2]) / (f[4] + b)) < 0.9 for f in FORESTS):
                    continue
                ring = self.blob(x, y, a, b, 31 + len(self.wooded))
                self.wooded.append(ring)
                name = next(names, None)
                self.add({"natural": "wood", **({"name": name} if name else {})}, ring)
                if name:
                    self.named_woods.append((name, (x, y)))
        for k, (name, mx, my, reach, _) in enumerate(land.MOUNTAINS):
            self.add({"natural": "heath", "name": name}, self.blob(mx, my, 0.62 * reach, 0.56 * reach, 41 + k, 72))
            self.add({"natural": "scree"}, self.blob(mx + 0.09 * reach, my - 0.12 * reach, 0.08 * reach, 0.05 * reach, 61 + k))
        for k, (_, hx, hy, reach, _) in enumerate(land.HILLS):
            self.add({"natural": "scrub" if k % 3 == 1 else "heath"}, self.blob(hx, hy, 0.3 * reach, 0.26 * reach, 51 + k))
        for k, (name, line) in enumerate(zip(("Morfa'r Pair", "Morfa Wen", "Morfa Siddi", "Morfa Wylan"), land.RIVER_LINES)):
            p = land.points_along(line, 10)[0]
            q = p[np.nonzero(land.inland(p[:, 0], p[:, 1]) > 330)[0][-1]]
            self.add({"natural": "wetland", "name": name}, self.blob(float(q[0]) + 70, float(q[1]), 85, 110, 71 + k))

    def fields(self):
        """Fields wherever it's level and free, hedged; the hedges stop for whatever crosses them."""
        from .made import _inside

        free = (self.gd > 95) & (self.gh < 185) & (self.glake > 1.25) & ~self.built_up
        xx, yy = np.meshgrid(self.gx, self.gy)
        for _, x, y, *_ in VILLAGES:
            free &= np.hypot(xx - x, yy - y) > 190
        free &= np.hypot(xx - land.CASTLE[0], yy - land.CASTLE[1]) > 170
        (ax, ay), (bx, _) = land.RUNWAY
        free &= ~((xx > ax - 60) & (xx < bx + 60) & (np.abs(yy - ay + 50) < 140))
        for town in land.TOWNS:
            if "works" in LAYOUTS[town]:
                u, v = town.of(xx, yy)
                free &= ~((u * LAYOUTS[town]["works"][0] > 0) & (np.abs(u) < town.half + 200) & (np.abs(v - 50) < 90))
        for ring in (*self.wooded, self.golf):
            free &= ~_inside(ring, self.gx, self.gy)
        for _, x, y, r, _ in land.ISLETS:
            free &= np.hypot(xx - x, yy - y) > 1.7 * r

        turn = math.radians(-14)
        c, s = math.cos(turn), math.sin(turn)
        wide, deep = 136.0, 102.0
        ii, jj = np.meshgrid(np.arange(-62, 64), np.arange(-60, 62), indexing="ij")
        u, v = ii * wide, jj * deep
        # (its corners pulled about, so it isn't graph paper; and the pattern bent, so no hedge runs dead straight for miles)
        u, v = u + 40 * land.noise(u, v, 330, 71) + 420 * land.noise(u, v, 2300, 73), v + 34 * land.noise(u, v, 330, 72) + 420 * land.noise(u, v, 2300, 74)
        px, py = u * c - v * s, u * s + v * c
        kept = {}
        for i in range(ii.shape[0] - 1):
            for j in range(ii.shape[1] - 1):
                ring = [(float(px[p]), float(py[p])) for p in ((i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1))]
                mx, my = sum(p[0] for p in ring) / 4, sum(p[1] for p in ring) / 4
                jm, im = self.cell((mx, my))
                if not (6 < jm < free.shape[0] - 6 and 6 < im < free.shape[1] - 6) or not free[jm, im]:
                    continue
                inner = [self.cell((ring[0][0] + (ring[1][0] - ring[0][0]) * a + (ring[3][0] - ring[0][0]) * b, ring[0][1] + (ring[1][1] - ring[0][1]) * a + (ring[3][1] - ring[0][1]) * b)) for a in (0, 0.25, 0.5, 0.75, 1) for b in (0, 0.25, 0.5, 0.75, 1)]
                at = tuple(np.array(inner).T)
                if free[at].mean() < 0.93 or np.ptp(self.gh[at]) > 24 or self.chance(i, j, 231) < 0.05 + 0.25 * float(land.smooth(90, 170, self.gh[jm, im])):
                    continue
                kept[i, j] = ring
        # (some two fields together, one way or the other; and more under the plough where it's low)
        joined = {}
        for i, j in kept:
            lot = self.chance(i, j, 232)
            other = (i + 1, j) if lot < 0.2 else (i, j + 1) if lot < 0.42 else None
            if other in kept and (i, j) not in joined and other not in joined:
                joined[i, j], joined[other] = other, (i, j)
        for (i, j), ring in kept.items():
            same = min((i, j), joined.get((i, j), (i, j)))
            plough = self.chance(*same, 233) < 0.62 - 0.5 * float(land.smooth(20, 110, self.gh[self.cell(ring[0])])) + 0.3 * float(land.noise(*ring[0], 900, 75))
            self.add({"landuse": "farmland" if plough else "meadow"}, ring + ring[:1])
            for k, other in ((0, (i, j - 1)), (1, (i + 1, j)), (2, (i, j + 1)), (3, (i - 1, j))):
                if joined.get((i, j)) == other:
                    continue
                if other in kept and k in (1, 2):
                    continue  # (one hedge between two fields, not two)
                a, b = ring[k], ring[(k + 1) % 4]
                high = self.gh[self.cell(a)] > 95
                self.hedge(a, b, "hedge" if (i + 2 * j + k) % 5 and not high else "wall")

    def hedge(self, a, b, kind):
        n = max(2, math.ceil(math.dist(a, b) / 4))
        near = [(s, 5.0 + 3.5 if s[5] == "rail" else 14.0 + 3.5 if s[5] == "river" else s[4] + 3.5) for s in self.near(min(a[0], b[0]) - 18, min(a[1], b[1]) - 18, max(a[0], b[0]) + 18, max(a[1], b[1]) + 18)]
        yards = [f for f in self.farmyards if _nearest(f, [a, b])[0] < 48]
        run, gate = [], n // 2
        for k in range(n + 1):
            p = (a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n)
            free = k != gate and all(_nearest(p, [s[:2], s[2:4]])[0] > keep for s, keep in near) and not any(math.dist(p, f) < 48 for f in yards)
            if free:
                run.append(p)
            if (not free or k == n) and run:
                if len(run) > 2:
                    self.add({"barrier": kind}, [run[0], run[-1]])
                run = []

    def shore(self):
        """The beaches: the ground from the tide's edge to the grass, a stretch at a time, where the coast is no cliff."""
        def edge(angle, depth):
            c, s = math.cos(angle), math.sin(angle)
            r = np.arange(1500.0, 6900.0, 4.0)
            d = land.inland(r * c, r * s)
            on = np.nonzero(d > depth)[0]
            # (the big island's own shore: the last place before the first stretch of open sea)
            sea = np.nonzero(d < -25)[0]
            on = on[on < sea[0]] if sea.size else on
            return float(r[on[-1]] * c), float(r[on[-1]] * s)

        names = iter(("Traeth y Gorllewin", "Porth Sands", "Traeth Bach", "Traeth Coch Bach", "Whistling Sands Afallon", "Traeth y Gwylanod", "Cockle Strand", "Traeth y Gwin", "Smuggler's Beach", "Traeth yr Ogof"))
        step = 4
        self.beaches = []
        for start in range(150, 510, step):
            angles = [math.radians(t) for t in np.linspace(start, start + step, 14)]
            low = [edge(t, -20) for t in angles]
            x, y = low[7]
            if float(land.cliffs(x, y)) > 0.35 or max(math.dist(p, q) for p, q in zip(low, low[1:])) > 260:
                continue
            ring = low + [edge(t, 62) for t in reversed(angles)]
            name = next(names, None) if len(self.beaches) % 4 == 1 else None
            self.beaches.append((name, (x, y)))
            self.add({"natural": "beach", "surface": "sand", **({"name": name} if name else {})}, ring + ring[:1])

    def railway(self):
        line = [tuple(map(float, p)) for p in land.points_along(land.RAIL_LINE, 15)[0]]
        spans = []
        for river in land.RIVER_LINES:
            over = [k for k, p in enumerate(line) if _nearest(p, river)[0] < 34]
            if over:
                spans.append((over[0] - 1, over[-1] + 1, "bridge", None))
        # the passing loops: a second road beside the first, in and out of it at the same two points
        for town in (land.PORTH, land.SIDDI):
            middle = min(range(len(line)), key=lambda k: math.dist(line[k], town.at(0, town.high + land.RAIL_BACK)))
            a, b = middle - 9, middle + 9
            aside = []
            for k in range(a, b + 1):
                dx, dy = line[k + 1][0] - line[k - 1][0], line[k + 1][1] - line[k - 1][1]
                out = 4.2 * float(land.smooth(0, 3, min(k - a, b - k)))
                aside.append((line[k][0] - dy / math.hypot(dx, dy) * out, line[k][1] + dx / math.hypot(dx, dy) * out))
            aside[0], aside[-1] = line[a], line[b]
            spans.append((a, b, "loop", aside))
        self.rails, at = [], 0
        for a, b, kind, aside in sorted(spans, key=lambda s: s[0]):
            assert a > at, "a loop on a bridge"
            self.rails.append({"points": line[at : a + 1]})
            if kind == "bridge":
                self.rails.append({"points": line[a : b + 1], "bridge": True})
            else:
                self.rails += [{"points": line[a : b + 1], "ref": "Up Loop"}, {"points": aside, "ref": "Down Loop"}]
            at = b
        self.rails.append({"points": line[at:]})
        self.stations, self.platforms = [], []
        (bx, by) = land.RUNWAY[1]
        stops = [("Aberwen", land.ABERWEN.at(0, land.ABERWEN.high + 62)), ("Afallon Airfield", (bx - 250, by + 290)), ("Morfa Bach", (-1500.0, -2620.0)), ("Porth Afallon", land.PORTH.at(0, land.PORTH.high + 62)), ("Traeth y Gwin", (2700.0, -2440.0)),
                 ("Siddi", land.SIDDI.at(0, land.SIDDI.high + 62)), ("Pentre Siddi", (5250.0, 400.0)), ("Porth Wylan", land.WYLAN.at(0, land.WYLAN.high + 62))]
        for name, near in stops:
            k = min(max(min(range(len(line)), key=lambda q: math.dist(line[q], near)), 5), len(line) - 6)
            self.stations.append({"name": name, "point": line[k]})
            side = []
            for q in range(k - 4, k + 5):
                dx, dy = line[q + 1][0] - line[q - 1][0], line[q + 1][1] - line[q - 1][1]
                nx, ny = dy / math.hypot(dx, dy), -dx / math.hypot(dx, dy)
                side.append(((line[q][0] + nx * 1.7, line[q][1] + ny * 1.7), (line[q][0] + nx * 4.7, line[q][1] + ny * 4.7)))
            ring = [s[0] for s in side] + [s[1] for s in reversed(side)]
            self.platforms.append({"points": ring + ring[:1]})
        self.crossings = []
        for a, b in zip(line, line[1:]):
            for s in sorted(t for t in self.near(min(a[0], b[0]), min(a[1], b[1]), max(a[0], b[0]), max(a[1], b[1])) if t[5] in ("road", "path")):
                if (p := _crossing(s[:2], s[2:4], a, b)) and all(math.dist(p, q) > 6 for q in self.crossings):
                    self.crossings.append(p)

    def names(self):
        middle = lambda line: line[len(line) // 2]
        self.places = [
            *((t.name, "town" if t is not land.WYLAN else "village", (t.x, t.y)) for t in land.TOWNS), *((v[0], "village", v[1:3]) for v in VILLAGES), *((m[0], "peak", m[1:3]) for m in (*land.MOUNTAINS, *land.HILLS)),
            *((k[0], "water", k[1:3]) for k in land.LAKES), *((r[0], "river", middle(line)) for r, line in zip(land.RIVERS, land.RIVER_LINES)), *((name, "wood", p) for name, p in self.named_woods),
            *((name, "bay", p) for name, p in self.beaches if name), ("Caer Siddi", "landmark", land.CASTLE[:2]), ("Trwyn Siddi", "cape", (land.CASTLE[0] + 330, land.CASTLE[1])), ("Trwyn y Wylan", "cape", (4500.0, 3050.0)),
            ("Ynys Afallon", "island", (0.0, 0.0)), *((n[0], "islet", n[1:3]) for n in land.ISLETS if n[0] != "Yr Efeilliaid"), ("Yr Efeilliaid", "islet", (6480.0, 1760.0)),
        ]


STEPS = tuple((dj, di, math.hypot(dj, di) * CELL) for dj, di in ((0, 1), (0, -1), (1, 0), (-1, 0), (1, 1), (1, -1), (-1, 1), (-1, -1), (1, 2), (2, 1), (-1, 2), (-2, 1), (1, -2), (2, -1), (-1, -2), (-2, -1)))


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
