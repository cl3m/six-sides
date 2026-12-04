/*
 * Six Sides: The Column Atlas
 *
 * Loads data.json (written by build.py) and drives the page:
 *   - the world map, with one dot per site (Leaflet)
 *   - the site card, showing the selected site
 *   - the sortable site table
 *   - the filters (search, country, unverified, man-made)
 *   - the hexagon photo gallery
 *   - the URL hash, so a selected site can be linked to: #giants-causeway&unverified
 *
 * On phones a lane of cards, swiped sideways, takes the place of the card and
 * the table: the card in the middle of the lane is the selected site.
 *
 * Sites are referred to by their index in the `sites` array everywhere:
 * markers[i], data-index="i" on table rows and gallery tiles, and so on.
 */
"use strict";

/* Settings ------------------------------------------------------------------ */

const DOT_RADIUS = 5; // radius of a site dot on the map, in pixels
// Touch screens: a tap on the map this close to a dot (in pixels) selects the nearest dot
const TAP_RADIUS = 24;
const TOUCH = window.matchMedia("(pointer: coarse)");
const GALLERY_ROWS = 3;
const GALLERY_TILES_PER_ROW = 8;
// Phones: matches the 640px breakpoint in style.css, which shows the card lane there
const PHONE = window.matchMedia("(max-width: 640px)");
const DEFAULT_SITE_NAME = "Giant's Causeway"; // shown when the URL names no site
const PAGE_TITLE = document.title; // from index.html; a selected site's name replaces it
const NEW_ISSUE_URL = "https://github.com/cl3m/six-sides/issues/new";
const WORLD_OUTLINE_URL = "https://cdn.jsdelivr.net/npm/world-atlas@2.0.2/countries-50m.json";
const WORLD_OUTLINE_INTEGRITY =
  "sha384-Aw4s9pX1PTPntIYkZ/qV9IYiF5Gv8eTl6Dd/TT56zfO1Wwd+owFwYUuuXNUMrWkc";

/* What the ⚒ line on a man-made site's card says */
const MADE_WORDS = {
  arranged: "Arranged columns",
  imitation: "Imitation columns",
};

/* Words for each score level (0 to 5), used in the rating tooltips */
const RATING_WORDS = {
  Popularity: [
    "Obscure",
    "Little known",
    "Local favourite",
    "Well known",
    "Famous",
    "World famous",
  ],
  Access: ["Expedition", "Remote", "Boat, 4×4 or long trek", "Hike", "Easy walk", "Roadside"],
  Columns: ["Barely visible", "Modest", "Worth a look", "Impressive", "Spectacular", "World-class"],
};

/* Grey hexagon logo shown on the card when a site has no photo */
const NO_PHOTO_SVG = `<svg width="96" height="96" viewBox="0 0 28 28" aria-hidden="true">
  <path d="M14 2L24.39 8V20L14 26L3.61 20V8Z" fill="none" stroke="#3A3E40" stroke-width="2.5" stroke-linejoin="round"/>
  <path d="M14 8L19.2 11V17L14 20L8.8 17V11Z" fill="#3A3E40"/>
</svg>`;

/* State --------------------------------------------------------------------- */

let sites = []; // every site, see toSite() for the fields
let map = null; // the Leaflet map, or null if it failed to load
let markers = []; // markers[i] is the map dot of sites[i]
let visibleSites = null; // Set of indexes that pass the filters (null before the first render)
let selectedIndex = -1; // index of the site shown in the card
let showUnverified = false; // "Unverified" toggle
let onlyManMade = false; // "Man-made" toggle
let sortField = "popularity"; // name, country, popularity, access or columns
let sortDirection = -1; // 1 ascending, -1 descending
let scrollTimer = 0; // non-zero while the page is scrolling
let hoverTimer = 0; // pending hover-selection of a table row
let laneTimer = 0; // pending selection of the card a swipe of the lane stopped on
// How long the pointer must rest on a row to select it: long enough that crossing the
// table on the way to the card doesn't select the rows it passes over
const HOVER_SELECT_DELAY = 350;

/* Helpers ------------------------------------------------------------------- */

const byId = (id) => document.getElementById(id);

const escapeHtml = (text) =>
  String(text).replace(
    /[&<>"']/g,
    (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char],
  );

/* Popularity is scored 0–10 (half dots), columns and access 0–5 */
const toDots = (field, score) =>
  score == null ? null : field === "popularity" ? score / 2 : score;

/*
 * Five dots for a score (halves allowed), "—" when it is not scored. The dots
 * are drawn in CSS (.dot), so full, half and empty ones are the same size.
 */
const scoreDots = (dots) => {
  if (dots == null) return "—";
  const dot = (kind) => `<span class="dot dot-${kind}"></span>`;
  const full = Math.floor(dots);
  const half = dots % 1 ? 1 : 0;
  return (
    `<span class="dots" role="img" aria-label="${dots} of 5">` +
    dot("full").repeat(full) +
    dot("half").repeat(half) +
    dot("empty").repeat(5 - full - half) +
    "</span>"
  );
};

const externalLink = (text, url, className) =>
  `<a${className ? ` class="${className}"` : ""} href="${escapeHtml(url)}" target="_blank" rel="noopener">${escapeHtml(text)}</a>`;

const isVerified = (site) => site.level === "verified";

/* Status icon, as in style.css (.status-icon). build.py writes the same markup. */
function statusIconHtml(site) {
  if (site.isManMade)
    return '<span class="status-icon status-man-made" role="img" aria-label="Man-made" title="Man-made">⚒</span>';
  return isVerified(site)
    ? '<span class="status-icon status-verified" role="img" aria-label="Verified" title="Verified"></span>'
    : '<span class="status-icon status-unverified" role="img" aria-label="Unverified" title="Unverified"></span>';
}

/* Turns a data.json record into the site object used by the page */
/*
 * Text for search matching: lower case, no accents or punctuation, so
 * "halap" finds Haláp-hegy and "studlagil" finds Stuðlagil.
 */
const LETTERS = { ð: "d", þ: "th", ø: "o", æ: "ae", œ: "oe", ß: "ss", ł: "l", đ: "d", ı: "i" };
const foldText = (text) =>
  text
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/[ðþøæœßłđı]/g, (letter) => LETTERS[letter])
    .replace(/['’]/g, "") // "Giant's" → "giants"
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

function toSite(record) {
  return {
    id: record.id,
    name: record.name,
    country: record.country,
    searchText: foldText(`${record.name} ${record.country} ${record.id}`),
    lat: record.lat,
    lon: record.lon,
    popularity: record.popularity ?? null, // 0–10 (half dots), or null when not scored
    columns: record.columns ?? null, // 0–5 dots
    access: record.access ?? null,
    unesco: record.unesco ? { kind: record.unesco.kind, url: record.unesco.url } : null,
    photo: record.photo
      ? {
          author: record.photo.author,
          license: record.photo.license,
          source: record.photo.source,
          version: record.photo.v, // changes when the photo does, to bust caches
        }
      : null,
    osm: record.osm || null,
    wikipedia: record.wikipedia || null,
    level: record.level, // "verified" or "unverified", computed by build.py
    isManMade: record.setting === "man-made",
    made: record.made || "", // man-made sites: "arranged" or "imitation"
    location: record.location, // exact, approx or area
    evidence: record.evidence, // photo, source or listed
    sources: record.sources || [],
    description: record.description || "",
  };
}

const photoUrl = (site) => `photos/${site.id}.jpg?v=${site.photo.version}`;

/* Start --------------------------------------------------------------------- */

// The map and its outline load right away; the dots are added once the data is in
createMap();

// "no-cache" asks the server whether data.json changed, so a deploy shows up at once
fetch("data.json", { cache: "no-cache" })
  .then((response) => {
    if (!response.ok) throw new Error("data.json: HTTP " + response.status);
    return response.json();
  })
  .then((records) => {
    sites = records.map(toSite);
    addMarkers();
    fillGallery();
    setUpEvents();
    byId("overpass-link").href = overpassUrl();

    filtersFromHash();
    renderSites();
    const fromHash = siteIndexFromHash();
    if (fromHash >= 0) {
      selectSite(fromHash);
      scrollTableToRow(fromHash);
    } else {
      // Show the default site, but keep the page's own title (search engines read it)
      selectSite(sites.findIndex((s) => s.name === DEFAULT_SITE_NAME));
      document.title = PAGE_TITLE;
    }
    scrollLaneTo(selectedIndex); // straight there: no sliding on page load
    window.addEventListener("hashchange", () => {
      const index = siteIndexFromHash();
      if (filtersFromHash()) renderSites();
      if (index >= 0 && index !== selectedIndex) selectSite(index);
    });
  })
  .catch((error) => {
    console.error(error);
    if (map) map.remove();
    map = null;
    byId("map").innerHTML =
      '<p class="empty-message">The site data could not load (' +
      String(error.message).replace(/[<&]/g, "") +
      "). If you are running this locally, run <code>python3 build.py</code> first.</p>";
  });

/* Map ----------------------------------------------------------------------- */

function createMap() {
  try {
    map = L.map("map", {
      minZoom: 1,
      maxZoom: 9,
      zoomSnap: 0.5,
      zoomDelta: 0.5,
      wheelPxPerZoomLevel: 120,
      maxBounds: [
        [-88, -220],
        [88, 220],
      ],
      maxBoundsViscosity: 0.8,
    });
    map.attributionControl
      .setPrefix(false)
      .addAttribution('Outline: <a href="https://www.naturalearthdata.com/">Natural Earth</a>');
    map.createPane("land").style.zIndex = 350; // under the dots, above the background
    drawWorldOutline();
    // First view: the box around every site, written into the page by build.py
    const [south, west, north, east] = byId("map").dataset.bounds.split(",").map(Number);
    map.fitBounds(
      [
        [south, west],
        [north, east],
      ],
      { padding: [24, 24], animate: false },
    );
    map.on("moveend", updateZoomOutButton);
    map.on("click", selectNearestDot);
  } catch (error) {
    map = null;
    byId("map").innerHTML =
      '<p class="empty-message">The map could not load. The list below still works.</p>';
  }
}

/* One dot per site, once the data is in. Its look comes from .site-dot in style.css. */
function addMarkers() {
  if (!map) return;
  markers = sites.map((site, index) =>
    L.circleMarker([site.lat, site.lon], {
      radius: DOT_RADIUS,
      className: "site-dot",
      bubblingMouseEvents: false,
    })
      .bindTooltip(escapeHtml(site.name) + " · " + escapeHtml(site.country), {
        direction: "top",
        offset: [0, -6],
      })
      .on("click", () => selectSite(index))
      .on("mouseover", () => {
        if (index !== selectedIndex && !scrollTimer) selectSite(index);
      })
      .addTo(map),
  );
}

/*
 * Touch screens: a tap that misses every dot (they are small for a finger)
 * selects the nearest shown dot within TAP_RADIUS. A tap right on a dot is
 * handled by the dot itself and never gets here.
 */
function selectNearestDot(event) {
  if (!TOUCH.matches) return;
  let nearest = -1;
  let nearestDistance = TAP_RADIUS;
  markers.forEach((marker, index) => {
    if (!visibleSites.has(index) && index !== selectedIndex) return;
    const distance = map
      .latLngToContainerPoint(marker.getLatLng())
      .distanceTo(event.containerPoint);
    if (distance < nearestDistance) [nearest, nearestDistance] = [index, distance];
  });
  if (nearest >= 0) selectSite(nearest);
}

/* Land and country borders, drawn as plain shapes instead of map tiles */
function drawWorldOutline() {
  fetch(WORLD_OUTLINE_URL, { integrity: WORLD_OUTLINE_INTEGRITY })
    .then((response) => response.json())
    .then((world) => {
      const options = { pane: "land", interactive: false };
      const land = topojson.feature(world, world.objects.land);
      const borders = topojson.mesh(world, world.objects.countries, (a, b) => a !== b);
      L.geoJSON(unwrapLongitudes(land), { ...options, style: { className: "land" } }).addTo(map);
      L.geoJSON(unwrapLongitudes(borders), {
        ...options,
        style: { className: "country-border" },
      }).addTo(map);
    })
    .catch((error) => console.error("world outline", error));
}

/*
 * Keeps each ring's longitudes continuous, so shapes that cross ±180° (Russia,
 * Fiji...) don't streak across the whole map. Changes the GeoJSON in place.
 */
function unwrapLongitudes(geojson) {
  const unwrapRing = (ring) => {
    for (let i = 1; i < ring.length; i++) {
      while (ring[i][0] - ring[i - 1][0] > 180) ring[i][0] -= 360;
      while (ring[i][0] - ring[i - 1][0] < -180) ring[i][0] += 360;
    }
    return ring;
  };
  const geometry = geojson.geometry || geojson;
  if (geometry.type === "Polygon") geometry.coordinates.forEach(unwrapRing);
  else if (geometry.type === "MultiPolygon")
    geometry.coordinates.forEach((polygon) => polygon.forEach(unwrapRing));
  else if (geometry.type === "LineString") unwrapRing(geometry.coordinates);
  else if (geometry.type === "MultiLineString") geometry.coordinates.forEach(unwrapRing);
  else if (geometry.features) geometry.features.forEach(unwrapLongitudes);
  return geojson;
}

function fitMapTo(someSites, options = {}) {
  if (!map || !someSites.length) return;
  const bounds = L.latLngBounds(someSites.map((s) => [s.lat, s.lon]));
  map.fitBounds(bounds, { padding: [24, 24], animate: false, ...options });
}

const markerElement = (index) => (markers[index] ? markers[index].getElement() : null);

/* "Zoom out to show selected site": shown when the selected dot is off screen */
function updateZoomOutButton() {
  const selected = sites[selectedIndex];
  byId("zoom-out").hidden = !(
    map &&
    selected &&
    !map.getBounds().contains([selected.lat, selected.lon])
  );
}

/* Pans the map, keeping its zoom, so the selected dot is on screen */
function panToSelected() {
  const selected = sites[selectedIndex];
  if (!map || !selected || map.getBounds().contains([selected.lat, selected.lon])) return;
  map.panTo([selected.lat, selected.lon], { animate: true, duration: 0.4 });
}

/* Fits the map to the filtered sites plus the selected one */
function zoomOutToShowSelected() {
  const indexes = [...(visibleSites || [])].concat(selectedIndex >= 0 ? [selectedIndex] : []);
  fitMapTo(indexes.map((i) => sites[i]));
}

/* Site card ----------------------------------------------------------------- */

/*
 * Selects a site: fills the card, highlights its table row, gallery tile and
 * map dot, and puts its id in the URL.
 */
function selectSite(index, { fromLane = false } = {}) {
  const previousIndex = selectedIndex;
  selectedIndex = index;
  updateHash();

  // A filtered-out site stays on the map only while it is selected
  if (visibleSites && previousIndex >= 0 && !visibleSites.has(previousIndex)) {
    const previousDot = markerElement(previousIndex);
    if (previousDot) previousDot.classList.add("is-hidden");
  }

  const site = sites[index];
  document.title = site.name + " · Six Sides";
  byId("site-card").innerHTML = siteCardHtml(site);
  byId("site-card").scrollTop = 0;
  if (!fromLane) scrollLaneTo(index, "smooth");

  document
    .querySelectorAll(".site-row")
    .forEach((row) => row.classList.toggle("is-selected", +row.dataset.index === index));
  document
    .querySelectorAll(".hex")
    .forEach((tile) => tile.classList.toggle("is-selected", +tile.dataset.index === index));

  // The selected dot: drawn on top, styled by .site-dot.is-selected
  if (map) {
    document
      .querySelectorAll("#map .is-selected")
      .forEach((dot) => dot.classList.remove("is-selected"));
    const dot = markerElement(index);
    if (dot) {
      dot.classList.add("is-selected");
      markers[index].bringToFront();
    }
  }
  updateZoomOutButton();
}

/* Phones: one card per listed site, in the table's order */
function laneHtml(shown) {
  return shown.length
    ? shown
        .map(
          ({ site, index }) =>
            `<article class="site-card lane-card" data-index="${index}">${siteCardHtml(site)}</article>`,
        )
        .join("")
    : '<p class="empty-message">No sites match.</p>';
}

/* Phones: brings a site's card to the middle of the lane, and shows its position */
function scrollLaneTo(index, behavior = "instant") {
  const lane = byId("site-lane");
  const cards = [...lane.querySelectorAll(".lane-card")];
  const position = cards.findIndex((card) => +card.dataset.index === index);
  showLanePosition(position, cards.length);
  if (!PHONE.matches || position < 0) return;
  const card = cards[position];
  lane.scrollTo({ left: card.offsetLeft - (lane.clientWidth - card.offsetWidth) / 2, behavior });
}

/* "3 / 128" above the lane; empty when the selected site is filtered out */
function showLanePosition(position, count) {
  byId("lane-position").textContent = position >= 0 ? `${position + 1} / ${count}` : "";
}

/* Phones: once a swipe stops, selects the card in the middle of the lane */
function selectLaneCard() {
  const lane = byId("site-lane");
  const cards = [...lane.querySelectorAll(".lane-card")];
  if (!PHONE.matches || !cards.length) return;
  const middle = lane.scrollLeft + lane.clientWidth / 2;
  const distance = (card) => Math.abs(card.offsetLeft + card.offsetWidth / 2 - middle);
  const nearest = cards.reduce((best, card) => (distance(card) < distance(best) ? card : best));
  if (+nearest.dataset.index === selectedIndex) return;
  selectSite(+nearest.dataset.index, { fromLane: true });
  showLanePosition(cards.indexOf(nearest), cards.length);
  panToSelected();
}

function siteCardHtml(site) {
  const { photo } = site;

  // Links: the two big buttons, then smaller links below them
  const wikipediaLink = site.wikipedia
    ? ["Wikipedia", site.wikipedia]
    : [
        "Search Wikipedia",
        "https://en.wikipedia.org/w/index.php?search=" +
          encodeURIComponent(site.name + " " + site.country),
      ];
  const morePhotosLink = [
    "More photos",
    "https://commons.wikimedia.org/w/index.php?search=" +
      encodeURIComponent(site.name.replace(/ \(region\)/, "") + " " + site.country) +
      "&title=Special:MediaSearch&type=image",
  ];
  const unescoLink = site.unesco ? [["UNESCO " + site.unesco.kind, site.unesco.url]] : [];
  const otherSourceLinks = site.sources
    .slice(1)
    .map((url) => ["Source: " + new URL(url).hostname.replace(/^www\./, ""), url]);
  const allLinks = [wikipediaLink, morePhotosLink, ...unescoLink, ...otherSourceLinks];

  const locationUrl =
    site.osm ||
    `https://www.openstreetmap.org/?mlat=${site.lat}&mlon=${site.lon}#map=15/${site.lat}/${site.lon}`;
  // Second big button: the first source, else the Wikipedia article, else a Wikipedia search
  const mainSource = site.sources[0] || site.wikipedia;
  const sourceButton = mainSource
    ? externalLink(
        /\.wikipedia\.org\//.test(mainSource) ? "Wikipedia" : "Source",
        mainSource,
        "pill pill-outline",
      )
    : externalLink("Search Wikipedia", wikipediaLink[1], "pill pill-outline");
  const sourceButtonUrl = mainSource || wikipediaLink[1];
  const smallLinks = allLinks
    .filter(([, url]) => url !== sourceButtonUrl)
    .map(([text, url]) => externalLink(text, url))
    .join("");

  const photoHtml = photo
    ? `<img class="card-photo" loading="lazy" src="${photoUrl(site)}" alt="${escapeHtml(site.name)}">`
    : `<div class="card-no-photo">${NO_PHOTO_SVG}</div>`;
  const descriptionHtml = site.description
    ? `<p class="card-description">${escapeHtml(site.description).replace(/\n\n+/g, '</p><p class="card-description">')}</p>`
    : "";
  const manMadeHtml = site.isManMade
    ? `<p class="card-man-made-note">⚒ ${MADE_WORDS[site.made] || "Man-made"}</p>`
    : "";
  const creditHtml = photo
    ? `Photo: ${escapeHtml(photo.author || "Unknown author")} · ${escapeHtml(photo.license || "")}` +
      (photo.source
        ? ` · <a href="${escapeHtml(photo.source)}" target="_blank" rel="noopener">Wikimedia Commons</a>`
        : "")
    : "No photo yet · help by sending one";
  const coordinates = `${site.lat}, ${site.lon}`;
  // "Source intermittente, Vals-les-Bains": the part after the first comma is
  // the place, shown smaller under the title
  const [title, ...placeParts] = site.name.split(", ");
  const place = placeParts.join(", ");

  return `
    ${photoHtml}
    <div class="card-body">
      <div class="card-status">
        <span>${escapeHtml(site.country)}</span>
        <span class="${isVerified(site) ? "is-verified" : ""}">${statusLabel(site)}</span>
      </div>
      <h3>${escapeHtml(title)}</h3>
      ${place ? `<p class="card-place">${escapeHtml(place)}</p>` : ""}
      ${manMadeHtml}
      ${descriptionHtml}
      <div class="ratings">
        ${ratingHtml("Popularity", toDots("popularity", site.popularity))}
        ${ratingHtml("Access", site.access)}
        ${ratingHtml("Columns", site.columns)}
      </div>
      <div class="card-actions">
        ${externalLink("Location", locationUrl, "pill pill-solid")}
        ${sourceButton}
      </div>
      <div class="card-links">${smallLinks}</div>
      <p class="coordinates">Coordinates: ${coordinates} <button type="button" class="copy-coordinates" data-coordinates="${coordinates}">Copy</button></p>
      <p class="photo-credit">${creditHtml}</p>
      <p class="suggest-fix"><a href="${escapeHtml(suggestFixUrl(site))}" target="_blank" rel="noopener">Suggest a fix</a> for this site: a better pin, a photo or a source.</p>
    </div>`;
}

function statusLabel(site) {
  if (site.isManMade) return "⚒ Man-made";
  if (isVerified(site)) return "✓ Verified";
  return (
    "Unverified · " + (site.location !== "exact" ? "approximate pin" : "no photo or source yet")
  );
}

/* One of the three ratings: label, five dots, and a tooltip in words */
function ratingHtml(label, dots) {
  const words =
    dots == null ? "not rated yet" : RATING_WORDS[label][Math.floor(dots)].toLowerCase();
  return `<div class="rating" title="${label}: ${words} (rough estimate)">${label}<span class="rating-dots${dots == null ? " not-rated" : ""}">${scoreDots(dots)}</span></div>`;
}

/* Prefilled "Fix an existing site" GitHub issue */
function suggestFixUrl(site) {
  const fields = new URLSearchParams({
    template: "site.yml",
    title: "Site: " + site.name,
    kind: "Fix an existing site",
    name: site.name + ", " + site.country,
    where: site.lat + ", " + site.lon,
    notes: "Site ID: " + site.id + "\n\n",
  });
  return NEW_ISSUE_URL + "?" + fields;
}

/* Filters and table --------------------------------------------------------- */

function passesFilters(site, query, country) {
  return (
    (showUnverified || isVerified(site)) &&
    (!onlyManMade || site.isManMade) &&
    (!country || site.country === country) &&
    // Every word typed must appear somewhere in the name, country or id
    (!query || query.split(" ").every((word) => site.searchText.includes(word)))
  );
}

/*
 * Applies the filters: shows or hides the map dots, updates the result count
 * and redraws the sorted table.
 */
function renderSites() {
  const query = foldText(byId("search").value);
  const country = byId("country-filter").value;
  const shown = sites
    .map((site, index) => ({ site, index }))
    .filter(({ site }) => passesFilters(site, query, country));
  visibleSites = new Set(shown.map(({ index }) => index));

  if (map) {
    sites.forEach((site, index) => {
      const dot = markerElement(index);
      if (!dot) return;
      // The selected site keeps its dot even when filtered out
      dot.classList.toggle("is-hidden", !visibleSites.has(index) && index !== selectedIndex);
      dot.classList.toggle("is-unverified", !isVerified(site));
    });
  }

  byId("result-count").textContent =
    shown.length === sites.length
      ? `All ${sites.length} sites`
      : `Showing ${shown.length} of ${sites.length} sites`;

  shown.sort((a, b) => compareSites(a.site, b.site));
  byId("site-list").innerHTML =
    tableHeaderHtml() +
    (shown.length
      ? shown.map(({ site, index }) => tableRowHtml(site, index)).join("")
      : '<p class="empty-message">No sites match.</p>');
  byId("site-lane").innerHTML = laneHtml(shown);
  byId("sort-select").value = sortField;
  scrollLaneTo(selectedIndex);
}

/* Selects the site in the table's first row, as sorted (if any row is shown) */
function selectFirstRow() {
  const firstRow = byId("site-list").querySelector(".site-row");
  if (firstRow) selectSite(+firstRow.dataset.index);
}

/*
 * Sorts by the chosen column. Unscored sites always go last. Ties between
 * scores are broken by the other scores (popularity, then access, then
 * columns, highest first), then by name.
 */
const SCORE_ORDER = ["popularity", "access", "columns"];

function compareSites(a, b) {
  const x = a[sortField];
  const y = b[sortField];
  if (x == null || y == null) return (x == null) - (y == null) || a.name.localeCompare(b.name);
  if (typeof x === "string") return sortDirection * x.localeCompare(y);
  if (x !== y) return sortDirection * (x - y);
  for (const field of SCORE_ORDER) {
    const diff = (b[field] ?? -1) - (a[field] ?? -1);
    if (diff) return diff;
  }
  return a.name.localeCompare(b.name);
}

function tableHeaderHtml() {
  const heading = (field, label) => {
    const isSorted = sortField === field;
    const arrow = isSorted ? (sortDirection > 0 ? " ↑" : " ↓") : "";
    return `<button type="button" class="sort-button${isSorted ? " is-sorted" : ""}" data-field="${field}">${label}${arrow}</button>`;
  };
  return `
    <div class="table-row table-header">
      ${heading("name", "Site")}
      ${heading("country", "Country")}
      ${heading("popularity", "Popularity")}
      ${heading("access", "Access")}
      ${heading("columns", "Columns")}
    </div>`;
}

function tableRowHtml(site, index) {
  // Verified natural sites need no icon here: they are the default
  const tag = site.isManMade || !isVerified(site) ? ` ${statusIconHtml(site)}` : "";
  return `
    <button type="button" class="site-row table-row${index === selectedIndex ? " is-selected" : ""}" data-index="${index}">
      <span class="cell-name">${escapeHtml(site.name)}${tag}</span>
      <span class="cell-country">${escapeHtml(site.country)}</span>
      <span class="cell-rating" title="Popularity">${scoreDots(toDots("popularity", site.popularity))}</span>
      <span class="cell-rating" title="Access">${scoreDots(site.access)}</span>
      <span class="cell-rating" title="Columns">${scoreDots(site.columns)}</span>
    </button>`;
}

/* Scrolls the table so a site's row is in the middle */
function scrollTableToRow(index) {
  const row = document.querySelector(`.site-row[data-index="${index}"]`);
  if (!row) return;
  const table = byId("site-table");
  table.scrollTop +=
    row.getBoundingClientRect().top - table.getBoundingClientRect().top - table.clientHeight / 2;
}

function setFilters(unverified, manMade) {
  showUnverified = unverified;
  onlyManMade = manMade;
  byId("toggle-unverified").setAttribute("aria-pressed", unverified);
  byId("toggle-man-made").setAttribute("aria-pressed", manMade);
}

function clearSearchAndFilters() {
  byId("search").value = "";
  byId("country-filter").value = "";
  setFilters(false, false);
}

/*
 * Jumps to a site from outside the atlas (gallery, site index): clears the
 * filters so it shows, selects it and brings the map into view.
 */
function showInAtlas(index) {
  clearSearchAndFilters();
  setFilters(!isVerified(sites[index]), false); // an unverified site needs its toggle on
  renderSites();
  selectSite(index);
  if (map) map.setView([sites[index].lat, sites[index].lon], 4, { animate: false });
  document.querySelector(".map-and-card").scrollIntoView({ behavior: "smooth", block: "center" });
  scrollTableToRow(index);
}

/* When the page is scrolled above the atlas, brings it to the top so results are in view */
function scrollToAtlas() {
  const atlas = byId("atlas");
  if (atlas.getBoundingClientRect().top > 1)
    atlas.scrollIntoView({ behavior: "smooth", block: "start" });
}

/* Gallery ------------------------------------------------------------------- */

/* Hexagon gallery: random verified sites with a photo, new on each visit */
function fillGallery() {
  const picks = sites
    .map((site, index) => ({ site, index }))
    .filter(({ site }) => site.photo && isVerified(site));
  // Fisher–Yates shuffle
  for (let k = picks.length - 1; k > 0; k--) {
    const j = Math.floor(Math.random() * (k + 1));
    [picks[k], picks[j]] = [picks[j], picks[k]];
  }

  const tile = ({ site, index }) => `
    <button type="button" class="hex" data-index="${index}" aria-label="${escapeHtml(site.name)}, ${escapeHtml(site.country)}">
      <span class="hex-fill">
        <img src="${photoUrl(site)}" alt="" loading="lazy">
        <span class="hex-shade"></span>
        <span class="hex-title">${escapeHtml(site.name.split(",")[0])}</span>
        <span class="hex-country">${escapeHtml(site.country)}</span>
      </span>
    </button>`;

  let html = "";
  for (let row = 0; row < GALLERY_ROWS; row++) {
    const start = row * GALLERY_TILES_PER_ROW;
    const tiles = picks
      .slice(start, start + GALLERY_TILES_PER_ROW)
      .map(tile)
      .join("");
    // Every other row shifts half a tile so the rows nest like a honeycomb
    html += `<div class="hex-row${row % 2 ? " is-offset" : ""}">${tiles}</div>`;
  }
  byId("gallery").innerHTML = html;
}

/* URL hash: #<site-id>[&unverified][&manmade] -------------------------------- */

const hashParts = () => decodeURIComponent(location.hash.slice(1)).split("&");

function siteIndexFromHash() {
  const id = hashParts()[0];
  return id ? sites.findIndex((s) => s.id === id) : -1;
}

function updateHash() {
  if (selectedIndex < 0) return;
  const hash =
    "#" +
    sites[selectedIndex].id +
    (showUnverified ? "&unverified" : "") +
    (onlyManMade ? "&manmade" : "");
  if (location.hash !== hash) history.replaceState(null, "", hash);
}

/*
 * Sets the toggles from the hash. Linking to an unverified site turns on
 * "Unverified" so it shows. Returns true if a toggle changed.
 */
function filtersFromHash() {
  const parts = hashParts();
  const index = siteIndexFromHash();
  const unverified = parts.includes("unverified") || (index >= 0 && !isVerified(sites[index]));
  const manMade = parts.includes("manmade");
  const changed = unverified !== showUnverified || manMade !== onlyManMade;
  setFilters(unverified, manMade);
  return changed;
}

/* Downloads ----------------------------------------------------------------- */

function downloadGeoJson() {
  const geojson = {
    type: "FeatureCollection",
    features: sites.map((site) => ({
      type: "Feature",
      geometry: { type: "Point", coordinates: [site.lon, site.lat] },
      properties: {
        id: site.id,
        name: site.name,
        country: site.country,
        level: site.level,
        location: site.location,
        evidence: site.evidence,
        osm: site.osm,
        wikipedia: site.wikipedia,
      },
    })),
  };
  const link = document.createElement("a");
  link.href = URL.createObjectURL(
    new Blob([JSON.stringify(geojson)], { type: "application/geo+json" }),
  );
  link.download = "six-sides.geojson";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

/* Overpass Turbo query listing every OpenStreetMap feature tagged as columnar jointing */
function overpassUrl() {
  const query = '[out:json][timeout:60];\nnwr["geological"="columnar_jointing"];\nout center;';
  return "https://overpass-turbo.eu/?Q=" + encodeURIComponent(query) + "&R";
}

/* Events -------------------------------------------------------------------- */

function setUpEvents() {
  // Gallery tile
  byId("gallery").addEventListener("click", (event) => {
    const tile = event.target.closest(".hex");
    if (tile) showInAtlas(+tile.dataset.index);
  });

  // "Every site, by country" link (its href is #<site-id>)
  byId("all-sites").addEventListener("click", (event) => {
    const link = event.target.closest(".site-index a");
    if (!link) return;
    const index = sites.findIndex((s) => s.id === link.hash.slice(1));
    if (index < 0) return;
    event.preventDefault();
    showInAtlas(index);
  });

  // Table: a heading sorts (click again to reverse), a row selects its site
  byId("site-list").addEventListener("click", (event) => {
    const heading = event.target.closest(".sort-button");
    if (heading) {
      const field = heading.dataset.field;
      if (sortField === field) sortDirection = -sortDirection;
      else {
        sortField = field;
        // Text sorts A to Z first, scores highest first
        sortDirection = field === "name" || field === "country" ? 1 : -1;
      }
      renderSites();
      return;
    }
    const row = event.target.closest(".site-row");
    if (row) selectSite(+row.dataset.index);
  });
  // Phones: the sort menu stands in for the headings
  byId("sort-select").addEventListener("change", (event) => {
    sortField = event.target.value;
    sortDirection = sortField === "name" || sortField === "country" ? 1 : -1;
    renderSites();
  });
  // Phones: swiping the lane selects the card it stops on
  byId("site-lane").addEventListener(
    "scroll",
    () => {
      clearTimeout(laneTimer);
      laneTimer = setTimeout(selectLaneCard, 150);
    },
    { passive: true },
  );
  // Turning a tablet or resizing the window into phone size: show the selected card
  PHONE.addEventListener("change", () => scrollLaneTo(selectedIndex));

  // Hovering a row selects it, but only when the pointer rests on it and
  // never while the page is scrolling (rows slide under a still pointer)
  document.addEventListener(
    "scroll",
    () => {
      clearTimeout(scrollTimer);
      clearTimeout(hoverTimer);
      scrollTimer = setTimeout(() => {
        scrollTimer = 0;
      }, 400);
    },
    { passive: true, capture: true },
  );
  byId("site-list").addEventListener("mouseover", (event) => {
    const row = event.target.closest(".site-row");
    clearTimeout(hoverTimer);
    if (!row || scrollTimer || +row.dataset.index === selectedIndex) return;
    hoverTimer = setTimeout(() => {
      if (!scrollTimer && row.isConnected && row.matches(":hover")) selectSite(+row.dataset.index);
    }, HOVER_SELECT_DELAY);
  });
  byId("site-list").addEventListener("mouseleave", () => clearTimeout(hoverTimer));

  // Filters
  byId("toggle-unverified").addEventListener("click", () => {
    setFilters(!showUnverified, onlyManMade);
    renderSites();
    updateHash();
    scrollToAtlas();
  });
  byId("toggle-man-made").addEventListener("click", () => {
    setFilters(showUnverified, !onlyManMade);
    renderSites();
    if (onlyManMade) selectFirstRow();
    updateHash();
    scrollToAtlas();
  });
  byId("clear-filters").addEventListener("click", () => {
    clearSearchAndFilters();
    renderSites();
    updateHash();
    scrollToAtlas();
    fitMapTo(sites);
  });
  // Search: while typing, select the first matching site (the table's top row)
  byId("search").addEventListener("input", () => {
    renderSites();
    // Nothing among verified sites: show unverified ones too, if any of those match
    if (byId("search").value.trim() && !showUnverified && visibleSites.size === 0) {
      setFilters(true, onlyManMade);
      renderSites();
      if (visibleSites.size === 0) {
        setFilters(false, onlyManMade);
        renderSites();
      }
    }
    scrollToAtlas();
    const firstRow = byId("site-list").querySelector(".site-row");
    if (byId("search").value.trim() && firstRow) {
      if (+firstRow.dataset.index !== selectedIndex) selectSite(+firstRow.dataset.index);
      panToSelected();
    }
  });
  byId("country-filter").addEventListener("change", () => {
    const country = byId("country-filter").value;
    const inCountry = sites.filter((s) => !country || s.country === country);
    // A country with only unverified sites shows them rather than an empty map
    if (country && !showUnverified && !inCountry.some(isVerified)) setFilters(true, onlyManMade);
    renderSites();
    updateHash();
    scrollToAtlas();
    const shown = inCountry.filter(
      (s) => (showUnverified || isVerified(s)) && (!onlyManMade || s.isManMade),
    );
    fitMapTo(shown, { padding: [40, 40], maxZoom: country ? 6 : 9 });
    // Show the country's top site
    if (country) selectFirstRow();
  });

  // Cards (beside the map, or in the lane on phones): "Copy" next to the coordinates
  byId("atlas").addEventListener("click", async (event) => {
    const button = event.target.closest(".copy-coordinates");
    if (!button) return;
    try {
      await navigator.clipboard.writeText(button.dataset.coordinates);
      button.textContent = "Copied";
    } catch (_) {
      button.textContent = "Blocked";
    }
    setTimeout(() => {
      if (button.isConnected) button.textContent = "Copy";
    }, 1500);
  });

  byId("zoom-out").addEventListener("click", zoomOutToShowSelected);
  byId("download-geojson").addEventListener("click", downloadGeoJson);
}
