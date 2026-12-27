"""
The joints of the player's hands: MakeHuman's own (the little cubes in HM08 that mark them, CC0), put into the body that
make_body.py made, and how far each point of a hand goes with each.

    docker run --rm -v <makehuman checkout>/makehuman/data:/mh:ro -v $PWD:/w ardudwy-pipeline:latest \
        python -I /w/scripts/body/make_hands.py /mh /w

adds to src/npc/body.json (read by src/npc/body.ts):
  * `at.<shape>.fingers`: thumb to little finger, four places each: its knuckle, its two joints and its tip;
  * `hand`: the half's points that go with the hand at all: which, how much with the hand (the rest is the forearm's), and
    of that, how much with up to three of its fifteen finger bones (1 to 15: three to a finger, thumb first).
Run it after make_body.py. It finds the hand's points by how they're joined up, so it needs nothing but both files.
"""
import base64, json, sys
from collections import Counter
import numpy as np

MH, REPO = sys.argv[1].rstrip("/") + "/", sys.argv[2].rstrip("/") + "/"
HIP, FOREARM = 0.9, 3


def load():
    v, body, cubes, g = [], [], {}, None
    for l in open(MH + "3dobjs/base.obj"):
        if l.startswith("v "): v.append([float(x) for x in l.split()[1:4]])
        elif l.startswith("g "): g = l.split()[1]
        elif l.startswith("f "):
            f = [int(t.split("/")[0]) - 1 for t in l.split()[1:]]
            if g == "body": body.append(f)
            elif g.startswith("joint-l-finger") or g == "joint-l-hand": cubes.setdefault(g[8:], set()).update(f)
    v = np.array(v)
    return v, np.array(body), {k: v[sorted(s)].mean(0) for k, s in cubes.items()}


def smooth(t): t = np.clip(t, 0, 1); return t * t * (3 - 2 * t)
def unit(a): return a / np.linalg.norm(a, axis=-1, keepdims=True)


def off(p, a, b):
    """How far each point is from the line a to b."""
    d = b - a; t = np.clip((p - a) @ d / (d @ d), 0, 1)
    return np.linalg.norm(p - a - t[:, None] * d, axis=1)


def main():
    base, body, cubes = load()
    out = json.load(open(REPO + "src/npc/body.json"))
    dec = lambda s, t: np.frombuffer(base64.b64decode(s), t)
    enc = lambda a, t: base64.b64encode(np.ascontiguousarray(a).astype(t).tobytes()).decode()
    quad = dec(out["quad"], "<u2").reshape(-1, 4).astype(int)
    weight = dec(out["weight"], "u1").reshape(-1, len(out["joints"])) / 255
    shapes = {k: dec(s, "<i2").reshape(-1, 3) / 20000 + [0, HIP, 0] for k, s in out["shape"].items()}
    # our points were numbered in the base mesh's order: over the hand they're its own, so many on
    arm = quad[(weight[quad][:, :, FOREARM] > 0.8).all(1)]
    sides = {}
    for f in body[base[body][:, :, 0].mean(1) > 0]: sides.setdefault(tuple(f[1:] - f[0]), []).append(f[0])
    on = Counter(b - f[0] for f in arm for b in sides.get(tuple(f[1:] - f[0]), ())).most_common(1)[0][0]
    known = set(map(tuple, body))
    ours = np.unique(np.array([f for f in arm if tuple(f + on) in known]))
    ours = ours[shapes["male Regular"][ours][:, 1] < out["at"]["male Regular"]["wrist"][1]]
    print("hand points", len(ours), "each", on, "on from ours in the base mesh")

    names = [[f"finger-{f}-{j}" for j in (1, 2, 3, 4)] for f in (1, 2, 3, 4, 5)]
    marks = np.array([[cubes[n] for n in f] for f in names])
    P = np.c_[base[ours + on], np.ones(len(ours))]
    for shape, p in shapes.items():
        M, *_ = np.linalg.lstsq(P, p[ours], rcond=None)
        worst = np.linalg.norm(P @ M - p[ours], axis=1)
        place = np.c_[marks.reshape(-1, 3), np.ones(20)] @ M
        wrist = np.r_[cubes["hand"], 1] @ M
        out["at"][shape]["fingers"] = place.reshape(5, 4, 3).round(4).tolist()
        print(f"{shape:16} fits to {np.median(worst) * 1000:.1f} mm (worst {worst.max() * 1000:.1f}); wrist {np.linalg.norm(wrist - out['at'][shape]['wrist']) * 1000:.1f} mm from ours")

    # who moves with what, worked out once, on one of them: the same points in all
    p, at = shapes["male Regular"], out["at"]["male Regular"]
    J, wrist, elbow = np.array(at["fingers"]), np.array(at["wrist"]), np.array(at["elbow"])
    along = (p - wrist) @ unit(wrist - elbow)
    hand = smooth((along + 0.016) / 0.032) * (weight[:, FOREARM] > 0.5)
    pts = np.where(hand > 0.004)[0]; q = p[pts]
    # near which finger, or which of the palm's own bones (shared out over a few millimetres, for the webs between)
    near = np.stack([np.min([off(q, J[f, k], J[f, k + 1]) for k in range(3)], 0) for f in range(5)]
                    + [np.min([off(q, wrist + 0.1 * (J[f, 0] - wrist), J[f, 0]) for f in range(1, 5)], 0)], 1)
    near[:, 0] += 0.002
    soft = np.exp(-(near - near.min(1, keepdims=True)) / 0.0035); soft[soft < 0.02] = 0; soft /= soft.sum(1, keepdims=True)
    much = np.zeros((len(pts), 16))
    much[:, 0] = soft[:, 5]
    for f in range(5):
        d = unit(J[f, 1:] - J[f, :-1])
        ways = [unit(d[0] + unit(J[f, 0] - wrist)), unit(d[0] + d[1]), unit(d[1] + d[2])]
        half = (0.013, 0.008, 0.006) if f == 0 else (0.009, 0.0065, 0.005)
        s = [smooth(((q - J[f, k]) @ ways[k] + half[k]) / (2 * half[k])) for k in range(3)]
        s[1] = np.minimum(s[1], s[0]); s[2] = np.minimum(s[2], s[1])
        for bone, share in ((0, 1 - s[0]), (3 * f + 1, s[0] - s[1]), (3 * f + 2, s[1] - s[2]), (3 * f + 3, s[2])): much[:, bone] += soft[:, f] * share
    best = np.argsort(-much[:, 1:], 1)[:, :3] + 1
    share = np.take_along_axis(much, best, 1)
    lost = 1 - much[:, 0] - share.sum(1)
    print("points with the hand", len(pts), "; most left out of any's three finger bones", lost.max().round(3))
    byte = np.round(share * 255).astype(int)
    out["hand"] = {"point": enc(pts, "<u2"), "much": enc(np.round(hand[pts] * 255), "u1"), "bone": enc(np.where(byte > 0, best, 0), "u1"), "share": enc(byte, "u1")}
    json.dump(out, open(REPO + "src/npc/body.json", "w"), separators=(",", ":"))


main()
