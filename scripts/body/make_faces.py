"""
The shapes a face can be given: ten ready-made ones for each sex, and what each slider does (src/npc/appearance.ts).
From MakeHuman's HM08 mesh and its targets (CC0; LICENSES/MakeHuman.md).

    docker run --rm --network none -v <makehuman checkout>/makehuman/data:/mh:ro -v <its modelling targets>:/tg:ro \
        -v $PWD:/w ardudwy-pipeline:latest python /w/scripts/body/make_faces.py /mh /tg /w

writes src/npc/faces.json (read by src/npc/faceShape.ts): how far each point of the modelled head goes. The painted head
(portraits.json) is that mesh smoothed once, so what it does is this smoothed the same way (body.ts smoothJob). One half
is kept and mirrored when read.
"""
import base64, json, os, sys
import numpy as np

MH, TG, REPO = (a.rstrip("/") + "/" for a in sys.argv[1:4])
HERE = os.path.dirname(os.path.abspath(__file__))
RACES = ("caucasian", "african", "asian")
source = open(HERE + "/make_body.py").read()
ns = {"np": np}
exec(source[source.index("def cc(F, n):"):source.index("def shares(n):")] + source[source.index("HEAD = {"):source.index("NECK_PIVOT")], ns)
cc, HEAD = ns["cc"], ns["HEAD"]

v, faces, g = [], {}, None
for l in open(MH + "3dobjs/base.obj"):
    if l.startswith("v "): v.append([float(x) for x in l.split()[1:4]])
    elif l.startswith("g "): g = l.split()[1]; faces.setdefault(g, [])
    elif l.startswith("f "): faces[g].append([int(t.split("/")[0]) - 1 for t in l.split()[1:]])
V, F = np.array(v), np.array(faces["body"]); N, M = len(V), F.max() + 1
EYE = np.unique(np.array(faces["helper-l-eye"]))


def read(path):
    d = np.zeros((N, 3))
    for l in open(path):
        if l.startswith("#") or not l.strip(): continue
        a = l.split(); d[int(a[0])] = [float(x) for x in a[1:4]]
    return d


def target(name):
    """A modelling target by its name: both sides' at once, where it has two."""
    out, hit = np.zeros((N, 3)), 0
    for part in sorted(os.listdir(TG)):
        for n in (name, "l-" + name, "r-" + name):
            p = f"{TG}{part}/{n}.target"
            if os.path.exists(p): out += read(p); hit += 1
    assert hit, name
    return out


MACRO = {(r, s): read(f"{MH}targets/macrodetails/{r}-{s}-young.target") for r in RACES for s in HEAD}
MEAN = {s: sum(MACRO[r, s] for r in RACES) / 3 for s in HEAD}

# ---- the head's own part of the mesh: every quad the painted heads' points come from
up, _ = cc(F, M)
e = np.sort(np.stack([F, np.roll(F, -1, 1)], 2).reshape(-1, 2), 1)
edges, inv = np.unique(e, axis=0, return_inverse=True); inv = inv.reshape(F.shape); E = len(edges)
portraits = json.load(open(REPO + "src/npc/portraits.json"))
at, painted, worst = {}, {}, 0
for s, (size, (ty, tz)) in HEAD.items():
    fine = up((V + MEAN[s])[:M]) * np.array(size) * [-1, 1, -1] + [0, ty, tz]
    b = base64.b64decode(portraits[s]["head"]); n = int.from_bytes(b[:2], "little")
    p = np.frombuffer(b[2:2 + 9 * n], np.uint8).reshape(n, 9)[:, :6].copy().view("<i2").reshape(n, 3) / 20000
    near = np.where(fine[:, 1] > p[:, 1].min() - 0.05)[0]; best = np.empty(n, int); far = np.empty(n)
    for i in range(0, n, 500):
        d = ((p[i:i + 500, None] - fine[near][None]) ** 2).sum(2); best[i:i + 500] = near[d.argmin(1)]; far[i:i + 500] = np.sqrt(d.min(1))
    print(s, n, "points,", len(set(best)), "of the mesh's; off by", (far.max() * 1000).round(2), "mm at most")
    at[s], painted[s] = best, p
used = np.zeros(M + E + len(F), bool)
for a in at.values(): used[a] = True
quads = F[used[F].any(1) | used[M + inv].any(1) | used[M + E:]]

# its points: those down the middle, the right side's, and the left's in the same order
rest = V + sum(MEAN.values()) / 2
own = np.unique(quads); x = rest[own, 0]
middle, side = own[np.abs(x) < 1e-3], own[x <= -1e-3]
left = own[x >= 1e-3]; twin = np.empty(len(side), int)
for i, k in enumerate(side):
    d = np.abs(rest[left] - rest[k] * [-1, 1, 1]).sum(1); twin[i] = left[d.argmin()]; worst = max(worst, d.min())
assert len(set(twin)) == len(side) == len(left), (len(set(twin)), len(side), len(left))
order = np.concatenate([middle, side, twin]); new = np.full(N, -1); new[order] = np.arange(len(order)); half = len(middle) + len(side)
print("head:", len(order), "points,", len(quads), "quads; its sides differ by", round(worst, 4))
Q = new[quads]
# the smoothed points in the order body.ts makes them in (points, edges as they're first met, quads)
seen, count = {}, len(order)
for q in quads:
    for k in range(4):
        key = tuple(sorted((q[k], q[(k + 1) % 4])))
        if key not in seen: seen[key] = len(seen)
fine_of = {}
for k in own: fine_of[k] = new[k]
index = {tuple(r): i for i, r in enumerate(edges)}
for key, i in seen.items(): fine_of[M + index[key]] = count + i
where = {tuple(q): i for i, q in enumerate(quads)}
for i, q in enumerate(F):
    if tuple(q) in where: fine_of[M + E + i] = count + len(seen) + where[tuple(q)]

EYES = {s: (V + MEAN[s])[EYE] for s in HEAD}


def shape(d, s=None):
    """What's kept of a target: the right half's points, even on both sides, and how the eye goes and grows."""
    ball = EYES[s or "female"]; c = ball.mean(0); r = np.linalg.norm(ball - c, axis=1).mean(); b2 = ball + d[EYE]
    eye = d[EYE].mean(0); grow = np.linalg.norm(b2 - b2.mean(0), axis=1).mean() / r - 1
    a, b = d[order[:half]].copy(), d[np.concatenate([middle, twin])] * [-1, 1, 1]
    a = (a + b) / 2
    most = max(np.abs(a).max(), 1e-9)
    small = np.round(a / most * 127).astype(np.int8); k = np.where(small.any(1))[0].astype("<u2")
    whole = len(k) > half * 0.7
    return {"most": round(float(most), 5), **({} if whole else {"at": base64.b64encode(k.tobytes()).decode()}),
            "by": base64.b64encode((small if whole else small[k]).tobytes()).decode(),
            # (the left eye's, on +x: mirrored for the right)
            "eye": [round(float(t), 4) for t in (*eye, grow)]}


def face(s, how):
    """A ready-made face: its mixture, without where that moves the whole head to or how much bigger it makes it."""
    d = np.zeros((N, 3))
    for k, w in how.items(): d += w * ((MACRO[k, s] - MEAN[s]) if k in RACES else target(k))
    # (measured over the face and skull, above the neck)
    size, (ty, _) = HEAD[s]; body = (V + MEAN[s]); high = body[:, 1] * size[1] + ty
    on = own[high[own] > painted[s][:, 1].min() + 0.1]; c = body[on].mean(0); away = body[on] - c
    grow = (away * d[on]).sum() / (away ** 2).sum(); mean = d[on].mean(0)
    return d - mean - grow * (body - c)


recipes = json.load(open(HERE + "/faces.json"))
sliders = {k: [shape(sum(w * target(t) for t, w in one.items())) for one in both] for k, both in recipes["sliders"].items()}
ready = {s: [shape(face(s, how), s) for how in recipes[s]] for s in HEAD}
raw = lambda a, t: base64.b64encode(np.asarray(a).astype(t).tobytes()).decode()
out = {"points": len(order), "half": half, "middle": len(middle), "quad": raw(Q, "<u2"),
       "heads": {s: {"size": HEAD[s][0], "place": raw([fine_of[k] for k in at[s]], "<u2")} for s in HEAD},
       "sliders": sliders, "faces": ready}
json.dump(out, open(REPO + "src/npc/faces.json", "w"), separators=(",", ":"))
print("faces.json:", os.path.getsize(REPO + "src/npc/faces.json") // 1024, "KB; eyes at", {s: (EYES[s].mean(0) * HEAD[s][0] * [-1, 1, -1] + [0, *HEAD[s][1]]).round(4).tolist() for s in HEAD},
      "round", {s: round(float(np.linalg.norm((EYES[s] - EYES[s].mean(0)) * HEAD[s][0], axis=1).mean()), 4) for s in HEAD})
