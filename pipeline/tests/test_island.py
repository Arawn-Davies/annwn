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


def test_its_about_ten_square_kilometres_of_land_in_open_sea(isle):
    h = isle.ground.h
    assert 9.5 < (h > 0.2).sum() * 16 / 1e6 < 11.5
    for edge in (h[0], h[-1], h[:, 0], h[:, -1]):
        assert (edge == land.SEA_BED).all()


def test_it_has_a_mountain_cliffs_and_beaches(isle):
    h = isle.ground.h
    assert 350 < h.max() < 480
    slope = np.hypot(*np.gradient(h, 4))
    assert ((slope > 0.78) & (h > 2)).sum() * 16 > 100_000
    assert ((slope < 0.12) & (h > 0) & (h < 3)).sum() * 16 > 100_000


def test_the_river_falls_all_the_way_from_the_lake_to_the_sea():
    _, level = land.river_bed()
    assert (np.diff(level) < 0).all()
    assert level[0] < land.LAKE[4] and abs(level[-1]) < 0.5


def test_the_railway_is_never_steeper_than_a_train_climbs_and_clears_the_river():
    p, level = land.rail_level()
    assert np.abs(np.diff(level)).max() <= land.RAIL_GRADE * 10.01
    bed, water = land.river_bed()
    gap = np.hypot(p[:, None, 0] - bed[None, :, 0], p[:, None, 1] - bed[None, :, 1])
    k = int(gap.min(axis=1).argmin())
    assert level[k] - water[gap[k].argmin()] >= 4.9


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
    lines = [(w["points"], 1.5) for w in roads(isle)] + [(land.RAIL_LINE, 5.0), (land.RIVER_LINE, land.RIVER_HALF)]
    for b in (w for w in isle.ways if "building" in w["tags"]):
        x, y = np.mean([p[0] for p in b["points"][:-1]]), np.mean([p[1] for p in b["points"][:-1]])
        assert land.lake_reach(x, y) > 1.05 and land.inland(x, y) > 0
        for line, half in lines:
            assert min(island._nearest(p, line)[0] for p in b["points"]) > half, b["tags"]


def test_the_town_has_the_places_a_game_needs(isle):
    trades = [t for t, _ in isle.businesses.values()]
    assert len(trades) > 50
    assert {"bank", "supermarket", "fuel", "fast_food", "jewelry", "pawnbroker", "alcohol", "car_repair", "car", "pub"} <= set(trades)
    kinds = {w["tags"].get("building") for w in isle.ways}
    assert {"hospital", "school", "church", "fire_station", "train_station", "hangar", "farm", "barn"} <= kinds


def test_the_railway_calls_at_four_stations_on_one_line(isle):
    from ardudwy_pipeline.railway import build_railway

    cfg = load_config(PACK / "region.toml")
    out = build_railway(island.snapshots(isle)["osm/osm-railway.json"], cfg)
    assert [s["name"] for s in out["stations"]] and len(out["stations"]) == 4
    assert len(out["loops"]) == 1 and len(out["bridges"]) == 1 and out["branches"] == []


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
    assert len(build_roads(snap, load_config(PACK / "region.toml"))) > 40
    assert all(island.FIRST_ID < w["id"] < 10**12 for w in snap["ways"])
    listed = json.loads((PACK / "businesses.json").read_text(encoding="utf-8"))
    assert set(listed) <= {str(w["id"]) for w in snap["ways"]}
