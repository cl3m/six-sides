# Notes for Claude

## Before saying a change is done

- Run `.venv/bin/python build.py` (PyYAML is installed in the repo's `.venv`).
- Then run the same Prettier check as CI (`.github/workflows/build.yml`):

  ```sh
  npx --yes prettier@3.10.1 --check site/ templates/ tools/og-image.html
  ```

  Fix with `--write` on the files it names. `.prettierrc` sets `printWidth: 100`, so long hand-written lines (arrays,
  one-line arrow functions, HTML text) are the usual failures.

Why: a push once failed CI on Prettier warnings in `site/app.js` and the page markup.

## Scores

- Defined in the "Scores" tables in `CONTRIBUTING.md`; the words for each level are repeated in
  `RATING_WORDS` in `site/app.js`. Change both together.
- Popularity is 0–10 (shown as half dots), access and columns are 0–5.
- Order is popularity, access, columns everywhere: table columns, site card, docs and the sort
  tie-break. This was decided on purpose; don't reorder.

## Generated content

- The page is `templates/index.html`. `build.py` copies it to `site/index.html` (git-ignored),
  filling in the hero counters, the site list, the country menu, the counts, the map bounds and
  the `?v=` versions on the `style.css` and `app.js` links. Edit the template, keep those parts
  empty in it, and rebuild; never edit `site/index.html`.

## Checking the page

- Serve with `cd site && python3 -m http.server` and open http://localhost:8000.
- Without the Chrome extension, take a screenshot with headless Chrome:
  `"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless=new --window-size=1300,2600 --virtual-time-budget=8000 --screenshot=<path>.png http://localhost:8000/`
- On the local server, Safari can still show a cached `style.css` or `app.js` until you rebuild
  (the `?v=` versions change on build): rebuild, then reload, before treating a display bug as real.

## Site data

- Site names are "<name of the columns>, <place>": the card shows the part before the first comma
  as the title and the rest smaller below. Use the name people actually use for the columns
  (Devil's Honeycomb, Hughes Mountain; Pont du Diable, Thueyts), with its accents; fall back to
  the hill, gorge or village name. Don't invent descriptive names ("Stone columns, X"), and rename
  only the `name`, never the folder (the ID is in links).

- `wikipedia` must link to an article about the site itself or the hill or gorge it is part of,
  never just the nearby town (see `CONTRIBUTING.md`).
