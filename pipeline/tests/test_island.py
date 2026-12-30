"""The made-up island (island_land.py, island.py, made.py): that its land and what's on it make sense, and that what's
committed is what the build will accept."""

import json
import math
from pathlib import Path

import numpy as np
import pytest

from ardudwy_pipeline import island, island_land as land, made
from ardudwy_pipeline.config import load_config
from ardudwy_pipeline.fetch import load_sources

PACK = Path("regions") / island.ID


@pytest.fixture(scope="module")
def isle():
    return island.Island()


def roads(isle):
    return [w for w in isle.ways if "highway" in w["tags"]]


def test_its_about_seventy_square_kilometres_of_land_in_open_sea(isle):
    h = isle.ground.h
    assert 66 < (h > 0.2).sum() * 16 / 1e6 < 80
    for edge in (h[0], h[-1], h[:, 0], h[:, -1]):
        assert (edge == land.SEA_BED).all()


def test_it_has_mountains_cliffs_and_beaches(isle):
    h = isle.ground.h
    assert 650 < h.max() < 850
    slope = np.hypot(*np.gradient(h, 4))
    assert ((slope > 0.78) & (h > 2)).sum() * 16 > 500_000
    assert ((slope < 0.12) & (h > 0) & (h < 3)).sum() * 16 > 500_000
    for _, x, y, *_ in land.MOUNTAINS:
        assert isle.ground.at(x, y) > 250


def test_the_small_islands_stand_off_the_big_one(isle):
    for _, x, y, r, _ in land.ISLETS:
        assert isle.ground.at(x, y) > 8
        t = np.linspace(0, 2 * math.pi, 90)
        assert (isle.ground.at(x + 1.5 * r * np.cos(t), y + 1.5 * r * np.sin(t)) < 0).all()


def test_every_river_falls_all_the_way_from_its_lake_to_the_sea_in_its_own_bed():
    for (name, lake, _), (p, level) in zip(land.RIVERS, land.BEDS):
        assert (np.diff(level) < 0).all(), name
        assert level[0] < land.LEVELS[lake] and -1.6 < level[-1] < 0.5, name
        out = (land.lake_reach(p[:, 0], p[:, 1], lake) > 1.05) & (land.inland(p[:, 0], p[:, 1]) > 25)
        assert (level[out] < land._shaped(p[out, 0], p[out, 1])).all(), f"{name} is above the land"


def test_the_railway_is_never_steeper_than_a_train_climbs_and_clears_the_rivers():
    p, level = land.RAIL_BED
    assert np.abs(np.diff(level)).max() <= land.RAIL_GRADE * 10.01
    crossed = 0
    for bed, water in land.BEDS:
        gap = np.hypot(p[:, None, 0] - bed[None, :, 0], p[:, None, 1] - bed[None, :, 1])
        k = int(gap.min(axis=1).argmin())
        if gap[k].min() < 10:
            crossed += 1
            assert level[k] - water[gap[k].argmin()] >= 4.5
    assert crossed == 3


def test_the_runway_is_flat(isle):
    (ax, ay), (bx, _) = land.RUNWAY
    h = isle.ground.at(np.linspace(ax, bx, 200), np.full(200, ay))
    assert np.ptp(h) < 0.05


def test_every_road_is_joined_to_the_rest(isle):
    # (by a corner of each in the same place: what the game takes for a junction)
    drivable = [w["points"] for w in roads(isle) if w["tags"]["highway"] != "path"]
    corner = lambda p: (round(p[0], 1), round(p[1], 1))
    corners = [{corner(p) for p in line} for line in drivable]
    reached, todo = {0}, [0]
    while todo:
        k = todo.pop()
        for j, other in enumerate(corners):
            if j not in reached and corners[k] & other:
                reached.add(j)
                todo.append(j)
    assert reached == set(range(len(drivable)))


def test_no_house_stands_on_a_road_the_railway_or_the_water(isle):
    lines = [(w["points"], 1.5) for w in roads(isle)] + [(land.RAIL_LINE, 5.0), *((r, land.RIVER_HALF) for r in land.RIVER_LINES)]
    near = {}
    for line, half in lines:
        for a, c in zip(line, line[1:]):
            for i in range(math.floor(min(a[0], c[0]) / 100) - 1, math.floor(max(a[0], c[0]) / 100) + 2):
                for j in range(math.floor(min(a[1], c[1]) / 100) - 1, math.floor(max(a[1], c[1]) / 100) + 2):
                    near.setdefault((i, j), []).append((a, c, half))
    for b in (w for w in isle.ways if "building" in w["tags"]):
        x, y = np.mean([p[0] for p in b["points"][:-1]]), np.mean([p[1] for p in b["points"][:-1]])
        light = b["tags"]["building"] == "lighthouse"  # (some stand at the ends of the harbours' arms, a path to their doors)
        assert light or (land.lake_reach(x, y) > 1.05 and land.inland(x, y) > 0)
        for a, c, half in near.get((math.floor(x / 100), math.floor(y / 100)), ()):
            assert light or min(island._nearest(p, [a, c])[0] for p in b["points"]) > half, b["tags"]


def test_every_town_has_what_a_town_needs_and_no_two_shops_share_a_name(isle):
    names = [n for _, n in isle.businesses.values()]
    assert len(set(names)) == len(names)
    for town in land.TOWNS:
        here = {isle.businesses[str(w["id"])][0] for w in isle.ways if str(w["id"]) in isle.businesses and float(town.off(*w["points"][0])) < 60}
        assert {"fuel", "pub", "bank", "convenience"} <= here, town.name
        assert sum("building" in w["tags"] and float(town.off(*w["points"][0])) == 0 for w in isle.ways) > 100, town.name


def test_every_pier_stands_out_of_the_sea(isle):
    for line in land.PIERS:
        for x, y in land.points_along(line, 20)[0]:
            assert float(land.land(np.array([x]), np.array([y]))[0, 0]) > 3
        assert land.inland(*line[-1]) < -40


def test_the_towns_have_the_places_a_game_needs(isle):
    trades = [t for t, _ in isle.businesses.values()]
    assert len(trades) > 250
    assert {"bank", "supermarket", "fuel", "fast_food", "jewelry", "pawnbroker", "alcohol", "car_repair", "car", "pub"} <= set(trades)
    kinds = {w["tags"].get("building") for w in isle.ways}
    assert {"hospital", "school", "church", "fire_station", "train_station", "hangar", "farm", "barn"} <= kinds


def test_the_railway_calls_at_eight_stations_on_one_line(isle):
    from ardudwy_pipeline.railway import build_railway

    cfg = load_config(PACK / "region.toml")
    out = build_railway(island.snapshots(isle)["osm/osm-railway.json"], cfg)
    assert [s["name"] for s in out["stations"]] and len(out["stations"]) == 8
    assert len(out["loops"]) == 2 and len(out["bridges"]) == 3 and out["branches"] == []


def test_the_ground_is_the_same_to_the_bit_over_one_core_or_many():
    x, y = np.arange(256.5, 1556.0), np.arange(-2700.5, -3900.0, -1)
    one = land.land(x, y, workers=1)
    assert (one > 0.2).any() and (one < 0).any()  # (coast, so there's land and sea in it)
    np.testing.assert_array_equal(one, land.land(x, y, workers=3))


def test_the_bare_ground_is_worked_out_once_for_both_its_rasters(monkeypatch):
    asked = []
    real = land.land
    monkeypatch.setattr(land, "land", lambda x, y: asked.append(1) or real(x, y))
    monkeypatch.setattr(made, "cells", lambda kind: (np.arange(-300.5, 300.0), np.arange(-2200.5, -2800.0, -1)))
    made.ground_of.cache_clear()
    try:
        bare, stood = made.heights("dtm", PACK / "osm" / "osm.json"), made.heights("dsm", PACK / "osm" / "osm.json")
        assert len(asked) == 1
        assert (stood >= bare).all() and (stood > bare).any()
        np.testing.assert_array_equal(bare, made.heights("dtm", PACK / "osm" / "osm.json"))  # (what stands on it isn't left on it)
    finally:
        made.ground_of.cache_clear()


def test_buildings_the_castle_and_the_woods_stand_up_from_the_ground():
    x, y = np.arange(-60.0, 60.0), np.arange(60.0, -60.0, -1)
    ground = np.full((y.size, x.size), 10.0)
    ring = lambda cx, r: [[cx + r * math.cos(t) + 1000, r * math.sin(t) + 2000] for t in np.radians([22.5 + 45 * k for k in range(8)] + [22.5])]
    ways = [{"tags": {"building": "house", "height": "7"}, "points": [[950, 1990], [960, 1990], [960, 2000], [950, 2000], [950, 1990]]}, {"tags": {"historic": "castle"}, "points": ring(10, 34)}]
    up = made.stand_up(ground, x, y, ways, (1000, 2000))
    at = lambda e, n: up[int(60 - n), int(e + 60)]
    assert at(-45, -5) == 17.0 and at(-55, 40) == 10.0
    assert up.max() == 10 + made.CASTLE_TOWER + 5
    assert at(10 + 31, 0) == 10 + made.CASTLE_WALL and at(10 - 31, 0) == 10.0  # (a wall; the gate)
    assert at(-5, 15) == 10.0  # (the yard)


def test_whats_committed_is_what_this_code_makes():
    # (what's listed is checked by its making, not its pixels: made.py)
    sources = load_sources(PACK / "sources.toml")
    assert [s.kind for s in sources] == ["dtm", "dsm", "terrain50", "osm"]
    for s in sources[:3]:
        assert s.sha256 == made.checksum(s.kind, PACK / "osm" / "osm.json"), "run python -m ardudwy_pipeline.island"


def test_the_snapshot_covers_the_tiles_and_nothing_in_it_is_a_maps():
    from ardudwy_pipeline.osm import load_snapshot
    from ardudwy_pipeline.roads import build_roads

    snap = load_snapshot(PACK / "osm" / "osm.json")
    assert len(build_roads(snap, load_config(PACK / "region.toml"))) > 200
    assert all(island.FIRST_ID < w["id"] < 10**12 for w in snap["ways"])
    listed = json.loads((PACK / "businesses.json").read_text(encoding="utf-8"))
    assert set(listed) <= {str(w["id"]) for w in snap["ways"]}
