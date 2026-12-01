#!/usr/bin/env python3
"""Add or replace a site's photo from Wikimedia Commons.

    python3 tools/get_photo.py <site-id> "File:Some photo.jpg"
    python3 tools/get_photo.py tojinbo "https://commons.wikimedia.org/wiki/File:..."

Downloads a copy that fits in 640×480 to sites/<country>/<site-id>/photo.jpg,
writes the author, license and source into that site's index.md, and sets
`evidence: photo` if the site was only `listed`. Pick a photo that clearly
shows the columns at this spot.
"""
import glob, io, json, os, re, sys, time, urllib.error, urllib.parse, urllib.request

try:
    import yaml
    from PIL import Image, ImageOps
except ImportError:
    sys.exit("Missing packages: pip install -r requirements.txt")

UA = "SixSides/1.0 (contributor photo tool)"
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def get(url):
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    for t in range(5):
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                return r.read()
        except urllib.error.HTTPError as e:
            if e.code != 429 or t == 4:
                raise
            time.sleep(10 * (t + 1))


def main():
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    sid = sys.argv[1]
    name = urllib.parse.unquote(sys.argv[2].rsplit("/", 1)[-1]).replace("_", " ")
    if not name.startswith("File:"):
        name = "File:" + name
    found = glob.glob(os.path.join(ROOT, "sites", "*", sid, "index.md"))
    if len(found) != 1:
        sys.exit(f"No site folder named '{sid}' under sites/")
    md = found[0]

    q = {"action": "query", "format": "json", "titles": name, "prop": "imageinfo",
         "iiprop": "url|extmetadata", "iiurlwidth": 640, "iiurlheight": 480}
    page = next(iter(json.loads(get("https://commons.wikimedia.org/w/api.php?" + urllib.parse.urlencode(q)))["query"]["pages"].values()))
    if "imageinfo" not in page:
        sys.exit(f"Not found on Wikimedia Commons: {name}")
    ii = page["imageinfo"][0]
    meta = ii.get("extmetadata", {})
    strip = lambda s: re.sub(r"\s+", " ", re.sub(r"<[^>]+>", "", s or "")).strip()
    author = strip(meta.get("Artist", {}).get("value"))[:80] or "Unknown"
    license_ = strip(meta.get("LicenseShortName", {}).get("value"))
    if not license_:
        sys.exit("Commons gives no license for this file; pick another photo.")

    im = ImageOps.exif_transpose(Image.open(io.BytesIO(get(ii["thumburl"])))).convert("RGB")
    im.thumbnail((640, 480), Image.LANCZOS)
    im.save(os.path.join(os.path.dirname(md), "photo.jpg"), "JPEG", quality=78, optimize=True)

    text = open(md, encoding="utf-8").read()
    m = re.match(r"---\n(.*?)\n---\n?(.*)\Z", text, re.S)
    d = yaml.safe_load(m.group(1))
    d["photo"] = {"author": author, "license": license_, "source": ii["descriptionurl"]}
    if d.get("evidence") == "listed":
        d["evidence"] = "photo"
    body = m.group(2)
    out = "---\n" + yaml.safe_dump(d, sort_keys=False, allow_unicode=True, width=1000) + "---\n" + (("\n" + body.strip() + "\n") if body.strip() else "")
    open(md, "w", encoding="utf-8").write(out)
    print(f"Saved {name} for {sid} ({author}, {license_}). Check the author name in {os.path.relpath(md, ROOT)}.")


if __name__ == "__main__":
    main()
