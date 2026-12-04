#!/usr/bin/env python3
"""Build the atlas data from sites/.

    python3 build.py           validate, then write site/data.json, site/photos/,
                               site/sitemap.xml and site/index.html (from templates/index.html)
    python3 build.py --check   validate only (used by CI)

Each site is sites/<country>/<id>/index.md: a YAML header between --- lines,
then an optional Markdown description. An optional photo.jpg sits next to it.
See CONTRIBUTING.md for the fields.
"""
import datetime, hashlib, html, json, os, re, shutil, struct, sys, unicodedata

try:
    import yaml
except ImportError:
    sys.exit("PyYAML is missing: pip install -r requirements.txt")

ROOT = os.path.dirname(os.path.abspath(__file__))
SITES, OUT = os.path.join(ROOT, "sites"), os.path.join(ROOT, "site")
TEMPLATE = os.path.join(ROOT, "templates", "index.html")  # the page; build.py fills it into site/
MAX_W, MAX_H = 640, 480

LOCATION = ("exact", "approx", "area")      # within ~100 m / within a few km / a whole area
EVIDENCE = ("photo", "source", "listed")    # what shows there are columns at this spot
SETTING = ("natural", "man-made")           # man-made = columns moved and arranged by people
MADE = ("arranged", "imitation")  # how people made a man-made site
DESCRIPTION_MAX = 120  # characters: one short sentence on the card
UNESCO_KINDS = ("World Heritage", "Geopark")
FIELDS = {"name", "country", "lat", "lon", "location", "evidence", "popularity", "columns",
          "access", "unesco", "photo", "sources", "checked", "setting", "made", "osm", "wikipedia", "nearby"}
REQUIRED = ("name", "country", "lat", "lon", "location", "evidence")

SPECIAL = {"ð": "d", "þ": "th", "ø": "o", "ł": "l", "æ": "ae", "œ": "oe", "ß": "ss", "đ": "d", "ı": "i"}


def slug(s):
    """ASCII folder name for a site or country name: 'Tōjinbō' -> 'tojinbo'."""
    s = "".join(SPECIAL.get(c, c) for c in s.lower())
    s = "".join(c for c in unicodedata.normalize("NFD", s) if not unicodedata.combining(c))
    return re.sub(r"[^a-z0-9]+", "-", s).strip("-")


def level(d):
    """Confidence level, derived from the facts (never set by hand)."""
    shown = d["evidence"] in ("photo", "source")
    if shown and d["location"] == "exact":
        return "verified"
    return "unverified"


def jpeg_size(path):
    with open(path, "rb") as f:
        if f.read(2) != b"\xff\xd8":
            return None
        while True:
            b = f.read(1)
            while b and b != b"\xff":
                b = f.read(1)
            while b == b"\xff":
                b = f.read(1)
            if not b:
                return None
            if b[0] in (0xC0, 0xC1, 0xC2, 0xC3, 0xC5, 0xC6, 0xC7, 0xC9, 0xCA, 0xCB, 0xCD, 0xCE, 0xCF):
                f.read(3)
                h, w = struct.unpack(">HH", f.read(4))
                return w, h
            f.seek(struct.unpack(">H", f.read(2))[0] - 2, 1)


def is_url(v):
    return isinstance(v, str) and re.match(r"https?://\S+$", v)


def load(path, rel, errors):
    err = lambda msg: errors.append(f"{rel}: {msg}")
    text = open(path, encoding="utf-8").read()
    m = re.match(r"---\n(.*?)\n---\n?(.*)\Z", text, re.S)
    if not m:
        return err("must start with a YAML header between two '---' lines")
    try:
        d = yaml.safe_load(m.group(1)) or {}
    except yaml.YAMLError as e:
        return err(f"YAML error: {e}")
    if not isinstance(d, dict):
        return err("header must be a set of 'field: value' lines")
    for k in sorted(set(d) - FIELDS):
        err(f"unknown field '{k}'")
    missing = [k for k in REQUIRED if d.get(k) in (None, "")]
    for k in missing:
        err(f"missing required field '{k}'")
    if missing:
        return None
    if not isinstance(d["name"], str) or not isinstance(d["country"], str):
        err("name and country must be text")
    for k, lo, hi in (("lat", -90, 90), ("lon", -180, 180)):
        if not isinstance(d[k], (int, float)) or not lo <= d[k] <= hi:
            err(f"{k} must be a number between {lo} and {hi}")
    if d["location"] not in LOCATION:
        err(f"location must be one of {', '.join(LOCATION)}")
    if d["evidence"] not in EVIDENCE:
        err(f"evidence must be one of {', '.join(EVIDENCE)}")
    for k, hi in (("popularity", 10), ("columns", 5), ("access", 5)):
        if k in d and d[k] is not None and (not isinstance(d[k], int) or not 0 <= d[k] <= hi):
            err(f"{k} must be a whole number from 0 to {hi} (or left out); see CONTRIBUTING.md")
    u = d.get("unesco")
    if u is not None:
        if not isinstance(u, dict) or u.get("kind") not in UNESCO_KINDS or not u.get("title") or not is_url(u.get("url")):
            err(f"unesco needs kind ({' or '.join(UNESCO_KINDS)}), title and url")
    p = d.get("photo")
    if p is not None:
        if not isinstance(p, dict) or not p.get("author") or not p.get("license") or (p.get("source") is not None and not is_url(p.get("source"))):
            err("photo needs author and license, and source must be a link (the Commons file page) if given")
    src = d.get("sources") or []
    if not isinstance(src, list) or not all(is_url(s) for s in src):
        err("sources must be a list of links")
    if d["evidence"] == "source" and not src:
        err("evidence: source needs at least one link in sources")
    if d["evidence"] == "photo" and not p:
        err("evidence: photo needs a photo")
    if d.get("setting", "natural") not in SETTING:
        err(f"setting must be one of {', '.join(SETTING)} (or left out for natural)")
    made = d.get("made")
    if d.get("setting") == "man-made" and made not in MADE:
        err(f"man-made sites need made: one of {', '.join(MADE)}")
    if made is not None and d.get("setting") != "man-made":
        err("made is only for setting: man-made")
    o = d.get("osm")
    if o is not None and not (isinstance(o, str) and re.fullmatch(r"https://www\.openstreetmap\.org/(node|way|relation)/\d+", o)):
        err("osm must be a link like https://www.openstreetmap.org/node/123456")
    w = d.get("wikipedia")
    if w is not None and not (isinstance(w, str) and re.fullmatch(r"https://[a-z-]+\.wikipedia\.org/wiki/\S+", w)):
        err("wikipedia must be a link like https://en.wikipedia.org/wiki/Giant%27s_Causeway")
    nb = d.get("nearby")
    if nb is not None and not (isinstance(nb, list) and all(isinstance(x, str) and re.fullmatch(r"[a-z0-9-]+", x) for x in nb)):
        err("nearby must be a list of site IDs, e.g. [chateau-de-pourcheyrolles]")
    c = d.get("checked")
    if c is not None and not isinstance(c, datetime.date):
        err("checked must be a date like 2026-11-29")
    d["description"] = m.group(2).strip()
    if len(d["description"]) > DESCRIPTION_MAX:
        err(f"description is {len(d['description'])} characters; keep it under {DESCRIPTION_MAX} "
            "(one sentence: what it is, plus one practical detail; Wikipedia has the rest)")
    return d


SITE_URL = "https://cl3m.github.io/six-sides/"
INDEX_START, INDEX_END = "<!-- site-index:start -->", "<!-- site-index:end -->"


def status_icon(rec):
    """Same markup as statusIconHtml() in site/app.js."""
    if rec.get("setting") == "man-made":
        cls, label, text = "man-made", "Man-made", "⚒"
    elif rec["level"] == "verified":
        cls, label, text = "verified", "Verified", ""
    else:
        cls, label, text = "unverified", "Unverified", ""
    return f'<span class="status-icon status-{cls}" role="img" aria-label="{label}" title="{label}">{text}</span>'


def site_index_html(data, indent):
    """Every site as plain links, grouped by country: <div><h3>Country</h3><ul>...</ul></div>."""
    by_country = {}
    for rec in data:
        by_country.setdefault(rec["country"], []).append(rec)
    out = []
    for country in sorted(by_country, key=slug):
        out.append(f'{indent}<div class="site-index-country">')
        out.append(f"{indent}  <h3>{html.escape(country)}</h3>")
        out.append(f"{indent}  <ul>")
        for rec in sorted(by_country[country], key=lambda r: slug(r["name"])):
            out.append(f'{indent}    <li>{status_icon(rec)}<a href="#{rec["id"]}">{html.escape(rec["name"])}</a></li>')
        out.append(f"{indent}  </ul>")
        out.append(f"{indent}</div>")
    return "\n".join(out)


def write_site_index(data):
    """Write site/index.html: templates/index.html with the parts that come from the
    data filled in: the site list, the hero counters, the filter bar, the map's first
    view and the asset versions. site/index.html is generated and git-ignored.

    The atlas itself is drawn by app.js; this list puts every site name in the
    page's HTML too, so search engines (and visitors without JavaScript) see it.
    """
    path = os.path.join(OUT, "index.html")
    page = open(TEMPLATE, encoding="utf-8").read()
    m = re.search(rf"([ \t]*){re.escape(INDEX_START)}.*?{re.escape(INDEX_END)}", page, re.S)
    if not m:
        sys.exit(f"templates/index.html: missing the {INDEX_START} ... {INDEX_END} markers")
    indent = m.group(1)
    block = f"{indent}{INDEX_START}\n{site_index_html(data, indent)}\n{indent}{INDEX_END}"
    page = page[: m.start()] + block + page[m.end() :]
    # The three hero counters: written here so they show without waiting for app.js
    verified = [r for r in data if r["level"] == "verified"]
    stats = {"stat-verified": len(verified),
             "stat-countries": len({r["country"] for r in verified}),
             "stat-photographed": sum(1 for r in data if r.get("photo"))}
    # The filter bar, the result count and the list total, as app.js shows them
    # before any filter is touched (unverified sites hidden), so nothing flashes
    stats["unverified-count"] = sum(1 for r in data if r["level"] != "verified")
    stats["man-made-count"] = sum(1 for r in data if r.get("setting") == "man-made")
    stats["all-sites-count"] = f"({len(data)})"
    stats["result-count"] = f"Showing {len(verified)} of {len(data)} sites"
    for sid, text in stats.items():
        page, found = re.subn(rf'(id="{sid}"[^>]*>)[^<]*(<)', rf"\g<1>{text}\g<2>", page)
        if not found:
            sys.exit(f'templates/index.html: missing the id="{sid}" element')
    m = re.search(r'([ \t]*)<select id="country-filter">.*?</select>', page, re.S)
    if not m:
        sys.exit('templates/index.html: missing the <select id="country-filter">')
    pad = m.group(1)
    options = ['<option value="">All countries</option>'] + [
        f"<option>{html.escape(c)}</option>" for c in sorted({r["country"] for r in data}, key=slug)]
    menu = "\n".join(f"{pad}  {o}" for o in options)
    page = page[: m.start()] + f'{pad}<select id="country-filter">\n{menu}\n{pad}</select>' + page[m.end() :]
    # The map's first view: the box around every site (what app.js used to fit to)
    lats, lons = [r["lat"] for r in data], [r["lon"] for r in data]
    bounds = f"{min(lats)},{min(lons)},{max(lats)},{max(lons)}"
    page, found = re.subn(r'data-bounds="[^"]*"', f'data-bounds="{bounds}"', page)
    if not found:
        sys.exit('templates/index.html: missing data-bounds on the #map element')
    # Version the style.css and app.js links with a hash of their content, so a
    # browser never pairs a fresh app.js with a stale cached style.css after a deploy
    for name, attr in (("style.css", "href"), ("app.js", "src")):
        digest = hashlib.sha256(open(os.path.join(OUT, name), "rb").read()).hexdigest()[:8]
        page, found = re.subn(rf'{attr}="{re.escape(name)}(\?v=[0-9a-f]+)?"', f'{attr}="{name}?v={digest}"', page)
        if not found:
            sys.exit(f'templates/index.html: missing the {attr}="{name}" link')
    with open(path, "w", encoding="utf-8") as f:
        f.write(page)


def write_sitemap():
    """site/sitemap.xml: the atlas is a single page; robots.txt points here."""
    with open(os.path.join(OUT, "sitemap.xml"), "w", encoding="utf-8") as f:
        f.write('<?xml version="1.0" encoding="UTF-8"?>\n'
                '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
                f"  <url><loc>{SITE_URL}</loc><lastmod>{datetime.date.today().isoformat()}</lastmod></url>\n"
                "</urlset>\n")


def main():
    check_only = "--check" in sys.argv
    errors, warnings, sites = [], [], []
    ids = {}
    for country in sorted(os.listdir(SITES)):
        cdir = os.path.join(SITES, country)
        if not os.path.isdir(cdir):
            continue
        for sid in sorted(os.listdir(cdir)):
            sdir = os.path.join(cdir, sid)
            if not os.path.isdir(sdir):
                continue
            rel = f"sites/{country}/{sid}"
            md = os.path.join(sdir, "index.md")
            if not os.path.isfile(md):
                errors.append(f"{rel}: missing index.md")
                continue
            if not re.fullmatch(r"[a-z0-9]+(-[a-z0-9]+)*", sid):
                errors.append(f"{rel}: folder name must be lowercase letters, digits and dashes")
            if sid in ids:
                errors.append(f"{rel}: same folder name as {ids[sid]}")
            ids[sid] = rel
            n = len(errors)
            d = load(md, rel + "/index.md", errors)
            if d is None or len(errors) > n:
                continue
            if slug(d["country"]) != country:
                errors.append(f"{rel}: country '{d['country']}' belongs in sites/{slug(d['country'])}/")
            photo = os.path.join(sdir, "photo.jpg")
            has = os.path.isfile(photo)
            if has and not d.get("photo"):
                errors.append(f"{rel}: photo.jpg has no credit (add photo: author, license, source)")
            if d.get("photo") and not has:
                errors.append(f"{rel}: photo credit given but photo.jpg is missing")
            pv = None
            if has:
                size = jpeg_size(photo)
                if not size:
                    errors.append(f"{rel}: photo.jpg is not a readable JPEG")
                elif size[0] > MAX_W or size[1] > MAX_H:
                    errors.append(f"{rel}: photo.jpg is {size[0]}×{size[1]}, max is {MAX_W}×{MAX_H}")
                pv = hashlib.md5(open(photo, "rb").read()).hexdigest()[:8]
            extra = set(os.listdir(sdir)) - {"index.md", "photo.jpg"}
            if extra:
                warnings.append(f"{rel}: ignored files: {', '.join(sorted(extra))}")
            sites.append((sid, d, photo if has else None, pv))

    # Two sites very close together are probably the same place.
    for i, (a, da, *_) in enumerate(sites):
        for b, db, *_ in sites[i + 1:]:
            if b in (da.get("nearby") or []) or a in (db.get("nearby") or []):
                continue
            if abs(da["lat"] - db["lat"]) < 0.005 and abs(da["lon"] - db["lon"]) < 0.005:
                warnings.append(f"{a} and {b} are less than ~500 m apart: same site?")

    for w in warnings:
        print("warning:", w)
    if errors:
        print(f"{len(errors)} error(s):")
        for e in errors:
            print("  ", e)
        sys.exit(1)

    counts = {}
    for _, d, _, _ in sites:
        counts[level(d)] = counts.get(level(d), 0) + 1
    summary = ", ".join(f"{counts.get(k, 0)} {k}" for k in ("verified", "unverified"))
    if check_only:
        print(f"OK: {len(sites)} sites ({summary})")
        return

    out_photos = os.path.join(OUT, "photos")
    shutil.rmtree(out_photos, ignore_errors=True)
    os.makedirs(out_photos)
    data = []
    for sid, d, photo, pv in sites:
        if photo:
            shutil.copy2(photo, os.path.join(out_photos, sid + ".jpg"))
        rec = {"id": sid, "name": d["name"], "country": d["country"], "lat": d["lat"], "lon": d["lon"],
               "location": d["location"], "evidence": d["evidence"], "level": level(d)}
        for k in ("popularity", "columns", "access", "unesco", "sources", "osm", "wikipedia"):
            if d.get(k) is not None:
                rec[k] = d[k]
        if d.get("setting", "natural") != "natural":
            rec["setting"] = d["setting"]
        if d.get("made"):
            rec["made"] = d["made"]
        if d.get("checked"):
            rec["checked"] = d["checked"].isoformat()
        if d.get("photo"):
            rec["photo"] = dict(d["photo"], v=pv)
        if d["description"]:
            rec["description"] = d["description"]
        data.append(rec)
    with open(os.path.join(OUT, "data.json"), "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
    write_site_index(data)
    write_sitemap()
    print(f"Wrote site/data.json, site/index.html, site/sitemap.xml and {sum(1 for s in sites if s[2])} photos: {len(sites)} sites ({summary})")


if __name__ == "__main__":
    main()
