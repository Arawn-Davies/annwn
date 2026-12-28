"""The rasters of a made-up region, worked out instead of downloaded: a source whose url is "made:<its osm.json>".

Its checksum is of what makes it (the code, and the snapshot whose buildings stand in the surface), not of its pixels:
the last bit of a sine isn't the same on every machine, and a height a hair different is still the same island."""

import functools
import hashlib
import json
import math
from pathlib import Path

import numpy as np

from . import island_land as land

CASTLE_WALL = 11.0  # metres: the castle's walls over its yard
CASTLE_TOWER = 16.0
STEP = {"dtm": 1, "dsm": 1, "terrain50": 50}


def checksum(kind: str, snapshot: Path) -> str:
    h = hashlib.sha256(kind.encode())
    for path in (Path(land.__file__), Path(__file__), *([snapshot] if kind == "dsm" else [])):
        h.update(path.read_bytes().replace(b"\r\n", b"\n"))
    return h.hexdigest()


def cells(kind: str):
    """The middles of a raster's cells: its columns west to east, its rows north to south."""
    s = STEP[kind]
    return np.arange(-land.HALF_E + s / 2, land.HALF_E, s), np.arange(land.HALF_N - s / 2, -land.HALF_N, -s)


def _inside(ring, x, y):
    odd = np.zeros((y.size, x.size), dtype=bool)
    for (x1, y1), (x2, y2) in zip(ring, ring[1:]):
        if y1 != y2:
            rows = (y1 > y) != (y2 > y)
            odd ^= rows[:, None] & (x[None, :] < (x1 + (y - y1) * (x2 - x1) / (y2 - y1))[:, None])
    return odd


def stand_up(ground, x, y, ways, origin):
    """The surface: the ground with the buildings on it, the castle, and the woods' crowns."""
    out = ground.copy()
    for way in ways:
        tags = way["tags"]
        kind = "building" if "building" in tags else "castle" if tags.get("historic") == "castle" else "wood" if tags.get("natural") == "wood" else None
        if kind is None:
            continue
        ring = [(e - origin[0], n - origin[1]) for e, n in way["points"]]
        xs, ys = [p[0] for p in ring], [p[1] for p in ring]
        pad = 8 if kind == "castle" else 1
        i0, i1 = np.searchsorted(x, [min(xs) - pad, max(xs) + pad])
        j0, j1 = np.searchsorted(-y, [-max(ys) - pad, -min(ys) + pad])
        if i0 >= i1 or j0 >= j1:
            continue
        part, under, px, py = out[j0:j1, i0:i1], ground[j0:j1, i0:i1], x[i0:i1], y[j0:j1]
        within = _inside(ring, px, py)
        if kind == "building":
            if within.any():
                part[within] = np.median(under[within]) + float(tags["height"])
        elif kind == "wood":
            xx, yy = np.meshgrid(px, py)
            crowns = 9.0 + 4.0 * land.noise(xx, yy, 60, 91) + 2.0 * land.noise(xx, yy, 14, 92)
            part[within] = np.maximum(part, under + crowns)[within]
        else:
            _castle(part, under, within, ring, px, py)
    return out


def _castle(part, under, within, ring, px, py):
    """Eight walls, a round tower at every corner, a gate in the west one, and a keep in the yard."""
    xx, yy = np.meshgrid(px, py)
    cx, cy = sum(p[0] for p in ring[:-1]) / (len(ring) - 1), sum(p[1] for p in ring[:-1]) / (len(ring) - 1)
    yard = float(np.median(under[within]))
    far, _ = land.distance_to(ring, [0.0] * len(ring), px, py, 40.0)
    wall = within & (far < 3.2)
    gate = (np.abs(yy - cy) < 2.4) & (xx < cx)
    part[wall & ~gate] = yard + CASTLE_WALL
    for x, y in ring[:-1]:
        # (each tower stood in from its corner, so the whole of it is inside the outline)
        k = 1 - 5.6 / math.hypot(x - cx, y - cy)
        part[within & (np.hypot(xx - cx - (x - cx) * k, yy - cy - (y - cy) * k) < 5.2)] = yard + CASTLE_TOWER
    keep = (np.abs(xx - cx - 9) < 6.5) & (np.abs(yy - cy) < 6.5)
    part[keep] = yard + CASTLE_TOWER + 5
    part[keep & (np.abs(xx - cx - 9) < 4) & (np.abs(yy - cy) < 4)] = yard + CASTLE_TOWER + 2


@functools.lru_cache(maxsize=1)
def ground_of(step: int) -> np.ndarray:
    """The bare ground at a raster's spacing, kept: the two 1 m ones both start from it, and it's most of the work."""
    ground = land.land(*cells(next(kind for kind, s in STEP.items() if s == step)))
    ground.flags.writeable = False
    return ground


def heights(kind: str, snapshot: Path) -> np.ndarray:
    """One raster's heights, north row first."""
    x, y = cells(kind)
    ground = ground_of(STEP[kind])
    if kind == "terrain50":
        return np.where(ground < 0.6, 0.0, ground).astype(np.float32)  # (the sea flat, as the survey's own has it)
    if kind == "dsm":
        from .island import ORIGIN_E, ORIGIN_N

        ways = json.loads(Path(snapshot).read_text(encoding="utf-8"))["ways"]
        ground = stand_up(ground, x, y, ways, (ORIGIN_E, ORIGIN_N))
    return ground.astype(np.float32)


def make(source, cache_dir: Path) -> Path:
    """The source's raster as a GeoTIFF in the cache, made if it isn't there, or was made by other code."""
    from osgeo import gdal, osr

    from .fetch import ChecksumError
    from .island import ORIGIN_E, ORIGIN_N

    snapshot = Path(source.url[len("made:") :])
    want = checksum(source.kind, snapshot)
    if want != source.sha256:
        raise ChecksumError(f"source {source.name}: what makes it has changed since it was listed ({want}): run `python -m ardudwy_pipeline.island`")
    cache_dir.mkdir(parents=True, exist_ok=True)
    dest = cache_dir / f"{source.name}-{want[:12]}.tif"
    if dest.exists():
        return dest
    values = heights(source.kind, snapshot)
    step = STEP[source.kind]
    part = dest.with_name(f".{dest.name}.part")
    ds = gdal.GetDriverByName("GTiff").Create(str(part), values.shape[1], values.shape[0], 1, gdal.GDT_Float32, ["COMPRESS=DEFLATE", "TILED=YES", "NUM_THREADS=ALL_CPUS"])
    ds.SetGeoTransform((ORIGIN_E - land.HALF_E, step, 0, ORIGIN_N + land.HALF_N, 0, -step))
    srs = osr.SpatialReference()
    srs.ImportFromEPSG(27700)
    ds.SetProjection(srs.ExportToWkt())
    ds.GetRasterBand(1).WriteArray(values)
    ds.FlushCache()
    ds = None
    part.replace(dest)
    return dest
