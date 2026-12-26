"""Lonely Lids: measure every lid and tub in a floor photo and pair them up.

Runs inside a Daytona sandbox.  usage: python measure.py photo.jpg items.json
items.json is what the vision model saw: [{id, kind: lid|tub|card, round: bool, box: [x0,y0,x1,y1] in 0..1,
corners?: 4 x [x,y] in 0..1, depth?: shallow|medium|deep, open?: bool, hex?: #rrggbb}]
Prints one JSON object on the last line.
"""
import colorsys
import json
import sys

import cv2
import numpy as np
from scipy.optimize import least_squares, linear_sum_assignment

SIDE = 1400          # work at this many pixels on the long side
MAX_COST = 0.25      # above this two rims are simply different sizes
SURE_COST = 0.15     # between the two: worth a try, no promises
DEPTH_CM = {"shallow": 4.0, "medium": 6.5, "deep": 10.0}
TAPER_CM = 1.3       # how much narrower a tub's base is than its rim, per side
MIN_FILL = 0.88      # a traced outline should span this much of the model's box...
MAX_GAP = 0.03       # ...unless it only misses by this fraction of the photo
CLOSE_CALL = 0.05    # runner-up this near the winner: tell the user to try both


def outline(img, box, others):
    """Outer contour of the thing in `box`, traced with GrabCut."""
    H, W = img.shape[:2]
    x0, y0, x1, y1 = box
    bw, bh = x1 - x0, y1 - y0
    m = 0.22 * max(bw, bh)
    X0, Y0 = int(max(0, x0 - m)), int(max(0, y0 - m))
    X1, Y1 = int(min(W, x1 + m)), int(min(H, y1 + m))
    crop = img[Y0:Y1, X0:X1]
    scale = min(1.0, 420 / max(crop.shape[:2]))
    small = cv2.resize(crop, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA)
    small = cv2.bilateralFilter(small, 7, 40, 7)
    h, w = small.shape[:2]
    to = lambda b: [int(round(v)) for v in ((b[0] - X0) * scale, (b[1] - Y0) * scale, (b[2] - X0) * scale, (b[3] - Y0) * scale)]
    mask = np.full((h, w), cv2.GC_BGD, np.uint8)
    pad = 0.035 * max(bw, bh) * scale
    a, b, c, d = to(box)
    a, b, c, d = int(max(0, a - pad)), int(max(0, b - pad)), int(min(w, c + pad)), int(min(h, d + pad))
    mask[b:d, a:c] = cv2.GC_PR_FGD
    cx, cy, rx, ry = (a + c) // 2, (b + d) // 2, max(2, (c - a) // 5), max(2, (d - b) // 5)
    cv2.ellipse(mask, (cx, cy), (rx, ry), 0, 0, 360, cv2.GC_FGD, -1)
    # A neighbour poking into the margin must not teach the background model its colour.
    ignore = np.zeros((h, w), bool)
    for o in others:
        p, q, r, s = to(o)
        p, q, r, s = max(0, p), max(0, q), min(w, r), min(h, s)
        if r > p and s > q:
            ignore[q:s, p:r] = True
    ignore[b:d, a:c] = False
    fill = small.copy()
    border = small[(mask == cv2.GC_BGD) & ~ignore]
    if len(border):
        floor = np.median(border, axis=0)
        fill[ignore] = floor
        # A shadow is the floor's own colour, only darker. Start those pixels off as floor.
        ratio = cv2.GaussianBlur(small, (5, 5), 0).astype(np.float32) / np.maximum(floor, 8)
        mean = ratio.mean(axis=2)
        shadow = (ratio.std(axis=2) < 0.045) & (mean > 0.35) & (mean < 0.93)
        mask[shadow & (mask == cv2.GC_PR_FGD)] = cv2.GC_PR_BGD
    try:
        cv2.setRNGSeed(1)
        cv2.grabCut(fill, mask, None, np.zeros((1, 65)), np.zeros((1, 65)), 6, cv2.GC_INIT_WITH_MASK)
    except cv2.error:
        return None, 0.0
    fg = np.isin(mask, (cv2.GC_FGD, cv2.GC_PR_FGD)).astype(np.uint8)
    k = max(3, int(0.03 * max(c - a, d - b)) | 1)
    fg = cv2.morphologyEx(fg, cv2.MORPH_CLOSE, np.ones((k, k), np.uint8))
    fg = cv2.morphologyEx(fg, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k, k)))
    cs, _ = cv2.findContours(fg, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    if not cs:
        return None, 0.0
    ct = max(cs, key=cv2.contourArea)
    hull = cv2.convexHull(ct)
    solid = cv2.contourArea(ct) / max(1.0, cv2.contourArea(hull))
    bx, by, bw2, bh2 = cv2.boundingRect(hull)
    fills = min(bw2 / max(1, c - a), bh2 / max(1, d - b))
    trust = float(solid * min(1.0, fills / 0.88) ** 2)
    # Stopping far short of what the model saw means the tracer lost the edge, as happens on
    # see-through plastic. Small gaps are ignored: the model's boxes are only good to a percent or two.
    gap = max((c - a - 2 * pad) - bw2, (d - b - 2 * pad) - bh2) / scale
    if fills < MIN_FILL and gap > MAX_GAP * max(H, W):
        trust = 0.0
    pts = hull[:, 0, :].astype(np.float64) / scale + [X0, Y0]
    return pts, trust


def dense(poly, n=360):
    p = np.vstack([poly, poly[:1]])
    seg = np.r_[0, np.cumsum(np.hypot(*np.diff(p, axis=0).T))]
    t = np.linspace(0, seg[-1], n, endpoint=False)
    return np.c_[np.interp(t, seg, p[:, 0]), np.interp(t, seg, p[:, 1])]


def quad(poly):
    """Four corners where the straight sides would meet (ignores rounded corners)."""
    pts = dense(poly)
    (cx, cy), (w, h), ang = cv2.minAreaRect(pts.astype(np.float32))
    t = np.deg2rad(ang)
    u, v = np.array([np.cos(t), np.sin(t)]), np.array([-np.sin(t), np.cos(t)])
    q = pts - [cx, cy]
    pu, pv = q @ u, q @ v
    lines = []
    for along, across, L, D, sign in ((pu, pv, w, h, -1), (pv, pu, h, w, 1), (pu, pv, w, h, 1), (pv, pu, h, w, -1)):
        sel = (np.abs(along) < 0.3 * L) & (across * sign > 0.25 * D)
        if sel.sum() < 6:
            return None
        vx, vy, x, y = cv2.fitLine(pts[sel].astype(np.float32), cv2.DIST_HUBER, 0, 0.01, 0.01).ravel()
        lines.append(np.array([vy, -vx, vx * y - vy * x]))
    out = []
    for i in range(4):
        p = np.cross(lines[i], lines[(i + 1) % 4])
        if abs(p[2]) < 1e-9:
            return None
        out.append(p[:2] / p[2])
    return np.array(out)


def rim(pts):
    """The ellipse most of the outline agrees on, or None. Handles, pull tabs and a neighbour
    that touches all stick out of a round rim, so they lose the vote."""
    p = dense(pts, 180).astype(np.float32)
    rng = np.random.default_rng(1)
    best, keep = None, None
    for _ in range(250):
        try:
            (cx, cy), (a, b), ang = cv2.fitEllipse(p[rng.choice(len(p), 6, replace=False)])
        except cv2.error:
            continue
        if not (0 < min(a, b) and max(a, b) < 1.8 * min(a, b)):
            continue
        rad = radius(p, cx, cy, a, b, ang)
        ok = np.abs(rad - 1) < 0.02
        # What disagrees has to stick out. An ellipse poking past the outline is a wrong guess.
        if ok.sum() - 2 * (rad < 0.97).sum() > (keep.sum() if keep is not None else 0):
            best, keep = (cx, cy, a, b, ang), ok
    if best is None or keep.mean() < 0.5:
        return None
    (cx, cy), (a, b), ang = cv2.fitEllipse(p[keep])
    if max(a, b) > 1.8 * min(a, b) or keep.mean() > 0.93:
        return None  # nothing sticks out, so keep the traced outline
    t, w = np.linspace(0, 2 * np.pi, 90, endpoint=False), np.deg2rad(ang)
    x, y = a / 2 * np.cos(t), b / 2 * np.sin(t)
    return np.c_[cx + x * np.cos(w) - y * np.sin(w), cy + x * np.sin(w) + y * np.cos(w)]


def radius(p, cx, cy, a, b, ang):
    w = np.deg2rad(ang)
    x, y = p[:, 0] - cx, p[:, 1] - cy
    return np.hypot((x * np.cos(w) + y * np.sin(w)) / (a / 2), (-x * np.sin(w) + y * np.cos(w)) / (b / 2))


def tilt_h(pitch, roll, f, c):
    K = np.array([[f, 0, c[0]], [0, f, c[1]], [0, 0, 1.0]])
    Rx = np.array([[1, 0, 0], [0, np.cos(pitch), -np.sin(pitch)], [0, np.sin(pitch), np.cos(pitch)]])
    Ry = np.array([[np.cos(roll), 0, np.sin(roll)], [0, 1, 0], [-np.sin(roll), 0, np.cos(roll)]])
    return K @ Rx @ Ry @ np.linalg.inv(K)


def warp(H, p):
    q = np.c_[p, np.ones(len(p))] @ H.T
    return q[:, :2] / q[:, 2:]


def round_axes(p):
    (_, (a, b), _) = cv2.fitEllipse(dense(p, 200).astype(np.float32))
    return max(a, b), min(a, b)


def find_tilt(things, f, c):
    """The containers are the ruler: rectangles have right angles and round lids are round."""

    def cost(x):
        H = tilt_h(x[0], x[1], f, c)
        r = [x[0] * 0.25, x[1] * 0.25]
        for t in things:
            wt = (1.0 if t["kind"] != "tub" else 0.35) * t["trust"]
            if t["round"]:
                a, b = round_axes(warp(H, t["pts"]))
                r.append(wt * np.log(a / b))
            elif t["quad"] is not None:
                q = warp(H, t["quad"])
                e = np.roll(q, -1, axis=0) - q
                n = np.hypot(*e.T)
                r += [wt * float(e[i] @ e[(i + 1) % 4] / (n[i] * n[(i + 1) % 4])) for i in range(4)]
                r += [wt * np.log(n[0] / n[2]), wt * np.log(n[1] / n[3])]
        return np.array(r)

    # Ellipse fits make the cost bumpy, so start from a coarse grid instead of trusting zero.
    grid = np.deg2rad(np.arange(-24, 25, 6))
    robust = lambda x: float(np.sum(np.sqrt(1 + (cost(x) / 0.05) ** 2) - 1))
    starts = sorted(((robust((a, b)), a, b) for a in grid for b in grid))[:3]
    runs = [least_squares(cost, [a, b], loss="soft_l1", f_scale=0.05, bounds=([-0.7, -0.7], [0.7, 0.7]), diff_step=1e-2) for _, a, b in starts]
    return min(runs, key=lambda r: r.cost).x


def size_of(p, is_round):
    if is_round:
        a, b = round_axes(p)
        return float((a * b) ** 0.5), float((a * b) ** 0.5)
    (_, (w, h), _) = cv2.minAreaRect(p.astype(np.float32))
    q = quad(p)
    if q is not None:
        n = np.hypot(*(np.roll(q, -1, axis=0) - q).T)
        w2, h2 = sorted(((n[0] + n[2]) / 2, (n[1] + n[3]) / 2), reverse=True)
        if abs(np.log(w2 / max(w, h))) < 0.12 and abs(np.log(h2 / min(w, h))) < 0.12:
            return float(w2), float(h2)
    return float(max(w, h)), float(min(w, h))


def undo_lean(t, p, c, dist, cm):
    """A tub stands up from the floor, so its base leans away from the camera and pads the
    outline. Take that padding off, using how deep the model says the tub is."""
    t["w"], t["h"] = size_of(p, t["round"])
    deep = DEPTH_CM.get(t.get("depth") or "medium", 6.5)
    if t["kind"] != "tub" or t.get("guessed"):
        return
    if t.get("open"):
        # Standing the right way up, the rim is nearer the camera than the lids are and looks bigger.
        near = max(0.7, 1 - deep / max(40.0, dist))  # nobody holds a phone closer than 40 cm
        t["w"], t["h"] = t["w"] * near, t["h"] * near
        return
    away = (p.mean(axis=0) - c) * cm
    lean = away * deep / max(20.0, dist - deep)
    r = np.hypot(*lean)
    if t["round"]:
        if r > 1e-6:
            side = np.array([-lean[1], lean[0]]) / r  # straight across the lean nothing is hidden
            ext = np.ptp(p @ side)
            t["w"] = t["h"] = float(min(ext, t["w"]))
        return
    q = quad(p)
    if q is None:
        return
    for k in ("w", "h"):
        e = np.roll(q, -1, axis=0) - q
        n = np.hypot(*e.T)
        i = int(np.argmax(n)) if k == "w" else int(np.argmin(n))
        t[k] = max(t[k] * 0.8, t[k] - max(0.0, abs(float(lean @ (e[i] / n[i]))) - TAPER_CM) / cm)


def misfit(a, b):
    d = max(abs(np.log(a["w"] / b["w"])), abs(np.log(a["h"] / b["h"]))) + 0.35 * abs(np.log((a["w"] * a["h"]) / (b["w"] * b["h"])))
    d += (0.5 if a["round"] != b["round"] else 0) + clash(a, b)
    return float(max(0.0, d - 0.06) if d < 0.14 and kin(a, b) else d)


def kin(a, b):
    """A lid and a tub in the same strong colour were probably sold together. Whites, greys and clear ones prove nothing."""
    if a["kind"] == b["kind"] or not (a.get("hex") and b.get("hex")):
        return False
    (h, s, _), (k, t, _) = (colorsys.rgb_to_hsv(*(int(x["hex"][i:i + 2], 16) / 255 for i in (1, 3, 5))) for x in (a, b))
    return min(s, t) > 0.35 and min(abs(h - k), 1 - abs(h - k)) < 32 / 360


def clash(a, b):
    """A nudge too small to beat a real size difference: when sizes tie, matching colours win."""
    if not (a.get("hex") and b.get("hex")):
        return 0.0
    p, q = (np.array([int(t["hex"][i:i + 2], 16) for i in (1, 3, 5)], float) for t in (a, b))
    return 0.02 * min(1.0, float(np.linalg.norm(p - q)) / 120)


def sheet(img, things, path, cell=300, cols=4):
    """Numbered close-ups, so the model can take a second look at what is a lid and what is a tub."""
    H, W = img.shape[:2]
    rows = -(-len(things) // cols)
    out = np.full((rows * cell, cols * cell, 3), 255, np.uint8)
    for n, t in enumerate(things):
        x0, y0, x1, y1 = t["px"]
        r = 0.62 * max(x1 - x0, y1 - y0)
        cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
        M = np.array([[1.0, 0, r - cx], [0, 1.0, r - cy]]) * ((cell - 8) / (2 * r))
        c = cv2.warpAffine(img, M, (cell - 8, cell - 8), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)
        X, Y = (n % cols) * cell + 4, (n // cols) * cell + 4
        out[Y:Y + cell - 8, X:X + cell - 8] = c
        cv2.rectangle(out, (X, Y), (X + 54, Y + 40), (0, 0, 0), -1)
        cv2.putText(out, str(n + 1), (X + 6, Y + 31), cv2.FONT_HERSHEY_SIMPLEX, 1.0, (255, 255, 255), 2, cv2.LINE_AA)
    cv2.imwrite(path, out, [cv2.IMWRITE_JPEG_QUALITY, 88])


def main(photo, items_path):
    img = cv2.imread(photo, cv2.IMREAD_COLOR)
    if img is None:
        raise SystemExit("unreadable photo")
    s = SIDE / max(img.shape[:2])
    img = cv2.resize(img, None, fx=s, fy=s, interpolation=cv2.INTER_AREA if s < 1 else cv2.INTER_CUBIC)
    H, W = img.shape[:2]
    items = json.load(open(items_path, encoding="utf-8"))
    for t in items:
        t["px"] = [t["box"][0] * W, t["box"][1] * H, t["box"][2] * W, t["box"][3] * H]
    # People lay a whole drawer out the same way up, so a lone "open" tub is a misreading.
    tubs = [t for t in items if t["kind"] == "tub"]
    if sum(bool(t.get("open")) for t in tubs) < 2 / 3 * len(tubs):
        for t in tubs:
            t["open"] = False
    good = []
    for t in items:
        pts, trust = outline(img, t["px"], [o["px"] for o in items if o is not t])
        if pts is None or len(pts) < 8 or trust < (0.6 if t["kind"] == "card" else 0.72):
            # Clear plastic can defeat the tracer; fall back to the model's box.
            x0, y0, x1, y1 = t["px"]
            if t["round"]:
                a = np.linspace(0, 2 * np.pi, 60, endpoint=False)
                pts = np.c_[(x0 + x1) / 2 + (x1 - x0) / 2 * np.cos(a), (y0 + y1) / 2 + (y1 - y0) / 2 * np.sin(a)]
            elif len(t.get("corners") or []) == 4:
                pts = cv2.convexHull(np.array([[x * W, y * H] for x, y in t["corners"]], np.float32))[:, 0].astype(float)
            else:
                pts = np.array([[x0, y0], [x1, y0], [x1, y1], [x0, y1]], float)
            trust, t["guessed"] = 0.3, True
        if t["round"] and not t.get("guessed"):
            clean = rim(pts)
            pts = pts if clean is None else clean
        t["pts"], t["trust"] = pts, trust
        # The pixels get a say in what is round: a circle fills 78% of its bounding rectangle.
        (_, (rw, rh), _) = cv2.minAreaRect(pts.astype(np.float32))
        fill = cv2.contourArea(pts.astype(np.float32)) / max(1.0, rw * rh)
        if not t.get("guessed"):
            t["round"] = bool(t["round"]) if 0.76 < fill < 0.91 else bool(fill < 0.84)
        t["quad"] = None if t["round"] else quad(pts)
        good.append(t)
    c, f = (W / 2, H / 2), 0.84 * max(W, H)
    pitch, roll = find_tilt([t for t in good if not t.get("guessed")], f, c) if good else (0.0, 0.0)
    HH = tilt_h(pitch, roll, f, c)
    flat = {id(t): warp(HH, dense(t["pts"], 240)) for t in good}
    for t in good:
        t["w"], t["h"] = size_of(flat[id(t)], t["round"])
    card = next((t for t in good if t["kind"] == "card" and not t.get("guessed") and 1.35 < t["w"] / t["h"] < 1.85), None)
    cm = 1 / (((card["w"] / 8.56) * (card["h"] / 5.398)) ** 0.5) if card else None
    # Without a card, assume the middling container is 17 cm long: only the lean fix uses it.
    approx = cm or 17 / max(1.0, float(np.median([t["w"] for t in good] or [1])))
    for t in good:
        undo_lean(t, flat[id(t)], np.array(c), f * approx, approx)
    sheet(img, [t for t in good if t["kind"] != "card"], "sheet.jpg")
    # Compare everything with everything, so correcting a "lid" that is really a tub needs no new run.
    rims = [t for t in good if t["kind"] != "card"]
    every = [{"a": a["id"], "b": b["id"], "cost": round(misfit(a, b), 4)} for i, a in enumerate(rims) for b in rims[i + 1:]]
    lids = [t for t in good if t["kind"] == "lid"]
    tubs = [t for t in good if t["kind"] == "tub"]
    cost = np.zeros((len(lids), len(tubs)))
    for i, l in enumerate(lids):
        for j, b in enumerate(tubs):
            cost[i, j] = misfit(l, b)
    pairs = []
    if len(lids) and len(tubs):
        # Dummy partners let a lid stay single instead of forcing a bad match.
        n, m = cost.shape
        big = np.full((n + m, n + m), MAX_COST)
        big[:n, :m] = np.where(cost > MAX_COST, 9.0, cost)
        big[n:, m:] = 0
        for i, j in zip(*linear_sum_assignment(big)):
            if i < n and j < m and cost[i, j] <= MAX_COST:
                rivals = [cost[i, k] for k in range(m) if k != j] + [cost[k, j] for k in range(n) if k != i]
                pairs.append({"lid": lids[i]["id"], "tub": tubs[j]["id"], "cost": round(float(cost[i, j]), 4),
                              "close": bool(cost[i, j] > SURE_COST or (rivals and min(rivals) - cost[i, j] < CLOSE_CALL))})
    out = {
        "tiltDeg": round(float(np.rad2deg(np.hypot(pitch, roll))), 1),
        "hasCard": card is not None,
        "items": [{"id": t["id"], "kind": t["kind"], "round": t["round"], "guessed": bool(t.get("guessed")),
                   "w": round(t["w"] * (cm or 1), 2), "h": round(t["h"] * (cm or 1), 2),
                   "outline": [[round(float(x) / W, 4), round(float(y) / H, 4)] for x, y in dense(t["pts"], 48)]} for t in good],
        "costs": [c for c in every if c["cost"] <= MAX_COST],
        "pairs": pairs,
    }
    print(json.dumps(out))


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
