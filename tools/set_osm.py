#!/usr/bin/env python3
"""Link a site to its OpenStreetMap object and pin it there.

    python3 tools/set_osm.py https://www.openstreetmap.org/node/123 [site-id] [--approx]

Fetches the node, way or relation from the OSM API, moves the site's lat/lon to
it (a way's or relation's centre) and sets `osm:`. Without a site-id it picks the
nearest site and refuses if that is more than 5 km away. Sets `location: exact`
unless --approx is given (use that when the object is a whole park, island or
mountain rather than the outcrop itself).
"""
import glob, json, math, os, re, sys, urllib.request

try:
    import yaml
except ImportError:
    sys.exit("PyYAML is missing: pip install -r requirements.txt")

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
UA = {"User-Agent": "SixSides/1.0 (contributor OSM tool)"}
ORDER = ["name", "country", "lat", "lon", "osm", "wikipedia"]


def api(path):
    return json.loads(urllib.request.urlopen(urllib.request.Request("https://api.openstreetmap.org/api/0.6/" + path, headers=UA), timeout=60).read())["elements"]


def read(p):
    m = re.match(r"---\n(.*?)\n---\n?(.*)\Z", open(p, encoding="utf-8").read(), re.S)
    return yaml.safe_load(m.group(1)), m.group(2).strip()


def write(p, d, body):
    nd = {k: d[k] for k in ORDER if k in d}
    nd.update({k: v for k, v in d.items() if k not in nd})
    open(p, "w", encoding="utf-8").write("---\n" + yaml.safe_dump(nd, sort_keys=False, allow_unicode=True, width=1000) + "---\n" + (("\n" + body + "\n") if body else ""))


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    if not args:
        sys.exit(__doc__)
    m = re.search(r"openstreetmap\.org/(node|way|relation)/(\d+)", args[0])
    if not m:
        sys.exit("Give an OSM link like https://www.openstreetmap.org/node/123")
    kind, oid = m.groups()
    els = api(f"{kind}/{oid}.json" if kind == "node" else f"{kind}/{oid}/full.json")
    nodes = [e for e in els if e["type"] == "node"]
    obj = next(e for e in els if e["type"] == kind and e["id"] == int(oid))
    lat = round(sum(n["lat"] for n in nodes) / len(nodes), 5)
    lon = round(sum(n["lon"] for n in nodes) / len(nodes), 5)
    name = obj.get("tags", {}).get("name:en") or obj.get("tags", {}).get("name", "(no name)")

    sites = {os.path.basename(os.path.dirname(p)): p for p in glob.glob(os.path.join(ROOT, "sites", "*", "*", "index.md"))}
    km = lambda d: math.hypot((d["lat"] - lat) * 111, (d["lon"] - lon) * 111 * math.cos(math.radians(lat)))
    if len(args) > 1:
        sid = args[1]
        if sid not in sites:
            sys.exit(f"No site folder named '{sid}'")
    else:
        sid = min(sites, key=lambda s: km(read(sites[s])[0]))
        if km(read(sites[sid])[0]) > 5:
            sys.exit(f"Nearest site is {sid}, {km(read(sites[sid])[0]):.1f} km away: give the site-id explicitly")
    d, body = read(sites[sid])
    dist = km(d)
    d.update(lat=lat, lon=lon, osm=f"https://www.openstreetmap.org/{kind}/{oid}")
    if "--approx" not in sys.argv:
        d["location"] = "exact"
    write(sites[sid], d, body)
    print(f"{sid}: linked to {kind}/{oid} '{name}', pin moved {dist:.2f} km, location {d['location']}")


if __name__ == "__main__":
    main()
