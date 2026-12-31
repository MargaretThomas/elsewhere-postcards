/* Elsewhere • Vanilla JavaScript community discovery directory.
 * Data-only growth: add or update records in communities.json.
 * Individual illustrations live directly in assets/{category-id}.png.
 * The full records remain searchable even when the cards are distilled.
 */
"use strict";

(() => {
  const PAGE_SIZE = 24;
  const ASSET_BASE = "./assets/";
  const $ = (id) => document.getElementById(id);
  const dom = {
    form: $("filter-form"), search: $("search-input"), category: $("category-filter"),
    location: $("location-filter"), format: $("format-filter"), shuffle: $("shuffle-button"),
    reset: $("reset-button"), grid: $("community-grid"), count: $("results-count"),
    loading: $("loading-state"), error: $("error-state"), errorMessage: $("error-message"),
    retry: $("retry-button"), empty: $("empty-state"), emptyTitle: $("empty-title"),
    emptyMessage: $("empty-message"), emptyReset: $("empty-reset"),
    moreRow: $("load-more-row"), more: $("load-more-button"), remaining: $("remaining-count")
  };

  const state = {
    status: "loading",
    all: [],
    order: [],
    categories: new Map(),
    visibleLimit: PAGE_SIZE,
    filters: { query: "", category: "", location: "", format: "" },
    requestId: 0
  };
  const formatLabels = {
    online: "Online",
    in_person: "In person",
    hybrid: "Hybrid",
    not_applicable: "Not applicable"
  };
  const costLabels = {
    free: "Free",
    paid: "Paid",
    varies: "Cost varies"
  };

  function text(value) {
    return typeof value === "string" ? value.trim() : "";
  }

  function token(value) {
    return text(value).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  }

  function titleCase(value) {
    return value.replace(/[-_]+/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
  }

  function normalizeSearch(value) {
    return text(value).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  }

  function plural(count, singular, pluralName = singular + "s") {
    return count + " " + (count === 1 ? singular : pluralName);
  }

  function safeURL(value) {
    if (!text(value)) return null;
    try {
      const url = new URL(value);
      return ["https:", "http:"].includes(url.protocol) ? url.href : null;
    } catch {
      return null;
    }
  }

  function safeColor(value) {
    return /^#[0-9a-f]{6}$/i.test(text(value)) ? value : "#7795A6";
  }

  function element(tag, className, content) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (content !== undefined) node.textContent = content;
    return node;
  }

  function hideMissingImage(image) {
    image.classList.add("image-missing");
    image.hidden = true;
  }

  function setupStaticImages() {
    document.querySelectorAll("img.decorative-image").forEach((img) => {
      img.addEventListener("error", () => hideMissingImage(img), { once: true });
      if (img.complete && img.naturalWidth === 0) hideMissingImage(img);
    });
  }

  // Unbiased Fisher–Yates shuffle. Never mutate the source records.
  function shuffle(items) {
    const result = [...items];
    for (let i = result.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [result[i], result[j]] = [result[j], result[i]];
    }
    return result;
  }

  function locationLabel(item) {
    const loc = item.location;
    if (typeof loc === "string") return text(loc);
    if (!loc || typeof loc !== "object") return "";
    return [...new Set([text(loc.city), text(loc.country)].filter(Boolean))].join(", ")
      || text(loc.region)
      || (loc.scope === "global" ? "Worldwide" : "");
  }

  function getCategoryId(item) {
    const value = item.category;
    return token(typeof value === "object" && value !== null ? value.id : value)
      || token(item.categoryId) || "other";
  }

  function isListed(item) {
    const status = token(item.status);
    return !item.hidden && !["draft", "archived", "inactive", "unlisted", "private", "deleted"].includes(status);
  }

  function parseDirectory(payload) {
    const root = Array.isArray(payload) ? { communities: payload } : payload;
    if (!root || typeof root !== "object") throw new Error("The JSON must contain a directory object or an array.");
    const list = root.communities ?? root.collections;
    if (!Array.isArray(list)) throw new Error('The JSON needs a "communities" or "collections" array.');
    const categories = new Map();
    if (Array.isArray(root.categories)) {
      for (const definition of root.categories) {
        if (!definition || typeof definition !== "object") continue;
        const id = token(definition.id || definition.label);
        if (!id) continue;
        categories.set(id, {
          id,
          label: text(definition.label) || titleCase(id),
          color: safeColor(definition.color)
        });
      }
    }

    const records = [];
    const seenIds = new Set();
    for (const [index, raw] of list.entries()) {
      if (!raw || typeof raw !== "object" || !text(raw.name) || !isListed(raw)) continue;
      const id = text(raw.id) || "record-" + index;
      if (seenIds.has(id)) continue;
      seenIds.add(id);
      const category = getCategoryId(raw);
      if (!categories.has(category)) {
        categories.set(category, {
          id: category,
          label: text(raw.category?.label) || titleCase(category),
          color: "#7795A6"
        });
      }
      const format = token(raw.format).replace(/-/g, "_");
      const rawLink = typeof raw.link === "object" && raw.link !== null ? raw.link : { url: raw.link };
      const url = safeURL(rawLink.url || raw.joinUrl || raw.website || raw.url);
      const location = locationLabel(raw);
      const tags = Array.isArray(raw.tags) ? [...new Set(raw.tags.map(text).filter(Boolean))] : [];
      const record = {
        id, name: text(raw.name), category, description: text(raw.description),
        tags, location, format, platform: text(raw.platform),
        frequency: text(raw.frequency), cost: text(raw.cost),
        note: text(raw.note),
        link: { url, label: text(rawLink.label) || "Explore community" },
        relatedCommunityIds: Array.isArray(raw.relatedCommunityIds) ? raw.relatedCommunityIds : []
      };
      const locationExtra = raw.location && typeof raw.location === "object"
        ? [text(raw.location.city), text(raw.location.region), text(raw.location.country), text(raw.location.scope)].join(" ")
        : "";
      record.searchText = normalizeSearch([
        record.name, record.description, categories.get(category).label,
        record.platform, record.location, locationExtra, record.frequency,
        record.note, formatLabels[format] || format, costLabels[record.cost] || record.cost,
        ...record.tags
      ].join(" "));
      records.push(record);
    }
    return { records, categories };
  }

  async function loadJSON(source) {
    if (location.protocol === "file:") {
      throw new Error("Open the page through a local web server, not directly from your filesystem.");
    }
    const response = await fetch(source, { cache: "no-cache" });
    if (response.status === 404) {
      throw new Error("The directory JSON file is missing. Check its filename and location.");
    }
    if (!response.ok) throw new Error("The directory data could not be loaded (HTTP " + response.status + ").");
    return await response.json();
  }

  function enableControls(enabled) {
    for (const control of [dom.search, dom.category, dom.location, dom.format, dom.shuffle, dom.reset]) {
      control.disabled = !enabled;
    }
    dom.reset.disabled = !enabled || !hasFilters();
  }

  function fillSelect(select, options, emptyLabel, value) {
    const fragment = document.createDocumentFragment();
    fragment.append(new Option(emptyLabel, ""));
    for (const option of options) {
      fragment.append(new Option(option.label, option.value));
    }
    select.replaceChildren(fragment);
    select.value = options.some((o) => o.value === value) ? value : "";
  }

  function rebuildFilters() {
    const usedCategories = new Set(state.all.map((item) => item.category));
    const categories = [...usedCategories]
      .map((value) => ({ value, label: state.categories.get(value).label }))
      .sort((a, b) => a.label.localeCompare(b.label));
    const locations = [...new Set(state.all.map((item) => item.location).filter(Boolean))]
      .sort((a, b) => a.localeCompare(b)).map((value) => ({ value, label: value }));
    const formats = [...new Set(state.all.map((item) => item.format).filter((value) => value && value !== "not_applicable"))]
      .map((value) => ({ value, label: formatLabels[value] || titleCase(value) }))
      .sort((a, b) => a.label.localeCompare(b.label));

    fillSelect(dom.category, categories, "All interests", state.filters.category);
    fillSelect(dom.location, locations, "All locations", state.filters.location);
    fillSelect(dom.format, formats, "Any format", state.filters.format);
    readFilters();
  }

  function readFilters() {
    state.filters = {
      query: dom.search.value,
      category: dom.category.value,
      location: dom.location.value,
      format: dom.format.value
    };
  }

  function hasFilters() {
    return Object.values(state.filters).some((value) => text(value));
  }

  function filteredRecords() {
    const { query, category, location: place, format } = state.filters;
    const terms = normalizeSearch(query).split(/\s+/).filter(Boolean);
    return state.order.filter((item) =>
      (!category || item.category === category) &&
      (!place || item.location === place) &&
      (!format || item.format === format) &&
      terms.every((term) => item.searchText.includes(term))
    );
  }

  function categoryImage(id) {
    const img = element("img", "category-illustration");
    img.alt = ""; // Category name is shown in text.
    img.width = 112;
    img.height = 112;
    img.loading = "lazy";
    img.decoding = "async";
    img.addEventListener("error", () => hideMissingImage(img), { once: true });
    img.src = ASSET_BASE + id + ".png";
    return img;
  }

  // Preserve the full description in the data/search index; show a short excerpt.
  function excerpt(value, limit = 350) {
    const description = text(value).replace(/\s+/g, " ");
    if (description.length <= limit) return description;
    const prefix = description.slice(0, limit);
    const lastSpace = prefix.lastIndexOf(" ");
    return (lastSpace > limit * .65 ? prefix.slice(0, lastSpace) : prefix)
      .replace(/[\s,;:–—-]+$/, "") + "…";
  }

  function renderCard(record) {
    const category = state.categories.get(record.category);
    const li = element("li");
    li.dataset.communityId = record.id;

    const card = element("article", "community-card");
    card.style.setProperty("--accent", category.color);
    card.dataset.category = category.id;

    // Postcard-style artwork with a category colour pulled directly from the JSON.
    const art = element("div", "card-art");
    art.append(categoryImage(category.id));

    const content = element("div", "card-content");
    content.append(
      element("p", "card-category", category.label),
      element("h3", "card-title", record.name)
    );

    const format = record.format && record.format !== "not_applicable"
      ? (formatLabels[record.format] || titleCase(record.format)) : "";
    const metadata = [record.location, format].filter(Boolean).join(" · ");
    if (metadata) content.append(element("p", "card-meta", metadata));
    if (record.description) {
      content.append(element("p", "card-description", excerpt(record.description)));
    }

    // Keep one clear action; no extra platform labels, tags, or expanded view yet.
    const details = element("div", "card-details");
    if (record.link.url) {
      const link = element("a", "community-link", record.link.label);
      link.href = record.link.url;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.setAttribute("aria-label", record.link.label + ": " + record.name + " (opens in a new tab)");
      const arrow = element("span", "external-mark", "↗");
      arrow.setAttribute("aria-hidden", "true");
      link.append(arrow);
      details.append(link);
    } else {
      details.append(element("span", "link-unavailable", "Public link not available"));
    }
    card.append(art, content, details);
    li.append(card);
    return li;
  }

  function updateCount(total, visible) {
    let message = plural(total, "community", "communities");
    if (state.all.length !== total) message += " of " + state.all.length;
    if (visible < total) message += " · " + visible + " shown";
    dom.count.textContent = message;
  }

  function render({ append = false } = {}) {
    if (state.status !== "ready") return;
    const results = filteredRecords();
    const visible = results.slice(0, state.visibleLimit);
    const fragment = document.createDocumentFragment();
    const start = append ? dom.grid.children.length : 0;
    for (const item of visible.slice(start)) fragment.append(renderCard(item));
    if (append) dom.grid.append(fragment);
    else dom.grid.replaceChildren(fragment);

    dom.empty.hidden = results.length !== 0;
    dom.emptyTitle.textContent = state.all.length ? "No matches yet." : "No communities yet.";
    dom.emptyMessage.textContent = state.all.length ? "Try another search or clear your filters." : "New communities will appear here as the collection grows.";
    dom.emptyReset.hidden = !hasFilters();
    updateCount(results.length, visible.length);

    const remaining = results.length - visible.length;
    dom.moreRow.hidden = remaining <= 0;
    dom.remaining.textContent = remaining > 0 ? plural(remaining, "community", "communities") + " remaining" : "";
    dom.more.textContent = "Show " + Math.min(remaining, PAGE_SIZE) + " more";
    dom.reset.disabled = !hasFilters();
  }

  function filterChanged() {
    readFilters();
    state.visibleLimit = PAGE_SIZE;
    render();
  }

  function clearFilters() {
    dom.form.reset();
    // Explicit values handle dynamically built select options.
    dom.search.value = dom.category.value = dom.location.value = dom.format.value = "";
    filterChanged();
  }

  async function loadDirectory() {
    const request = ++state.requestId;
    state.status = "loading";
    state.visibleLimit = PAGE_SIZE;
    enableControls(false);
    dom.loading.hidden = false;
    dom.error.hidden = true;
    dom.empty.hidden = true;
    dom.moreRow.hidden = true;
    dom.grid.replaceChildren();
    dom.grid.setAttribute("aria-busy", "true");
    dom.count.textContent = "Loading communities…";

    try {
      const source = document.body.dataset.source || "./communities.json";
      const payload = await loadJSON(source);
      const { records, categories } = parseDirectory(payload);
      if (request !== state.requestId) return;

      state.all = records;
      state.categories = categories;
      state.order = shuffle(records); // New random order on every page load.
      state.status = "ready";
      rebuildFilters();
      enableControls(true);
      dom.loading.hidden = true;
      dom.grid.setAttribute("aria-busy", "false");
      render();
    } catch (error) {
      if (request !== state.requestId) return;
      state.status = "error";
      dom.loading.hidden = true;
      dom.error.hidden = false;
      dom.errorMessage.textContent = error instanceof SyntaxError
        ? "The directory JSON is not valid. Check its syntax and try again."
        : error.message || "Please try again.";
      dom.count.textContent = "Directory unavailable";
      dom.grid.setAttribute("aria-busy", "false");
    }
  }

  dom.form.addEventListener("submit", (event) => event.preventDefault());
  dom.search.addEventListener("input", filterChanged);
  [dom.category, dom.location, dom.format].forEach((select) => select.addEventListener("change", filterChanged));
  dom.shuffle.addEventListener("click", () => {
    state.order = shuffle(state.all); // Preserve current filters while refreshing the order.
    state.visibleLimit = PAGE_SIZE;
    render();
  });
  dom.reset.addEventListener("click", clearFilters);
  dom.emptyReset.addEventListener("click", clearFilters);
  dom.more.addEventListener("click", () => {
    const previousCount = dom.grid.children.length;
    state.visibleLimit += PAGE_SIZE;
    render({ append: true });
    // Keep keyboard navigation predictable when the last page hides the button.
    if (dom.moreRow.hidden) {
      const newLink = dom.grid.children[previousCount]?.querySelector("a");
      if (newLink) newLink.focus();
    }
  });
  dom.retry.addEventListener("click", loadDirectory);

  setupStaticImages();
  loadDirectory();
})();
