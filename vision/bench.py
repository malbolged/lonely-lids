"""Score measure.py on the rendered drawers.  usage: python bench.py <benchDir> [<dir with model answers>]"""
import glob, json, os, subprocess, sys, random, tempfile
d = sys.argv[1]; ans = sys.argv[2] if len(sys.argv) > 2 else None
here = os.path.dirname(os.path.abspath(__file__)); tot = [0, 0, 0, 0, 0]
random.seed(4)
for tj in sorted(glob.glob(d + "/*.json")):
    name = os.path.basename(tj)[:-5]; truth = json.load(open(tj))
    for i, t in enumerate(truth): t["id"] = t.get("id") or "card"; t["n"] = [t["box"][0]/1600, t["box"][1]/1200, t["box"][2]/1600, t["box"][3]/1200]
    if ans: items = json.load(open(f"{ans}/{name}.json"))
    else:  # truth boxes, jittered like a sloppy detector
        j = lambda v, s: v + random.uniform(-.012, .012) * s
        items = [{"id": t["id"], "kind": t["kind"], "round": bool(t.get("round")), "depth": None if not t.get("d") else "shallow" if t["d"]<4.8 else "medium" if t["d"]<9 else "deep", "corners": [[x+random.uniform(-.008,.008),y+random.uniform(-.008,.008)] for x,y in t["corners"]], "box": [j(t["n"][0], 1), j(t["n"][1], 1), j(t["n"][2], 1), j(t["n"][3], 1)]} for t in truth]
    def iou(a, b):
        x = max(0, min(a[2], b[2]) - max(a[0], b[0])); y = max(0, min(a[3], b[3]) - max(a[1], b[1])); i = x * y
        return i / ((a[2]-a[0])*(a[3]-a[1]) + (b[2]-b[0])*(b[3]-b[1]) - i)
    who = {}
    for it in items:
        b = max(truth, key=lambda t: iou(it["box"], t["n"])); who[it["id"]] = b if iou(it["box"], b["n"]) > .4 else None
    p = os.path.join(tempfile.gettempdir(), "ll-items.json"); json.dump(items, open(p, "w"))
    r = subprocess.run([sys.executable, here + "/measure.py", f"{d}/{name}.jpg", p], capture_output=True, text=True)
    if r.returncode: print(name, r.stderr[-900:]); continue
    o = json.loads(r.stdout.strip().splitlines()[-1]); ok = bad = 0; sure = 0
    for q in o["pairs"]:
        a, b = who.get(q["lid"]), who.get(q["tub"]); good = a and b and a.get("pair") and a.get("pair") == b.get("pair") and a["kind"] != b["kind"]
        ok += bool(good); bad += not good; tot[2+1] += bool(good and not q["close"]); tot[4] += bool(not good and not q["close"])
        if not good: print("   WRONG", a and a["id"], b and b["id"], q)
    want = len({t["pair"] for t in truth if t.get("pair")}); tot[0] += ok; tot[1] += bad; tot[2] += want
    errs = [f'{who[i["id"]]["id"]}:{i["w"]/max(who[i["id"]]["w"],who[i["id"]]["h"]):.2f}/{i["h"]/min(who[i["id"]]["w"],who[i["id"]]["h"]):.2f}{"R" if i["round"] else ""}{"?" if i["guessed"] else ""}' for i in o["items"] if who.get(i["id"])]
    print(f"{name}: {ok}/{want} right, {bad} wrong, tilt {o['tiltDeg']} card {o['hasCard']}", " ".join(errs))
print("TOTAL right / wrong / possible / right+sure / wrong+sure", tot)
