/* Living Dex — production front-end implementing the Claude Design deliverable
   "Living Dex Tracker v2". The v1 grid plus a per-entry detail sheet (My Catch
   editor + Obtainability zone) and obtainability filters. Wired to the app's
   own API — catch + metadata are server-backed:
     GET  /api/entries   -> entries with embedded { status }
     POST /api/status    -> persist caught + gameOrigin/method/notes (patch-style)
   The obtainability layer reads enrichment fields (availability[], gmaxCapable,
   shinyLockedIn, …) that the API does not yet return; it stays hidden until it
   does. View is generation-scoped (header counts/region/mosaic follow the gen). */
'use strict';

const TYPE_ORDER = ['normal','fire','water','electric','grass','ice','fighting','poison','ground','flying','psychic','bug','rock','ghost','dragon','dark','steel','fairy'];
const TYPE_COLORS = {
  normal:'#A8A77A', fire:'#EE8130', water:'#6390F0', electric:'#F7D02C',
  grass:'#7AC74C', ice:'#96D9D6', fighting:'#C22E28', poison:'#A33EA1',
  ground:'#E2BF65', flying:'#A98FF3', psychic:'#F95587', bug:'#A6B91A',
  rock:'#B6A136', ghost:'#735797', dragon:'#6F35FC', dark:'#705746',
  steel:'#B7B7CE', fairy:'#D685AD',
};
const ROMAN = ['I','II','III','IV','V','VI','VII','VIII','IX'];
const REGIONS = ['Kanto','Johto','Hoenn','Sinnoh','Unova','Kalos','Alola','Galar','Paldea'];
const TINT = 18;
const PLATFORM_ORDER = ['gb','gbc','gba','ds','3ds','switch','switch2','mobile','service'];
const PLATFORM_LABELS = { gb:'GAME BOY', gbc:'GAME BOY COLOR', gba:'GAME BOY ADVANCE', ds:'NINTENDO DS', '3ds':'NINTENDO 3DS', switch:'SWITCH', switch2:'SWITCH 2', mobile:'MOBILE', service:'SERVICES (HOME BRIDGE)' };
const EMU_SUGGESTIONS = ['emu:FireRed','emu:LeafGreen','emu:HeartGold','emu:SoulSilver','emu:Emerald','emu:Platinum'];
const METHOD_FALLBACK = ['caught','bred','hatched','traded','evolved','gift','transferred'];
// Friendly labels for the HOME originGame slugs (falls back to UPPERCASE).
const GAME_LABELS = {
  rb:'Red/Blue', y:'Yellow', gs:'Gold/Silver', c:'Crystal', rs:'Ruby/Sapphire', e:'Emerald',
  frlg:'FireRed/LeafGreen', dp:'Diamond/Pearl', pt:'Platinum', hgss:'HeartGold/SoulSilver',
  bw:'Black/White', b2w2:'Black 2/White 2', xy:'X/Y', oras:'Omega Ruby/Alpha Sapphire',
  sm:'Sun/Moon', usum:'Ultra Sun/Ultra Moon', lgpe:'Let’s Go', swsh:'Sword/Shield',
  bdsp:'Brilliant Diamond/Shining Pearl', pla:'Legends: Arceus', sv:'Scarlet/Violet', za:'Legends: Z-A',
  'frlg-switch':'FireRed/LeafGreen (Switch)', go:'Pokémon GO',
};
// Release ids ('violet') label from the games list once it has loaded.
const gameLabel = (slug) => (slug ? (GAME_LABELS[slug] ?? state.releaseLabels.get(slug) ?? slug.toUpperCase()) : null);

const LD = (l, d) => `light-dark(${l}, ${d})`;
const T = {
  page: LD('#EEF1F4', '#14171C'),
  card: LD('#FFFFFF', '#1B2027'),
  raised: LD('#F6F8FA', '#232A33'),
  border: LD('#D3D9E0', '#2E3742'),
  text: LD('#1B1F24', '#E7ECF2'),
  muted: LD('#5A6472', '#8B94A4'),
  red: LD('#E3350D', '#F4503B'),
  gray: LD('#C6CDD5', '#3A4450'),
  gold: LD('#B8860B', '#F7D02C'),
  owned: LD('#1B9E52', '#3FD07E'),
};

const THEME_KEY = 'livingdex-theme';
const GEN_KEY = 'livingdex-gen';

// Ownership method labels. Which methods apply to a given game comes from the
// API (`applicableMethods` per release) — mobile titles (Pokémon GO) get only
// `digital` ("Playing"), everything else the physical trio.
const METHOD_META = {
  cartridge: { label: 'Cartridge', short: 'Cart' },
  emulator: { label: 'Emulator', short: 'Emu' },
  romhack: { label: 'Romhack', short: 'Hack' },
  digital: { label: 'Playing', short: 'Playing' },
  subscription: { label: 'Active', short: 'Active' },
};
// Canonical order, matching the API, for stable method sets.
const METHOD_ORDER = ['cartridge', 'emulator', 'romhack', 'digital', 'subscription'];

// Planner verdicts → display. Order = how they sort in the planner filter row.
// One status lexicon everywhere: Caught (in the dex), Catchable now, Need a
// game. "Own/Owned" is reserved strictly for games.
const VERDICT_META = {
  ready: { label: 'Catchable now', color: 'owned' },
  'need-game': { label: 'Need a game', color: 'gold' },
  have: { label: 'Caught', color: 'muted' },
  unknown: { label: 'Unknown', color: 'muted' },
  'event-only': { label: 'Event-only', color: 'red' },
};
const VERDICT_ORDER = ['ready', 'need-game', 'have', 'unknown', 'event-only'];

// Acquisition planner: how you'll get games, and how to order the shopping list.
const ACQUIRE_MODES = [
  { key: 'emu-first', label: 'Emu, then cart' },
  { key: 'cartridge-first', label: 'Cart, then emu' },
  { key: 'emulator-only', label: 'Emulator only' },
  { key: 'cartridge-only', label: 'Cartridge only' },
];
const ACQUIRE_RANKS = [
  { key: 'fewest-games', label: 'Fewest games' },
  { key: 'fewest-consoles', label: 'Fewest consoles' },
  { key: 'oldest-gen', label: 'Oldest gen first' },
];
// Plain-language acquisition notes — rendered as flat text, NOT button-like
// pills (a bordered "SUBSCRIBE" reads as a call-to-action it isn't).
const VIA_META = {
  cartridge: { label: 'buy cartridge', color: 'gold' },
  emulator: { label: 'via emulator', color: 'owned' },
  install: { label: 'install', color: 'owned' },
  subscription: { label: 'needs subscription', color: 'gold' },
};
const ACQ_MODE_KEY = 'livingdex-acq-mode';
const ACQ_RANK_KEY = 'livingdex-acq-rank';
const ACQ_GROUP_KEY = 'livingdex-acq-group'; // checklist layout: 'zones' | 'dex'
const APP_VIEW_KEY = 'livingdex-app-view'; // 'dex' | 'planner' | 'hunt' — survive mid-session reloads
const HUNT_KEY = 'livingdex-hunt-game'; // the game currently being played (Hunt view)
const REMAIN_KEY = 'livingdex-hunt-remaining'; // Hunt: show remaining only

// Goal scopes — what "finishing the dex" means (mirrors src/planner/scope.ts).
// A species/regional-form group counts as caught when ANY of its slots is.
const GOAL_SCOPES = [
  { key: 'species', label: 'Species' },
  { key: 'species-regional', label: '+ Regional' },
  { key: 'all', label: 'Everything' },
  { key: 'phased', label: 'Phased' },
];
const SCOPE_KEY = 'livingdex-goal-scope';
const REGIONAL_SEGMENTS = new Set(['alola', 'alolan', 'galar', 'galarian', 'hisui', 'hisuian', 'paldea', 'paldean']);
const isRegionalForm = (slug) => slug.split('_').some((s) => REGIONAL_SEGMENTS.has(s));

// Dex VIEW consolidation — a display choice for the grid only, independent of
// the planner's goal scope. "One per species" collapses a species to a single
// tile (a caught slot represents it, so any-gender/any-form counts as caught).
const DEX_VIEWS = [
  { key: 'all', label: 'Every slot' },
  { key: 'species', label: 'One per species' },
  { key: 'species-regional', label: '+ Regional forms' },
];
const DEX_VIEW_KEY = 'livingdex-dex-view';

// Gender preference — one setting shared by the dex grid and the planner goal.
// "Distinct only" collapses ♂/♀ pairs unless the species is visually
// gender-dimorphic (has_gender_differences from the games' data).
const GENDER_PREFS = [
  { key: 'all', label: 'All' },
  { key: 'distinct', label: 'Distinct only' },
];
const GENDER_KEY = 'livingdex-gender-pref';

// How a game's catches reach Pokémon HOME. Rank = simplicity (lower is simpler),
// used to pick the easiest route among the games a species is available in.
const REACH = {
  native: { rank: 0, tag: 'HOME-native', direct: true },
  go: { rank: 1, tag: 'via GO', direct: true },
  bank: { rank: 2, tag: 'via Pokémon Bank', direct: false },
  chain: { rank: 3, tag: 'via transfer chain', direct: false },
  none: { rank: 8, tag: 'no HOME route', direct: false },
  unknown: { rank: 9, tag: 'route unknown', direct: false },
};

const state = {
  loading: true,
  entries: [],
  gensAvailable: new Set(),
  gen: 1,
  status: 'all',
  query: '',
  types: [],
  obtain: { owned: false, switch: false, shiny: false, gmax: false, tera: false },
  gameFilter: '',
  games: [],
  ownedGroupIds: new Set(),
  ownedReleaseIds: new Set(), // the exact cartridges owned (version exclusives)
  releaseGroup: new Map(), // release id of a paired game ('violet') -> its group ('sv')
  releaseLabels: new Map(), // release id -> label ('violet' -> 'Violet')
  transfer: {}, // gameId -> TransferInfo (how that game reaches HOME)
  view: 'dex', // 'dex' | 'planner' | 'hunt'
  huntGameId: null, // Hunt view: the game being played right now (persisted)
  huntLabel: '',
  remainingOnly: false, // Hunt: hide already-caught rows
  quickLogQuery: '', // Hunt: quick-log search text (survives in-place re-renders)
  planConfigOpen: false, // planner strategy chips disclosure
  expandedZones: new Set(), // Hunt: user-expanded fully-caught zones
  collapsedZones: new Set(), // Hunt: user-collapsed zones
  plan: {}, // entryKey -> SpeciesPlan verdict
  planSummary: null,
  acquisitions: [],
  planFilter: 'all', // 'all' | verdict
  acquireMode: 'emu-first',
  acquireRank: 'fewest-games',
  acquirePlan: null,
  acqStepFilter: null, // itinerary stop id whose species are shown
  acqStepKeys: null,   // Set of entryKeys assigned to that stop
  acqStepExtraKeys: null, // Set of other missing entryKeys also catchable there (snapshot)
  acqStepLabel: '',
  acqGroupMode: 'zones', // checklist layout: hunt route by zone, or plain dex order
  goalScope: 'phased', // planner GoalScope — what the PLAN counts toward "done"
  planPhase: null,     // {n, of, label, caught, total} from the API when scope is phased
  dexView: 'all',      // dex grid consolidation — display only, independent of goalScope
  genderPref: 'all',   // 'all' | 'distinct' — shared by the grid and the plan
  theme: 'auto',
};

/* ---------- dex view consolidation (grouping mirrors src/planner/scope.ts) ---------- */
// Cache of the visible entryKey set for the dex VIEW; null = every slot shows.
let scopeCache = { view: null, gender: null, keys: null };
function invalidateScope() { scopeCache = { view: null, gender: null, keys: null }; }

const GENDER_RANK = { male: 0, genderless: 1, female: 2 };

/** Slot universe under the gender preference (mirrors scope.ts slotEntries). */
function slotList() {
  if (state.genderPref !== 'distinct') return state.entries;
  const out = [];
  const pairs = new Map();
  for (const e of state.entries) {
    if ((e.gender !== 'male' && e.gender !== 'female') || e.genderVisualDiff) { out.push(e); continue; }
    const key = `${e.dex}:${e.formSlug}`;
    const arr = pairs.get(key);
    if (arr) arr.push(e); else pairs.set(key, [e]);
  }
  for (const members of pairs.values()) {
    members.sort((a, b) =>
      Number(isCaught(b)) - Number(isCaught(a)) ||
      (GENDER_RANK[a.gender] ?? 9) - (GENDER_RANK[b.gender] ?? 9) ||
      a.entryKey.localeCompare(b.entryKey));
    out.push(members[0]);
  }
  return out;
}

function scopeRepresentatives(slots, regional) {
  const groups = new Map();
  for (const e of slots) {
    const isReg = isRegionalForm(e.formSlug);
    if (isReg && !regional) continue;
    const key = isReg ? `${e.dex}:${e.formSlug}` : String(e.dex);
    const arr = groups.get(key);
    if (arr) arr.push(e); else groups.set(key, [e]);
  }
  const reps = [];
  for (const members of groups.values()) {
    members.sort((a, b) =>
      Number(isCaught(b)) - Number(isCaught(a)) ||
      Number(b.formSlug === 'default') - Number(a.formSlug === 'default') ||
      (GENDER_RANK[a.gender] ?? 9) - (GENDER_RANK[b.gender] ?? 9) ||
      a.entryKey.localeCompare(b.entryKey));
    reps.push(members[0]);
  }
  return reps;
}

/** The entryKey Set the dex VIEW shows (null = every slot, all genders). */
function scopeKeys() {
  if (scopeCache.view === state.dexView && scopeCache.gender === state.genderPref) return scopeCache.keys;
  const view = state.dexView;
  const slots = slotList();
  let keys = null;
  if (view === 'species' || view === 'species-regional') {
    keys = new Set(scopeRepresentatives(slots, view === 'species-regional').map((e) => e.entryKey));
  } else if (state.genderPref === 'distinct') {
    keys = new Set(slots.map((e) => e.entryKey));
  }
  scopeCache = { view, gender: state.genderPref, keys };
  return keys;
}
const inScope = (e) => { const k = scopeKeys(); return !k || k.has(e.entryKey); };

/** The simplest HOME route among the games a species is available in (or null). */
function bestHomeRoute(e) {
  if (!hasEnrichment(e)) return null;
  let best = null;
  for (const a of e.availability) {
    const info = state.transfer[a.gameId];
    if (!info || info.reach === 'none' || info.reach === 'unknown') continue;
    const rank = (REACH[info.reach] ?? REACH.unknown).rank;
    if (!best || rank < best.rank) best = { rank, info };
  }
  return best ? best.info : null;
}

// Games are individual releases (Red and Blue are separate); obtainability
// availability is per version-group. Owning either release lights up its group,
// so the "owned" signal is keyed by the owned releases' versionGroups — except a
// version exclusive (availability `versions`), which needs one of its cartridges.
function setGamesState(games) {
  state.games = games;
  state.ownedGroupIds = new Set(games.filter((g) => g.owned).map((g) => g.versionGroup));
  state.ownedReleaseIds = new Set(games.filter((g) => g.owned).map((g) => g.gameId));
  state.releaseLabels = new Map(games.map((g) => [g.gameId, g.label]));
  const perGroup = new Map();
  for (const g of games) perGroup.set(g.versionGroup, (perGroup.get(g.versionGroup) ?? 0) + 1);
  state.releaseGroup = new Map(games.filter((g) => perGroup.get(g.versionGroup) > 1).map((g) => [g.gameId, g.versionGroup]));
}

/** Can you catch this availability entry in a game you own? */
const ownsAvail = (a) => state.ownedGroupIds.has(a.gameId)
  && (!a.versions || a.versions.some((v) => state.ownedReleaseIds.has(v)));

/** "Violet only" for a version exclusive, else null. */
const versionsNote = (a) => (a.versions && a.versions.length ? `${a.versions.map(gameLabel).join(' / ')} only` : null);

/**
 * The availability entry for a planner stop. A stop is a version group ('sv')
 * or, for version exclusives, one cartridge ('violet') — which matches its
 * group's entry only when that cartridge has it.
 */
function availAt(e, stopId) {
  if (!hasEnrichment(e)) return null;
  const group = state.releaseGroup.get(stopId);
  if (group) return e.availability.find((a) => a.gameId === group && (!a.versions || a.versions.includes(stopId))) ?? null;
  return e.availability.find((a) => a.gameId === stopId) ?? null;
}

const el = {};
const $ = (id) => document.getElementById(id);

function applyStyles(node, styles) {
  for (const [k, v] of Object.entries(styles)) {
    if (k.startsWith('--')) node.style.setProperty(k, String(v));
    else node.style[k] = String(v);
  }
}
function elem(tag, styles, text) {
  const n = document.createElement(tag);
  if (styles) applyStyles(n, styles);
  if (text !== undefined) n.textContent = text;
  return n;
}

async function api(path, options) {
  const res = await fetch(path, options);
  if (!res.ok) {
    let detail = res.statusText;
    try { detail = (await res.json()).error ?? detail; } catch { /* not json */ }
    throw new Error(detail);
  }
  return res.json();
}

let toastTimer;
function toast(message, isError, action) {
  el.toast.replaceChildren(document.createTextNode(message));
  if (action) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'toast-action'; b.textContent = action.label;
    b.addEventListener('click', () => { clearTimeout(toastTimer); el.toast.hidden = true; action.onClick(); });
    el.toast.append(b);
  }
  el.toast.classList.toggle('error', Boolean(isError));
  el.toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.toast.hidden = true; }, action ? 8000 : 6000);
}

/* ---------- phone bottom sheets (filters / actions) ----------
   The chip rows and header action buttons live in the topbar markup (desktop
   shows them inline). On phones a bottom sheet ADOPTS those exact nodes while
   open and returns them on close, so all existing render/update paths keep
   working regardless of where the controls currently sit. */
const utilSheet = { scrim: null, kind: null, homes: new Map(), doneBtn: null, onKey: null };

function openUtilSheet(kind) {
  if (utilSheet.kind === kind) return;
  closeUtilSheet();
  const scrim = document.createElement('div');
  scrim.className = 'util-scrim';
  const panel = document.createElement('div');
  panel.className = `util-sheet ${kind === 'filters' ? 'filter-sheet' : 'actions-sheet'}`;
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-modal', 'true');
  panel.setAttribute('aria-label', kind === 'filters' ? 'Filters' : 'Actions');
  const body = document.createElement('div');
  body.className = 'util-sheet-body';
  const adopt = (node, label) => {
    if (!node) return;
    utilSheet.homes.set(node, { parent: node.parentNode, next: node.nextSibling });
    if (label) {
      const l = document.createElement('div');
      l.className = 'util-sheet-label'; l.textContent = label;
      body.append(l);
    }
    body.append(node);
  };
  if (kind === 'filters') {
    adopt(el.genChips, 'GENERATION');
    adopt(el.statusChips, 'STATUS');
    adopt(el.typeChips, 'TYPES');
    adopt(el.obtainRow); // carries its own OBTAINABLE label; stays hidden without enrichment
    const footer = document.createElement('div');
    footer.className = 'util-sheet-footer';
    const done = document.createElement('button');
    done.type = 'button'; done.dataset.role = 'filter-done';
    done.addEventListener('click', closeUtilSheet);
    footer.append(done);
    panel.append(body, footer);
    utilSheet.doneBtn = done;
    el.filtersBtn.setAttribute('aria-expanded', 'true');
  } else {
    for (const node of el.topbar.querySelectorAll('.io .io-extra')) adopt(node);
    panel.append(body);
    el.moreBtn.setAttribute('aria-expanded', 'true');
  }
  scrim.addEventListener('click', (ev) => { if (ev.target === scrim) closeUtilSheet(); });
  utilSheet.onKey = (ev) => { if (ev.key === 'Escape') closeUtilSheet(); };
  document.addEventListener('keydown', utilSheet.onKey);
  scrim.append(panel);
  document.body.append(scrim);
  utilSheet.scrim = scrim;
  utilSheet.kind = kind;
  updateFilterDone();
}

function closeUtilSheet() {
  if (!utilSheet.scrim) return;
  for (const [node, home] of utilSheet.homes) home.parent.insertBefore(node, home.next);
  utilSheet.homes.clear();
  document.removeEventListener('keydown', utilSheet.onKey);
  utilSheet.onKey = null;
  utilSheet.scrim.remove();
  utilSheet.scrim = null; utilSheet.kind = null; utilSheet.doneBtn = null;
  if (el.filtersBtn) el.filtersBtn.setAttribute('aria-expanded', 'false');
  if (el.moreBtn) el.moreBtn.setAttribute('aria-expanded', 'false');
}

/** Live result count on the filter sheet's Done button. */
function updateFilterDone() {
  if (utilSheet.doneBtn) utilSheet.doneBtn.textContent = `SHOW ${visibleEntries().length} ENTRIES`;
}

/* ---------- theme ---------- */
function syncTheme() {
  document.documentElement.style.colorScheme = state.theme === 'auto' ? 'light dark' : state.theme;
  el.themeBtn.textContent = state.theme === 'auto' ? '◐ Auto' : state.theme === 'light' ? '○ Light' : '● Dark';
  el.themeBtn.title = `Theme: ${state.theme}${state.theme === 'auto' ? ' (follows system)' : ''} — click to cycle`;
}
function cycleTheme() {
  state.theme = state.theme === 'auto' ? 'light' : state.theme === 'light' ? 'dark' : 'auto';
  try { localStorage.setItem(THEME_KEY, state.theme); } catch { /* ignore */ }
  syncTheme();
}

/* ---------- style helpers ---------- */
function chipBase() {
  return {
    display: 'inline-flex', alignItems: 'center', gap: '7px',
    minHeight: '40px', padding: '0 14px', borderRadius: '999px',
    fontFamily: "'Atkinson Hyperlegible', system-ui, sans-serif",
    fontSize: '13px', fontWeight: '700', cursor: 'pointer',
    WebkitTapHighlightColor: 'transparent',
  };
}

function tileStyle(e, isCaught) {
  const c1 = TYPE_COLORS[e.types[0]];
  const c2 = e.types[1] ? TYPE_COLORS[e.types[1]] : null;
  const base = {
    display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '2px',
    padding: '10px 8px 12px', borderRadius: '14px', border: 'none',
    cursor: 'pointer', width: '100%', minHeight: '44px', font: 'inherit',
    textAlign: 'center', WebkitTapHighlightColor: 'transparent', touchAction: 'manipulation',
    transition: 'background 0.25s ease, box-shadow 0.25s ease',
  };
  let dyn;
  if (isCaught) {
    const fill = `color-mix(in oklab, ${c1} ${TINT}%, ${T.card})`;
    const ring = `inset 0 0 0 1.5px color-mix(in oklab, ${c1} 45%, ${T.border})` + (c2 ? `, inset 0 -3px 0 0 ${c2}` : '');
    dyn = {
      background: fill, boxShadow: ring,
      '--fill-hover': `color-mix(in oklab, ${c1} ${TINT + 8}%, ${T.card})`,
      '--ring-hover': `inset 0 0 0 2px color-mix(in oklab, ${c1} 70%, ${T.border})` + (c2 ? `, inset 0 -3px 0 0 ${c2}` : ''),
      '--num': `color-mix(in oklab, ${c1} 55%, ${T.text})`,
      '--name': T.text, '--sf': 'none', '--dot1': c1, '--dot2': c2 || 'transparent',
    };
  } else {
    dyn = {
      background: T.raised, boxShadow: `inset 0 0 0 1.5px ${T.border}`,
      '--fill-hover': T.card,
      '--ring-hover': `inset 0 0 0 2px color-mix(in oklab, ${c1} 55%, ${T.border})`,
      '--num': T.muted, '--name': T.muted, '--sf': 'grayscale(1) opacity(0.5)',
      '--dot1': T.gray, '--dot2': c2 ? T.gray : 'transparent',
    };
  }
  return { ...base, ...dyn };
}

const genderMark = (g) => (g === 'male' ? '♂' : g === 'female' ? '♀' : '');
// Colour-coded so ♂/♀ reads at a glance (theme-aware blue/pink).
const GENDER_COLORS = { male: 'light-dark(#2E6DB8, #7EB2F0)', female: 'light-dark(#C93B72, #F48FB8)' };
const genderColor = (g) => GENDER_COLORS[g] ?? 'var(--num)';

/* ---------- sprite normalization ----------
   Source sprites frame their subject wildly differently (classic pixel art is
   mostly transparent padding; mega/gmax renders fill the frame), so identical
   <img> boxes LOOK wildly different sizes. Normalize once per unique URL:
   crop to the opaque bounding box and rescale to fill a fixed canvas, no
   smoothing (stays crisp pixel art). Cached data-URLs; any failure (CORS
   taint, decode error) falls back to the original image silently. */
const SPRITE_BOX = 68;
const SPRITE_CANVAS = SPRITE_BOX * 2; // 2× for retina crispness
const spriteCache = new Map(); // url -> { dataUrl, rendering } | null (null = don't retry)

function applyNormalized(imgEl, entry) {
  imgEl.src = entry.dataUrl;
  imgEl.style.imageRendering = entry.rendering;
}

function normalizedSprite(url, imgEl) {
  const cached = spriteCache.get(url);
  if (cached) { applyNormalized(imgEl, cached); return; }
  if (cached === null) return;
  const probe = new Image();
  probe.crossOrigin = 'anonymous';
  probe.onload = () => {
    try {
      const w = probe.naturalWidth, h = probe.naturalHeight;
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      const ctx = c.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(probe, 0, 0);
      const data = ctx.getImageData(0, 0, w, h).data;
      let minX = w, minY = h, maxX = -1, maxY = -1;
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          if (data[(y * w + x) * 4 + 3] > 8) {
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
          }
        }
      }
      if (maxX < 0) { spriteCache.set(url, null); return; } // fully transparent
      const bw = maxX - minX + 1, bh = maxY - minY + 1;
      const scale = Math.min(SPRITE_CANVAS / bw, SPRITE_CANVAS / bh);
      const out = document.createElement('canvas');
      out.width = SPRITE_CANVAS; out.height = SPRITE_CANVAS;
      const octx = out.getContext('2d');
      // Downscaling a big render (HOME art): smooth, high quality. Upscaling
      // small pixel art: nearest-neighbour so it stays crisp.
      const smooth = scale < 1;
      octx.imageSmoothingEnabled = smooth;
      if (smooth) octx.imageSmoothingQuality = 'high';
      const dw = Math.max(1, Math.round(bw * scale)), dh = Math.max(1, Math.round(bh * scale));
      octx.drawImage(c, minX, minY, bw, bh, Math.floor((SPRITE_CANVAS - dw) / 2), SPRITE_CANVAS - dh, dw, dh);
      const entry = { dataUrl: out.toDataURL(), rendering: smooth ? 'auto' : 'pixelated' };
      spriteCache.set(url, entry);
      applyNormalized(imgEl, entry);
    } catch { spriteCache.set(url, null); } // tainted canvas etc. — keep original
  };
  probe.onerror = () => spriteCache.set(url, null);
  probe.src = url;
}
const isCaught = (e) => Boolean(e.status && e.status.caught);
/** HOME-derived at-a-glance markers shown on caught tiles. */
function specimenBadges(e) {
  const sp = e.specimen;
  if (!sp) return [];
  const out = [];
  if (sp.shiny) out.push({ kind: 'shiny', glyph: '✨', title: 'Shiny' });
  if (sp.event) out.push({ kind: 'event', glyph: '🎁', title: 'Event / gift' });
  if (sp.ivPerfect === 6) out.push({ kind: 'sixiv', glyph: '★', title: 'Perfect IVs (6×31)' });
  return out;
}
const hasEnrichment = (e) => Array.isArray(e.availability);
function enrichmentPresent() { return state.entries.some(hasEnrichment); }

/* ---------- selectors ---------- */
// gen 0 = ALL: the whole national dex at once (browse/search without picking a gen)
function genEntries() { return state.entries.filter((e) => (state.gen === 0 || e.generation === state.gen) && inScope(e)); }
function matchesFilters(e) {
  if (state.types.length && !e.types.some((t) => state.types.includes(t))) return false;
  const c = isCaught(e);
  if (state.status === 'needed' && c) return false;
  if (state.status === 'caught' && !c) return false;
  const ob = state.obtain;
  // Obtainability filters exclude an entry only when we KNOW the flag is false
  // (the entry has obtainability data). Entries with no data yet are "unknown"
  // and are kept rather than silently hidden — we never assert a guess.
  if (hasEnrichment(e)) {
    // "Owned" hides only entries we KNOW aren't in a game you own; entries with
    // no availability data stay visible (unknown, never a guess) — same rule as
    // the other obtainability filters below.
    if (ob.owned && state.ownedGroupIds.size > 0 && !e.availability.some(ownsAvail)) return false;
    if (ob.switch && !e.catchableOnSwitch) return false;
    if (ob.shiny && !e.shinyLegalSomewhere) return false;
    if (ob.gmax && !e.gmaxCapable) return false;
    if (ob.tera && !e.teraAvailable) return false;
  }
  if (state.gameFilter && !(hasEnrichment(e) && e.availability.some((a) => a.gameId === state.gameFilter))) return false;
  const q = state.query.trim().toLowerCase();
  if (q) {
    const qNum = /^#?\d+$/.test(q) ? parseInt(q.replace('#', ''), 10) : null;
    if (qNum !== null) { if (e.dex !== qNum) return false; }
    else if (!(e.name.toLowerCase().includes(q) || (e.formLabel ?? '').toLowerCase().includes(q))) return false;
  }
  return true;
}
function visibleEntries() {
  // A typed query escapes the gen filter — "do I have a Klawf yet?" must not
  // dead-end just because the header happens to be pinned to Kanto.
  const q = state.query.trim();
  const pool = q ? state.entries.filter(inScope) : genEntries();
  return pool.filter(matchesFilters);
}
function obtainActiveCount() {
  return Object.values(state.obtain).filter(Boolean).length + (state.gameFilter ? 1 : 0);
}

/* ---------- chrome ---------- */
function renderChrome() {
  const scoped = genEntries();
  const total = scoped.length;
  const caughtCount = scoped.filter(isCaught).length;
  const pct = total ? Math.round((caughtCount / total) * 100) : 0;

  el.region.textContent = state.gen === 0 ? 'National' : (REGIONS[state.gen - 1] ?? `Gen ${ROMAN[state.gen - 1] ?? state.gen}`);
  el.caught.textContent = String(caughtCount);
  el.total.textContent = `/ ${total}`;
  el.pct.textContent = `${pct}%`;
  el.progress.setAttribute('aria-label', `${caughtCount} of ${total} caught — ${pct}%`);
  el.progress.title = `${caughtCount} of ${total} caught — ${pct}%`;

  el.progress.replaceChildren();
  if (total) {
    for (const t of TYPE_ORDER) {
      const n = scoped.filter((e) => e.types[0] === t && isCaught(e)).length;
      if (n > 0) {
        const seg = elem('span', { flex: `0 0 ${((n / total) * 100).toFixed(3)}%`, background: TYPE_COLORS[t], height: '100%', display: 'block' });
        el.progress.append(seg);
      }
    }
  }

  renderGenChips();
  renderStatusChips(caughtCount, total);
  renderTypeChips();
  renderObtain();
  renderViewChips();

  // Phone Filters toggle: surface how many filters are active while collapsed.
  const fc = state.types.length + (state.status !== 'all' ? 1 : 0) + obtainActiveCount();
  el.filtersBtn.textContent = fc ? `Filters · ${fc}` : 'Filters';
  updateFilterDone(); // live count while the filter sheet is open
}

// Dex VIEW consolidation chips — a display choice, deliberately separate from
// the planner's GOAL scope (planning what to catch ≠ how you browse the dex).
function renderViewChips() {
  el.viewChips.replaceChildren();
  for (const v of DEX_VIEWS) {
    const active = state.dexView === v.key;
    const btn = elem('button', {
      ...chipBase(), minHeight: '38px', fontSize: '12.5px',
      background: active ? T.text : T.card, border: `1.5px solid ${active ? T.text : T.border}`,
      color: active ? T.page : T.muted,
    }, v.label);
    btn.type = 'button'; btn.dataset.view = v.key;
    btn.setAttribute('aria-pressed', String(active));
    btn.addEventListener('click', () => setDexView(v.key));
    el.viewChips.append(btn);
  }
  el.genderChips.replaceChildren();
  genderChips(el.genderChips);
}

function renderGenChips() {
  el.genChips.replaceChildren();
  const chips = [
    { n: 0, label: 'ALL', title: 'National dex — every generation at once', hasData: state.gensAvailable.size > 0 },
    ...ROMAN.map((r, i) => ({
      n: i + 1, label: r,
      title: state.gensAvailable.has(i + 1) ? `Generation ${r} — ${REGIONS[i] ?? ''}`.trim() : `Generation ${r} — no data`,
      hasData: state.gensAvailable.has(i + 1),
    })),
  ];
  for (const c of chips) {
    const active = state.gen === c.n;
    const btn = elem('button', {
      ...chipBase(), minWidth: '44px', justifyContent: 'center', padding: '0 10px',
      fontFamily: "'IBM Plex Mono', monospace", fontSize: '12.5px', fontWeight: '600',
      background: active ? T.text : T.card, border: `1.5px solid ${active ? T.text : T.border}`,
      color: active ? T.page : c.hasData ? T.text : T.muted, opacity: c.hasData || active ? '1' : '0.55',
      cursor: c.hasData ? 'pointer' : 'not-allowed',
    }, c.label);
    btn.type = 'button'; btn.dataset.gen = String(c.n);
    btn.setAttribute('aria-pressed', String(active));
    btn.title = c.title;
    if (!c.hasData) btn.disabled = true; else btn.addEventListener('click', () => setGen(c.n));
    el.genChips.append(btn);
  }
}

function renderStatusChips(caughtCount, total) {
  const options = [
    { key: 'all', label: 'All' },
    { key: 'needed', label: `Needed ${total - caughtCount}` },
    { key: 'caught', label: `Caught ${caughtCount}` },
  ];
  el.statusChips.replaceChildren();
  for (const o of options) {
    const active = state.status === o.key;
    const btn = elem('button', {
      ...chipBase(), minHeight: '38px', padding: '0 14px',
      background: active ? T.card : 'transparent',
      border: active ? `1.5px solid ${T.border}` : '1.5px solid transparent',
      color: active ? T.text : T.muted, boxShadow: active ? '0 1px 2px rgba(0,0,0,0.08)' : 'none',
    }, o.label);
    btn.type = 'button'; btn.dataset.status = o.key;
    btn.setAttribute('aria-pressed', String(active));
    btn.addEventListener('click', () => { state.status = o.key; render(); });
    el.statusChips.append(btn);
  }
}

function renderTypeChips() {
  el.typeChips.replaceChildren();
  for (const t of TYPE_ORDER) {
    const c = TYPE_COLORS[t];
    const sel = state.types.includes(t);
    const btn = elem('button', {
      ...chipBase(), fontSize: '12.5px',
      background: sel ? `color-mix(in oklab, ${c} 22%, ${T.card})` : T.card,
      border: `1.5px solid ${sel ? `color-mix(in oklab, ${c} 65%, ${T.border})` : T.border}`,
      color: sel ? T.text : T.muted,
    });
    btn.type = 'button'; btn.dataset.type = t;
    btn.setAttribute('aria-pressed', String(sel));
    btn.append(elem('span', { width: '9px', height: '9px', borderRadius: '50%', background: c, flexShrink: 0 }), document.createTextNode(t.charAt(0).toUpperCase() + t.slice(1)));
    btn.addEventListener('click', () => {
      state.types = sel ? state.types.filter((x) => x !== t) : [...state.types, t];
      render();
    });
    el.typeChips.append(btn);
  }
  if (state.types.length) {
    const clear = elem('button', null, 'clear types');
    clear.type = 'button'; clear.className = 'clear-types';
    clear.addEventListener('click', () => { state.types = []; render(); });
    el.typeChips.append(clear);
  }
}

function renderObtain() {
  const present = enrichmentPresent();
  el.obtainRow.hidden = !present;
  if (!present) return;
  const defs = [
    // "In a game you own" only appears once at least one game is owned — an
    // otherwise-dead filter is more confusing than absent.
    ...(state.ownedGroupIds.size > 0 ? [{ key: 'owned', label: 'In a game I own', accent: T.owned }] : []),
    { key: 'switch', label: 'Switch' }, { key: 'shiny', label: 'Shiny-legal' },
    { key: 'gmax', label: 'GMax' }, { key: 'tera', label: 'Tera' },
  ];
  el.obtainChips.replaceChildren();
  for (const o of defs) {
    const sel = state.obtain[o.key];
    const on = o.accent ?? T.text;
    const btn = elem('button', {
      ...chipBase(), minHeight: '38px', fontSize: '12.5px',
      background: sel ? on : T.card, border: `1.5px solid ${sel ? on : T.border}`,
      color: sel ? T.page : T.muted,
    }, o.label);
    btn.type = 'button'; btn.dataset.obtain = o.key;
    btn.setAttribute('aria-pressed', String(sel));
    btn.addEventListener('click', () => { state.obtain = { ...state.obtain, [o.key]: !state.obtain[o.key] }; render(); });
    el.obtainChips.append(btn);
  }
  // populate game options once from the entries' availability
  const games = new Map();
  for (const e of state.entries) if (hasEnrichment(e)) for (const a of e.availability) if (!games.has(a.gameId)) games.set(a.gameId, a.label);
  const current = state.gameFilter;
  el.gameSelect.replaceChildren(elem('option', null, 'in any game…'));
  el.gameSelect.firstChild.value = '';
  for (const [gameId, label] of games) {
    const opt = elem('option', null, label); opt.value = gameId; el.gameSelect.append(opt);
  }
  el.gameSelect.value = current;
}

/* ---------- grid ---------- */
function tileHint(e) {
  if (hasEnrichment(e) && e.unobtainableLegit) return { hint: '⊘', title: 'Event-only — trade from another player' };
  if (hasEnrichment(e) && e.gmaxCapable) return { hint: 'G✦', title: 'Gigantamax-capable' };
  return { hint: '', title: '' };
}

const lp = { timer: null, fired: false, x: 0, y: 0 };
function startLongPress(entryKey, ev) {
  lp.fired = false;
  lp.x = ev.clientX; lp.y = ev.clientY;
  clearTimeout(lp.timer);
  lp.timer = setTimeout(() => { lp.fired = true; openSheet(entryKey); }, 500);
}
function cancelLongPress() { clearTimeout(lp.timer); }

function tileMarkup(e) {
  const c = isCaught(e);
  const wrap = elem('div', null); wrap.className = 'tile';

  const btn = elem('button', tileStyle(e, c));
  btn.type = 'button'; btn.className = 'tile-body'; btn.dataset.entryKey = e.entryKey;
  btn.setAttribute('aria-pressed', String(c));
  btn.title = `${e.name}${e.formLabel ? ' — ' + e.formLabel : ''} · ${e.types.join(' / ')} · ${c ? 'caught — tap to unmark' : 'needed — tap to mark caught'} · long-press or ⋯ for details`;

  // Top row stays sparse — number + type dots only — so nothing crowds the ⋯.
  const head = elem('span', { display: 'flex', width: '100%', alignItems: 'center', gap: '4px', paddingRight: '38px', minHeight: '16px' });
  const num = elem('span', { display: 'inline-flex', alignItems: 'center', gap: '5px', fontFamily: "'IBM Plex Mono', monospace", fontSize: '11px', fontWeight: '600', letterSpacing: '0.05em', color: 'var(--num)' });
  num.textContent = '#' + String(e.dex).padStart(4, '0');
  for (const dv of ['--dot1', '--dot2']) num.append(elem('span', { width: '7px', height: '7px', borderRadius: '50%', background: `var(${dv})`, flexShrink: 0 }));
  head.append(num, elem('span', { flex: '1' }));

  const img = elem('img', { filter: 'var(--sf)', transition: 'filter 0.25s ease', imageRendering: 'pixelated', margin: '2px 0' });
  img.src = e.spriteUrl; img.alt = ''; img.width = 68; img.height = 68; img.loading = 'lazy'; img.draggable = false;
  normalizedSprite(e.spriteUrl, img);

  // Gender rides with the name — ♂/♀ pairs sit side by side in Every-slot view,
  // so it must stay visible without fighting the corner button for space.
  const name = elem('span', { fontSize: '13px', fontWeight: '700', color: 'var(--name)', lineHeight: '1.2', textAlign: 'center' }, e.name);
  const mark = genderMark(e.gender);
  if (mark) name.append(elem('span', { fontFamily: "'IBM Plex Mono', monospace", fontSize: '12px', fontWeight: '700', color: genderColor(e.gender), marginLeft: '4px' }, mark));
  // minHeight reserves one label line even when empty, so rows without form
  // labels don't sit dramatically shorter than rows full of megas/gmax.
  const form = elem('span', { fontSize: '10.5px', fontWeight: '400', color: 'var(--name)', opacity: '0.75', lineHeight: '1.15', textAlign: 'center', minHeight: '12px' }, e.formLabel ?? '');

  // Specimen badges + obtainability hint get their own readable row.
  const hintInfo = tileHint(e);
  const badges = elem('span', { display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '4px', fontSize: '11px', lineHeight: '1', minHeight: '13px' });
  badges.className = 'tile-badges';
  for (const b of specimenBadges(e)) {
    const bg = elem('span', { filter: b.kind === 'sixiv' ? 'none' : 'saturate(1.1)', color: b.kind === 'sixiv' ? 'var(--dot1)' : 'inherit' }, b.glyph);
    bg.className = 'tile-badge'; bg.dataset.kind = b.kind; bg.title = b.title; bg.setAttribute('aria-label', b.title);
    badges.append(bg);
  }
  if (hintInfo.hint) {
    const hint = elem('span', { fontFamily: "'IBM Plex Mono', monospace", fontSize: '10px', fontWeight: '700', letterSpacing: '0.05em', color: 'var(--num)', opacity: '0.85' }, hintInfo.hint);
    if (hintInfo.title) hint.title = hintInfo.title;
    badges.append(hint);
  }

  btn.append(head, img, name, form, badges);
  btn.addEventListener('click', () => { if (lp.fired) { lp.fired = false; return; } toggle(e.entryKey); });
  btn.addEventListener('pointerdown', (ev) => startLongPress(e.entryKey, ev));
  btn.addEventListener('pointerup', cancelLongPress);
  btn.addEventListener('pointerleave', cancelLongPress);
  // A scroll flick must never open the sheet: the browser fires pointercancel
  // when it claims the gesture, and drifting fingers get a movement threshold.
  btn.addEventListener('pointercancel', cancelLongPress);
  btn.addEventListener('pointermove', (ev) => { if (Math.hypot(ev.clientX - lp.x, ev.clientY - lp.y) > 12) cancelLongPress(); });
  btn.addEventListener('contextmenu', (ev) => ev.preventDefault());

  const info = elem('button', null); info.type = 'button'; info.className = 'tile-info';
  info.textContent = '⋯';
  info.setAttribute('aria-label', `Details: ${e.name}${e.formLabel ? ' ' + e.formLabel : ''}`);
  info.title = info.getAttribute('aria-label');
  info.addEventListener('click', (ev) => { ev.stopPropagation(); openSheet(e.entryKey); });

  wrap.append(btn, info);
  return wrap;
}

function tileEl(entryKey) {
  return el.grid.querySelector(`.tile-body[data-entry-key="${cssEscape(entryKey)}"]`);
}
function cssEscape(v) { return window.CSS && CSS.escape ? CSS.escape(v) : v.replace(/["\\]/g, '\\$&'); }

function restyleTile(entryKey) {
  const btn = tileEl(entryKey);
  const e = state.entries.find((x) => x.entryKey === entryKey);
  if (!btn || !e) return;
  const c = isCaught(e);
  applyStyles(btn, tileStyle(e, c));
  btn.setAttribute('aria-pressed', String(c));
  if (c) { btn.style.animation = 'dex-settle 0.45s cubic-bezier(0.34, 1.4, 0.64, 1)'; setTimeout(() => { btn.style.animation = ''; }, 550); }
}

let lastVisibleKeys = '';
function renderGrid() {
  const visible = visibleEntries();
  lastVisibleKeys = visible.map((e) => e.entryKey).join(',');
  const showEmpty = !state.loading && visible.length === 0;
  el.loading.hidden = !state.loading;
  el.empty.hidden = !showEmpty;
  el.results.hidden = !(!state.loading && visible.length > 0);

  if (showEmpty) {
    const q = state.query.trim();
    const parts = [];
    if (q) parts.push(`search “${q}”`);
    if (state.types.length) parts.push(`${state.types.length} type filter${state.types.length > 1 ? 's' : ''}`);
    if (state.status !== 'all') parts.push(`status “${state.status}”`);
    if (obtainActiveCount()) parts.push(`${obtainActiveCount()} obtainability filter${obtainActiveCount() > 1 ? 's' : ''}`);
    el.emptyTitle.textContent = genEntries().length === 0 ? (state.gen === 0 ? 'Nothing seeded yet' : `Nothing in Gen ${ROMAN[state.gen - 1]} yet`) : 'No entries match';
    el.emptyBody.textContent = genEntries().length === 0
      ? 'No entries for this generation have been seeded yet.'
      : (parts.length ? `Your ${parts.join(' + ')} filtered everything out. ` : '') + 'Clear the filters to see the full dex again.';
    el.emptyAction.textContent = 'Clear filters';
    return;
  }
  if (!state.loading && visible.length > 0) {
    const fc = (state.status !== 'all' ? 1 : 0) + state.types.length + (state.query.trim() ? 1 : 0) + obtainActiveCount();
    el.resultLabel.textContent = `${visible.length} ${visible.length === 1 ? 'ENTRY' : 'ENTRIES'}` + (fc ? ` · ${fc} FILTER${fc > 1 ? 'S' : ''} ACTIVE` : '')
      + (state.query.trim() && state.gen !== 0 ? ' · SEARCHING ALL GENS' : '');
    const frag = document.createDocumentFragment();
    for (const e of visible) frag.append(tileMarkup(e));
    el.grid.replaceChildren(frag);
  }
}

function setView(view) {
  state.view = view;
  try { localStorage.setItem(APP_VIEW_KEY, view); } catch { /* ignore */ }
  closeUtilSheet();
  render();
  window.scrollTo(0, 0);
}

function syncBottomNav() {
  if (!el.bottomNav) return;
  for (const b of el.bottomNav.querySelectorAll('button[data-nav]')) {
    if (b.dataset.nav === state.view) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  }
}

function render() {
  const view = state.view;
  const inDex = view === 'dex';
  el.viewBtn.textContent = inDex ? 'Planner' : '← Dex';
  el.viewBtn.setAttribute('aria-pressed', String(!inDex));
  el.planner.hidden = view !== 'planner';
  el.hunt.hidden = view !== 'hunt';
  if (el.filterRow) el.filterRow.hidden = !inDex;
  if (el.typeRow) el.typeRow.hidden = !inDex;
  // The header count is DEX-scoped; in planner/hunt it would sit right above a
  // different goal-scoped number and read as a contradiction — hide it there.
  if (el.counts) el.counts.hidden = !inDex;
  el.progress.hidden = !inDex;
  syncBottomNav();
  // Sticky zone headers pin just below the topbar.
  document.documentElement.style.setProperty('--topbar-h', `${el.topbar ? el.topbar.offsetHeight : 0}px`);
  if (!inDex) {
    el.results.hidden = true; el.loading.hidden = true; el.empty.hidden = true; el.obtainRow.hidden = true;
    el.viewRow.hidden = true;
    if (view === 'planner') renderPlanner(); else renderHunt();
    return;
  }
  el.viewRow.hidden = state.loading; // lives with the grid; shown once entries render
  renderChrome();
  renderGrid();
}

/* ---------- planner view ---------- */
function plannerTile(label, n, color, key) {
  const active = state.planFilter === key;
  const t = elem('button', {
    display: 'flex', flexDirection: 'column', gap: '2px', alignItems: 'flex-start',
    padding: '12px 14px', borderRadius: '12px', cursor: 'pointer', font: 'inherit', textAlign: 'left',
    background: active ? `color-mix(in oklab, ${color} 16%, ${T.card})` : T.card,
    border: `1.5px solid ${active ? color : T.border}`, color: T.text,
  });
  t.type = 'button'; t.className = 'plan-tile'; t.setAttribute('aria-pressed', String(active));
  t.append(elem('span', { fontFamily: "'IBM Plex Mono', monospace", fontSize: '22px', fontWeight: '700', color }, String(n)));
  t.append(elem('span', { fontFamily: "'IBM Plex Mono', monospace", fontSize: '11px', letterSpacing: '0.06em', color: T.muted }, label.toUpperCase()));
  t.dataset.verdict = key;
  t.addEventListener('click', () => { state.planFilter = active ? 'all' : key; state.acqStepFilter = null; state.acqStepKeys = null; state.acqStepExtraKeys = null; renderPlanner(); });
  return t;
}

// Games with no encounter tables upstream: being in their dex effectively
// means catchable in-game, so don't render dex membership as "unconfirmed".
const NO_ENCOUNTER_DATA = new Set(['bdsp', 'pla', 'sv', 'za', 'ww', 'go']);

/** The "how/where in THIS game" line for a checklist row. */
function howWhereText(e, gameId) {
  const a = availAt(e, gameId);
  if (!a) return 'not catchable here';
  const only = versionsNote(a);
  const text = howWhereBase(e, a, state.releaseGroup.get(gameId) ?? gameId);
  return only ? `${only} · ${text}` : text;
}

function howWhereBase(e, a, gameId) {
  const locs = a.locations && a.locations.length ? ` — ${a.locations.join(', ')}` : '';
  const evolve = e.evolveFrom ? `evolve from ${e.evolveFrom.name}${e.evolveFrom.trade ? ' · TRADE EVO' : ''}` : null;
  if (a.method === 'wild') return `wild${locs}`;
  if (a.method === 'available' || a.method === 'evolve') {
    // Modern games get locations from the Serebii supplement when it has run.
    if (a.locations && a.locations.length) return `catchable${locs}`;
    if (NO_ENCOUNTER_DATA.has(gameId)) {
      return evolve ? `catchable here · or ${evolve}` : 'catchable here (no location data for this game)';
    }
    // Encounter data exists for this game, so "in the dex but not wild" is
    // meaningful: it's an evolution, gift, in-game trade or static.
    return evolve ?? 'not wild — in-game gift/trade/static';
  }
  return `${a.method}${locs}`;
}

// `stopGameId` puts the row in companion-checklist mode: the detail line shows
// how/where to get it in THAT game, and a quick-tick button marks it caught
// (recording the game as origin) without opening the sheet. `opportunistic`
// tags rows the optimizer planned for other stops (zone view merges them in).
function plannerRow(e, stopGameId, opportunistic) {
  const p = state.plan[e.entryKey];
  const verdict = p?.verdict ?? 'unknown';
  const meta = VERDICT_META[verdict] ?? VERDICT_META.unknown;
  const color = T[meta.color] ?? T.muted;
  // Wrapper div holds the row button and (in checklist mode) the quick-tick as
  // a SIBLING button — buttons must not nest, and the tick needs its own
  // keyboard focus + a full 44px hit area.
  const wrap = elem('div', { position: 'relative', display: 'flex', width: '100%' });
  wrap.className = 'planner-row'; wrap.dataset.entryKey = e.entryKey; wrap.dataset.verdict = verdict;

  const row = elem('button', {
    display: 'flex', alignItems: 'center', gap: '10px', width: '100%', padding: stopGameId ? '8px 10px 8px 58px' : '8px 10px',
    borderRadius: '10px', cursor: 'pointer', font: 'inherit', textAlign: 'left',
    background: T.card, border: `1px solid ${T.border}`,
  });
  row.type = 'button'; row.className = 'row-main';

  if (stopGameId) {
    const c = isCaught(e);
    const tick = elem('button', {
      position: 'absolute', left: '7px', top: '50%', transform: 'translateY(-50%)', zIndex: '1',
      display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
      width: '44px', height: '44px', borderRadius: '50%', fontSize: '19px', padding: '0',
      background: c ? `color-mix(in oklab, ${T.owned} 20%, ${T.card})` : T.raised,
      border: `1.5px solid ${c ? T.owned : T.border}`, color: c ? T.owned : T.muted,
      cursor: 'pointer',
    }, c ? '◉' : '○');
    tick.type = 'button'; tick.className = 'row-tick';
    tick.title = c ? 'Caught — tap to unmark' : `Mark caught in ${state.acqStepLabel}`;
    tick.setAttribute('aria-label', tick.title);
    tick.setAttribute('aria-pressed', String(c));
    tick.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const prev = statusSnapshot(e);
      const patch = { caught: !c };
      if (!c) {
        // A fresh session catch sits on this cartridge until you transfer it —
        // or, for a form HOME can't store, stays in this save for good.
        if (e.keptIn) {
          if (e.keptIn.releases.includes(stopGameId)) patch.heldIn = stopGameId;
        } else patch.inHome = false;
        // Record where it was caught, unless the owner already noted an origin.
        if (!(e.status && e.status.gameOrigin)) patch.gameOrigin = gameLabel(stopGameId) ?? stopGameId;
      }
      saveStatus(e.entryKey, patch, { membershipMayChange: true });
      // Update in place — a full rebuild would jump the scroll and eat the
      // next tap mid-hunt. Counters refresh; membership reconciles later.
      suppressPlanRerenderUntil = Date.now() + 4000;
      wrap.replaceWith(plannerRow(e, stopGameId, opportunistic));
      updateHuntCounters();
      toast(`${e.name}${e.formLabel ? ` · ${e.formLabel}` : ''} — ${!c ? `caught in ${state.acqStepLabel}` : 'marked needed'}`, false, {
        label: 'Undo',
        onClick: () => {
          saveStatus(e.entryKey, prev, { membershipMayChange: true });
          if (state.view === 'hunt') renderHunt(); else if (state.view === 'planner') renderPlanner();
        },
      });
    });
    wrap.append(tick);
  }

  const img = elem('img', { width: '40px', height: '40px', imageRendering: 'pixelated', flexShrink: 0 });
  img.src = e.spriteUrl; img.alt = ''; img.loading = 'lazy'; img.draggable = false;
  normalizedSprite(e.spriteUrl, img);

  const mid = elem('span', { display: 'flex', flexDirection: 'column', gap: '1px', flex: '1', minWidth: '0' });
  const title = elem('span', { fontSize: '13.5px', fontWeight: '700', color: T.text });
  title.append(elem('span', { fontFamily: "'IBM Plex Mono', monospace", fontSize: '11px', color: T.muted }, '#' + String(e.dex).padStart(4, '0') + ' '), document.createTextNode(e.name + (e.formLabel ? ` · ${e.formLabel}` : '')));
  // Gender rides with the name — ♂/♀ slots sit side by side in these lists,
  // and "which one am I missing" is the whole question.
  const rowMark = genderMark(e.gender);
  if (rowMark) title.append(elem('span', { fontFamily: "'IBM Plex Mono', monospace", fontSize: '12px', fontWeight: '700', color: genderColor(e.gender), marginLeft: '4px' }, rowMark));
  mid.append(title);
  const detailText = stopGameId ? howWhereText(e, stopGameId)
    : verdict === 'ready' && p ? `catch in ${gameLabel(p.via) ?? p.via}`
    : verdict === 'need-game' && p ? `acquire ${formatNeeds(p.needs)}`
    : verdict === 'have' ? 'already caught'
    : verdict === 'event-only' ? 'event-only distribution'
    : 'no known route yet';
  const detail = elem('span', { fontSize: '11.5px', color: T.muted, lineHeight: '1.3', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }, detailText);
  detail.className = 'row-how';
  mid.append(detail);

  const pill = elem('span', {
    flexShrink: 0, display: 'inline-flex', alignItems: 'center', minHeight: '24px', padding: '0 10px', borderRadius: '999px',
    background: `color-mix(in oklab, ${color} 16%, ${T.raised})`, border: `1px solid ${color}`,
    fontFamily: "'IBM Plex Mono', monospace", fontSize: '10.5px', fontWeight: '700', letterSpacing: '0.04em', color: T.text,
  }, meta.label.toUpperCase());

  row.append(img, mid);
  if (opportunistic) {
    const also = elem('span', {
      flexShrink: 0, display: 'inline-flex', alignItems: 'center', minHeight: '20px', padding: '0 8px', borderRadius: '999px',
      background: T.raised, border: `1px dashed ${T.border}`,
      fontFamily: "'IBM Plex Mono', monospace", fontSize: '9.5px', fontWeight: '700', letterSpacing: '0.05em', color: T.muted,
    }, 'ALSO');
    also.className = 'row-also';
    also.title = 'Planned for another stop — but catchable here while you play';
    row.append(also);
  }
  row.append(pill);
  row.addEventListener('click', () => openSheet(e.entryKey));
  wrap.append(row);
  return wrap;
}

function acqChip(active, label, onClick) {
  const btn = elem('button', {
    ...chipBase(), minHeight: '34px', padding: '0 12px', fontSize: '12px',
    background: active ? T.text : T.card, border: `1.5px solid ${active ? T.text : T.border}`,
    color: active ? T.page : T.muted,
  }, label);
  btn.type = 'button'; btn.setAttribute('aria-pressed', String(active));
  btn.addEventListener('click', onClick);
  return btn;
}

function setAcquire(field, value) {
  state[field] = value;
  state.acqStepFilter = null; state.acqStepKeys = null; state.acqStepExtraKeys = null; // the itinerary changes
  try { localStorage.setItem(field === 'acquireMode' ? ACQ_MODE_KEY : ACQ_RANK_KEY, value); } catch { /* ignore */ }
  loadAcquire().then(() => { if (state.view === 'planner') renderPlanner(); else if (state.view === 'hunt') renderHunt(); });
}

function setGoalScope(value) {
  state.goalScope = value;
  state.acqStepFilter = null; state.acqStepKeys = null; state.acqStepExtraKeys = null; state.planFilter = 'all';
  try { localStorage.setItem(SCOPE_KEY, value); } catch { /* ignore */ }
  if (state.view === 'planner') renderPlanner(); // show the chip flip while the plan reloads
  Promise.all([loadPlan(), loadAcquire()]).then(() => { if (state.view === 'planner') renderPlanner(); else if (state.view === 'hunt') renderHunt(); });
}

function setDexView(value) {
  state.dexView = value;
  invalidateScope();
  try { localStorage.setItem(DEX_VIEW_KEY, value); } catch { /* ignore */ }
  render();
}

// One preference, two surfaces: the grid re-renders immediately, the plan reloads.
function setGenderPref(value) {
  state.genderPref = value;
  state.acqStepFilter = null; state.acqStepKeys = null; state.acqStepExtraKeys = null;
  invalidateScope();
  try { localStorage.setItem(GENDER_KEY, value); } catch { /* ignore */ }
  render();
  Promise.all([loadPlan(), loadAcquire()]).then(() => { if (state.view === 'planner') renderPlanner(); else if (state.view === 'hunt') renderHunt(); });
}

function genderChips(container) {
  for (const g of GENDER_PREFS) {
    const active = state.genderPref === g.key;
    const btn = elem('button', {
      ...chipBase(), minHeight: '38px', fontSize: '12.5px',
      background: active ? T.text : T.card, border: `1.5px solid ${active ? T.text : T.border}`,
      color: active ? T.page : T.muted,
    }, g.label);
    btn.type = 'button'; btn.dataset.gender = g.key;
    btn.setAttribute('aria-pressed', String(active));
    btn.addEventListener('click', () => setGenderPref(g.key));
    container.append(btn);
  }
}

const shortPlatform = (p) => (p === 'service' ? 'SERVICE' : (PLATFORM_LABELS[p] ?? p.toUpperCase()));

/** The "shopping list to complete the dex" — the primary planner content. */
function acquireSection() {
  const wrap = elem('div', { display: 'flex', flexDirection: 'column', gap: '10px' });
  wrap.className = 'acquire';
  wrap.append(elem('span', { fontFamily: "'IBM Plex Mono', monospace", fontSize: '10.5px', fontWeight: '600', letterSpacing: '0.12em', color: T.muted }, 'COMPLETION PLAN'));
  // ACQUIRE/ORDER strategy chips live in the PLAN SETTINGS disclosure now.

  const plan = state.acquirePlan;
  if (!plan) { wrap.append(elem('div', { padding: '16px', textAlign: 'center', color: T.muted, fontSize: '13px' }, 'Computing plan…')); return wrap; }

  const stops = plan.steps.filter((s) => !s.prereq);
  const toAcquire = plan.steps.filter((s) => !s.owned).length;

  // Headline: play these N games, in order, to catch everything.
  const headline = stops.length
    ? `Catch your ${plan.coverable} missing across ${stops.length} game${stops.length > 1 ? 's' : ''}, in order.`
    : `Nothing left to catch that has a known route.`;
  wrap.append(elem('div', { fontSize: '15px', fontWeight: '700', color: T.text, lineHeight: '1.4' }, headline));
  const sub = [];
  if (toAcquire) sub.push(`${toAcquire} to acquire, the rest you already own`);
  if (plan.leftover.length) sub.push(`${plan.leftover.length} can’t be planned (event-only / no known route)`);
  if (sub.length) wrap.append(elem('div', { fontSize: '12.5px', color: T.muted, lineHeight: '1.4' }, sub.join(' · ')));

  // Ordered itinerary — prereqs first, then numbered catch stops. Click a stop to
  // see exactly which species to catch there.
  const list = elem('div', { display: 'flex', flexDirection: 'column', gap: '6px' });
  let n = 0;
  for (const step of plan.steps) {
    const selected = !step.prereq && state.huntGameId === step.id;
    const rowEl = elem('button', {
      display: 'flex', alignItems: 'center', gap: '10px', width: '100%', padding: '10px 12px', borderRadius: '10px',
      cursor: step.prereq ? 'default' : 'pointer', font: 'inherit', textAlign: 'left',
      background: selected ? `color-mix(in oklab, ${T.owned} 12%, ${T.card})` : T.card,
      border: `1px solid ${selected ? T.owned : T.border}`,
    });
    rowEl.type = 'button'; rowEl.className = 'acq-step'; rowEl.dataset.id = step.id;
    if (step.prereq) rowEl.dataset.prereq = 'true';

    // marker: "GET FIRST" for prereqs, else the step number
    rowEl.append(step.prereq
      ? elem('span', { fontFamily: "'IBM Plex Mono', monospace", fontSize: '8.5px', fontWeight: '700', letterSpacing: '0.05em', color: T.gold, minWidth: '20px', lineHeight: '1.1' }, 'GET\nFIRST')
      : elem('span', { fontFamily: "'IBM Plex Mono', monospace", fontSize: '13px', fontWeight: '700', color: T.muted, minWidth: '20px' }, String(++n)));

    const mid = elem('span', { display: 'flex', flexDirection: 'column', gap: '1px', flex: '1', minWidth: '0' });
    mid.append(elem('span', { fontSize: '14px', fontWeight: '700', color: T.text }, step.label));
    mid.append(elem('span', { fontFamily: "'IBM Plex Mono', monospace", fontSize: '10px', letterSpacing: '0.06em', color: T.muted }, shortPlatform(step.platform)));
    rowEl.append(mid);

    // status badge: OWN (you have it) or the acquire method
    if (step.owned) {
      rowEl.append(elem('span', {
        flexShrink: 0, display: 'inline-flex', alignItems: 'center', minHeight: '24px', padding: '0 10px', borderRadius: '999px',
        background: `color-mix(in oklab, ${T.owned} 16%, ${T.raised})`, border: `1px solid ${T.owned}`,
        fontFamily: "'IBM Plex Mono', monospace", fontSize: '10px', fontWeight: '700', letterSpacing: '0.05em', color: T.text,
      }, 'OWN'));
    } else {
      const via = VIA_META[step.via] ?? { label: String(step.via), color: 'gold' };
      rowEl.append(elem('span', {
        flexShrink: 0, fontFamily: "'IBM Plex Mono', monospace", fontSize: '10.5px', fontWeight: '700',
        letterSpacing: '0.05em', color: T[via.color] ?? T.gold,
      }, via.label));
    }

    // catch count (stops) or a transfer note (prereqs)
    rowEl.append(elem('span', { fontFamily: "'IBM Plex Mono', monospace", fontSize: '12px', fontWeight: '700', color: step.prereq ? T.muted : T.owned, minWidth: '64px', textAlign: 'right' },
      step.prereq ? 'transfer' : `catch ${step.catchCount}`));

    if (!step.prereq) {
      // A stop IS a hunt — tapping it opens the game's catch checklist screen.
      rowEl.addEventListener('click', () => enterHunt(step));
    }
    list.append(rowEl);
  }
  wrap.append(list);

  // Reality check: Bank can no longer be newly installed (3DS eShop closed
  // March 2023) — a Bank prereq only works if it's already on your 3DS.
  if (plan.steps.some((s) => s.id === 'bank' && !s.owned)) {
    wrap.append(elem('div', {
      border: `1.5px solid ${T.gold}`, borderRadius: '12px', padding: '10px 14px',
      fontSize: '12.5px', lineHeight: '1.5', color: T.text,
    }, '⚠ Pokémon Bank can no longer be newly downloaded (the 3DS eShop closed in March 2023). '
      + 'This route assumes Bank is already installed on your 3DS — if it isn’t, the pre-Switch stops can’t reach HOME.'));
  }
  // Deadline: Bank (and with it every 3DS-and-older route) shuts down.
  if (plan.usesBank && plan.bank?.open) {
    const closes = new Date(plan.bank.closesAt);
    const when = closes.toLocaleString(undefined, { dateStyle: 'long', timeStyle: 'short' });
    wrap.append(elem('div', {
      border: `1.5px solid ${T.gold}`, borderRadius: '12px', padding: '10px 14px',
      fontSize: '12.5px', lineHeight: '1.5', color: T.text,
    }, `⚠ Pokémon Bank shuts down on ${when}. Move everything from the 3DS-and-older stops through Bank into HOME before then — after it, those games have no route to HOME.`));
  }

  return wrap;
}

/** Origin label ("Emerald", "Let’s Go") → version-group gameId, for the route line. */
function originToGameId(origin) {
  const norm = (s) => String(s).toLowerCase().replace(/^emu:/, '').trim();
  const target = norm(origin);
  for (const [gameId, label] of Object.entries(GAME_LABELS)) {
    if (norm(label) === target || label.toLowerCase().split('/').some((half) => norm(half) === target)) return gameId;
  }
  return null;
}

async function bulkMarkTransferred(entryKeys) {
  for (const entryKey of entryKeys) {
    const e = state.entries.find((x) => x.entryKey === entryKey);
    if (!e || !e.status) continue;
    e.status = { ...e.status, inHome: true }; // optimistic
    try {
      e.status = await api('/api/status', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ entryKey, caught: true, inHome: true }),
      });
    } catch (err) {
      e.status = { ...e.status, inHome: false };
      toast(`Couldn't mark ${e.name}: ${err.message}`, true);
      break;
    }
  }
  if (state.view === 'planner') renderPlanner();
}

/** Catches sitting in a game awaiting transfer to HOME, grouped by origin. */
function backlogSection() {
  const waiting = state.entries.filter((e) => isCaught(e) && !e.keptIn && e.status && e.status.inHome === false);
  if (waiting.length === 0) return null;
  const groups = new Map();
  for (const e of waiting) {
    const key = e.status.gameOrigin || 'Unknown game';
    const arr = groups.get(key);
    if (arr) arr.push(e); else groups.set(key, [e]);
  }

  const wrap = elem('div', { display: 'flex', flexDirection: 'column', gap: '8px' });
  wrap.className = 'backlog';
  wrap.append(elem('span', { fontFamily: "'IBM Plex Mono', monospace", fontSize: '10.5px', fontWeight: '600', letterSpacing: '0.12em', color: T.muted },
    `TRANSFER BACKLOG — ${waiting.length} caught, not yet in HOME`));

  for (const [origin, members] of groups) {
    const row = elem('div', {
      display: 'flex', alignItems: 'center', gap: '10px', padding: '10px 12px', borderRadius: '10px',
      background: T.card, border: `1px solid ${T.gold}`, flexWrap: 'wrap',
    });
    row.className = 'backlog-group'; row.dataset.origin = origin;
    const mid = elem('span', { display: 'flex', flexDirection: 'column', gap: '1px', flex: '1', minWidth: '160px' });
    mid.append(elem('span', { fontSize: '14px', fontWeight: '700', color: T.text }, `${origin} — ${members.length} waiting`));
    const gameId = originToGameId(origin);
    const route = gameId && state.transfer[gameId] ? state.transfer[gameId].route : '';
    if (route) mid.append(elem('span', { fontFamily: "'IBM Plex Mono', monospace", fontSize: '10.5px', color: T.muted }, route));
    row.append(mid);

    const done = elem('button', {
      ...chipBase(), minHeight: '36px', padding: '0 12px', fontSize: '12px',
      background: T.owned, border: `1.5px solid ${T.owned}`, color: T.page,
    }, 'Mark transferred');
    done.type = 'button'; done.className = 'backlog-done';
    done.title = `All ${members.length} from ${origin} are now in HOME`;
    // Two-tap confirm: this flips every member's in-HOME flag at once, and a
    // stray tap on a phone shouldn't silently commit dozens of entries.
    let armed = false; let disarm;
    done.addEventListener('click', () => {
      if (!armed) {
        armed = true;
        done.textContent = `Tap again — move ${members.length} to HOME`;
        disarm = setTimeout(() => { armed = false; done.textContent = 'Mark transferred'; }, 4000);
        return;
      }
      clearTimeout(disarm);
      bulkMarkTransferred(members.map((e) => e.entryKey));
    });
    row.append(done);
    wrap.append(row);
  }
  return wrap;
}

const PLANNER_ROW_CAP = 400;
function renderPlanner() {
  const root = el.planner;
  root.replaceChildren();
  applyStyles(root, { display: 'flex', flexDirection: 'column', gap: '16px', maxWidth: '760px', margin: '0 auto' });
  const s = state.planSummary;
  if (!s) { root.append(elem('div', { padding: '48px 0', textAlign: 'center', color: T.muted }, 'Planner data unavailable — is the API reachable?')); return; }

  root.append(elem('div', { fontFamily: "'IBM Plex Mono', monospace", fontSize: '13px', fontWeight: '700', letterSpacing: '0.1em', color: T.text }, 'LIVING-DEX PLANNER'));
  // The how-it-works paragraph is first-run guidance — once games are owned,
  // the returning user shouldn't scroll past it on every visit.
  if (state.ownedGroupIds.size === 0) {
    root.append(elem('p', { fontSize: '13px', color: T.muted, lineHeight: '1.5', margin: '0' },
      'The order to play through your games to finish the dex. Pick your goal and how you’d get missing games below; set what you already own + Bank under “My Games”. Tap a game to open its catch checklist.'));
  }

  // Plan settings are set-once decisions — collapse them behind a one-line
  // summary so the itinerary (what changes every session) leads.
  const scopeLabel = GOAL_SCOPES.find((g) => g.key === state.goalScope)?.label ?? state.goalScope;
  const genderLabel = GENDER_PREFS.find((g) => g.key === state.genderPref)?.label ?? state.genderPref;
  const modeLabel = ACQUIRE_MODES.find((m) => m.key === state.acquireMode)?.label ?? state.acquireMode;
  const rankLabel = ACQUIRE_RANKS.find((r) => r.key === state.acquireRank)?.label ?? state.acquireRank;
  const cfgBtn = elem('button', {
    display: 'flex', alignItems: 'center', gap: '8px', width: '100%', minHeight: '44px', padding: '0 12px',
    borderRadius: '10px', cursor: 'pointer', font: 'inherit', textAlign: 'left',
    background: T.card, border: `1px solid ${T.border}`,
    fontFamily: "'IBM Plex Mono', monospace", fontSize: '11px', fontWeight: '600', letterSpacing: '0.04em', color: T.muted,
  }, `${state.planConfigOpen ? '▾' : '▸'} PLAN SETTINGS — ${scopeLabel} · ${genderLabel} genders · ${modeLabel} · ${rankLabel}`);
  cfgBtn.type = 'button'; cfgBtn.dataset.role = 'plan-config';
  cfgBtn.setAttribute('aria-expanded', String(state.planConfigOpen));
  cfgBtn.addEventListener('click', () => { state.planConfigOpen = !state.planConfigOpen; renderPlanner(); });
  root.append(cfgBtn);

  if (state.planConfigOpen) {
    const cfg = elem('div', { display: 'flex', flexDirection: 'column', gap: '8px', padding: '4px 2px' });
    const chipRow = (label) => {
      const r = elem('div', { display: 'flex', flexWrap: 'wrap', gap: '5px', alignItems: 'center' });
      r.append(elem('span', { fontFamily: "'IBM Plex Mono', monospace", fontSize: '10px', letterSpacing: '0.08em', color: T.muted, marginRight: '2px' }, label));
      return r;
    };
    const goalRow = chipRow('GOAL:');
    for (const g of GOAL_SCOPES) { const b = acqChip(state.goalScope === g.key, g.label, () => setGoalScope(g.key)); b.dataset.scope = g.key; goalRow.append(b); }
    const genderRow = chipRow('GENDERS:');
    for (const g of GENDER_PREFS) { const b = acqChip(state.genderPref === g.key, g.label, () => setGenderPref(g.key)); b.dataset.gender = g.key; genderRow.append(b); }
    const modeRow = chipRow('ACQUIRE:');
    for (const m of ACQUIRE_MODES) { const b = acqChip(state.acquireMode === m.key, m.label, () => setAcquire('acquireMode', m.key)); b.dataset.mode = m.key; modeRow.append(b); }
    const rankRow = chipRow('ORDER:');
    for (const r of ACQUIRE_RANKS) { const b = acqChip(state.acquireRank === r.key, r.label, () => setAcquire('acquireRank', r.key)); b.dataset.rank = r.key; rankRow.append(b); }
    cfg.append(goalRow, genderRow, modeRow, rankRow);
    root.append(cfg);
  }

  // Scope progress: phase banner (phased) or a plain caught-of-goal line.
  const ph = state.planPhase;
  const goalLine = ph
    ? `PHASE ${ph.n}/${ph.of} — ${ph.label.toUpperCase()} · ${ph.caught}/${ph.total} caught`
    : `${(GOAL_SCOPES.find((g) => g.key === state.goalScope)?.label ?? state.goalScope).toUpperCase()} · ${s.have}/${s.total} caught`;
  const goalEl = elem('div', { fontFamily: "'IBM Plex Mono', monospace", fontSize: '12px', fontWeight: '700', letterSpacing: '0.06em', color: T.text });
  goalEl.dataset.role = 'goal-progress';
  goalEl.textContent = goalLine;
  root.append(goalEl);

  // The completion itinerary — the primary content.
  root.append(acquireSection());

  // Catches waiting in a game for their trip to HOME.
  const backlog = backlogSection();
  if (backlog) root.append(backlog);

  // On wide screens the verdict tiles + species list move into a second
  // column (CSS grid via .two-col) instead of stacking below the fold.
  root.classList.add('two-col');
  const rightCol = elem('div', { display: 'flex', flexDirection: 'column', gap: '16px', minWidth: '0' });
  rightCol.className = 'col-right';

  // Breakdown by verdict (secondary). Summary tiles (click to filter).
  const tiles = elem('div', { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(108px, 1fr))', gap: '8px' });
  tiles.append(
    plannerTile('Catchable now', s.ready, T.owned, 'ready'),
    plannerTile('Need a game', s.needGame, T.gold, 'need-game'),
    plannerTile('Caught', s.have, T.muted, 'have'),
    plannerTile('Unknown', s.unknown, T.muted, 'unknown'),
    plannerTile('Event-only', s.eventOnly, T.red, 'event-only'),
  );
  rightCol.append(tiles);

  // Species list under the active verdict-tile filter. (The per-game catch
  // checklist is its own screen now — the Hunt view.)
  const listWrap = elem('div', { display: 'flex', flexDirection: 'column', gap: '8px' });
  const label = state.planFilter === 'all' ? 'ALL SPECIES'
    : (VERDICT_META[state.planFilter]?.label ?? state.planFilter).toUpperCase();
  const header = elem('div', { display: 'flex', alignItems: 'center', gap: '8px' });
  header.append(elem('span', { fontFamily: "'IBM Plex Mono', monospace", fontSize: '10.5px', fontWeight: '600', letterSpacing: '0.12em', color: T.muted }, label));
  if (state.planFilter !== 'all') {
    const clear = elem('button', null, 'show all'); clear.type = 'button'; clear.className = 'clear-types';
    clear.addEventListener('click', () => { state.planFilter = 'all'; renderPlanner(); });
    header.append(clear);
  }
  listWrap.append(header);

  const bySort = (a, b) => a.dex - b.dex || a.entryKey.localeCompare(b.entryKey);
  // The species list follows the PLAN's goal scope: the server only returns
  // verdicts for in-scope slots, so plan membership is the filter.
  const filtered = state.entries
    .filter((e) => (!state.planSummary || state.plan[e.entryKey] !== undefined)
      && (state.planFilter === 'all' || verdictOf(e) === state.planFilter))
    .sort(bySort);
  const frag = document.createDocumentFragment();
  for (const e of filtered.slice(0, PLANNER_ROW_CAP)) frag.append(plannerRow(e));
  listWrap.append(frag);
  if (filtered.length > PLANNER_ROW_CAP) {
    listWrap.append(elem('div', { padding: '10px', textAlign: 'center', fontSize: '12px', color: T.muted },
      `Showing ${PLANNER_ROW_CAP} of ${filtered.length} — use the tiles above to narrow the list.`));
  }
  if (filtered.length === 0) {
    listWrap.append(elem('div', { padding: '24px', textAlign: 'center', fontSize: '13px', color: T.muted }, 'Nothing in this category.'));
  }
  rightCol.append(listWrap);
  root.append(rightCol);
}

/* ---------- hunt view: the per-game catch checklist as its own screen ---------- */

/** Other missing entries also catchable in this game (beyond the optimizer's picks). */
function huntExtrasFor(stepId, assignedKeys) {
  return new Set(state.entries
    .filter((e) => !isCaught(e)
      && !assignedKeys.has(e.entryKey)
      && ['ready', 'need-game'].includes(state.plan[e.entryKey]?.verdict)
      && catchableAtStop(e, stepId))
    .map((e) => e.entryKey));
}

/** Catchable at this stop. A group stop skips exclusives of cartridges you don't have. */
function catchableAtStop(e, stopId) {
  const a = availAt(e, stopId);
  if (!a) return false;
  if (state.releaseGroup.has(stopId) || !a.versions) return true;
  return a.versions.some((v) => state.ownedReleaseIds.has(v));
}

function enterHunt(step) {
  state.huntGameId = step.id;
  state.huntLabel = step.label;
  state.acqStepFilter = step.id;
  state.acqStepLabel = step.label;
  // Snapshotted at entry so ticking catches doesn't reshuffle the list mid-hunt.
  state.acqStepKeys = new Set(step.entryKeys);
  state.acqStepExtraKeys = huntExtrasFor(step.id, state.acqStepKeys);
  state.expandedZones = new Set();
  state.collapsedZones = new Set();
  state.quickLogQuery = '';
  try { localStorage.setItem(HUNT_KEY, step.id); } catch { /* ignore */ }
  setView('hunt');
}

/** Rebuild the hunt snapshot from the current plan (fresh load / plan change). */
function ensureHuntData() {
  if (!state.acquirePlan || !state.huntGameId) return false;
  if (state.acqStepFilter === state.huntGameId && state.acqStepKeys) return true;
  const step = state.acquirePlan.steps.find((s) => !s.prereq && s.id === state.huntGameId);
  if (!step) return false;
  state.huntLabel = step.label;
  state.acqStepFilter = step.id;
  state.acqStepLabel = step.label;
  state.acqStepKeys = new Set(step.entryKeys);
  state.acqStepExtraKeys = huntExtrasFor(step.id, state.acqStepKeys);
  return true;
}

const HUNT_EVOLVE = '⚡ Evolve or breed';
const HUNT_NOWHERE = 'No location data';
let huntZoneIndex = new Map(); // zone -> entryKeys[], for in-place counter updates

function huntItems() {
  const bySort = (a, b) => a.dex - b.dex || a.entryKey.localeCompare(b.entryKey);
  const assigned = state.entries.filter((e) => state.acqStepKeys.has(e.entryKey)).sort(bySort);
  const extras = state.entries.filter((e) => state.acqStepExtraKeys && state.acqStepExtraKeys.has(e.entryKey)).sort(bySort);
  return [
    ...assigned.map((e) => ({ e, opportunistic: false })),
    ...extras.map((e) => ({ e, opportunistic: true })),
  ];
}

function huntChip(label, opts = {}) {
  const b = acqChip(Boolean(opts.active), label, opts.onClick ?? (() => {}));
  if (opts.role) b.dataset.role = opts.role;
  return b;
}

function renderHunt() {
  const root = el.hunt;
  root.replaceChildren();
  applyStyles(root, { display: 'flex', flexDirection: 'column', gap: '12px', maxWidth: '760px', margin: '0 auto' });

  root.append(elem('div', { fontFamily: "'IBM Plex Mono', monospace", fontSize: '13px', fontWeight: '700', letterSpacing: '0.1em', color: T.text }, 'HUNT'));

  if (!state.acquirePlan) {
    root.append(elem('div', { padding: '32px 0', textAlign: 'center', color: T.muted, fontSize: '13px' }, 'Computing plan…'));
    return;
  }

  const stops = state.acquirePlan.steps.filter((s) => !s.prereq);
  if (!ensureHuntData()) {
    // No game selected (or it left the plan) — pick what you're playing.
    root.append(elem('div', { fontSize: '15px', fontWeight: '700', color: T.text }, 'What are you playing right now?'));
    if (!stops.length) {
      root.append(elem('div', { padding: '24px', textAlign: 'center', color: T.muted, fontSize: '13px' }, 'Nothing left to catch that has a known route. 🎉'));
      return;
    }
    const list = elem('div', { display: 'flex', flexDirection: 'column', gap: '6px' });
    stops.forEach((step, i) => {
      const b = elem('button', {
        display: 'flex', alignItems: 'center', gap: '10px', width: '100%', minHeight: '52px', padding: '10px 12px',
        borderRadius: '10px', cursor: 'pointer', font: 'inherit', textAlign: 'left',
        background: T.card, border: `1px solid ${T.border}`,
      });
      b.type = 'button'; b.className = 'hunt-pick'; b.dataset.id = step.id;
      b.append(elem('span', { fontFamily: "'IBM Plex Mono', monospace", fontSize: '13px', fontWeight: '700', color: T.muted, minWidth: '20px' }, String(i + 1)));
      b.append(elem('span', { fontSize: '14px', fontWeight: '700', color: T.text, flex: '1' }, step.label));
      b.append(elem('span', { fontFamily: "'IBM Plex Mono', monospace", fontSize: '12px', fontWeight: '700', color: T.owned }, `catch ${step.catchCount}`));
      b.addEventListener('click', () => enterHunt(step));
      list.append(b);
    });
    root.append(list);
    return;
  }

  const stopId = state.huntGameId;
  const all = huntItems();
  const caughtHere = all.filter((i) => isCaught(i.e)).length;
  const extraCount = state.acqStepExtraKeys ? state.acqStepExtraKeys.size : 0;

  // Header: what + how far along, then the working controls.
  root.append(elem('div', { fontSize: '15px', fontWeight: '700', color: T.text, lineHeight: '1.4' },
    `CATCH IN ${state.acqStepLabel.toUpperCase()} — ${state.acqStepKeys.size} PLANNED${extraCount ? ` · ${extraCount} MORE POSSIBLE` : ''}`));
  const prog = elem('div', { fontFamily: "'IBM Plex Mono', monospace", fontSize: '12px', fontWeight: '700', letterSpacing: '0.06em', color: T.owned });
  prog.dataset.role = 'hunt-progress';
  prog.textContent = `${caughtHere}/${all.length} DONE HERE`;
  root.append(prog);

  const controls = elem('div', { display: 'flex', flexWrap: 'wrap', gap: '5px', alignItems: 'center' });
  controls.append(huntChip('← Plan', { role: 'hunt-back', onClick: () => setView('planner') }));
  controls.append(huntChip('⇄ Game', {
    role: 'hunt-change',
    onClick: () => {
      state.huntGameId = null; state.acqStepFilter = null; state.acqStepKeys = null; state.acqStepExtraKeys = null;
      try { localStorage.removeItem(HUNT_KEY); } catch { /* ignore */ }
      renderHunt();
    },
  }));
  controls.append(huntChip('My Games', { role: 'hunt-games', onClick: openGamesModal }));
  for (const g of [{ key: 'zones', label: 'By zone' }, { key: 'dex', label: 'By dex' }]) {
    const b = acqChip(state.acqGroupMode === g.key, g.label, () => {
      state.acqGroupMode = g.key;
      try { localStorage.setItem(ACQ_GROUP_KEY, g.key); } catch { /* ignore */ }
      renderHunt();
    });
    b.dataset.group = g.key;
    controls.append(b);
  }
  const remain = acqChip(state.remainingOnly, 'Remaining only', () => {
    state.remainingOnly = !state.remainingOnly;
    try { localStorage.setItem(REMAIN_KEY, state.remainingOnly ? '1' : '0'); } catch { /* ignore */ }
    renderHunt();
  });
  remain.dataset.role = 'hunt-remaining';
  controls.append(remain);
  root.append(controls);

  // Quick log: catch something off-list (a gender variant, an egg, a surprise
  // encounter)? Type a few letters, see every matching slot with its caught
  // state, tap the tick — logged to THIS game in seconds.
  const ql = elem('div', { display: 'flex', flexDirection: 'column', gap: '6px' });
  const qlInput = elem('input', {
    minHeight: '44px', padding: '0 16px', width: '100%', borderRadius: '999px',
    border: `1.5px solid ${T.border}`, background: T.card, color: T.text,
    fontFamily: "'Atkinson Hyperlegible', system-ui, sans-serif", fontSize: '15px',
  });
  qlInput.type = 'search'; qlInput.className = 'quick-log';
  qlInput.placeholder = `Quick log — search any Pokémon to mark caught in ${state.acqStepLabel}`;
  qlInput.setAttribute('aria-label', 'Quick log: search any Pokémon');
  for (const [k, v] of [['autocomplete', 'off'], ['autocorrect', 'off'], ['autocapitalize', 'none'], ['spellcheck', 'false'], ['enterkeyhint', 'search']]) qlInput.setAttribute(k, v);
  qlInput.value = state.quickLogQuery ?? '';
  const qlResults = elem('div', { display: 'flex', flexDirection: 'column', gap: '6px' });
  qlResults.dataset.role = 'quick-log-results';
  let qlTimer;
  qlInput.addEventListener('input', () => {
    clearTimeout(qlTimer);
    qlTimer = setTimeout(() => { state.quickLogQuery = qlInput.value; renderQuickLog(qlResults, stopId); }, 150);
  });
  ql.append(qlInput, qlResults);
  root.append(ql);
  if (state.quickLogQuery) renderQuickLog(qlResults, stopId);

  const frag = document.createDocumentFragment();
  const shown = all.slice(0, PLANNER_ROW_CAP);
  huntZoneIndex = new Map();

  if (state.acqGroupMode === 'zones') {
    // One merged hunt route — each species files under its primary (first)
    // zone; biggest hunting grounds first, catch-all buckets sink to the end.
    const zones = new Map();
    for (const item of shown) {
      const a = availAt(item.e, stopId);
      const zone = a?.locations?.length ? a.locations[0]
        : (item.e.evolveFrom && (a?.method === 'available' || a?.method === 'evolve')) ? HUNT_EVOLVE
        : HUNT_NOWHERE;
      const arr = zones.get(zone);
      if (arr) arr.push(item); else zones.set(zone, [item]);
    }
    const ordered = [...zones.entries()].sort((a, b) => {
      const sink = (k) => (k === HUNT_EVOLVE ? 1 : k === HUNT_NOWHERE ? 2 : 0);
      return sink(a[0]) - sink(b[0]) || b[1].length - a[1].length || a[0].localeCompare(b[0]);
    });
    for (const [zone, items] of ordered) {
      huntZoneIndex.set(zone, items.map((i) => i.e.entryKey));
      const caughtN = items.filter((i) => isCaught(i.e)).length;
      const cleared = caughtN === items.length;
      // Cleared zones collapse out of the way automatically; any zone can be
      // toggled by tapping its header.
      const collapsed = state.collapsedZones.has(zone) || (cleared && !state.expandedZones.has(zone));
      const sub = elem('div', { display: 'flex', alignItems: 'center', gap: '8px', fontFamily: "'IBM Plex Mono', monospace", fontSize: '10.5px', fontWeight: '600', letterSpacing: '0.12em', color: cleared ? T.owned : T.muted, padding: '10px 0 4px', minHeight: '36px' });
      sub.className = 'zone-head'; sub.dataset.zone = zone;
      sub.setAttribute('role', 'button');
      sub.setAttribute('aria-expanded', String(!collapsed));
      const chev = elem('span', { fontSize: '10px' }, collapsed ? '▸' : '▾');
      const count = elem('span', { color: cleared ? T.owned : T.muted });
      count.dataset.role = 'zone-count';
      count.textContent = `(${caughtN}/${items.length})`;
      sub.append(chev, document.createTextNode(` ${zone.toUpperCase()} `), count);
      if (cleared) sub.append(elem('span', null, '✓'));
      sub.addEventListener('click', () => {
        if (collapsed) { state.collapsedZones.delete(zone); state.expandedZones.add(zone); }
        else { state.collapsedZones.add(zone); state.expandedZones.delete(zone); }
        renderHunt();
      });
      frag.append(sub);
      if (!collapsed) {
        for (const { e, opportunistic } of items) {
          if (state.remainingOnly && isCaught(e)) continue;
          frag.append(plannerRow(e, stopId, opportunistic));
        }
      }
    }
  } else {
    for (const { e, opportunistic } of shown) {
      if (opportunistic) continue;
      if (state.remainingOnly && isCaught(e)) continue;
      frag.append(plannerRow(e, stopId));
    }
    const extras = shown.filter((i) => i.opportunistic);
    if (extras.length) {
      const sub = elem('div', { fontFamily: "'IBM Plex Mono', monospace", fontSize: '10.5px', fontWeight: '600', letterSpacing: '0.12em', color: T.muted, padding: '10px 0 2px' },
        `ALSO CATCHABLE HERE (${extras.length}) — planned for other stops`);
      sub.dataset.role = 'also-here';
      frag.append(sub);
      for (const { e } of extras) {
        if (state.remainingOnly && isCaught(e)) continue;
        frag.append(plannerRow(e, stopId, true));
      }
    }
  }
  root.append(frag);

  if (all.length > PLANNER_ROW_CAP) {
    // Never truncate silently — say what's hidden and how to narrow.
    root.append(elem('div', { padding: '10px', textAlign: 'center', fontSize: '12px', color: T.muted },
      `Showing ${PLANNER_ROW_CAP} of ${all.length} — Remaining only and By dex narrow the list.`));
  }
  if (all.length === 0) {
    root.append(elem('div', { padding: '24px', textAlign: 'center', fontSize: '13px', color: T.muted }, 'Nothing left to catch here. 🎉'));
  }
}

/** Quick log results: every slot matching the query, tick-to-log in this game. */
function renderQuickLog(container, stopId) {
  container.replaceChildren();
  const q = (state.quickLogQuery ?? '').trim().toLowerCase();
  if (q.length < 2) return;
  const qNum = /^#?\d+$/.test(q) ? parseInt(q.replace('#', ''), 10) : null;
  const matches = state.entries
    .filter((e) => (qNum !== null ? e.dex === qNum
      : e.name.toLowerCase().includes(q) || (e.formLabel ?? '').toLowerCase().includes(q)))
    .sort((a, b) => a.dex - b.dex || a.entryKey.localeCompare(b.entryKey));
  if (!matches.length) {
    container.append(elem('div', { padding: '10px', textAlign: 'center', fontSize: '12.5px', color: T.muted }, `Nothing matches “${state.quickLogQuery.trim()}”.`));
    return;
  }
  for (const e of matches.slice(0, 30)) container.append(plannerRow(e, stopId));
  if (matches.length > 30) {
    container.append(elem('div', { padding: '6px', textAlign: 'center', fontSize: '12px', color: T.muted },
      `Showing 30 of ${matches.length} — keep typing to narrow.`));
  }
}

/** In-place counter refresh after a quick-tick — no full re-render, no scroll jump. */
function updateHuntCounters() {
  const all = state.acqStepKeys ? huntItems() : [];
  const prog = el.hunt.querySelector('[data-role="hunt-progress"]');
  if (prog) prog.textContent = `${all.filter((i) => isCaught(i.e)).length}/${all.length} DONE HERE`;
  const byKey = new Map(all.map((i) => [i.e.entryKey, i.e]));
  for (const head of el.hunt.querySelectorAll('.zone-head')) {
    const keys = huntZoneIndex.get(head.dataset.zone);
    if (!keys) continue;
    const caughtN = keys.filter((k) => { const e = byKey.get(k); return e && isCaught(e); }).length;
    const count = head.querySelector('[data-role="zone-count"]');
    if (count) count.textContent = `(${caughtN}/${keys.length})`;
  }
}

/** Refresh planner data after a change that affects routing, then re-render what's visible. */
let suppressPlanRerenderUntil = 0;
function refreshPlan() {
  return Promise.all([loadPlan(), loadAcquire()]).then(() => {
    // A quick-tick already updated the visible row in place — a full rebuild
    // seconds later would yank the scroll position mid-hunt.
    if (Date.now() > suppressPlanRerenderUntil) {
      if (state.view === 'planner') renderPlanner();
      if (state.view === 'hunt') renderHunt();
    }
    if (sheet.key) {
      // Never rebuild the sheet under an in-progress edit — replaceChildren
      // would destroy the focused input and any uncommitted text.
      const ae = document.activeElement;
      const editing = sheet.panel && ae && sheet.panel.contains(ae) && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA');
      if (!editing) { const e = state.entries.find((x) => x.entryKey === sheet.key); if (e) renderSheetInto(e, false); }
    }
  }).catch(() => {});
}

/* ---------- status writes ---------- */
async function saveStatus(entryKey, patch, opts = {}) {
  const e = state.entries.find((x) => x.entryKey === entryKey);
  if (!e) return;
  const prev = e.status ? { ...e.status } : null;
  const caught = 'caught' in patch ? patch.caught : Boolean(e.status && e.status.caught);
  // optimistic local update
  e.status = { ...(e.status ?? { entryKey, caught: false, caughtAt: null, gameOrigin: null, method: null, notes: null, inHome: true, heldIn: null }), ...patch, caught };

  const body = { entryKey, caught };
  for (const f of ['gameOrigin', 'method', 'notes', 'inHome', 'heldIn']) if (f in patch) body[f] = patch[f];
  if ('caught' in patch) invalidateScope(); // caught-any group representatives may shift

  if (opts.membershipMayChange) {
    const nowKeys = visibleEntries().map((x) => x.entryKey).join(',');
    if (nowKeys === lastVisibleKeys) { restyleTile(entryKey); renderChrome(); }
    else if (opts.keepInPlace && state.view === 'dex') {
      // The toggled tile would leave the active filter (e.g. "Needed") — keep
      // it visible, restyled, so the grid doesn't reflow under the user's
      // finger and invite a second mis-tap. The next full render reconciles.
      restyleTile(entryKey); renderChrome();
    } else render();
  }
  if (opts.rerenderSheet && sheet.key === entryKey) renderSheetInto(e, true);

  // Optimistic planner nudge: a fresh catch is immediately "Have".
  if ('caught' in patch && caught && state.plan[entryKey]) state.plan[entryKey] = { ...state.plan[entryKey], verdict: 'have' };

  try {
    const status = await api('/api/status', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    e.status = status;
    if (sheet.key === entryKey && sheet.panel && 'caught' in patch) renderSheetInto(e, false);
    if ('caught' in patch) refreshPlan(); // catching/releasing changes Have vs the routing verdicts
  } catch (err) {
    e.status = prev;
    invalidateScope();
    if (opts.membershipMayChange) render();
    if (sheet.key === entryKey) renderSheetInto(e, false);
    toast(`Couldn't save: ${err.message}`, true);
  }
}

/** Snapshot the fields a quick toggle can touch, for one-tap Undo. */
function statusSnapshot(e) {
  return e.status
    ? { caught: Boolean(e.status.caught), gameOrigin: e.status.gameOrigin, method: e.status.method, notes: e.status.notes, inHome: e.status.inHome, heldIn: e.status.heldIn ?? null }
    : { caught: false };
}

function toggle(entryKey) {
  const e = state.entries.find((x) => x.entryKey === entryKey);
  const prev = statusSnapshot(e);
  const nowCaught = !isCaught(e);
  saveStatus(entryKey, { caught: nowCaught }, { membershipMayChange: true, keepInPlace: true });
  // A tile tap silently mutates data — a mis-tap while scrolling must be
  // one tap away from recovery.
  const mark = genderMark(e.gender);
  toast(`${e.name}${e.formLabel ? ` · ${e.formLabel}` : ''}${mark ? ` ${mark}` : ''} — ${nowCaught ? 'marked caught' : 'marked needed'}`, false, {
    label: 'Undo',
    onClick: () => saveStatus(entryKey, prev, { membershipMayChange: true }),
  });
}

/* ---------- detail sheet ---------- */
const sheet = { key: null, scrim: null, panel: null, lastFocus: null, onKey: null };

function openSheet(entryKey) {
  const e = state.entries.find((x) => x.entryKey === entryKey);
  if (!e) return;
  if (sheet.key) closeSheet();
  sheet.key = entryKey;
  sheet.lastFocus = document.activeElement;

  const narrow = window.innerWidth < 640;
  // Wide screens dock the sheet as a right-hand panel WITHOUT a blocking
  // scrim, so the grid stays interactive for bulk review — clicking another
  // tile retargets the panel instead of forcing close-find-reopen.
  const docked = !narrow && window.innerWidth >= 1024;
  sheet.scrim = elem('div', docked
    ? { alignItems: 'stretch', justifyContent: 'flex-end', padding: '12px', background: 'transparent', pointerEvents: 'none' }
    : { alignItems: narrow ? 'flex-end' : 'center', padding: narrow ? '0' : '24px' });
  sheet.scrim.className = 'sheet-scrim';
  sheet.panel = elem('div', {
    width: narrow ? '100%' : 'min(560px, 92vw)',
    maxHeight: narrow ? '88vh' : docked ? 'calc(100vh - 24px)' : '86vh',
    borderRadius: narrow ? '18px 18px 0 0' : '18px',
    fontFamily: "'Atkinson Hyperlegible', system-ui, sans-serif",
    ...(docked ? { pointerEvents: 'auto' } : {}),
  });
  sheet.panel.className = 'sheet-panel';
  sheet.panel.setAttribute('role', 'dialog');
  if (!docked) sheet.panel.setAttribute('aria-modal', 'true');
  sheet.panel.setAttribute('aria-label', `${e.name}${e.formLabel ? ' — ' + e.formLabel : ''} details`);

  renderSheetInto(e, false);
  sheet.scrim.append(sheet.panel);
  document.body.append(sheet.scrim);
  if (!docked) document.body.style.overflow = 'hidden';

  sheet.scrim.addEventListener('click', (ev) => { if (ev.target === sheet.scrim) closeSheet(); });
  if (!docked) sheet.panel.addEventListener('keydown', trapTab);
  sheet.onKey = (ev) => {
    if (ev.key === 'Escape') { closeSheet(); return; }
    // Step through neighbouring entries without closing — bulk review.
    const ae = document.activeElement;
    const typing = ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA');
    if (!typing && (ev.key === 'ArrowLeft' || ev.key === 'ArrowRight')) {
      ev.preventDefault();
      stepSheet(ev.key === 'ArrowLeft' ? -1 : 1);
    }
  };
  document.addEventListener('keydown', sheet.onKey);
  setTimeout(() => { const f = sheet.panel.querySelector('button, input, textarea, select'); if (f) f.focus(); }, 30);
}

function closeSheet() {
  if (!sheet.key) return;
  document.removeEventListener('keydown', sheet.onKey);
  sheet.scrim.remove();
  document.body.style.overflow = '';
  const restore = sheet.lastFocus;
  sheet.key = sheet.scrim = sheet.panel = sheet.lastFocus = sheet.onKey = null;
  if (restore && restore.focus) setTimeout(() => restore.focus(), 20);
}

/** The entry sequence ‹/› steps through — whatever list the sheet was opened from. */
function sheetNavList() {
  if (state.view === 'hunt' && state.acqStepKeys) return huntItems().map((i) => i.e);
  if (state.view === 'planner') return state.entries.filter((x) => !state.planSummary || state.plan[x.entryKey] !== undefined);
  return visibleEntries();
}

function stepSheet(delta) {
  if (!sheet.key) return;
  const list = sheetNavList();
  const i = list.findIndex((x) => x.entryKey === sheet.key);
  const next = i === -1 ? null : list[i + delta];
  if (!next) return;
  sheet.key = next.entryKey;
  sheet.panel.setAttribute('aria-label', `${next.name}${next.formLabel ? ' — ' + next.formLabel : ''} details`);
  renderSheetInto(next, false);
}

function trapTab(ev) {
  if (ev.key !== 'Tab' || !sheet.panel) return;
  const f = [...sheet.panel.querySelectorAll('button, input, textarea, select, [tabindex]')].filter((x) => !x.disabled && x.tabIndex !== -1);
  if (!f.length) return;
  const first = f[0], last = f[f.length - 1];
  if (ev.shiftKey && document.activeElement === first) { ev.preventDefault(); last.focus(); }
  else if (!ev.shiftKey && document.activeElement === last) { ev.preventDefault(); first.focus(); }
}

function renderSheetInto(e, refocusCaught) {
  const c1 = TYPE_COLORS[e.types[0]];
  const st = e.status ?? { caught: false, caughtAt: null, gameOrigin: null, method: null, notes: null };
  const panel = sheet.panel;
  panel.replaceChildren();

  // header
  const head = elem('div', null); head.className = 'sheet-head';
  const spriteWrap = elem('span', {
    width: '84px', height: '84px', flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: '14px',
    background: st.caught ? `color-mix(in oklab, ${c1} 20%, ${T.card})` : T.raised,
    boxShadow: `inset 0 0 0 1.5px ${st.caught ? `color-mix(in oklab, ${c1} 45%, ${T.border})` : T.border}`,
  });
  const img = elem('img', { imageRendering: 'pixelated', filter: st.caught ? 'none' : 'grayscale(1) opacity(0.55)' });
  img.src = e.spriteUrl; img.alt = ''; img.width = 72; img.height = 72; img.draggable = false;
  normalizedSprite(e.spriteUrl, img);
  spriteWrap.append(img);

  const title = elem('div', null); title.className = 'sheet-title';
  const numLine = elem('span', { fontFamily: "'IBM Plex Mono', monospace", fontSize: '12px', fontWeight: '600', letterSpacing: '0.08em', color: T.muted });
  numLine.textContent = '#' + String(e.dex).padStart(4, '0') + ' ';
  numLine.append(elem('span', { fontSize: '13px', fontWeight: '700', color: genderColor(e.gender) }, genderMark(e.gender)));
  title.append(numLine, elem('span', { fontSize: '19px', fontWeight: '700', lineHeight: '1.15' }, e.name));
  if (e.formLabel) title.append(elem('span', { fontSize: '13px', color: T.muted }, e.formLabel));
  const pills = elem('div', { display: 'flex', gap: '5px', marginTop: '3px' });
  for (const t of e.types) {
    pills.append(elem('span', {
      display: 'inline-flex', alignItems: 'center', minHeight: '24px', padding: '0 10px', borderRadius: '999px',
      background: `color-mix(in oklab, ${TYPE_COLORS[t]} 22%, ${T.card})`,
      border: `1px solid color-mix(in oklab, ${TYPE_COLORS[t]} 60%, ${T.border})`,
      fontFamily: "'IBM Plex Mono', monospace", fontSize: '10.5px', fontWeight: '700', letterSpacing: '0.08em', color: T.text,
    }, t.toUpperCase()));
  }
  title.append(pills);

  const nav = elem('span', { display: 'flex', gap: '6px', flexShrink: 0 });
  for (const [delta, glyph, label] of [[-1, '‹', 'Previous entry'], [1, '›', 'Next entry']]) {
    const b = elem('button', null, glyph); b.type = 'button'; b.className = 'sheet-close';
    b.dataset.role = delta < 0 ? 'sheet-prev' : 'sheet-next';
    b.setAttribute('aria-label', label); b.title = `${label} (arrow key)`;
    b.addEventListener('click', () => stepSheet(delta));
    nav.append(b);
  }
  const close = elem('button', null, '✕'); close.type = 'button'; close.className = 'sheet-close';
  close.setAttribute('aria-label', 'Close details');
  close.addEventListener('click', closeSheet);
  nav.append(close);
  head.append(spriteWrap, title, nav);

  // my catch
  const my = elem('div', null); my.className = 'sheet-section';
  my.append(elem('span', null, 'MY CATCH')); my.firstChild.className = 'sheet-h';

  const caughtRow = elem('div', { display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' });
  const caughtBtn = elem('button', {
    ...chipBase(), minHeight: '44px', padding: '0 18px', fontSize: '14.5px',
    background: st.caught ? `color-mix(in oklab, ${c1} 24%, ${T.card})` : T.raised,
    border: `1.5px solid ${st.caught ? `color-mix(in oklab, ${c1} 60%, ${T.border})` : T.border}`, color: T.text,
  }, st.caught ? '◉ Caught' : '○ Mark caught');
  caughtBtn.type = 'button'; caughtBtn.setAttribute('aria-pressed', String(st.caught));
  caughtBtn.addEventListener('click', () => saveStatus(e.entryKey, { caught: !st.caught }, { membershipMayChange: true, rerenderSheet: true }));
  caughtRow.append(caughtBtn);
  if (st.caught && e.keptIn) {
    // HOME can't store this form: record which game save holds it.
    caughtRow.append(keptInField(e, st));
  } else if (st.caught) {
    // Transfer state: banked in HOME, or still sitting in its origin game.
    const inHome = st.inHome !== false;
    const homeBtn = elem('button', {
      ...chipBase(), minHeight: '44px', padding: '0 14px', fontSize: '13px',
      background: inHome ? `color-mix(in oklab, ${T.owned} 16%, ${T.card})` : `color-mix(in oklab, ${T.gold} 16%, ${T.card})`,
      border: `1.5px solid ${inHome ? T.owned : T.gold}`, color: T.text,
    }, inHome ? '◆ In HOME' : `⬖ In ${st.gameOrigin || 'a game'} — not in HOME`);
    homeBtn.type = 'button'; homeBtn.className = 'home-toggle';
    homeBtn.title = inHome ? 'Banked in Pokémon HOME — tap if it is still in a game' : 'Awaiting transfer — tap once it reaches HOME';
    homeBtn.setAttribute('aria-pressed', String(inHome));
    homeBtn.addEventListener('click', () => saveStatus(e.entryKey, { caught: true, inHome: !inHome }, { rerenderSheet: true }));
    caughtRow.append(homeBtn);
  }
  if (st.caught && st.caughtAt) caughtRow.append(elem('span', { fontFamily: "'IBM Plex Mono', monospace", fontSize: '12px', color: T.muted }, `caught ${String(st.caughtAt).slice(0, 10)}`));
  my.append(caughtRow);

  // game + method combo inputs (suggestions from availability + fallbacks)
  const availLabels = hasEnrichment(e) ? e.availability.map((a) => a.label) : [];
  const gameSug = [...new Set([...availLabels, ...EMU_SUGGESTIONS])];
  const matched = hasEnrichment(e) ? e.availability.filter((a) => a.label === (st.gameOrigin ?? '')) : [];
  const methodSug = [...new Set([...(matched.length ? matched.map((a) => a.method) : (hasEnrichment(e) ? e.availability.map((a) => a.method) : [])), ...METHOD_FALLBACK])];

  const grid = elem('div', { display: 'grid', gridTemplateColumns: window.innerWidth < 640 ? '1fr' : '1fr 1fr', gap: '10px' });
  grid.append(
    comboField('GAME', 'dex-game-suggestions', gameSug, st.gameOrigin ?? '', 'e.g. emu:HeartGold', (v) => saveStatus(e.entryKey, { gameOrigin: v })),
    comboField('METHOD', 'dex-method-suggestions', methodSug, st.method ?? '', 'caught / traded / evolved', (v) => saveStatus(e.entryKey, { method: v })),
  );
  my.append(grid);

  const notesField = elem('label', null); notesField.className = 'field';
  notesField.append(elem('span', null, 'NOTES')); notesField.firstChild.className = 'field-label';
  const notes = document.createElement('textarea');
  notes.rows = 3; notes.placeholder = 'Anything worth remembering about this catch'; notes.value = st.notes ?? '';
  notes.addEventListener('change', () => saveStatus(e.entryKey, { notes: notes.value }));
  notesField.append(notes);
  my.append(notesField);

  panel.append(head, my);

  // best specimen (HOME-derived; present only on caught slots that were imported)
  if (e.specimen) {
    const sp = e.specimen;
    const zone = elem('div', null); zone.className = 'sheet-section specimen';
    zone.append(elem('span', null, 'BEST SPECIMEN')); zone.firstChild.className = 'sheet-h';

    const pills = [];
    if (sp.shiny) pills.push({ text: '✨ SHINY', color: T.gold });
    if (sp.event) pills.push({ text: '🎁 EVENT', color: c1 });
    if (sp.ivPerfect === 6) pills.push({ text: '★ 6IV', color: c1 });
    if (sp.tera) pills.push({ text: `TERA ${sp.tera.toUpperCase()}`, color: TYPE_COLORS[sp.tera.toLowerCase()] ?? c1 });
    if (pills.length) {
      const row = elem('div', { display: 'flex', flexWrap: 'wrap', gap: '6px' });
      for (const p of pills) row.append(elem('span', {
        display: 'inline-flex', alignItems: 'center', minHeight: '28px', padding: '0 11px', borderRadius: '999px',
        background: `color-mix(in oklab, ${p.color} 22%, ${T.card})`, border: `1px solid color-mix(in oklab, ${p.color} 55%, ${T.border})`,
        fontFamily: "'IBM Plex Mono', monospace", fontSize: '11.5px', fontWeight: '700', letterSpacing: '0.05em', color: T.text,
      }, p.text));
      zone.append(row);
    }

    const facts = [];
    const origin = [gameLabel(sp.originGame), sp.metYear].filter(Boolean).join(' · ');
    if (origin) facts.push(['Origin', origin]);
    if (sp.level != null) facts.push(['Level', String(sp.level)]);
    if (sp.nature) facts.push(['Nature', sp.nature]);
    if (sp.ability) facts.push(['Ability', sp.ability]);
    if (sp.ball) facts.push(['Ball', sp.ball]);
    if (sp.ivPerfect != null) facts.push(['Perfect IVs', `${sp.ivPerfect}/6`]);
    if (sp.nickname) facts.push(['Nickname', sp.nickname]);
    if (sp.ot) facts.push(['OT', sp.ot]);
    if (facts.length) {
      const g = elem('div', { display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '4px 14px', alignItems: 'baseline' });
      for (const [k, v] of facts) {
        g.append(elem('span', { fontFamily: "'IBM Plex Mono', monospace", fontSize: '10.5px', fontWeight: '600', letterSpacing: '0.08em', color: T.muted }, k.toUpperCase()));
        g.append(elem('span', { fontSize: '13px', color: T.text }, v));
      }
      zone.append(g);
    }

    if (sp.ivs) {
      const ivWrap = elem('div', { display: 'flex', flexWrap: 'wrap', gap: '5px' });
      for (const [k, lab] of [['hp', 'HP'], ['atk', 'ATK'], ['def', 'DEF'], ['spa', 'SPA'], ['spd', 'SPD'], ['spe', 'SPE']]) {
        const v = sp.ivs[k]; const max = v === 31;
        ivWrap.append(elem('span', {
          display: 'inline-flex', gap: '5px', alignItems: 'center', minHeight: '26px', padding: '0 9px', borderRadius: '8px',
          background: max ? `color-mix(in oklab, ${c1} 26%, ${T.card})` : T.raised,
          border: `1px solid ${max ? `color-mix(in oklab, ${c1} 55%, ${T.border})` : T.border}`,
          fontFamily: "'IBM Plex Mono', monospace", fontSize: '11.5px', color: T.text, fontWeight: max ? '700' : '400',
        }, `${lab} ${v}`));
      }
      zone.append(ivWrap);
    }

    if (sp.ribbons && sp.ribbons.length) {
      const row = elem('div', { display: 'flex', flexWrap: 'wrap', gap: '6px' });
      for (const r of sp.ribbons) row.append(elem('span', {
        display: 'inline-flex', alignItems: 'center', minHeight: '26px', padding: '0 10px', borderRadius: '999px',
        background: T.raised, border: `1px solid ${T.border}`, fontSize: '12px', color: T.text,
      }, `🎀 ${r}`));
      zone.append(row);
    }

    panel.append(zone);
  }

  // obtainability (only when the API provides it)
  if (hasEnrichment(e)) {
    const ob = elem('div', null); ob.className = 'sheet-section obtain';
    ob.append(elem('span', null, 'OBTAINABILITY')); ob.firstChild.className = 'sheet-h';

    if (e.unobtainableLegit) {
      const call = elem('div', { border: `1.5px solid ${T.red}`, borderRadius: '12px', padding: '10px 14px', fontSize: '13.5px', lineHeight: '1.5', color: T.text });
      const strong = elem('strong', { color: T.red }, 'Event-only. ');
      call.append(strong, document.createTextNode('No game gives one any more — get it by trading with another player (not the GTS or Wonder Trade).'));
      ob.append(call);
    }
    if (e.keptIn) {
      const call = elem('div', { border: `1.5px solid ${T.gold}`, borderRadius: '12px', padding: '10px 14px', fontSize: '13.5px', lineHeight: '1.5', color: T.text });
      const where = e.keptIn.releases.map((r) => gameLabel(r)).join(', ');
      call.append(
        elem('strong', { color: T.gold }, e.keptIn.kind === 'battle' ? 'Battle-only form. ' : 'Pokémon HOME can’t store this form. '),
        document.createTextNode(e.keptIn.kind === 'battle'
          ? `It only exists mid-battle, so keep the base Pokémon and the item that triggers it in a save of: ${where || 'no current game'}.`
          : `It reverts or is refused on deposit, so it lives in a game save: ${where || 'no current game'}.`),
      );
      ob.append(call);
    }
    // Ownership-aware plan verdict (Ready with your games / Need a game).
    const plan = state.plan[e.entryKey];
    if (plan && (plan.verdict === 'ready' || plan.verdict === 'need-game')) {
      const ready = plan.verdict === 'ready';
      const accent = ready ? T.owned : T.gold;
      const box = elem('div', { display: 'flex', flexDirection: 'column', gap: '5px' });
      box.append(elem('span', { fontFamily: "'IBM Plex Mono', monospace", fontSize: '10.5px', fontWeight: '600', letterSpacing: '0.12em', color: T.muted }, 'YOUR PLAN'));
      const line = elem('div', { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' });
      line.append(elem('span', {
        display: 'inline-flex', alignItems: 'center', minHeight: '26px', padding: '0 11px', borderRadius: '999px',
        background: `color-mix(in oklab, ${accent} 18%, ${T.raised})`, border: `1px solid ${accent}`,
        fontFamily: "'IBM Plex Mono', monospace", fontSize: '11.5px', fontWeight: '700', letterSpacing: '0.05em', color: T.text,
      }, ready ? '✓ CATCHABLE' : 'NEED A GAME'));
      const detail = ready
        ? `catch in ${gameLabel(plan.via) ?? plan.via} — ${plan.route}`
        : `acquire ${formatNeeds(plan.needs)}`;
      line.append(elem('span', { fontSize: '12.5px', color: T.text, lineHeight: '1.4' }, detail));
      box.append(line);
      ob.append(box);
    }
    const badges = [];
    if (e.gmaxCapable) badges.push('GMAX');
    if (e.teraAvailable) badges.push('TERA');
    if (e.genderVisualDiff) badges.push('♀♂ VISUAL DIFF');
    if (!e.shinyLegalSomewhere && !e.unobtainableLegit) badges.push('✦ SHINY-LOCKED EVERYWHERE');
    if (badges.length) {
      const row = elem('div', { display: 'flex', flexWrap: 'wrap', gap: '6px' });
      for (const b of badges) row.append(elem('span', {
        display: 'inline-flex', alignItems: 'center', minHeight: '28px', padding: '0 11px', borderRadius: '999px',
        background: T.raised, border: `1px solid ${T.border}`, fontFamily: "'IBM Plex Mono', monospace",
        fontSize: '11.5px', fontWeight: '600', letterSpacing: '0.05em', color: T.text,
      }, b));
      ob.append(row);
    }
    // How it's reached by evolution (companion hint; trade evos need a partner).
    if (e.evolveFrom) {
      const line = elem('div', { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' });
      line.className = 'evolve-from';
      line.append(elem('span', {
        display: 'inline-flex', alignItems: 'center', minHeight: '26px', padding: '0 11px', borderRadius: '999px',
        background: T.raised, border: `1px solid ${T.border}`,
        fontFamily: "'IBM Plex Mono', monospace", fontSize: '11px', fontWeight: '700', letterSpacing: '0.04em', color: T.text,
      }, 'EVOLVE FROM'));
      line.append(elem('span', { fontSize: '13px', color: T.text }, e.evolveFrom.name));
      if (e.evolveFrom.trade) {
        line.append(elem('span', { fontSize: '11.5px', color: T.gold, fontWeight: '700' }, 'trade evolution — needs a partner or second device'));
      }
      ob.append(line);
    }
    // Simplest legit route into Pokémon HOME across the games it's available in
    // (ownership-agnostic for now — the planner will make it "with games you own").
    const route = bestHomeRoute(e);
    if (route) {
      const meta = REACH[route.reach] ?? REACH.unknown;
      const accent = meta.direct ? T.owned : T.muted;
      const box = elem('div', { display: 'flex', flexDirection: 'column', gap: '5px' });
      box.append(elem('span', { fontFamily: "'IBM Plex Mono', monospace", fontSize: '10.5px', fontWeight: '600', letterSpacing: '0.12em', color: T.muted }, 'TO POKÉMON HOME'));
      const line = elem('div', { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' });
      line.append(elem('span', {
        display: 'inline-flex', alignItems: 'center', minHeight: '26px', padding: '0 10px', borderRadius: '999px',
        background: `color-mix(in oklab, ${accent} 16%, ${T.raised})`, border: `1px solid ${accent}`,
        fontFamily: "'IBM Plex Mono', monospace", fontSize: '11px', fontWeight: '700', letterSpacing: '0.04em', color: T.text,
      }, meta.direct ? `✓ ${meta.tag.toUpperCase()}` : meta.tag.toUpperCase()));
      line.append(elem('span', { fontFamily: "'IBM Plex Mono', monospace", fontSize: '12px', color: T.text }, route.route));
      box.append(line);
      if (route.note) box.append(elem('span', { fontSize: '11.5px', color: T.muted, lineHeight: '1.4' }, route.note));
      ob.append(box);
    }

    for (const p of PLATFORM_ORDER) {
      const rows = e.availability.filter((a) => a.platform === p);
      if (!rows.length) continue;
      const group = elem('div', { display: 'flex', flexDirection: 'column', gap: '6px' });
      group.append(elem('span', { fontFamily: "'IBM Plex Mono', monospace", fontSize: '10.5px', fontWeight: '600', letterSpacing: '0.12em', color: T.muted }, PLATFORM_LABELS[p] ?? p.toUpperCase()));
      const chips = elem('div', { display: 'flex', flexWrap: 'wrap', gap: '6px' });
      for (const a of rows) {
        const locked = (e.shinyLockedIn || []).includes(a.gameId);
        const origin = (e.originGames || []).includes(a.gameId);
        const owned = ownsAvail(a);
        const only = versionsNote(a);
        const chip = elem('span', {
          display: 'inline-flex', alignItems: 'center', gap: '7px', minHeight: '34px', padding: '0 12px', borderRadius: '999px',
          background: owned ? `color-mix(in oklab, ${T.owned} 12%, ${T.raised})` : T.raised,
          border: `1px solid ${owned ? T.owned : origin ? `color-mix(in oklab, ${c1} 55%, ${T.border})` : T.border}`,
          fontFamily: "'IBM Plex Mono', monospace", fontSize: '12px', color: T.text,
        });
        chip.title = `${a.label} · ${a.method}`
          + (a.locations && a.locations.length ? ` · ${a.locations.join(', ')}` : '')
          + (locked ? ' · shiny-locked' : a.shinyPossible ? ' · shiny possible' : ' · no shinies')
          + (only ? ` · ${only}` : '')
          + (origin ? ' · origin game' : '') + (owned ? ' · in a game you own' : '');
        chip.append(elem('span', { fontWeight: '700' }, a.label), elem('span', { opacity: '0.75' }, a.method));
        chip.append(elem('span', {
          color: (a.shinyPossible && !locked) ? `color-mix(in oklab, ${c1} 70%, ${T.text})` : T.muted,
          textDecoration: locked ? 'line-through' : 'none', opacity: (!a.shinyPossible && !locked) ? '0.35' : '1', fontSize: '13px',
        }, '✦'));
        if (only) chip.append(elem('span', { fontSize: '9.5px', fontWeight: '700', letterSpacing: '0.06em', color: T.gold }, only.toUpperCase()));
        if (owned) chip.append(elem('span', { fontSize: '9.5px', fontWeight: '700', letterSpacing: '0.06em', color: T.owned }, '✓ OWNED'));
        if (origin) chip.append(elem('span', { fontSize: '9.5px', fontWeight: '700', letterSpacing: '0.06em', color: T.muted }, 'ORIGIN'));
        chips.append(chip);
      }
      group.append(chips);
      ob.append(group);
    }
    panel.append(ob);
  }

  if (refocusCaught) setTimeout(() => { const b = panel.querySelector('.sheet-section button[aria-pressed]'); if (b) b.focus(); }, 10);
}

/** "Kept in" picker for a form HOME can't store: which save holds it. */
function keptInField(e, st) {
  const field = elem('label', { minWidth: '220px' }); field.className = 'field';
  field.append(elem('span', null, 'KEPT IN SAVE')); field.firstChild.className = 'field-label';
  const select = document.createElement('select');
  select.className = 'kept-in';
  select.append(new Option('— which save? —', ''));
  for (const r of e.keptIn.releases) select.append(new Option(gameLabel(r), r));
  select.value = st.heldIn ?? '';
  select.addEventListener('change', () => saveStatus(e.entryKey, { caught: true, heldIn: select.value || null }, { rerenderSheet: true }));
  field.append(select);
  return field;
}

function comboField(label, listId, suggestions, value, placeholder, onSave) {
  const wrap = elem('label', null); wrap.className = 'field';
  wrap.append(elem('span', null, label)); wrap.firstChild.className = 'field-label';
  const input = document.createElement('input');
  input.type = 'text'; input.value = value; input.placeholder = placeholder;
  input.setAttribute('list', listId);
  input.addEventListener('change', () => onSave(input.value));
  const dl = document.createElement('datalist'); dl.id = listId;
  for (const s of suggestions) { const o = document.createElement('option'); o.value = s; dl.append(o); }
  wrap.append(input, dl);
  return wrap;
}

/* ---------- My Games (ownership) ---------- */
const gamesModal = { scrim: null, panel: null, lastFocus: null, onKey: null };

function gameById(gameId) { return state.games.find((g) => g.gameId === gameId); }

async function saveOwnership(gameId, methods, notes) {
  const g = gameById(gameId);
  if (!g) return;
  const prev = { owned: g.owned, methods: [...g.methods], notes: g.notes };
  // optimistic
  g.methods = methods; g.notes = notes ?? null; g.owned = methods.length > 0;
  setGamesState(state.games);
  if (gamesModal.panel) renderGamesInto();
  render(); // refresh the "In a game I own" chip + owned markers

  try {
    const saved = await api('/api/ownership', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ gameId, methods, notes: notes ?? null }),
    });
    g.methods = saved.methods; g.notes = saved.notes; g.owned = saved.methods.length > 0;
    setGamesState(state.games);
    if (gamesModal.panel) renderGamesInto();
    render();
    refreshPlan(); // ownership changes routing — recompute verdicts + acquisitions
  } catch (err) {
    Object.assign(g, prev);
    setGamesState(state.games);
    if (gamesModal.panel) renderGamesInto();
    render();
    toast(`Couldn't save ${gameLabel(gameId) ?? gameId}: ${err.message}`, true);
  }
}

function ownershipRow(g) {
  const owned = g.methods.length > 0;
  const row = elem('div', {
    display: 'flex', flexDirection: 'column', gap: '8px', padding: '12px',
    borderRadius: '12px', background: T.raised,
    border: `1px solid ${owned ? T.owned : T.border}`,
  });
  row.className = 'game-row'; row.dataset.gameId = g.gameId;

  const top = elem('div', { display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' });
  const name = elem('span', { display: 'flex', flexDirection: 'column', gap: '1px', minWidth: '0', flex: '1' });
  name.append(elem('span', { fontSize: '14px', fontWeight: '700', color: T.text }, g.label));
  name.append(elem('span', { fontFamily: "'IBM Plex Mono', monospace", fontSize: '10.5px', letterSpacing: '0.06em', color: T.muted },
    g.generation ? `GEN ${ROMAN[g.generation - 1] ?? g.generation}` : 'SPIN-OFF'));
  top.append(name);

  // Only the methods that make sense for this game's platform (from the API):
  // mobile → a single "Playing" toggle, everything else the physical trio.
  const applicable = g.applicableMethods ?? ['cartridge', 'emulator', 'romhack'];
  const toggles = elem('div', { display: 'flex', gap: '5px', flexWrap: 'wrap' });
  for (const key of applicable) {
    const meta = METHOD_META[key] ?? { label: key, short: key };
    const on = g.methods.includes(key);
    const btn = elem('button', {
      ...chipBase(), minHeight: '36px', padding: '0 12px', fontSize: '12px',
      background: on ? T.owned : T.card, border: `1.5px solid ${on ? T.owned : T.border}`,
      color: on ? T.page : T.muted,
    }, meta.short);
    btn.type = 'button'; btn.setAttribute('aria-pressed', String(on));
    btn.dataset.gameId = g.gameId; btn.dataset.method = key;
    btn.title = `${g.label} — ${meta.label}: ${on ? 'owned' : 'not owned'}`;
    btn.setAttribute('aria-label', `${g.label} ${meta.label}`);
    btn.addEventListener('click', () => {
      const next = on
        ? g.methods.filter((x) => x !== key)
        : METHOD_ORDER.filter((k) => k === key || g.methods.includes(k));
      saveOwnership(g.gameId, next, g.notes);
    });
    toggles.append(btn);
  }
  top.append(toggles);
  row.append(top);

  // Notes appear only for a game you actually have (or already annotated).
  if (owned || (g.notes && g.notes.length)) {
    const notes = document.createElement('input');
    notes.type = 'text'; notes.value = g.notes ?? '';
    notes.placeholder = 'note — e.g. cart is JP, or which romhack';
    applyStyles(notes, {
      minHeight: '40px', padding: '0 12px', borderRadius: '10px',
      border: `1.5px solid ${T.border}`, background: T.card, color: T.text,
      fontFamily: "'Atkinson Hyperlegible', system-ui, sans-serif", fontSize: '13.5px', width: '100%',
    });
    notes.addEventListener('change', () => saveOwnership(g.gameId, g.methods, notes.value));
    row.append(notes);
  }
  return row;
}

function renderGamesInto() {
  const panel = gamesModal.panel;
  panel.replaceChildren();

  // Sticky header so the ✕ stays reachable while the (long) games list scrolls —
  // matters most on the mobile bottom-sheet.
  const head = elem('div', { position: 'sticky', top: '0', zIndex: '1', background: T.card });
  head.className = 'sheet-head';
  const title = elem('div', null); title.className = 'sheet-title';
  const ownedCount = state.games.filter((g) => g.owned).length;
  title.append(elem('span', { fontSize: '19px', fontWeight: '700' }, 'My Games'));
  title.append(elem('span', { fontSize: '13px', color: T.muted },
    `${ownedCount} of ${state.games.length} owned · cartridge, emulator or romhack`));
  const close = elem('button', null, '✕'); close.type = 'button'; close.className = 'sheet-close';
  close.setAttribute('aria-label', 'Close My Games');
  close.addEventListener('click', closeGamesModal);
  head.append(title, close);
  panel.append(head);

  const body = elem('div', { padding: '16px 18px', display: 'flex', flexDirection: 'column', gap: '18px' });
  for (const p of PLATFORM_ORDER) {
    const games = state.games.filter((g) => g.platform === p);
    if (!games.length) continue;
    const group = elem('div', { display: 'flex', flexDirection: 'column', gap: '8px' });
    group.append(elem('span', {
      fontFamily: "'IBM Plex Mono', monospace", fontSize: '10.5px', fontWeight: '600',
      letterSpacing: '0.12em', color: T.muted,
    }, PLATFORM_LABELS[p] ?? p.toUpperCase()));
    for (const g of games) group.append(ownershipRow(g));
    body.append(group);
  }
  panel.append(body);
}

function openGamesModal() {
  if (gamesModal.panel) return;
  gamesModal.lastFocus = document.activeElement;
  const narrow = window.innerWidth < 640;
  gamesModal.scrim = elem('div', { alignItems: narrow ? 'flex-end' : 'center', padding: narrow ? '0' : '24px' });
  gamesModal.scrim.className = 'sheet-scrim';
  gamesModal.panel = elem('div', {
    width: narrow ? '100%' : 'min(560px, 92vw)',
    maxHeight: narrow ? '88vh' : '86vh',
    borderRadius: narrow ? '18px 18px 0 0' : '18px',
    fontFamily: "'Atkinson Hyperlegible', system-ui, sans-serif",
  });
  gamesModal.panel.className = 'sheet-panel games-panel';
  gamesModal.panel.setAttribute('role', 'dialog');
  gamesModal.panel.setAttribute('aria-modal', 'true');
  gamesModal.panel.setAttribute('aria-label', 'My Games — track which games you own');

  renderGamesInto();
  gamesModal.scrim.append(gamesModal.panel);
  document.body.append(gamesModal.scrim);
  document.body.style.overflow = 'hidden';

  gamesModal.scrim.addEventListener('click', (ev) => { if (ev.target === gamesModal.scrim) closeGamesModal(); });
  gamesModal.panel.addEventListener('keydown', trapGamesTab);
  gamesModal.onKey = (ev) => { if (ev.key === 'Escape') closeGamesModal(); };
  document.addEventListener('keydown', gamesModal.onKey);
  setTimeout(() => { const f = gamesModal.panel.querySelector('button, input'); if (f) f.focus(); }, 30);
}

function closeGamesModal() {
  if (!gamesModal.panel) return;
  document.removeEventListener('keydown', gamesModal.onKey);
  gamesModal.scrim.remove();
  document.body.style.overflow = '';
  const restore = gamesModal.lastFocus;
  gamesModal.scrim = gamesModal.panel = gamesModal.lastFocus = gamesModal.onKey = null;
  if (restore && restore.focus) setTimeout(() => restore.focus(), 20);
}

function trapGamesTab(ev) {
  if (ev.key !== 'Tab' || !gamesModal.panel) return;
  const f = [...gamesModal.panel.querySelectorAll('button, input, [tabindex]')].filter((x) => !x.disabled && x.tabIndex !== -1);
  if (!f.length) return;
  const first = f[0], last = f[f.length - 1];
  if (ev.shiftKey && document.activeElement === first) { ev.preventDefault(); last.focus(); }
  else if (!ev.shiftKey && document.activeElement === last) { ev.preventDefault(); first.focus(); }
}

async function loadGames() {
  try { setGamesState(await api('/api/games')); }
  catch { /* ownership is optional chrome; leave it absent on failure */ }
}

async function loadTransfer() {
  try { state.transfer = await api('/api/transfer'); }
  catch { /* transfer topology is optional chrome; the route line stays hidden */ }
}

async function loadPlan() {
  try {
    const plan = await api(`/api/plan?scope=${encodeURIComponent(state.goalScope)}&gender=${encodeURIComponent(state.genderPref)}`);
    state.plan = Object.fromEntries(plan.species.map((s) => [s.entryKey, s]));
    state.planSummary = plan.summary;
    state.acquisitions = plan.acquisitions;
    state.planPhase = plan.phase ?? null;
  } catch { /* planner is optional chrome; the Planner view shows an empty state */ }
}

async function loadAcquire() {
  try {
    state.acquirePlan = await api(`/api/acquire?mode=${encodeURIComponent(state.acquireMode)}&rank=${encodeURIComponent(state.acquireRank)}&scope=${encodeURIComponent(state.goalScope)}&gender=${encodeURIComponent(state.genderPref)}`);
  } catch { state.acquirePlan = null; }
}
const verdictOf = (e) => state.plan[e.entryKey]?.verdict ?? null;
const needLabel = (id) => (id === 'bank' ? 'Pokémon Bank' : (gameLabel(id) ?? id.toUpperCase()));
/** Format a planner AND-of-ORs needs list, e.g. "Scarlet/Violet + any of …". */
function formatNeeds(needs) {
  if (!needs || !needs.length) return 'more games';
  return needs.map((hop) => (hop.length === 1 ? needLabel(hop[0]) : `any of ${hop.map(needLabel).join(' / ')}`)).join(' + ');
}

/* ---------- filters / gen ---------- */
function setGen(n) {
  state.gen = n;
  try { localStorage.setItem(GEN_KEY, String(n)); } catch { /* ignore */ }
  render();
}

function ingest(entries) {
  // The API nests the derived obtainability fields under `entry.obtainability`;
  // flatten them onto the entry so the obtainability zone/filters (which read
  // e.availability, e.gmaxCapable, …) light up when the API provides them.
  for (const e of entries) if (e.obtainability) Object.assign(e, e.obtainability);
  state.entries = entries;
  invalidateScope();
  state.gensAvailable = new Set(entries.map((e) => e.generation));
  if (state.gen !== 0 && !state.gensAvailable.has(state.gen)) state.gen = Math.min(...state.gensAvailable) || 1;
}
async function reload() { ingest(await api('/api/entries')); }

/* ---------- import ---------- */
async function onImport(file) {
  const form = new FormData();
  form.append('file', file);
  try {
    const result = await api('/api/import', { method: 'POST', body: form });
    const skipped = result.unmatched.length
      ? ` — ${result.unmatched.length} unmatched (first: line ${result.unmatched[0].line}, ${result.unmatched[0].reason})`
      : '';
    await reload();
    render();
    toast(`Imported ${result.matched} matched, ${result.updated} updated${skipped}`, result.unmatched.length > 0);
  } catch (err) {
    toast(`Import failed: ${err.message}`, true);
  }
}

/* ---------- sprite mirror ---------- */
function paintMirror(status) {
  if (!status || !status.enabled) { el.mirrorBtn.hidden = true; return; }
  el.mirrorBtn.hidden = false;
  if (status.running) { el.mirrorBtn.textContent = `Mirroring ${status.mirrored}/${status.total || '…'}`; el.mirrorBtn.disabled = true; }
  else if (status.total > 0 && status.mirrored >= status.total) { el.mirrorBtn.textContent = 'Mirrored ✓'; el.mirrorBtn.disabled = false; el.mirrorBtn.title = 'Sprites are mirrored locally — click to re-check'; }
  else { el.mirrorBtn.textContent = status.mirrored > 0 ? `Mirror (${status.mirrored} done)` : 'Mirror'; el.mirrorBtn.disabled = false; }
}
async function pollMirror() {
  const status = await api('/api/sprites/status');
  paintMirror(status);
  if (status.enabled && status.running) setTimeout(() => { pollMirror().catch(() => {}); }, 1500);
  else if (status.enabled && status.total > 0 && status.mirrored >= status.total) { await reload(); render(); }
}
async function mirrorSprites() {
  try {
    el.mirrorBtn.disabled = true;
    paintMirror(await api('/api/sprites/mirror', { method: 'POST' }));
    toast('Mirroring sprites to the server — this runs in the background.');
    pollMirror().catch(() => {});
  } catch (err) { toast(`Mirror failed: ${err.message}`, true); el.mirrorBtn.disabled = false; }
}

/* ---------- init ---------- */
function init() {
  Object.assign(el, {
    region: $('region'), caught: $('caught'), total: $('total'), pct: $('pct'), progress: $('progress'), counts: $('counts'),
    genChips: $('gen-chips'), statusChips: $('status-chips'), typeChips: $('type-chips'), search: $('search'),
    obtainRow: $('obtain-row'), obtainChips: $('obtain-chips'), gameSelect: $('game-select'), themeBtn: $('theme-btn'),
    viewRow: $('view-row'), viewChips: $('view-chips'), genderChips: $('gender-chips'),
    loading: $('loading'), skeleton: $('skeleton'), empty: $('empty'), emptyTitle: $('empty-title'),
    emptyBody: $('empty-body'), emptyAction: $('empty-action'), results: $('results'), resultLabel: $('result-label'),
    grid: $('grid'), importFile: $('import-file'), toast: $('toast'), mirrorBtn: $('mirror-btn'),
    gamesBtn: $('games-btn'), viewBtn: $('view-btn'), planner: $('planner'),
    filterRow: document.querySelector('.filter-row'), typeRow: document.querySelector('.type-row'),
    filtersBtn: $('filters-btn'), topbar: document.querySelector('.topbar'),
    hunt: $('hunt'), moreBtn: $('more-btn'), bottomNav: document.querySelector('.bottom-nav'),
  });

  try {
    const savedTheme = localStorage.getItem(THEME_KEY);
    if (savedTheme === 'auto' || savedTheme === 'light' || savedTheme === 'dark') state.theme = savedTheme;
    const savedGen = parseInt(localStorage.getItem(GEN_KEY) ?? '', 10);
    if (Number.isInteger(savedGen) && savedGen >= 0 && savedGen <= 9) state.gen = savedGen; // 0 = ALL
    const savedMode = localStorage.getItem(ACQ_MODE_KEY);
    if (ACQUIRE_MODES.some((m) => m.key === savedMode)) state.acquireMode = savedMode;
    const savedRank = localStorage.getItem(ACQ_RANK_KEY);
    if (ACQUIRE_RANKS.some((r) => r.key === savedRank)) state.acquireRank = savedRank;
    const savedScope = localStorage.getItem(SCOPE_KEY);
    if (GOAL_SCOPES.some((g) => g.key === savedScope)) state.goalScope = savedScope;
    const savedView = localStorage.getItem(DEX_VIEW_KEY);
    if (DEX_VIEWS.some((v) => v.key === savedView)) state.dexView = savedView;
    const savedGender = localStorage.getItem(GENDER_KEY);
    if (GENDER_PREFS.some((g) => g.key === savedGender)) state.genderPref = savedGender;
    const savedGroup = localStorage.getItem(ACQ_GROUP_KEY);
    if (savedGroup === 'zones' || savedGroup === 'dex') state.acqGroupMode = savedGroup;
    // Phones discard background tabs mid-session — reopening must not dump a
    // mid-checklist user back on the dex grid.
    const savedAppView = localStorage.getItem(APP_VIEW_KEY);
    if (savedAppView === 'planner' || savedAppView === 'hunt') state.view = savedAppView;
    const savedHunt = localStorage.getItem(HUNT_KEY);
    if (savedHunt) state.huntGameId = savedHunt;
    state.remainingOnly = localStorage.getItem(REMAIN_KEY) === '1';
  } catch { /* ignore */ }
  syncTheme();

  const sk = document.createDocumentFragment();
  for (let i = 0; i < 24; i++) sk.append(document.createElement('div'));
  el.skeleton.replaceChildren(sk);

  el.themeBtn.addEventListener('click', cycleTheme);
  el.filtersBtn.addEventListener('click', () => {
    if (utilSheet.kind === 'filters') closeUtilSheet(); else openUtilSheet('filters');
  });
  el.moreBtn.addEventListener('click', () => {
    if (utilSheet.kind === 'actions') closeUtilSheet(); else openUtilSheet('actions');
  });
  if (el.bottomNav) {
    for (const b of el.bottomNav.querySelectorAll('button[data-nav]')) {
      b.addEventListener('click', () => setView(b.dataset.nav));
    }
  }
  window.addEventListener('resize', () => {
    document.documentElement.style.setProperty('--topbar-h', `${el.topbar ? el.topbar.offsetHeight : 0}px`);
  });

  // Keyboard layer (desktop power use): "/" focuses search, Escape clears it,
  // arrows walk the grid, i opens the focused tile's details.
  document.addEventListener('keydown', (ev) => {
    const ae = document.activeElement;
    const typing = ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA' || ae.tagName === 'SELECT' || ae.isContentEditable);
    if (ev.key === '/' && !typing && state.view === 'dex' && !sheet.key) {
      ev.preventDefault(); el.search.focus(); el.search.select(); return;
    }
    if (ev.key === 'Escape' && ae === el.search) {
      if (el.search.value) { el.search.value = ''; state.query = ''; render(); }
      el.search.blur(); return;
    }
    if (state.view !== 'dex' || typing || sheet.key || !ae || !ae.classList || !ae.classList.contains('tile-body')) return;
    if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(ev.key)) {
      ev.preventDefault();
      const tiles = [...el.grid.querySelectorAll('.tile-body')];
      const i = tiles.indexOf(ae);
      if (i === -1 || !tiles.length) return;
      const cols = Math.max(1, Math.round(el.grid.clientWidth / (tiles[0].parentElement.offsetWidth + 10)));
      const j = i + (ev.key === 'ArrowLeft' ? -1 : ev.key === 'ArrowRight' ? 1 : ev.key === 'ArrowUp' ? -cols : cols);
      if (j >= 0 && j < tiles.length) tiles[j].focus();
      return;
    }
    if (ev.key.toLowerCase() === 'i') { ev.preventDefault(); openSheet(ae.dataset.entryKey); }
  });
  if (window.matchMedia('(min-width: 768px)').matches) el.search.placeholder = 'Search name or #   ( / )';

  // Desktop: the full filter chrome costs ~230px of every viewport. Once the
  // user is scanning (scrolled into the grid), condense the sticky header to
  // brand + progress + search; it re-expands near the top. Hysteresis stops
  // it flapping at the boundary.
  let condensed = false;
  window.addEventListener('scroll', () => {
    if (window.innerWidth < 768) return;
    const want = condensed ? window.scrollY > 120 : window.scrollY > 260;
    if (want !== condensed) {
      condensed = want;
      el.topbar.classList.toggle('condensed', condensed);
      document.documentElement.style.setProperty('--topbar-h', `${el.topbar.offsetHeight}px`);
    }
  }, { passive: true });
  el.emptyAction.addEventListener('click', () => {
    state.status = 'all'; state.query = ''; state.types = []; state.obtain = { owned: false, switch: false, shiny: false, gmax: false, tera: false };
    state.gameFilter = ''; el.search.value = '';
    // "Clear filters" means "show me everything" — that includes an unnoticed
    // pinned generation, the most common reason the dex looks empty.
    state.gen = 0;
    try { localStorage.setItem(GEN_KEY, '0'); } catch { /* ignore */ }
    render();
  });
  let searchTimer;
  el.search.addEventListener('input', () => { clearTimeout(searchTimer); searchTimer = setTimeout(() => { state.query = el.search.value; render(); }, 200); });
  el.gameSelect.addEventListener('change', () => { state.gameFilter = el.gameSelect.value; render(); });
  el.importFile.addEventListener('change', () => { const f = el.importFile.files && el.importFile.files[0]; if (f) onImport(f); el.importFile.value = ''; });
  el.mirrorBtn.addEventListener('click', mirrorSprites);
  el.gamesBtn.addEventListener('click', openGamesModal);
  el.viewBtn.addEventListener('click', () => setView(state.view === 'dex' ? 'planner' : 'dex'));
  pollMirror().catch(() => { el.mirrorBtn.hidden = true; });
  loadGames().then(render);
  loadTransfer().then(() => { if (sheet.key) { const e = state.entries.find((x) => x.entryKey === sheet.key); if (e) renderSheetInto(e, false); } });
  Promise.all([loadPlan(), loadAcquire()]).then(() => { if (state.view === 'planner') renderPlanner(); else if (state.view === 'hunt') renderHunt(); });

  state.loading = true;
  el.loading.hidden = false; el.results.hidden = true; el.empty.hidden = true;
  reload().then(() => { state.loading = false; render(); }).catch((err) => {
    state.loading = false; el.loading.hidden = true; toast(`Failed to load: ${err.message}`, true);
  });
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
else init();
