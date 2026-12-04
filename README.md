# Six Sides: The Column Atlas

A world map of basalt columns and other columnar jointing, with photos, sources and scores.

**Live:** https://cl3m.github.io/six-sides/ · **Help:** see [CONTRIBUTING.md](CONTRIBUTING.md)

## Run it locally

```sh
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt   # once
.venv/bin/python build.py              # validate sites/, write site/data.json + photos
cd site && python3 -m http.server      # http://localhost:8000
```

Re-run `build.py` after editing `sites/`.

## How it's organised

| Path | What it is |
|---|---|
| `sites/<country>/<site-id>/` | One site: `index.md` (YAML facts + optional description) and an optional `photo.jpg`. The source of truth. |
| `build.py` | Validates every site and writes `site/data.json`, `site/photos/`, `site/sitemap.xml` and `site/index.html` (all generated, git-ignored) |
| `templates/index.html` | The page markup. `build.py` copies it to `site/index.html`, filling in the site list, counters, country menu, map bounds and asset versions |
| `site/style.css` | Its styles, in page order (the map's site dots are `.site-dot`) |
| `site/app.js` | Loads `data.json` and runs the map, card, table, filters and gallery |
| `site/fonts/` | Self-hosted Unbounded and Space Grotesk, with their licenses |
| `site/og-image.png` | The picture shown in link previews; its source is `tools/og-image.html` |
| `tools/` | `get_photo.py` fetches a Commons photo; `set_osm.py` pins a site to an OpenStreetMap feature; `og-image.html` is the source of the share image |
| `.github/` | CI (validate pull requests, deploy `main` to GitHub Pages) and the "Suggest a site" issue form |

**Verified** sites have an exact pin (within ~100 m) and a photo or source showing the columns. Everything else is **unverified** and hidden by default. Fields are documented in [CONTRIBUTING.md](CONTRIBUTING.md).

## Data sources

- Wikipedia's [List of places with columnar jointed volcanics](https://en.wikipedia.org/wiki/List_of_places_with_columnar_jointed_volcanics) (most sites)
- OpenStreetMap features tagged [`geological=columnar_jointing`](https://wiki.openstreetmap.org/wiki/Tag:geological%3Dcolumnar_jointing) (pins and 8 extra sites)
- The maintainer's field notes
- Geopark and park pages, linked per site in `sources`

## Contributing

- Verify more sites: exact pins, sources and photos. See [CONTRIBUTING.md](CONTRIBUTING.md).
- This atlas was built mostly with the help of Claude Opus (Anthropic's AI model). Don't hesitate to fill the gaps with another model, or your own research. Whatever the tool, check what it finds: open the source, look at the photo, confirm the pin on a map.

## License

Code MIT. Site data CC BY-SA 4.0; OSM data ODbL; photos keep their own licenses. See [LICENSE-DATA.md](LICENSE-DATA.md).
