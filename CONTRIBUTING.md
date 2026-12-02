# Contributing

Thanks for helping map the world's basalt columns! There are two ways to help.

## 1. No code: open an issue

Use **New issue → Suggest or fix a site**. Give the place, a map link or coordinates, and ideally a Wikimedia Commons photo or a source (a geopark page, a paper, a Wikipedia article). A maintainer turns it into a site file.

## 2. Edit the files (pull request)

Each site is one folder:

```
sites/<country>/<site-id>/
  index.md     ← facts about the site (required)
  photo.jpg    ← one photo, max 640×480 (optional)
```

- `<country>` is the country name in lowercase ASCII with dashes: `united-kingdom`, `south-korea`.
- `<site-id>` is the site name the same way: `fingals-cave-staffa`. It is the site's permanent ID and appears in links (`…/#fingals-cave-staffa`), so **don't rename existing folders**.

### `index.md`

```markdown
---
name: Scandola, Corsica
country: France
lat: 42.37
lon: 8.55
location: approx
evidence: photo
popularity: 60
columns: 75
access: 40
unesco:
  kind: World Heritage
  title: 'Gulf of Porto: Calanche of Piana, Gulf of Girolata, Scandola Reserve'
  url: https://whc.unesco.org/en/list/258/
photo:
  author: Jean-Pol GRANDMONT
  license: CC BY 3.0
  source: https://commons.wikimedia.org/wiki/File:0_Scandola_Osani_JPG3.jpg
sources:
  - https://example.org/a-page-that-describes-the-columns
checked: 2026-11-29
---
Optional short description in Markdown: what to look for, how to get there.
```

| Field | Required | What it means |
|---|---|---|
| `name`, `country` | yes | Display name and country (the country must match the folder). |
| `lat`, `lon` | yes | Decimal degrees. Use 3+ decimals when you know the exact spot. |
| `location` | yes | `exact` = pin is on the outcrop (within ~100 m). `approx` = within a few km. `area` = the pin stands for a whole district or region. |
| `evidence` | yes | What shows there are columns **at this spot**: `photo` (the photo below shows them), `source` (a link in `sources` describes them), `listed` (only appears on a list). |
| `setting` | no | `man-made` if the columns were moved and arranged by people (a building, a basin, a pavement) or are an imitation (themed rockwork). Leave out for natural outcrops, including quarry faces. |
| `popularity`, `columns`, `access` | no | Editorial 0–100 estimates: how well known, how good the columns are, how easy to reach. Leave out if unsure. |
| `unesco` | no | Only if the site lies inside a World Heritage property or a UNESCO Global Geopark. `kind` is `World Heritage` or `Geopark`. |
| `photo` | with photo.jpg | Credit for `photo.jpg`: author, license and (for Commons photos) source, the Commons file page. For your own photo, leave out `source` and give your name and the license you choose. |
| `osm` | no | The site's OpenStreetMap object, e.g. `https://www.openstreetmap.org/node/1376038969`. The card's OpenStreetMap button opens it. Use the same coordinates for `lat`/`lon`. |
| `wikipedia` | no | Wikipedia article **about this site** (or the hill/gorge it is part of), any language. Leave out if the only article is about a nearby town or region; the page then offers a Wikipedia search. |
| `sources` | no | Links that support the entry. Needed for `evidence: source`. |
| `checked` | no | Date someone last confirmed the entry. |
| `nearby` | no | IDs of sites less than ~500 m away that are genuinely different places, e.g. `[chateau-de-pourcheyrolles]`. Silences the build's "same site?" warning. |

### Confidence levels

The page derives a level from `location` and `evidence`. You never set it directly.

| Level | Rule | On the page |
|---|---|---|
| **Verified** | `location: exact` and `evidence: photo` or `source` | shown |
| **Unverified** | everything else | hidden unless "Show unverified sites" is ticked |

The most useful contributions make a site verified: pin the exact outcrop, add a photo that shows the columns, or add a source.

### Photos

- A free license (CC BY, CC BY-SA, CC0, public domain): from Wikimedia Commons, or your own photo under a license you choose (for your own, leave out `source`).
- The photo must clearly show the columns at this site. Skip maps, signs, portraits and distant landscapes.
- Easiest way: `python3 tools/get_photo.py <site-id> "File:Name on Commons.jpg"`. It downloads and resizes the photo and fills in the credit.

### Pin a site on OpenStreetMap

`python3 tools/set_osm.py https://www.openstreetmap.org/node/123 [site-id]` links the site to that OSM object, moves the pin onto it and sets `location: exact`. Without a site-id it picks the nearest site (within 5 km). Add `--approx` when the object is a whole park, island or mountain rather than the outcrop.

### Check your change

```sh
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt   # once
.venv/bin/python build.py            # validates, writes site/data.json + site/photos/
cd site && python3 -m http.server    # open http://localhost:8000
```

The same check runs automatically on every pull request. It reports misspelled fields, out-of-range values, missing photo credits, oversized photos and sites that are suspiciously close to each other.

If you changed the page itself (`site/index.html`, `style.css`, `app.js`), the pull request also checks its formatting with [Prettier](https://prettier.io). To fix it, run (needs Node.js):

```sh
npx prettier@3.10.1 --write site/ tools/og-image.html
```
