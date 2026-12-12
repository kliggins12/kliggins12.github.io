const SESSIONS = ["morning", "day", "evening", "night"];
const SESSION_RANK = Object.fromEntries(SESSIONS.map((name, index) => [name, index]));
const GAME_CONFIGS = [
  { key: "pick3", title: "Pick 3", count: 3, min: 0, max: 9, sessions: SESSIONS, special: { label: "Fireball", index: 8, min: 0, max: 9 }, files: SESSIONS.map(s => `data/pick3${s}.data`) },
  { key: "daily4", title: "Daily 4", count: 4, min: 0, max: 9, sessions: SESSIONS, special: { label: "Fireball", index: 9, min: 0, max: 9 }, files: SESSIONS.map(s => `daily4-sum-family-queue/data/daily4${s}.data`) },
  { key: "cashfive", title: "Cash Five", count: 5, min: 1, max: 35, sessions: [], files: ["cash-five-sum-family-queue/data/cashfive.data"] },
  { key: "lottotexas", title: "Lotto Texas", count: 6, min: 1, max: 54, sessions: [], files: ["lotto-texas-sum-family-queue/data/lottotexas.data"] },
  { key: "twostep", title: "Texas Two Step", count: 4, min: 1, max: 35, sessions: [], special: { label: "Bonus Ball", index: 8, max: 35 }, files: ["texas-two-step-sum-family-queue/data/texastwostep.data"] },
  { key: "allornothing", title: "All or Nothing", count: 12, min: 1, max: 24, sessions: SESSIONS, files: SESSIONS.map(s => `all-or-nothing-sum-family-queue/data/allornothing${s}.data`) },
  { key: "powerball", title: "Powerball", count: 5, min: 1, max: 69, sessions: [], special: { label: "Powerball", index: 9, max: 39 }, files: ["powerball-sum-family-queue/data/powerball.data"] },
  { key: "megamillions", title: "Mega Millions", count: 5, min: 1, max: 70, sessions: [], special: { label: "Mega Ball", index: 9, max: 52 }, files: ["mega-millions-sum-family-queue/data/megamillions.data"] },
];

const state = {
  games: new Map(),
  gameKey: "pick3",
  feature: "dial",
  dataFetchBase: "",
  slideView: "order",
  selectedIndex: 0,
  queueMode: "ending",
  queueSearch: "",
  sumFilter: "All",
  sumSearch: "",
  historyPage: 0,
  receivedPages: new Map(),
  assumptionMode: "frequency",
  dialRotations: {},
  orderModel: null,
  alignmentIndex: 0n,
  slideMode: "all",
  actualAlignmentCache: new Map(),
  templateResults: new Map(),
  templateStatus: new Map(),
  templatePages: new Map(),
  templateSearches: new Map(),
  comboFinderValues: new Map(),
  comboFinderResults: new Map(),
  templateSorts: new Map(),
  familySorts: new Map(),
  selectedTemplate: new Map(),
  candidateRanks: new Map(),
  candidateCounts: new Map(),
  candidateDirections: new Map(),
  historicalComboExclusions: new Map(),
  playableAssumptionSeed: 0,
  diySeedValues: new Map(),
  diyAppliedSeeds: new Map(),
  diyOffsets: new Map(),
  diyColumnStatuses: new Map(),
  diySavedCombos: new Map(),
  diyErrors: new Map(),
  doNotReplayPages: new Map(),
  doNotReplaySearches: new Map(),
  workers: new Map(),
  dialAnimations: {},
  orderRotations: {},
  orderAnimations: {},
  orderSlideKey: null,
  orderAlignActual: true,
  historyStudy: { scope: "all", direction: "all", offset: 0, subset: null, cache: new Map() },
};
let workWeekRolloverTimer = null;

const gameTabs = document.getElementById("gameTabs");
const featureTabs = document.getElementById("featureTabs");
const gameHeading = document.getElementById("gameHeading");
const featureContent = document.getElementById("featureContent");
const loadStatus = document.getElementById("loadStatus");
const fetchDataButton = document.getElementById("fetchDataButton");

async function fetchLatestData() {
  if (!fetchDataButton) return;
  if (location.hostname.endsWith("github.io")) {
    loadStatus.textContent = "Published data snapshot. This page displays the latest published data.";
    return;
  }
  fetchDataButton.disabled = true;
  loadStatus.classList.remove("error");
  loadStatus.title = "";
  loadStatus.textContent = "Fetching latest data…";
  try {
    const nativeCapacitor = location.protocol === "https:" && location.hostname === "localhost" && !location.port;
    const apiBase = nativeCapacitor
      ? "https://antix1.tail085272.ts.net"
      : location.origin;
    const response = await fetch(apiBase + "/api/fetch-data", {
      method: "POST",
      mode: "cors",
      cache: "no-store",
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const detail = data.failed?.[0]?.error || data.error || `HTTP ${response.status}`;
      throw new Error(detail);
    }
    state.dataFetchBase = apiBase;
    await loadGames();
    const failed = data.failed || [];
    const drawCount = [...state.games.values()].reduce((total, game) => total + game.draws.length, 0);
    if (failed.length) {
      loadStatus.classList.add("error");
      loadStatus.title = failed.map(item => `${item.file}: ${item.error}`).join("\n");
      loadStatus.textContent = `Fetched ${data.ok || 0}/${data.total || "?"} data files; ${failed.length} failed. Loaded ${drawCount.toLocaleString()} draws.`;
    } else {
      loadStatus.textContent = `Fetched ${data.ok || 0} data files. Loaded ${drawCount.toLocaleString()} draws.`;
    }
  } catch (error) {
    loadStatus.classList.add("error");
    loadStatus.textContent = `Fetch failed: ${error.message}`;
  } finally {
    fetchDataButton.disabled = false;
  }
}

if (fetchDataButton) fetchDataButton.addEventListener("click", fetchLatestData);

const currentGame = () => state.games.get(state.gameKey);
const esc = value => String(value ?? "").replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]);
const pad2 = value => String(value).padStart(2, "0");

function formatCombo(game, numbers) {
  if (!numbers || !numbers.length) return "—";
  if (game.config.max <= 9) return numbers.join("");
  return numbers.map(pad2).join(" · ");
}

function sessionFromSource(source, sessions) {
  const low = String(source || "").toLowerCase();
  return sessions.find(session => low.includes(session)) || (sessions.length ? null : "draw");
}

function parseDrawData(text, config, filePath) {
  const rows = [];
  const fileSession = config.sessions.find(s => filePath.toLowerCase().includes(s)) || null;
  for (const line of text.replace(/^\uFEFF/, "").split(/\r?\n/)) {
    if (!line.trim()) continue;
    const cols = line.split(",").map(value => value.trim().replace(/^"|"$/g, ""));
    if (cols.length < 7) continue;
    const originalSession = sessionFromSource(cols[0], config.sessions) || fileSession;
    if (!originalSession) continue;
    const month = Number(cols[1]), day = Number(cols[2]), year = Number(cols[3]);
    if (!Number.isInteger(month) || !Number.isInteger(day) || !Number.isInteger(year) || year < 1900 || month < 1 || month > 12 || day < 1 || day > 31) continue;
    const date = `${year}-${pad2(month)}-${pad2(day)}`;
    let count = config.count;
    if (config.key === "lottotexas" && date >= "2003-05-07" && date <= "2006-04-22") count = 5;
    const values = cols.slice(4, 4 + count).map(Number);
    if (values.length !== count || values.some(value => !Number.isInteger(value) || value < config.min || value > config.max)) continue;
    if (!allowsRepeatedMainNumbers(config) && new Set(values).size !== values.length) continue;
    const specialValue = config.special ? Number(cols[config.special.index]) : NaN;
    rows.push({
      date,
      originalSession,
      numbers: values,
      special: Number.isInteger(specialValue) && specialValue >= (config.special?.min ?? 1) && specialValue <= (config.special?.max ?? specialValue) ? specialValue : null,
      source: cols[0],
    });
  }
  return rows;
}

function prepareGame(config, rows) {
  rows.sort((a, b) => a.date.localeCompare(b.date) || (SESSION_RANK[a.originalSession] ?? 0) - (SESSION_RANK[b.originalSession] ?? 0));
  const familyOccurrences = new Map();
  const draws = rows.map((draw, index) => {
    const family = [...draw.numbers].sort((a, b) => a - b);
    const familyKey = family.join(",");
    const familyDrawCount = (familyOccurrences.get(familyKey) || 0) + 1;
    familyOccurrences.set(familyKey, familyDrawCount);
    return {
      ...draw,
      sequence: index + 1,
      aliasSession: config.sessions.length ? config.sessions[index % config.sessions.length] : "draw",
      combo: formatCombo({ config }, draw.numbers),
      family,
      familyDrawCount,
      sum: draw.numbers.reduce((sum, value) => sum + value, 0),
    };
  });
  const game = { config, draws, derived: null, error: null };
  game.derived = buildDerived(game);
  return game;
}

function allowsRepeatedMainNumbers(config) {
  return config.key === "pick3" || config.key === "daily4";
}

function buildDerived(game) {
  const { config, draws } = game;
  const endingQueues = Array.from({ length: 10 }, (_, digit) => {
    const row = [];
    for (let number = config.min; number <= config.max; number++) if (number % 10 === digit) row.push(number);
    return row;
  });
  const numberStats = new Map();
  for (let number = config.min; number <= config.max; number++) numberStats.set(number, { calls: 0, lastDate: "" });
  const positionQueue = Array.from({ length: config.max - config.min + 1 }, (_, index) => config.min + index);
  const specialMin = config.special?.min ?? 1;
  const specialValues = config.special ? Array.from({ length: config.special.max - specialMin + 1 }, (_, index) => specialMin + index) : [];
  const specialStats = new Map(specialValues.map(number => [number, { calls: 0, lastDate: "", gaps: [] }]));
  const specialHistory = [];
  const events = new Map(Array.from(numberStats.keys(), number => [number, []]));
  let priorSpecial = new Map();

  for (let index = 0; index < draws.length; index++) {
    const draw = draws[index];
    for (const number of draw.numbers) {
      if (numberStats.has(number)) events.get(number).push(index + 1);
    }
    const queueNumbers = [...new Set(draw.numbers)];
    if (config.key === "pick3" || config.key === "daily4") queueNumbers.sort((a, b) => a - b);
    for (const number of queueNumbers) {
      const row = endingQueues[number % 10];
      const rowIndex = row.indexOf(number);
      if (rowIndex >= 0) { row.splice(rowIndex, 1); row.push(number); }
      const stat = numberStats.get(number);
      if (stat) { stat.calls++; stat.lastDate = draw.date; }
      const position = positionQueue.indexOf(number);
      if (position >= 0) { positionQueue.splice(position, 1); positionQueue.push(number); }
    }
    if (draw.special != null && specialStats.has(draw.special)) {
      const stat = specialStats.get(draw.special);
      const prior = priorSpecial.get(draw.special);
      const gap = prior == null ? null : index + 1 - prior;
      stat.calls++;
      stat.lastDate = draw.date;
      if (gap != null) stat.gaps.push(gap);
      priorSpecial.set(draw.special, index + 1);
      specialHistory.push({ sequence: index + 1, date: draw.date, ball: draw.special, gap });
      const ballIndex = specialValues.indexOf(draw.special);
      if (ballIndex >= 0) { specialValues.splice(ballIndex, 1); specialValues.push(draw.special); }
    }
  }

  const assumptions = [];
  for (const [number, seen] of events) {
    const gaps = seen.slice(1).map((sequence, index) => sequence - seen[index]);
    const frequencies = new Map();
    for (const gap of gaps) frequencies.set(gap, (frequencies.get(gap) || 0) + 1);
    const modalGap = [...frequencies].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0] || null;
    const currentGap = seen.length ? draws.length - seen[seen.length - 1] : draws.length;
    assumptions.push({
      number,
      currentGap,
      typicalGap: modalGap?.[0] ?? null,
      typicalCount: modalGap?.[1] ?? 0,
      exactCount: frequencies.get(currentGap) || 0,
      intervals: gaps.length,
      calls: seen.length,
      lastDate: seen.length ? draws[seen[seen.length - 1] - 1].date : "Never",
    });
  }
  return {
    endingQueues, numberStats, positionQueue, specialValues, specialStats,
    specialHistory, assumptions, sumFamily: buildSumFamilyQueues(game),
  };
}

function buildSumFamilyQueues(game) {
  if (!game.config.sessions?.length || game.config.count > 4) return null;
  const { draws, config } = game;
  const families = [];
  function makeFamily(prefix, minimumDigit) {
    if (prefix.length === config.count) { families.push(prefix); return; }
    for (let digit = minimumDigit; digit <= 9; digit++) makeFamily(prefix + digit, digit);
  }
  makeFamily("", 0);
  const maxSum = config.count * 9;
  const sumQueue = Array.from({ length: maxSum + 1 }, (_, sum) => sum);
  const comboQueues = new Map(Array.from({ length: maxSum + 1 }, (_, sum) => [sum, families.filter(family => [...family].reduce((total, digit) => total + Number(digit), 0) === sum)]));
  const sumStats = new Map(sumQueue.map(sum => [sum, { calls: 0, lastDate: "", lastAlias: "", lastOriginal: "" }]));
  const comboStats = new Map(families.map(family => [family, { calls: 0, lastDate: "" }]));
  for (const draw of draws) {
    const sum = draw.sum;
    const family = [...draw.numbers].sort((a, b) => a - b).join("");
    const sumQueueIndex = sumQueue.indexOf(sum);
    if (sumQueueIndex >= 0) { sumQueue.splice(sumQueueIndex, 1); sumQueue.push(sum); }
    const familyQueue = comboQueues.get(sum);
    const familyIndex = familyQueue?.indexOf(family) ?? -1;
    if (familyIndex >= 0) { familyQueue.splice(familyIndex, 1); familyQueue.push(family); }
    const sumStat = sumStats.get(sum);
    if (sumStat) {
      sumStat.calls++;
      sumStat.lastDate = draw.date;
      sumStat.lastAlias = draw.aliasSession;
      sumStat.lastOriginal = draw.originalSession;
    }
    const comboStat = comboStats.get(family);
    if (comboStat) { comboStat.calls++; comboStat.lastDate = draw.date; }
  }
  return { sumQueue, comboQueues, sumStats, comboStats, familyCount: families.length };
}

function resetLoadedGameState() {
  for (const id of Object.values(state.dialAnimations)) cancelAnimationFrame(id);
  for (const id of Object.values(state.orderAnimations)) cancelAnimationFrame(id);
  state.dialAnimations = {};
  state.orderAnimations = {};
  state.dialRotations = {};
  state.orderRotations = {};
  state.orderSlideKey = null;
  state.orderAlignActual = true;
  for (const worker of state.workers.values()) worker.terminate?.();
  state.workers.clear();
  state.actualAlignmentCache.clear();
  state.templateResults.clear();
  state.templateStatus.clear();
  state.templatePages.clear();
  state.selectedTemplate.clear();
  state.candidateRanks.clear();
  state.candidateCounts.clear();
  state.candidateDirections.clear();
  state.historicalComboExclusions.clear();
  state.orderModel = null;
  state.alignmentIndex = 0n;
  state.historyPage = 0;
  state.historyStudy.cache.clear();
}

async function loadGames() {
  resetLoadedGameState();
  const allFiles = GAME_CONFIGS.flatMap(config => config.files.map(path => ({ config, path })));
  let done = 0;
  const rowsByKey = new Map(GAME_CONFIGS.map(config => [config.key, []]));
  const errorsByKey = new Map();
  let activeLoads = 0;
  const loadQueue = [];
  const acquireLoadSlot = async () => {
    if (activeLoads < 4) { activeLoads++; return; }
    await new Promise(resolve => loadQueue.push(resolve));
  };
  const releaseLoadSlot = () => {
    const next = loadQueue.shift();
    if (next) next();
    else activeLoads--;
  };
  const tasks = allFiles.map(async ({ config, path }) => {
    await acquireLoadSlot();
    try {
      let loaded = false;
      let lastError;
      for (let attempt = 0; attempt < 2 && !loaded; attempt++) {
        try {
          const dataUrl = state.dataFetchBase
            ? state.dataFetchBase.replace(/\/$/, "") + "/" + path
            : path;
          const response = await fetch(dataUrl, { cache: "no-store", mode: "cors" });
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          const text = await response.text();
          rowsByKey.get(config.key).push(...parseDrawData(text, config, path));
          loaded = true;
        } catch (error) {
          lastError = error;
          if (attempt === 0) await new Promise(resolve => setTimeout(resolve, 200));
        }
      }
      if (!loaded) throw lastError;
    } catch (error) {
      errorsByKey.set(config.key, [...(errorsByKey.get(config.key) || []), `${path}: ${error.message}`]);
    } finally {
      releaseLoadSlot();
      done++;
      loadStatus.textContent = `Loading draw history · ${done} of ${allFiles.length} files`;
    }
  });
  await Promise.all(tasks);

  for (const config of GAME_CONFIGS) {
    const game = prepareGame(config, rowsByKey.get(config.key));
    game.error = errorsByKey.get(config.key) || null;
    state.games.set(config.key, game);
  }
  state.selectedIndex = Math.max(0, (state.games.get(state.gameKey)?.draws.length || 1) - 1);
  if (state.gameKey === "pick3" || state.gameKey === "daily4") state.queueMode = "position";
  const drawCount = [...state.games.values()].reduce((total, game) => total + game.draws.length, 0);
  const failedGames = [...state.games.values()].filter(game => game.error);
  loadStatus.textContent = failedGames.length
    ? `Loaded ${drawCount.toLocaleString()} draws; incomplete history: ${failedGames.map(game => game.config.title).join(", ")}.`
    : `Loaded ${drawCount.toLocaleString()} draws across ${state.games.size} games.`;
  loadStatus.title = failedGames.map(game => `${game.config.title}:\n${game.error.join("\n")}`).join("\n\n");
  loadStatus.classList.toggle("error", failedGames.length > 0);
  render();
}

function selectedDraw(game = currentGame()) {
  if (!game?.draws.length) return null;
  state.selectedIndex = Math.max(0, Math.min(state.selectedIndex, game.draws.length - 1));
  return game.draws[state.selectedIndex];
}

function sessionLabel(draw) {
  return (draw?.originalSession || "draw").replaceAll("_", " ").replace(/\b\w/g, ch => ch.toUpperCase());
}

function dayOfWeekName(dateText) {
  const [year, month, day] = String(dateText || "").split("-").map(Number);
  if (!year || !month || !day) return "";
  return ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][new Date(Date.UTC(year, month - 1, day)).getUTCDay()];
}

function sessionKey(draw) {
  return `${draw?.date || ""}|${draw?.originalSession || "draw"}`;
}

function sessionBounds(game, index) {
  const draws = game?.draws || [];
  if (!draws.length) return null;
  const selected = Math.max(0, Math.min(index, draws.length - 1));
  const key = sessionKey(draws[selected]);
  let first = selected;
  let last = selected;
  while (first > 0 && sessionKey(draws[first - 1]) === key) first--;
  while (last < draws.length - 1 && sessionKey(draws[last + 1]) === key) last++;
  return { first, last };
}

function previousSessionIndex(game, index) {
  const current = sessionBounds(game, index);
  if (!current || current.first === 0) return current?.first ?? 0;
  return sessionBounds(game, current.first - 1).last;
}

function nextSessionIndex(game, index) {
  const current = sessionBounds(game, index);
  if (!current || current.last >= game.draws.length - 1) return current?.last ?? 0;
  return sessionBounds(game, current.last + 1).first;
}

function setSelectedDraw(index) {
  const game = currentGame();
  if (!game?.draws.length) return;
  const nextIndex = Math.max(0, Math.min(index, game.draws.length - 1));
  if (nextIndex !== state.selectedIndex) {
    state.historyStudy.offset = 0;
    state.historyStudy.subset = null;
  }
  state.selectedIndex = nextIndex;
  state.orderModel = null;
  state.alignmentIndex = 0n;
  state.dialRotations = {};
  state.orderRotations = {};
  state.orderAnimations = {};
  state.orderSlideKey = null;
  state.orderAlignActual = true;
  state.historyPage = Math.max(0, Math.floor((game.draws.length - 1 - state.selectedIndex) / 50));
  renderFeature();
}

function render() {
  renderGameTabs();
  renderGameHeading();
  renderFeatureTabs();
  renderFeature();
}

function renderGameTabs() {
  gameTabs.innerHTML = GAME_CONFIGS.map(config => `
    <button type="button" data-game="${config.key}" class="${config.key === state.gameKey ? "active" : ""}">${esc(config.title)}</button>
  `).join("");
}

function renderGameHeading() {
  const game = currentGame();
  if (!game) { gameHeading.innerHTML = ""; return; }
  const latest = game.draws.at(-1);
  gameHeading.innerHTML = `<h2>${esc(game.config.title)}</h2><p>${game.draws.length.toLocaleString()} draws${latest ? ` · latest ${esc(latest.date)} ${esc(latest.combo)}` : " · no local history loaded"}</p>`;
}

function renderFeatureTabs() {
  const tabs = [
    ["dial", "Sliding Dial"],
    ["historyStudy", "History Study"],
    ["received", "By Order Received"],
    ...( ["pick3", "daily4"].includes(state.gameKey) ? [["straight", "Straight Sliding Dial"], ["boxed", "Box Sliding Dial"]] : [] ),
    ["diy", "DIY Sliding Dial"],
    ["assumptions", "Number Gaps"],
    ["playable", "Playable Assumptions"],
    ["templates", "Coordinate Templates"],
  ];
  featureTabs.innerHTML = tabs.map(([key, label]) => `
    <button type="button" data-feature="${key}" class="${state.feature === key ? "active" : ""}">${esc(label)}</button>
  `).join("");
}

function renderFeature() {
  const game = currentGame();
  if (!game) { featureContent.innerHTML = `<div class="panel empty">Draw history is loading.</div>`; return; }
  if (game.error && !game.draws.length) {
    featureContent.innerHTML = `<div class="panel empty">${esc(game.error.join(" · "))}</div>`;
    return;
  }
  const renderers = {
    dial: renderDial,
    historyStudy: renderHistoryStudy,
    received: renderReceivedOrder,
    straight: () => renderSeedDialPage("straight"),
    boxed: () => renderSeedDialPage("boxed"),
    diy: renderDIYSlidingDial,
    assumptions: renderAssumptions,
    playable: renderPlayableAssumptions,
    templates: renderSlideGroup,
    order: renderSlideGroup,
  };
  (renderers[state.feature] || renderDial)();
}

function renderQueues() {
  const game = currentGame();
  const { config, derived, draws } = game;
  const latest = draws.at(-1);
  let content = `
    <section class="panel fill-panel">
      <h3>Number queues</h3>
      <p class="panel-note">Numbers stay in their fixed ending-digit row. Each draw moves its numbers to the back of those rows.</p>
      <div class="toolbar">
        <label for="queueMode">Layout</label>
        <select id="queueMode"><option value="ending" ${state.queueMode === "ending" ? "selected" : ""}>Ending-digit rows</option><option value="position" ${state.queueMode === "position" ? "selected" : ""}>One number line</option></select>
        <input id="queueSearch" type="search" placeholder="Find a number or ending digit" value="${esc(state.queueSearch)}" aria-label="Find a number or ending digit">
      </div>
      <p class="summary-line">${draws.length.toLocaleString()} draws${latest ? ` · most recent ${esc(latest.date)} ${esc(latest.combo)}` : ""}</p>
      <div id="queueContent"></div>
    </section>`;
  featureContent.innerHTML = content;
  renderQueueContent();
}

function renderQueueContent() {
  const game = currentGame();
  const host = document.getElementById("queueContent");
  if (!host) return;
  const { config, derived } = game;
  const query = state.queueSearch.trim();
  if (state.queueMode === "position") {
    const cells = derived.positionQueue.filter(number => !query || String(number).includes(query)).map((number, index) => {
      const stat = derived.numberStats.get(number);
      return `<div class="queue-cell"><strong>${pad2(number)} · position ${index + 1}</strong><small>${stat.calls.toLocaleString()} calls</small><small>Last: ${esc(stat.lastDate || "Never")}</small></div>`;
    }).join("");
    host.innerHTML = `<div class="queue-cells">${cells || `<div class="empty">No matching numbers.</div>`}</div>`;
    return;
  }
  const rows = derived.endingQueues.map((queue, digit) => {
    if (query && !String(digit).includes(query) && !queue.some(number => String(number).includes(query))) return "";
    const cells = queue.map((number, index) => {
      const stat = derived.numberStats.get(number);
      return `<div class="queue-cell"><strong>#${index + 1} · ${pad2(number)}</strong><small>${stat.calls.toLocaleString()} calls</small><small>Last: ${esc(stat.lastDate || "Never")}</small></div>`;
    }).join("");
    return `<div class="queue-row"><div class="queue-label">Ending in ${digit}<br><span class="pill">${queue.length} numbers</span></div><div class="queue-cells">${cells || `<span class="muted">No numbers in this row.</span>`}</div></div>`;
  }).join("");
  host.innerHTML = rows || `<div class="empty">No matching rows.</div>`;
}

function renderSumFamily() {
  const game = currentGame();
  const model = game.derived.sumFamily;
  if (!model) return;
  const options = model.sumQueue.map(sum => `<option value="${sum}" ${state.sumFilter === String(sum) ? "selected" : ""}>Sum ${sum}</option>`).join("");
  const query = state.sumSearch.trim();
  const groups = model.sumQueue.map((sum, sumIndex) => {
    if (state.sumFilter !== "All" && sum !== Number(state.sumFilter)) return "";
    const families = model.comboQueues.get(sum);
    if (query && !String(sum).includes(query) && !families.some(family => family.includes(query))) return "";
    const sumStat = model.sumStats.get(sum);
    const items = families.map((family, position) => {
      const stat = model.comboStats.get(family);
      return `<div class="queue-cell"><strong>#${position + 1} · ${esc(family)}</strong><small>${stat.calls.toLocaleString()} calls</small><small>Last: ${esc(stat.lastDate || "Never")}</small></div>`;
    }).join("");
    return `<details class="dataset" ${state.sumFilter === String(sum) ? "open" : ""}><summary>Sum ${sum} · queue #${sumIndex + 1} · ${sumStat.calls.toLocaleString()} calls · last ${esc(sumStat.lastDate || "Never")}</summary><p class="muted">Alias ${esc(sessionLabel({ originalSession: sumStat.lastAlias }))} · source ${esc(sessionLabel({ originalSession: sumStat.lastOriginal }))}</p><div class="queue-cells">${items}</div></details>`;
  }).join("");
  featureContent.innerHTML = `
    <section class="panel fill-panel"><h3>Sum and combo-family queues</h3>
      <p class="panel-note">Every draw moves its sum card and its sorted digit-family card to the back of their own queues. The family cards contain no positional order.</p>
      <div class="toolbar"><label for="sumFilter">Show</label><select id="sumFilter"><option value="All" ${state.sumFilter === "All" ? "selected" : ""}>All sums</option>${options}</select><input id="sumSearch" type="search" value="${esc(state.sumSearch)}" placeholder="Find a sum or family" aria-label="Find a sum or family"></div>
      <p class="summary-line">${model.sumQueue.length} sum cards · ${model.familyCount} combo-family cards · ${game.draws.length.toLocaleString()} chronological draws</p>
      <div id="sumFamilyContent">${groups || `<div class="empty">No matching sum or family.</div>`}</div>
    </section>`;
}

function renderReceivedOrder() {
  const game = currentGame();
  const draws = game.draws;
  const pageSize = 10;
  const key = game.config.key;
  const page = state.receivedPages.get(key) || 0;
  const end = Math.max(0, draws.length - page * pageSize);
  const start = Math.max(0, end - pageSize);
  const visible = draws.slice(start, end).reverse();
  const totalPages = Math.max(1, Math.ceil(draws.length / pageSize));
  const seedGroupRow = ["pick3", "daily4"].includes(game.config.key)
    ? (() => {
        const cells = visible.map(draw => {
          const drawIndex = draws.indexOf(draw);
          const previousDraw = drawIndex > 0 ? draws[drawIndex - 1] : null;
          const groups = Array.from({ length: game.config.count }, (_, position) => {
            const number = draw.numbers?.[position];
            const previousNumber = previousDraw?.numbers?.[position];
            return number == null || previousNumber == null ? "—" : String(Math.abs(number - previousNumber) % 10);
          });
          const sequence = groups.join(" · ");
          return `<div class="received-order-cell seed-group-cell" title="Draw ${draw.sequence} · ${esc(draw.date)} · Seed group sequence: ${sequence}"><b>${sequence}</b><small>Seed groups</small><small>${esc(draw.date)}</small><small>${esc(sessionLabel(draw))}</small><small class="received-sequence">Draw #${draw.sequence}</small></div>`;
        }).join("");
        return `<div class="received-order-row seed-group-row"><div class="received-order-label"><strong>Seed Group</strong><small>Position groups</small></div><div class="received-order-track">${cells || '<span class="muted">No draws loaded.</span>'}</div></div>`;
      })()
    : "";
  const rows = Array.from({ length: game.config.count + (game.config.special ? 1 : 0) }, (_, position) => {
    const isSpecial = position === game.config.count && Boolean(game.config.special);
    const label = isSpecial ? game.config.special.label : `P${position + 1}`;
    const cells = visible.map(draw => {
      const number = isSpecial ? draw.special : draw.numbers?.[position];
      const drawIndex = draws.indexOf(draw);
      const previousDraw = drawIndex > 0 ? draws[drawIndex - 1] : null;
      const previousNumber = previousDraw ? (isSpecial ? previousDraw.special : previousDraw.numbers?.[position]) : null;
      const rawGap = number == null || previousNumber == null ? null : Math.abs(number - previousNumber);
      const gapGroup = rawGap == null ? null : rawGap % 10;
      const session = sessionLabel(draw);
      return `<div class="received-order-cell" title="Draw ${draw.sequence} · ${draw.date} · ${session} · number that appeared: ${number == null ? "not available" : number} · previous number: ${previousNumber == null ? "not available" : previousNumber} · absolute number gap: ${rawGap == null ? "not available" : rawGap} · gap group: ${gapGroup == null ? "—" : gapGroup}"><b>${gapGroup == null ? "—" : gapGroup}</b><small>Gap group</small><small>Number: ${number == null ? "—" : pad2(number)}</small><small>Prev: ${previousNumber == null ? "—" : pad2(previousNumber)} · Gap: ${rawGap == null ? "—" : rawGap}</small><small>${esc(draw.date)}</small><small>${esc(session)}</small><small class="received-sequence">Draw #${draw.sequence}</small></div>`;
    }).join("");
    return `<div class="received-order-row"><div class="received-order-label"><strong>${esc(label)}</strong><small>${isSpecial ? "Special" : "Position " + (position + 1)}</small></div><div class="received-order-track">${cells || '<span class="muted">No draws loaded.</span>'}</div></div>`;
  }).join("");
  featureContent.innerHTML = `<section class="panel"><h3>By Order Received</h3><p class="panel-note">Each cell shows the absolute difference from the previous draw in the same position, grouped by its last digit (0–9). The actual number that appeared is printed in the cell; hover for the previous number and full gap. The first historical draw has no previous gap. Newest draw is first on the left.</p><div class="toolbar"><button type="button" class="button" data-action="received-newer" ${page === 0 ? "disabled" : ""}>Newer draws</button><span class="muted">Page ${page + 1} of ${totalPages} · draws ${start + 1}–${end} of ${draws.length}</span><button type="button" class="button" data-action="received-older" ${end <= pageSize ? "disabled" : ""}>Older draws</button><button type="button" class="button" data-action="received-oldest" ${page >= totalPages - 1 ? "disabled" : ""}>Oldest</button><button type="button" class="button" data-action="received-latest">Latest</button></div><p class="summary-line">${draws.length.toLocaleString()} chronological draws · ${pageSize} draws per page · newest first</p><div class="received-order-board">${seedGroupRow}${rows}</div></section>`;
}

function renderHistory() {
  const game = currentGame();
  const { draws, config } = game;
  const pageSize = 50;
  const start = Math.max(0, draws.length - (state.historyPage + 1) * pageSize);
  const end = Math.max(0, draws.length - state.historyPage * pageSize);
  const rows = draws.slice(start, end).reverse();
  const body = rows.map((draw, offset) => {
    const index = end - 1 - offset;
    return `<tr class="clickable ${index === state.selectedIndex ? "selected" : ""}" data-draw-index="${index}">
      <td>${draw.sequence}</td><td>${esc(dayOfWeekName(draw.date))} · ${esc(draw.date)}</td><td>${esc(sessionLabel(draw))}</td><td class="number">${esc(draw.combo)}</td><td>${draw.sum}</td><td>${esc(formatCombo(game, draw.family))}</td>${config.special ? `<td>${draw.special ?? "—"}</td>` : ""}
    </tr>`;
  }).join("");
  const totalPages = Math.max(1, Math.ceil(draws.length / pageSize));
  featureContent.innerHTML = `
    <section class="panel">
      <h3>Draw history</h3>
      <p class="panel-note">Choose a draw to focus the sliding views. Rows show the source session and actual drawn combo.</p>
      <div class="toolbar"><button class="button" data-action="history-newer" ${state.historyPage === 0 ? "disabled" : ""}>Newer draws</button><span class="muted">Page ${state.historyPage + 1} of ${totalPages}</span><button class="button" data-action="history-older" ${start === 0 ? "disabled" : ""}>Older draws</button></div>
      <div class="grid-scroll"><table><thead><tr><th>Sequence</th><th>Date</th><th>Session</th><th>Actual combo</th><th>Sum</th><th>Sorted combo</th>${config.special ? `<th>${esc(config.special.label)}</th>` : ""}</tr></thead><tbody>${body || `<tr><td colspan="7" class="empty">No local draw history.</td></tr>`}</tbody></table></div>
    </section>`;
}


function diyComboIdentity(game, numbers) {
  return allowsRepeatedMainNumbers(game.config) ? numbers.join(",") : comboKey(numbers);
}

function diyComboAt(game, seed, offset) {
  const minimum = game.config.min;
  const range = game.config.max - minimum + 1;
  return seed.map(value => minimum + (((value - minimum + offset) % range + range) % range));
}

function diyHistoryText(game, numbers) {
  return dialColumnHistoryStatus(game, numbers).label;
}

function diyCurrentCombo(game) {
  const seed = state.diyAppliedSeeds.get(game.config.key);
  if (!seed) return null;
  return diyComboAt(game, seed, state.diyOffsets.get(game.config.key) || 0);
}

function updateDIYDial(game) {
  const key = game.config.key;
  const seed = state.diyAppliedSeeds.get(key);
  if (!seed) return;
  const range = game.config.max - game.config.min + 1;
  const offset = Math.max(0, Math.min(range - 1, state.diyOffsets.get(key) || 0));
  state.diyOffsets.set(key, offset);
  const host = document.getElementById("featureContent");
  if (!host) return;

  host.querySelectorAll("[data-diy-column]").forEach(cell => {
    cell.classList.toggle("selected", Number(cell.dataset.diyColumn) === offset);
    cell.setAttribute("aria-pressed", Number(cell.dataset.diyColumn) === offset ? "true" : "false");
  });
  const numbers = diyComboAt(game, seed, offset);
  const combo = host.querySelector(".diy-current-combo");
  if (combo) combo.textContent = formatCombo(game, numbers);
  const history = host.querySelector(".diy-current-history");
  const cached = state.diyColumnStatuses.get(key);
  if (history) history.textContent = cached?.statuses?.[offset]?.label || 'FRESH';
  const columnLabel = host.querySelector(".diy-column-label");
  if (columnLabel) columnLabel.textContent = "Column " + (offset + 1) + " / " + range + " · shift +" + offset;
  const slider = host.querySelector("#diyColumn");
  if (slider && Number(slider.value) !== offset) slider.value = String(offset);
  const previous = host.querySelector('[data-action="diy-previous"]');
  const next = host.querySelector('[data-action="diy-next"]');
  if (previous) previous.disabled = offset <= 0;
  if (next) next.disabled = offset >= range - 1;

  const complementPanel = host.querySelector(".diy-complement");
  if (complementPanel) {
    const selected = new Set(numbers);
    const complement = Array.from({ length: range }, (_, i) => game.config.min + i).filter(n => !selected.has(n));
    const value = complementPanel.querySelector(".candidate-value");
    if (value) value.textContent = formatCombo(game, complement);
  }
}

function seedForAssumptions(game) {
  const key = game.config.key;
  const applied = state.diyAppliedSeeds.get(key);
  if (applied?.length === game.config.count) return applied.slice();
  const draft = state.diySeedValues.get(key);
  if (draft?.length === game.config.count && draft.every(v => String(v).trim() !== "")) {
    const values = draft.map(Number);
    if (values.every(v => Number.isInteger(v) && v >= game.config.min && v <= game.config.max)
      && (allowsRepeatedMainNumbers(game.config) || new Set(values).size === values.length)) return values;
  }
  const draw = selectedDraw(game);
  return draw?.numbers?.length === game.config.count ? draw.numbers.slice() : null;
}

function seedDialRows(game, seed) {
  const rows = [];
  const seen = new Set();
  for (let offset = 0; offset <= game.config.max - game.config.min; offset++) {
    const numbers = diyComboAt(game, seed, offset);
    const status = dialColumnHistoryStatus(game, numbers);
    const identity = numbers.join(",");
    if (!seen.has(identity)) { seen.add(identity); rows.push({ numbers, offset, status }); }
  }
  return rows;
}

function renderSeedDialPage(kind) {
  const game = currentGame();
  if (!["pick3", "daily4"].includes(game.config.key)) { renderDial(); return; }
  const seed = seedForAssumptions(game);
  if (!seed) {
    featureContent.innerHTML = drawControls(game) + '<section class="panel"><h3>' + (kind === "straight" ? "Straight" : "Box") + ' Sliding Dial</h3><p class="panel-note">Enter a seed in DIY Sliding Dial or select a drawing, then return here.</p><button class="button primary" data-action="seed-open-diy">Open DIY Sliding Dial</button></section>';
    return;
  }
  const rows = seedDialRows(game, seed).filter(row => row.status.type === kind);
  const body = rows.map((row, i) => '<tr><td>' + (i + 1) + '</td><td>' + (row.offset + 1) + '</td><td class="number">' + esc(formatCombo(game, row.numbers)) + '</td><td>' + esc(row.status.label) + '</td><td>' + row.numbers.reduce((a,b)=>a+b,0) + '</td></tr>').join("");
  featureContent.innerHTML = drawControls(game) + '<section class="panel"><h3>' + (kind === "straight" ? "Straight" : "Box") + ' Sliding Dial</h3><p class="panel-note">Seed: <strong>' + esc(formatCombo(game, seed)) + '</strong>. These are complete combinations generated from the seed by shifting every digit position together. Straight pages show exact positional historical matches; Box pages show the same digits in a different order. This is historical classification, not a forecast.</p><div class="toolbar"><button class="button" data-action="seed-open-diy">Edit seed</button><button class="button" data-action="seed-use-selected">Use selected drawing as seed</button></div><div class="grid-scroll"><table><thead><tr><th>#</th><th>Shift</th><th>Combination</th><th>Latest match</th><th>Sum</th></tr></thead><tbody>' + (body || '<tr><td colspan="5" class="empty">No ' + kind + ' matches in this seed dial.</td></tr>') + '</tbody></table></div></section>';
}

function renderDIYSlidingDial() {
  const game = currentGame();
  const config = game.config;
  const key = config.key;
  const range = config.max - config.min + 1;
  const draft = state.diySeedValues.get(key) || Array(config.count).fill("");
  const seed = state.diyAppliedSeeds.get(key) || null;
  const offset = Math.max(0, Math.min(range - 1, state.diyOffsets.get(key) || 0));
  const error = state.diyErrors.get(key) || "";
  const saved = state.diySavedCombos.get(key) || [];
  const seedKey = seed ? key + ":" + seed.join(",") : "";
  let columnStatuses = state.diyColumnStatuses.get(key);
  if (seed && columnStatuses?.seedKey !== seedKey) {
    columnStatuses = { seedKey, statuses: Array.from({ length: range }, (_, column) =>
      dialColumnHistoryStatus(game, diyComboAt(game, seed, column))) };
    state.diyColumnStatuses.set(key, columnStatuses);
  }

  const fields = Array.from({ length: config.count }, (_, position) =>
    '<label class="combo-finder-field"><span>P' + (position + 1) + '</span>'
    + '<input type="text" inputmode="numeric" pattern="[0-9]*" maxlength="' + String(config.max).length
    + '" data-diy-seed="' + position + '" value="' + esc(draft[position] ?? "")
    + '" placeholder="' + (position + 1) + '" aria-label="DIY seed main number ' + (position + 1) + '"></label>'
  ).join("");

  let dialMarkup = '<div class="empty">Enter your own seed numbers, then select Apply Seed.</div>';
  let selectedMarkup = "";
  let complementMarkup = "";
  let savedMarkup = "";

  if (seed) {
    const rows = Array.from({ length: config.count }, (_, position) => {
      const cells = Array.from({ length: range }, (_, column) => {
        const value = diyComboAt(game, seed, column)[position];
        const status = columnStatuses.statuses[column];
        const selectedClass = column === offset ? " selected" : "";
        return '<button type="button" class="diy-dial-cell' + selectedClass + '" data-diy-column="' + column
          + '" aria-pressed="' + (column === offset ? "true" : "false")
          + '" title="Column ' + (column + 1) + ' · ' + esc(status.title) + '"><b>'
          + (config.max <= 9 ? value : pad2(value)) + '</b><small class="diy-column-status column-'
          + status.type + '">' + esc(status.label) + '</small></button>';
      }).join("");
      return '<div class="diy-dial-row"><div class="diy-dial-row-label">P' + (position + 1)
        + '</div><div class="diy-dial-track" style="--diy-range:' + range + '">' + cells + '</div></div>';
    }).join("");
    dialMarkup = '<div class="diy-dial-scroll" aria-label="All main-number rows, synchronized by column">' + rows + '</div>';

    selectedMarkup = '<section class="selected-actual diy-selected-combo"><small class="diy-column-label">Column '
      + (offset + 1) + ' / ' + range + ' · shift +' + offset + '</small>'
      + '<strong class="diy-current-combo">' + esc(formatCombo(game, diyComboAt(game, seed, offset))) + '</strong>'
      + '<span class="diy-current-history">' + esc(columnStatuses.statuses[offset].label) + '</span>'
      + '<div class="toolbar"><button type="button" class="button primary" data-action="diy-save-combo">Add to My Combos</button></div></section>';

    if (config.key === "allornothing") {
      const current = new Set(diyComboAt(game, seed, offset));
      const complement = Array.from({ length: range }, (_, i) => config.min + i).filter(n => !current.has(n));
      complementMarkup = '<section class="selected-actual diy-complement"><small>Side B · complement</small><strong class="candidate-value">'
        + esc(formatCombo(game, complement)) + '</strong><button type="button" class="button" data-action="diy-save-complement">Add complement</button></section>';
    }

    const savedRows = saved.map((entry, index) =>
      '<tr><td>' + (index + 1) + '</td><td>' + (entry.offset + 1) + '</td>'
      + '<td class="number">' + esc(formatCombo(game, entry.numbers)) + '</td>'
      + '<td>' + esc(diyHistoryText(game, entry.numbers)) + '</td>'
      + '<td><button type="button" class="button" data-diy-remove="' + index + '">Remove</button></td></tr>'
    ).join("");
    savedMarkup = '<section class="panel diy-my-combos"><div class="toolbar"><h4>My Combos</h4><span class="muted">'
      + saved.length + ' saved</span><button type="button" class="button" data-action="diy-clear-combos" '
      + (saved.length ? '' : 'disabled') + '>Clear list</button></div>'
      + (saved.length ? '<div class="grid-scroll"><table><thead><tr><th>#</th><th>Dial column</th><th>Combo</th><th>History</th><th></th></tr></thead><tbody>'
        + savedRows + '</tbody></table></div>'
        : '<div class="empty">No combos saved yet. Move the dial and add the columns you want to keep.</div>')
      + '</section>';
  }

  featureContent.innerHTML = drawControls(game) + '<section class="panel diy-panel"><h3>Assumption Seed · DIY Sliding Dial</h3>'
    + '<p class="panel-note">Enter a seed yourself or load the selected actual drawing. Every main-number row shifts together; selecting a dial column creates one complete combo. Only main numbers are used. Special and extra balls are excluded.</p>'
    + '<div class="combo-finder-grid diy-seed-fields">' + fields + '</div>'
    + '<div class="toolbar"><button type="button" class="button primary" data-action="diy-apply-seed">Apply Seed</button>'
    + '<button type="button" class="button" data-action="diy-use-selected">Use Selected Draw</button>'
    + '<button type="button" class="button" data-action="diy-clear-seed">Clear Seed</button></div>'
    + '<p class="diy-error" role="status">' + esc(error) + '</p>'
    + (seed ? '<section class="diy-dial-panel"><h4>Slide the whole dial</h4>'
      + '<div class="toolbar"><button type="button" class="button" data-action="diy-previous" ' + (offset <= 0 ? 'disabled' : '') + '>‹ Previous</button>'
      + '<input id="diyColumn" type="range" min="0" max="' + (range - 1) + '" step="1" value="' + offset + '" aria-label="Select synchronized dial column">'
      + '<button type="button" class="button" data-action="diy-next" ' + (offset >= range - 1 ? 'disabled' : '') + '>Next ›</button></div>'
      + dialMarkup + selectedMarkup + complementMarkup + '</section>' + savedMarkup
      : dialMarkup)
    + '</section>';

  if (seed) updateDIYDial(game);
}

function consecutiveSeedAssumption(game) {
  const index = state.selectedIndex;
  const target = game.draws[index] || null;
  const seedDraw = index > 0 ? game.draws[index - 1] : null;
  if (!seedDraw?.numbers || seedDraw.numbers.length !== game.config.count || !target?.numbers) {
    return { target, seedDraw: null, straight: [], boxed: [], straightHit: false, boxedHit: false };
  }
  const seedKey = seedDraw.numbers.join(",");
  const patterns = new Map();
  // Train only on transitions that occurred before the seed being tested.
  for (let i = 0; i < index - 1; i++) {
    const prior = game.draws[i];
    const next = game.draws[i + 1];
    if (!prior?.numbers || !next?.numbers || prior.numbers.join(",") !== seedKey) continue;
    const orderedKey = next.numbers.join(",");
    const sortedKey = comboKey(next.numbers);
    const existing = patterns.get(orderedKey) || { numbers: next.numbers.slice(), count: 0, firstDate: next.date, lastDate: next.date, firstSession: next.originalSession, lastSession: next.originalSession };
    existing.count++;
    existing.lastDate = next.date;
    existing.lastSession = next.originalSession;
    patterns.set(orderedKey, existing);
  }
  const all = [...patterns.values()].sort((a,b) => b.count-a.count || a.numbers.join(",").localeCompare(b.numbers.join(","), undefined, {numeric:true}));
  const boxGroups = new Map();
  for (const item of all) {
    const key = comboKey(item.numbers);
    const group = boxGroups.get(key) || { numbers: [...item.numbers].sort((a,b)=>a-b), count: 0, lastDate: item.lastDate, lastSession: item.lastSession };
    group.count += item.count;
    if (item.lastDate >= group.lastDate) { group.lastDate = item.lastDate; group.lastSession = item.lastSession; }
    boxGroups.set(key, group);
  }
  const boxed = [...boxGroups.values()].sort((a,b) => b.count-a.count || a.numbers.join(",").localeCompare(b.numbers.join(","), undefined, {numeric:true}));
  const targetOrdered = target.numbers.join(",");
  const targetSorted = comboKey(target.numbers);
  const straight = all;
  const straightHit = all.some(item => item.numbers.join(",") === targetOrdered);
  const boxedHit = !straightHit && boxed.some(item => comboKey(item.numbers) === targetSorted);
  return { target, seedDraw, straight, boxed, straightHit, boxedHit, sampleCount: all.reduce((n,x)=>n+x.count,0) };
}

function consecutiveAssumptionMarkup(game) {
  const result = consecutiveSeedAssumption(game);
  if (!result.seedDraw) return '<section class="panel"><h3>Consecutive-pattern assumption by seed</h3><p class="panel-note">Move to a later date/session. The immediately preceding drawing becomes the seed, and this selected drawing is checked as the outcome. This section uses the game’s main numbers; special balls are excluded.</p></section>';
  const seed = result.seedDraw;
  const target = result.target;
  const rows = (items, type) => items.map((item,i) => '<tr><td>'+(i+1)+'</td><td class="number">'+esc(formatCombo(game,item.numbers))+'</td><td>'+item.count+'</td><td>'+esc(item.lastDate)+' · '+esc(sessionLabel({originalSession:item.lastSession}))+'</td></tr>').join("");
  const straightRows = rows(result.straight);
  const boxedRows = rows(result.boxed);
  const straightStatus = result.straightHit ? 'CAUGHT — exact ordered next combo' : 'NOT CAUGHT — exact ordered combo not in the pattern list';
  const boxedStatus = result.boxedHit ? 'CAUGHT — same digits in a different order' : 'NOT CAUGHT — no different-order box match';
  return '<section class="panel"><h3>Consecutive-pattern assumption by seed</h3><p class="panel-note">The seed is the drawing immediately before the selected date/session. The model searches earlier consecutive transitions where that exact ordered main-number seed appeared, then records the next drawing. Only history before the seed is used; the selected outcome is held out for the catch check. Special balls are excluded.</p><div class="selected-actual"><small>Seed · '+esc(seed.date)+' · '+esc(sessionLabel(seed))+'</small><strong class="candidate-value">'+esc(formatCombo(game,seed.numbers))+'</strong><small>Outcome being checked · '+esc(target.date)+' · '+esc(sessionLabel(target))+'</small><strong class="candidate-value">'+esc(formatCombo(game,target.numbers))+'</strong><p>'+result.sampleCount+' prior next-draw observations from this exact seed.</p></div><h4>Straight next-combo patterns</h4><p class="panel-note">'+straightStatus+'</p><div class="grid-scroll"><table><thead><tr><th>Rank</th><th>Next combo</th><th>Times followed seed</th><th>Last observed</th></tr></thead><tbody>'+(straightRows||'<tr><td colspan="4" class="empty">No earlier consecutive repeats of this exact seed.</td></tr>')+'</tbody></table></div><h4>Box next-combo patterns</h4><p class="panel-note">'+boxedStatus+'</p><div class="grid-scroll"><table><thead><tr><th>Rank</th><th>Next combo</th><th>Times followed seed</th><th>Last observed</th></tr></thead><tbody>'+(boxedRows||'<tr><td colspan="4" class="empty">No earlier next-combo patterns for this seed.</td></tr>')+'</tbody></table></div></section>';
}

function endingDigitQueueAssumptionMarkup(game) {
  if (["pick3", "daily4"].includes(game.config.key)) return "";
  const queues = Array.from({ length: 10 }, (_, digit) => ({ digit, numbers: new Map() }));
  const stream = [];
  game.draws.forEach((draw, drawIndex) => {
    (draw.numbers || []).forEach((number, position) => {
      if (number == null) return;
      const digit = number % 10;
      const queue = queues[digit];
      const entry = queue.numbers.get(number) || { number, calls: 0, lastIndex: -1, lastDate: "", lastSession: "" };
      entry.calls++;
      entry.lastIndex = drawIndex;
      entry.lastDate = draw.date;
      entry.lastSession = draw.originalSession || "draw";
      queue.numbers.set(number, entry);
      stream.push({ digit, number, drawIndex, position, date: draw.date, session: draw.originalSession || "draw" });
    });
  });
  const transitions = Array.from({ length: 10 }, () => Array(10).fill(0));
  for (let i = 1; i < stream.length; i++) transitions[stream[i - 1].digit][stream[i].digit]++;
  const latestDigit = stream.length ? stream[stream.length - 1].digit : null;
  const nextCounts = latestDigit == null ? [] : transitions[latestDigit].map((count, digit) => ({ digit, count })).sort((a,b) => b.count-a.count || a.digit-b.digit);
  const likely = nextCounts.filter(item => item.count > 0).slice(0, 3);
  const rows = queues.map(queue => {
    const items = [...queue.numbers.values()].sort((a,b) => b.lastIndex-a.lastIndex || b.calls-a.calls || a.number-b.number);
    const numberQueue = items.map(item => '<span class="ending-queue-number" title="'+esc(item.calls+' calls · last '+item.lastDate+' · '+item.lastSession)+'"><b>'+String(item.number).padStart(2,"0")+'</b><small>'+item.calls+'×</small></span>').join(' ');
    const next = latestDigit == null ? 0 : transitions[latestDigit][queue.digit];
    return '<tr><td class="number"><strong>'+queue.digit+'</strong></td><td>'+next+'</td><td>'+items.length+'</td><td><div class="ending-number-queue">'+(numberQueue || '<span class="muted">No numbers recorded</span>')+'</div></td></tr>';
  }).join("");
  const prediction = likely.length ? likely.map(item => item.digit+' ('+item.count+')').join(' · ') : 'No repeated ending transition available';
  return '<section class="panel"><h3>Sequential ending-digit assumptions</h3><p class="panel-note">Main numbers are read in chronological draw order, position by position. Each actual number is placed into its ending-digit queue (0–9). Queues are shown with the most recently drawn number first; × is its historical call count. The transition count measures how often the latest observed ending digit was followed by each ending digit. Special balls are excluded.</p><p class="summary-line">Last ending digit in sequence: <strong>'+(latestDigit == null ? '—' : latestDigit)+'</strong> · Most observed next endings: <strong>'+esc(prediction)+'</strong></p><div class="grid-scroll"><table><thead><tr><th>Ending</th><th>Next-ending transitions</th><th>Unique numbers queued</th><th>Actual-number queue · newest first</th></tr></thead><tbody>'+rows+'</tbody></table></div></section>';
}

function byOrderReceivedAssumptionMarkup(game) {
  const index = state.selectedIndex;
  const seed = game.draws[index - 1] || null;
  const target = game.draws[index] || null;
  if (!seed || !target || !seed.numbers || !target.numbers) {
    return '<section class="panel"><h3>Assumptions by order received</h3><p class="panel-note">Select a date/session after the first drawing. The preceding draw supplies the position-by-position seed; the selected draw is checked as the outcome.</p></section>';
  }
  const rows = Array.from({ length: game.config.count }, (_, position) => {
    const seedNumber = seed.numbers[position];
    const actual = target.numbers[position];
    const counts = new Map();
    // Earlier historical transitions only: match the seed number in the same position,
    // then count the number received next in that same position.
    for (let i = 0; i < index - 1; i++) {
      const prior = game.draws[i];
      const next = game.draws[i + 1];
      if (prior?.numbers?.[position] !== seedNumber || next?.numbers?.[position] == null) continue;
      const number = next.numbers[position];
      const item = counts.get(number) || { number, count: 0, lastDate: next.date, lastSession: next.originalSession || 'draw', lastIndex: i + 1 };
      item.count++;
      if (i + 1 >= item.lastIndex) { item.lastIndex = i + 1; item.lastDate = next.date; item.lastSession = next.originalSession || 'draw'; }
      counts.set(number, item);
    }
    const ranked = [...counts.values()].sort((a,b) => b.count-a.count || b.lastIndex-a.lastIndex || a.number-b.number);
    const caught = counts.has(actual);
    const queue = ranked.map((item, rank) => '<span class="received-assumption-number '+(item.number === actual ? 'is-actual' : '')+'" title="'+esc(item.count+' times · last '+item.lastDate+' · '+item.lastSession)+'"><b>'+pad2(item.number)+'</b><small>#'+(rank+1)+' · '+item.count+'×</small></span>').join('');
    return '<tr><td><strong>P'+(position+1)+'</strong></td><td class="number">'+pad2(seedNumber)+'</td><td class="number">'+pad2(actual)+'</td><td><span class="assumption-catch '+(caught ? 'caught' : 'missed')+'">'+(caught ? 'IN QUEUE' : 'NOT IN QUEUE')+'</span></td><td>'+(ranked.length ? ranked.length : 0)+'</td><td><div class="received-assumption-queue">'+(queue || '<span class="muted">No prior matching seed transitions</span>')+'</div></td></tr>';
  }).join('');
  let specialMarkup = '';
  if (game.config.special && seed.special != null && target.special != null) {
    const specialCounts = new Map();
    for (let i = 0; i < index - 1; i++) {
      const prior = game.draws[i];
      const next = game.draws[i + 1];
      if (prior?.special !== seed.special || next?.special == null) continue;
      const number = next.special;
      const item = specialCounts.get(number) || { number, count: 0, lastDate: next.date, lastSession: next.originalSession || 'draw', lastIndex: i + 1 };
      item.count++;
      if (i + 1 >= item.lastIndex) { item.lastIndex = i + 1; item.lastDate = next.date; item.lastSession = next.originalSession || 'draw'; }
      specialCounts.set(number, item);
    }
    const ranked = [...specialCounts.values()].sort((a,b) => b.count-a.count || b.lastIndex-a.lastIndex || a.number-b.number);
    const caught = specialCounts.has(target.special);
    const queue = ranked.map((item, rank) => '<span class="received-assumption-number '+(item.number === target.special ? 'is-actual' : '')+'" title="'+esc(item.count+' times · last '+item.lastDate+' · '+item.lastSession)+'"><b>'+pad2(item.number)+'</b><small>#'+(rank+1)+' · '+item.count+'×</small></span>').join('');
    const min = game.config.special.min ?? 1;
    const max = game.config.special.max;
    const stats = [];
    for (let number = min; number <= max; number++) {
      const seen = game.draws.slice(0, index).map((draw, i) => draw.special === number ? i + 1 : null).filter(value => value != null);
      const gaps = seen.slice(1).map((value, i) => value - seen[i]);
      const gapCounts = new Map();
      gaps.forEach(gap => gapCounts.set(gap, (gapCounts.get(gap) || 0) + 1));
      const typical = [...gapCounts].sort((a,b) => b[1]-a[1] || a[0]-b[0])[0]?.[0] ?? '—';
      const currentGap = index - (seen.at(-1) || 0);
      stats.push({ number, calls: seen.length, lastIndex: seen.at(-1) || 0, currentGap, typical });
    }
    stats.sort((a,b) => b.calls-a.calls || b.lastIndex-a.lastIndex || a.number-b.number);
    const queueStats = stats.map((item, rank) => '<tr><td>'+(rank+1)+'</td><td class="number">'+pad2(item.number)+'</td><td>'+item.calls+'</td><td>'+(item.lastIndex ? esc(game.draws[item.lastIndex-1].date) : 'Never')+'</td><td>'+item.currentGap+'</td><td>'+item.typical+'</td></tr>').join('');
    specialMarkup = '<section class="panel"><h3>'+esc(game.config.special.label)+' assumption by order received</h3><p class="panel-note">The previous drawing’s special value is the seed. Earlier transitions with that same special value are searched, and the following draw’s special value is ranked into this candidate queue. The selected outcome is held out.</p><p class="summary-line">Seed: <strong>'+pad2(seed.special)+'</strong> · Actual: <strong>'+pad2(target.special)+'</strong> · <span class="assumption-catch '+(caught ? 'caught' : 'missed')+'">'+(caught ? 'IN QUEUE' : 'NOT IN QUEUE')+'</span> · '+ranked.length+' candidates</p><div class="received-assumption-queue">'+(queue || '<span class="muted">No prior matching special-value transitions</span>')+'</div><h4>Special-value history queue</h4><p class="panel-note">All possible special values ranked by historical calls; current and typical gaps use draws through the seed, excluding the outcome being checked.</p><div class="grid-scroll"><table><thead><tr><th>Rank</th><th>'+esc(game.config.special.label)+'</th><th>Calls</th><th>Last called</th><th>Current gap</th><th>Typical gap</th></tr></thead><tbody>'+queueStats+'</tbody></table></div></section>';
  }
  return '<section class="panel"><h3>Assumptions by order received</h3><p class="panel-note">For each main-number position, the previous drawing supplies its seed number. Earlier draws are searched for that same number in the same position; the next draw’s number in that position is added to its candidate queue. Candidates are ranked by frequency, with newest observation as the tie-breaker. The selected draw is held out and checked against the queue; it is not used to train its own assumption.</p><div class="selected-actual"><small>Seed draw · '+esc(seed.date)+' · '+esc(sessionLabel(seed))+'</small><strong class="candidate-value">'+esc(formatCombo(game,seed.numbers))+'</strong><small>Outcome being checked · '+esc(target.date)+' · '+esc(sessionLabel(target))+'</small><strong class="candidate-value">'+esc(formatCombo(game,target.numbers))+'</strong></div><div class="grid-scroll"><table><thead><tr><th>Position</th><th>Seed number</th><th>Actual received</th><th>Catch</th><th>Queue size</th><th>Next-number queue · highest frequency first</th></tr></thead><tbody>'+rows+'</tbody></table></div></section>'+specialMarkup;
}

function renderAssumptions() {
  const game = currentGame();
  const mode = state.assumptionMode;
  const rows = game.derived.assumptions.map(item => {
    const score = mode === "frequency"
      ? (item.intervals ? item.exactCount / item.intervals : 0)
      : (item.typicalGap == null ? Infinity : Math.abs(item.currentGap - item.typicalGap));
    return { ...item, score };
  }).sort((a, b) => mode === "frequency"
    ? b.score - a.score || b.exactCount - a.exactCount || a.number - b.number
    : a.score - b.score || b.typicalCount - a.typicalCount || a.number - b.number);
  const body = rows.map((row, index) => `<tr>
    <td>${index + 1}</td><td class="number">${pad2(row.number)}</td><td>${row.number % 10}</td><td>${row.currentGap}</td><td>${row.typicalGap ?? "—"}</td><td>${row.typicalCount}</td><td>${row.exactCount}</td><td>${row.intervals}</td><td>${esc(row.lastDate)}</td><td>${row.calls}</td>
  </tr>`).join("");
  featureContent.innerHTML = drawControls(game) + byOrderReceivedAssumptionMarkup(game) + consecutiveAssumptionMarkup(game) + endingDigitQueueAssumptionMarkup(game) + `
    <section class="panel">
      <h3>Number interval overview</h3>
      <p class="panel-note">Each number is measured on its own history. The table summarizes past gaps and current gaps; it does not estimate winning odds.</p>
      <div class="toolbar"><label for="assumptionMode">Order by</label><select id="assumptionMode"><option value="frequency" ${mode === "frequency" ? "selected" : ""}>Most common current gap</option><option value="typical" ${mode === "typical" ? "selected" : ""}>Closest to typical gap</option></select><span class="muted">${game.draws.length.toLocaleString()} chronological draws</span></div>
      <div class="grid-scroll"><table><thead><tr><th>Rank</th><th>Number</th><th>Ending</th><th>Current gap</th><th>Typical gap</th><th>Typical count</th><th>Current-gap matches</th><th>Intervals</th><th>Last called</th><th>Calls</th></tr></thead><tbody>${body}</tbody></table></div>
    </section>`;
}

function doNotReplayDetails(game, limit = 24) {
  const config = game.config;
  const minimum = config.min;
  const rangeSize = config.max - minimum + 1;
  const entries = new Map();

  const add = (numbers, kind, date) => {
    if (!numbers || numbers.length !== config.count) return;
    if (!allowsRepeatedMainNumbers(config) && new Set(numbers).size !== numbers.length) return;
    const sorted = [...numbers].sort((a, b) => a - b);
    const key = comboKey(sorted);
    const existing = entries.get(key) || {
      numbers: sorted,
      types: new Set(),
      latestDate: "",
    };
    existing.types.add(kind);
    if (date > existing.latestDate) existing.latestDate = date;
    entries.set(key, existing);
  };

  for (const draw of game.draws) {
    if (!draw.numbers || draw.numbers.length !== config.count) continue;
    if (!allowsRepeatedMainNumbers(config) && new Set(draw.numbers).size !== draw.numbers.length) continue;
    const actualSet = new Set(draw.numbers);
    for (let shift = 0; shift < rangeSize; shift++) {
      const mate = draw.numbers.map(value => minimum + (((value - minimum + shift) % rangeSize + rangeSize) % rangeSize));
      add(mate, shift === 0 ? "Actual" : "Mate", draw.date);
      if (config.key === "allornothing") {
        const complement = Array.from({ length: rangeSize }, (_, index) => minimum + index)
          .filter(value => !new Set(mate).has(value));
        if (complement.length === config.count) {
          add(complement, shift === 0 ? "Complement" : "Similar complement", draw.date);
        }
      }
    }
  }
  return [...entries.values()]
    .map(entry => ({ ...entry, types: [...entry.types].sort().join(" · ") }))
    .sort((a, b) => b.latestDate.localeCompare(a.latestDate) || comboKey(a.numbers).localeCompare(comboKey(b.numbers), undefined, { numeric: true }))
    .slice(0, limit);
}

function makePlayableCandidates(game, excludedCombos, limit = 12) {
  const config = game.config;
  const minimum = config.min;
  const rangeSize = config.max - minimum + 1;
  const count = config.count;
  if (count > rangeSize) return [];

  let seed = (state.playableAssumptionSeed + 1 + state.selectedIndex * 131) >>> 0;
  for (const character of config.key) seed = (Math.imul(seed, 31) + character.charCodeAt(0)) >>> 0;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  const results = [];
  const found = new Set();
  const consider = values => {
    const numbers = [...values].sort((a, b) => a - b);
    const key = comboKey(numbers);
    if (found.has(key) || !isNewAssumption(game, numbers, excludedCombos)) return;
    found.add(key);
    results.push(numbers);
  };

  if (allowsRepeatedMainNumbers(config)) {
    // Pick 3 and Daily 4 permit repeated digits in the generated seed.
    const attempts = Math.max(50000, limit * 10000);
    for (let attempt = 0; attempt < attempts && results.length < limit; attempt++) {
      const candidate = Array.from({ length: count }, () =>
        minimum + Math.floor(random() * rangeSize)
      );
      consider(candidate);
    }

    // Fallback enumerates combinations with replacement.
    if (results.length < limit) {
      const indexes = Array(count).fill(0);
      let checked = 0;
      const scanLimit = 2000000;
      while (checked < scanLimit && results.length < limit) {
        consider(indexes.map(index => minimum + index));
        checked++;
        let position = count - 1;
        while (position >= 0 && indexes[position] === rangeSize - 1) position--;
        if (position < 0) break;
        indexes[position]++;
        for (let next = position + 1; next < count; next++) {
          indexes[next] = indexes[position];
        }
      }
    }
  } else {
    // Randomized unique combinations for games that prohibit repeats.
    const attempts = Math.max(50000, limit * 10000);
    for (let attempt = 0; attempt < attempts && results.length < limit; attempt++) {
      const available = Array.from({ length: rangeSize }, (_, index) => minimum + index);
      for (let index = 0; index < count; index++) {
        const pick = index + Math.floor(random() * (rangeSize - index));
        [available[index], available[pick]] = [available[pick], available[index]];
      }
      consider(available.slice(0, count));
    }

    // Deterministic combination scan is a fallback for dense Do Not Replay sets.
    if (results.length < limit) {
      const indexes = Array.from({ length: count }, (_, index) => index);
      let checked = 0;
      const scanLimit = 2000000;
      while (checked < scanLimit && results.length < limit) {
        consider(indexes.map(index => minimum + index));
        checked++;
        let position = count - 1;
        while (position >= 0 && indexes[position] === rangeSize - count + position) position--;
        if (position < 0) break;
        indexes[position]++;
        for (let next = position + 1; next < count; next++) indexes[next] = indexes[next - 1] + 1;
      }
    }
  }
  return results;
}

function renderPlayableAssumptions() {
  const game = currentGame();
  const config = game.config;
  const allowsRepeats = allowsRepeatedMainNumbers(config);
  const excluded = repeatExclusions(game);
  const candidates = makePlayableCandidates(game, excluded);
  const details = allowsRepeats ? [] : doNotReplayDetails(game, Number.MAX_SAFE_INTEGER);
  const gameKey = config.key;
  const search = (state.doNotReplaySearches.get(gameKey) || "").trim().toLowerCase();
  const filteredDetails = details.filter(entry => [
    entry.types,
    formatCombo(game, entry.numbers),
    comboKey(entry.numbers),
    entry.latestDate,
    entry.numbers.reduce((sum, value) => sum + value, 0),
  ].join(" ").toLowerCase().includes(search));
  const pageSize = 50;
  const totalPages = Math.max(1, Math.ceil(filteredDetails.length / pageSize));
  const page = Math.min(state.doNotReplayPages.get(gameKey) || 0, totalPages - 1);
  state.doNotReplayPages.set(gameKey, page);
  const visibleDetails = filteredDetails.slice(page * pageSize, (page + 1) * pageSize);
  const blockedRows = visibleDetails.map(entry =>
    "<tr><td>" + esc(entry.types) + "</td>"
    + '<td class="number">' + esc(formatCombo(game, entry.numbers)) + "</td>"
    + "<td>" + entry.numbers.reduce((sum, value) => sum + value, 0) + "</td>"
    + "<td>" + esc(entry.latestDate) + "</td></tr>"
  ).join("");

  const candidateRows = candidates.map((numbers, index) =>
    "<tr><td>" + (index + 1) + "</td>"
    + '<td class="number">' + esc(formatCombo(game, numbers)) + "</td>"
    + "<td>" + numbers.reduce((sum, value) => sum + value, 0) + "</td>"
    + '<td>' + playableMatchMarkup(game, numbers) + '</td>'
    + '<td><button type="button" class="button" data-action="playable-use-seed" data-playable-seed="' + index + '">Use as Seed</button></td></tr>'
  ).join("");

  const firstSeed = candidates[0] || null;
  const seedMarkup = firstSeed
    ? '<section class="selected-actual playable-seed"><small>Playable assumption seed · candidate 1</small>'
      + '<strong class="candidate-value">' + esc(formatCombo(game, firstSeed)) + "</strong>"
      + '<div class="candidate-hits">' + playableMatchMarkup(game, firstSeed) + '</div>'
      + "<p>Load this playable combination into DIY Sliding Dial as the starting seed. The dial then shifts all main-number rows together.</p>"
      + '<button type="button" class="button primary" data-action="playable-use-seed" data-playable-seed="0">Use as DIY Seed</button></section>'
    : '<div class="empty">No playable seed found in the searched legal range.</div>';

  const seedSummary = ["pick3", "daily4"].includes(config.key) ? (() => {
    const seed = seedForAssumptions(game);
    if (!seed) return '<section class="panel"><h3>Seed-based straight and box assumptions</h3><p class="panel-note">Select a drawing or enter a seed in DIY Sliding Dial to build these two lists.</p><button class="button" data-feature="diy">Set seed</button></section>';
    const byType = seedDialRows(game, seed);
    const makeRows = type => byType.filter(row => row.status.type === type).map(row => '<tr><td>' + (row.offset + 1) + '</td><td class="number">' + esc(formatCombo(game, row.numbers)) + '</td><td>' + esc(row.status.label) + '</td><td>' + row.numbers.reduce((a,b)=>a+b,0) + '</td></tr>').join("");
    const straight = makeRows("straight"), boxed = makeRows("boxed");
    return '<section class="panel"><h3>Seed-based straight and box assumptions</h3><p class="panel-note">Seed: <strong>' + esc(formatCombo(game, seed)) + '</strong>. Candidate columns are generated from this seed. Straight means exact position order; Box means the same digits in another order. These are historical matches from the seed dial, not guaranteed next draws.</p><div class="grid-scroll"><h4>Next straight combinations</h4><table><thead><tr><th>Shift</th><th>Combination</th><th>Latest match</th><th>Sum</th></tr></thead><tbody>' + (straight || '<tr><td colspan="4" class="empty">No straight matches in this seed dial.</td></tr>') + '</tbody></table><h4>Next box combinations</h4><table><thead><tr><th>Shift</th><th>Combination</th><th>Latest match</th><th>Sum</th></tr></thead><tbody>' + (boxed || '<tr><td colspan="4" class="empty">No box matches in this seed dial.</td></tr>') + '</tbody></table></div></section>';
  })() : "";

  const complementNote = config.key === "allornothing"
    ? " All complement sets are also blocked, including the same 12 numbers in any order."
    : "";
  const dnrMarkup = allowsRepeats
    ? '<section class="panel"><h3>Repeat rules</h3>'
      + '<p class="panel-note">Pick 3 and Daily 4 allow repeated digits. Historical actuals and mate columns are not blocked; only the currently selected actual combo is skipped.</p>'
      + '<p class="summary-line">' + excluded.size.toLocaleString() + " selected combo skipped while generating playable seeds.</p></section>"
    : '<section class="panel"><h3>Do Not Replay</h3>'
      + '<p class="panel-note">Historical actual combinations and every complete mate column are blocked regardless of number order.' + esc(complementNote) + "</p>"
      + '<p class="summary-line"><strong>' + excluded.size.toLocaleString() + "</strong> unique combinations blocked · " + filteredDetails.length.toLocaleString() + " match the current filter.</p>"
      + '<div class="toolbar"><button type="button" class="button primary" data-action="refresh-playable">Find another set of playable combinations</button>'
      + '<input id="doNotReplaySearch" type="search" value="' + esc(state.doNotReplaySearches.get(gameKey) || "") + '" placeholder="Search combo, type, sum, or date" aria-label="Search Do Not Replay list"></div>'
      + '<div class="toolbar"><button type="button" class="button" data-action="dnr-prev-page" ' + (page <= 0 ? "disabled" : "") + '>Previous blocked combos</button>'
      + "<span class=\"muted\">Page " + (page + 1) + " of " + totalPages + " · " + pageSize + " per page</span>"
      + '<button type="button" class="button" data-action="dnr-next-page" ' + ((page + 1) * pageSize >= filteredDetails.length ? "disabled" : "") + '>More blocked combos</button></div>'
      + '<div class="grid-scroll"><table><thead><tr><th>Reason</th><th>Combination</th><th>Sum</th><th>Last sourced</th></tr></thead><tbody>'
      + (blockedRows || '<tr><td colspan="4" class="empty">No historical combinations match this filter.</td></tr>')
      + "</tbody></table></div>"
      + '<small class="muted">The full Do Not Replay set is used when checking every playable candidate; this table lets you browse it in pages.</small></section>';

  const rules = allowsRepeats
    ? "Pick 3 and Daily 4 candidates may contain repeated digits."
    : "Candidates contain the required number of unique main numbers and are excluded from the Do Not Replay set.";

  featureContent.innerHTML = drawControls(game)
    + '<section class="panel"><h3>Playable assumptions for selected date/session</h3><p class="panel-note">Use the session controls above to move through historical drawings. The selected drawing sets the playable-assumption context. Candidate historical-match details below show where each combination appeared; they do not by themselves mean it caught the selected drawing.</p></section>'
    + seedSummary + dnrMarkup
    + '<section class="panel"><h3>Playable assumption seed</h3>'
    + '<p class="panel-note">This generated combination is a playable starting seed, not a forecast. You can load it directly into DIY Sliding Dial.</p>'
    + seedMarkup
    + '<div class="toolbar"><button type="button" class="button primary" data-action="refresh-playable">Generate another playable seed set</button></div>'
    + "<h3>Other playable combinations</h3><p class=\"panel-note\">" + rules + "</p>"
    + '<div class="grid-scroll"><table><thead><tr><th>#</th><th>Playable combination</th><th>Sum</th><th>Latest full-combo match</th><th></th></tr></thead><tbody>'
    + (candidateRows || '<tr><td colspan="5" class="empty">No playable combinations found in the searched legal range.</td></tr>')
    + "</tbody></table></div></section>";
}

function historyStudyScopeOptions(game) {
  const config = game.config;
  const options = [];
  if (allowsRepeatedMainNumbers(config)) {
    options.push(["all", "Any matching position digit or exact combo"]);
    options.push(["exact", "Exact ordered combination"]);
    options.push(["normalized", "Same digits, order ignored"]);
    options.push(["combo_gap:exact", "Exact combo occurrence gaps"]);
    options.push(["combo_gap:normalized", "Normalized combo occurrence gaps"]);
    const positions = config.count === 3 ? [["H","Hundreds"],["T","Tens"],["O","Ones"]]
      : [["Th","Thousands"],["H","Hundreds"],["T","Tens"],["O","Ones"]];
    positions.forEach(([key,label]) => options.push(["position:"+key, label+" position digit"]));
    positions.forEach(([key,label]) => {
      for (let n = 2; n <= 4; n++) options.push(["sequence:"+n+":"+key, label+" · "+n+"-draw sequence"]);
    });
    for (let n = 2; n <= 4; n++) options.push(["normalized_sequence:"+n, n+"-draw normalized-combination sequence"]);
  } else {
    options.push(["all", "Any shared main number"]);
    options.push(["exact", "Exact main-number set (order ignored)"]);
    options.push(["combo_gap:exact", "Combo occurrence gaps (exact set)"]);
    for (let n = 0; n <= config.count; n++) options.push(["overlap:"+n, "Exactly "+n+" shared main numbers"]);
    if (config.key === "allornothing") {
      for (let n = 1; n <= 12; n++) options.push(["travel:"+n, "Build all "+n+"-number travel subsets"]);
    }
  }
  return options;
}

function historyStudyCheckKey(game, anchor, scope, draw) {
  return ["combopiece-history-study-v1", game.config.key, anchor.date,
    anchor.originalSession || "draw", scope, draw.date, draw.originalSession || "draw"].join("|");
}

function historyStudyIsChecked(game, anchor, scope, draw) {
  try { return localStorage.getItem(historyStudyCheckKey(game, anchor, scope, draw)) === "1"; }
  catch (_) { return false; }
}

function historyStudySaveCheck(game, anchor, scope, draw, checked) {
  try {
    const key = historyStudyCheckKey(game, anchor, scope, draw);
    if (checked) localStorage.setItem(key, "1");
    else localStorage.removeItem(key);
    return true;
  } catch (_) { return false; }
}

function historyStudyCombinations(values, size, callback) {
  const chosen = [];
  function visit(start) {
    if (chosen.length === size) { callback(chosen.slice()); return; }
    const needed = size - chosen.length;
    for (let i = start; i <= values.length - needed; i++) {
      chosen.push(values[i]); visit(i + 1); chosen.pop();
    }
  }
  visit(0);
}

function historyStudyComboGapBuild(game, anchorIndex, scope, direction) {
  const draws = game.draws;
  const positional = allowsRepeatedMainNumbers(game.config);
  const normalized = scope === "combo_gap:normalized";
  const anchorNumbers = draws[anchorIndex].numbers.slice();
  const comboKey = values => {
    const comparable = values.slice();
    if (!positional || normalized) comparable.sort((a,b)=>a-b);
    return comparable.join(",");
  };
  const target = comboKey(anchorNumbers);
  const matches = [];
  for (let index = 0; index < draws.length; index++) {
    if (comboKey(draws[index].numbers) === target) matches.push({ draw:draws[index], index });
  }
  const dayNumber = dateText => {
    const parts = String(dateText).split("-").map(Number);
    return Date.UTC(parts[0], parts[1]-1, parts[2]) / 86400000;
  };
  const occurrences = matches.map((item, occurrenceIndex) => {
    const previous = occurrenceIndex > 0 ? matches[occurrenceIndex-1] : null;
    const drawDistance = previous ? item.index - previous.index : null;
    const calendarDays = previous ? dayNumber(item.draw.date) - dayNumber(previous.draw.date) : null;
    return {
      ...item,
      occurrence: occurrenceIndex + 1,
      isAnchor: item.index === anchorIndex,
      previous,
      drawDistance,
      drawsBetween: drawDistance == null ? null : Math.max(0, drawDistance - 1),
      calendarDays,
    };
  });
  const intervals = occurrences.filter(item => item.previous);
  const gapCounts = new Map();
  for (const item of intervals) {
    const key = item.drawsBetween;
    const stat = gapCounts.get(key) || { gap:key, count:0, daysTotal:0 };
    stat.count++;
    stat.daysTotal += item.calendarDays;
    gapCounts.set(key, stat);
  }
  const distribution = [...gapCounts.values()]
    .map(item => ({ ...item, averageDays:item.count ? item.daysTotal/item.count : 0 }))
    .sort((a,b)=>b.count-a.count || a.gap-b.gap);
  const gapValues = intervals.map(item=>item.drawsBetween).sort((a,b)=>a-b);
  const median = gapValues.length
    ? (gapValues.length % 2
      ? gapValues[(gapValues.length-1)/2]
      : (gapValues[gapValues.length/2-1]+gapValues[gapValues.length/2])/2)
    : null;
  const visible = occurrences.filter(item =>
    direction === "all" ||
    (direction === "before" && item.index <= anchorIndex) ||
    (direction === "after" && item.index >= anchorIndex)
  );
  return {
    mode:"combo-gap",
    normalized,
    targetKey:target,
    occurrenceCount:occurrences.length,
    intervalCount:intervals.length,
    meanGap:gapValues.length ? gapValues.reduce((sum,value)=>sum+value,0)/gapValues.length : null,
    medianGap:median,
    minGap:gapValues.length ? gapValues[0] : null,
    maxGap:gapValues.length ? gapValues.at(-1) : null,
    distribution,
    rows:visible,
    priorCount:anchorIndex,
    laterCount:Math.max(0,draws.length-anchorIndex-1),
  };
}

function historyStudyBuild(game, anchorIndex, scope, direction, subset) {
  const draws = game.draws;
  const anchor = draws[anchorIndex];
  const config = game.config;
  const anchorNumbers = anchor.numbers.slice();
  const priorCount = anchorIndex;
  const laterCount = Math.max(0, draws.length - anchorIndex - 1);
  const startIndex = direction === "before" ? 0 : anchorIndex + 1;
  const endIndex = direction === "before" ? anchorIndex : draws.length;
  const inDirection = index => direction === "all" || (direction === "before" && index < anchorIndex)
    || (direction === "after" && index > anchorIndex);
  const directionOf = index => index < anchorIndex ? "before" : "after";
  const positional = allowsRepeatedMainNumbers(config);

  if (scope.startsWith("combo_gap:")) {
    return historyStudyComboGapBuild(game, anchorIndex, scope, direction);
  }

  if (scope.startsWith("travel:")) {
    const size = Number(scope.split(":")[1]);
    const normalizedAnchor = [...new Set(anchorNumbers)].sort((a,b) => a-b);
    if (!Number.isInteger(size) || size < 1 || size > 12 || normalizedAnchor.length !== 12) {
      return { error: "Travel subsets require an All or Nothing anchor containing 12 unique numbers." };
    }
    if (subset && subset.length === size) {
      const subsetSet = new Set(subset);
      const rows = [];
      for (let i = 0; i < draws.length; i++) {
        if (i === anchorIndex || !inDirection(i)) continue;
        const draw = draws[i];
        const drawSet = new Set(draw.numbers);
        if ([...subsetSet].every(n => drawSet.has(n))) {
          rows.push({ draw, index:i, direction:directionOf(i),
            overlap: normalizedAnchor.filter(n => drawSet.has(n)).length,
            matched: subset.slice() });
        }
      }
      return { mode:"travel-detail", size, subset, rows, priorCount, laterCount };
    }
    const counts = new Map();
    historyStudyCombinations(normalizedAnchor, size, values => counts.set(values.join(","), { subset:values, before:0, after:0 }));
    for (let i = 0; i < draws.length; i++) {
      if (i === anchorIndex || !inDirection(i)) continue;
      const present = normalizedAnchor.filter(n => draws[i].numbers.includes(n));
      if (present.length < size) continue;
      historyStudyCombinations(present, size, values => {
        const item = counts.get(values.join(","));
        if (item) item[directionOf(i)]++;
      });
    }
    const groups = [...counts.values()].map(item => ({
      subset:item.subset, prior:item.before, later:item.after, total:item.before+item.after
    }));
    return { mode:"travel-groups", size, groups, priorCount, laterCount };
  }

  if (scope.startsWith("sequence:") || scope.startsWith("normalized_sequence:")) {
    const normalized = scope.startsWith("normalized_sequence:");
    const parts = scope.split(":");
    const length = Number(normalized ? parts[1] : parts[1]);
    const positionName = normalized ? null : parts[2];
    const names = config.count === 3 ? ["H","T","O"] : ["Th","H","T","O"];
    const positionIndex = normalized ? null : names.indexOf(positionName);
    const sequenceStart = anchorIndex - length + 1;
    if (![2,3,4].includes(length) || sequenceStart < 0 || (!normalized && positionIndex < 0)) {
      return { error: sequenceStart < 0 ? "There are not enough earlier drawings to form this anchor sequence." : "The selected sequence type is not supported." };
    }
    const patternFor = draw => normalized
      ? draw.numbers.slice().sort((a,b)=>a-b).join(",")
      : String(draw.numbers[positionIndex]);
    const anchorPattern = draws.slice(sequenceStart, anchorIndex + 1).map(patternFor);
    const rows = [];
    for (let first = 0; first <= draws.length - length; first++) {
      const last = first + length - 1;
      if (!(last < sequenceStart || first > anchorIndex)) continue;
      const rowDirection = last < sequenceStart ? "before" : "after";
      if (direction !== "all" && direction !== rowDirection) continue;
      const window = draws.slice(first, last + 1);
      if (window.map(patternFor).join("|") !== anchorPattern.join("|")) continue;
      rows.push({ draw:window[window.length-1], index:last, direction:rowDirection, sequence:window });
    }
    return { mode:"sequence", normalized, length, positionName, anchorPattern,
      anchorSequence:draws.slice(sequenceStart,anchorIndex+1), rows, priorCount, laterCount };
  }

  const anchorSorted = anchorNumbers.slice().sort((a,b)=>a-b);
  const anchorKey = anchorNumbers.join(",");
  const normalizedKey = anchorSorted.join(",");
  const anchorSet = new Set(anchorNumbers);
  const names = config.count === 3 ? ["H","T","O"] : ["Th","H","T","O"];
  const positionName = scope.startsWith("position:") ? scope.slice(9) : null;
  const positionIndex = positionName ? names.indexOf(positionName) : -1;
  const overlapFilter = scope.startsWith("overlap:") ? Number(scope.split(":")[1]) : null;
  const rows = [];
  for (let i = 0; i < draws.length; i++) {
    if (i === anchorIndex || !inDirection(i)) continue;
    const draw = draws[i];
    const nums = draw.numbers;
    const sorted = nums.slice().sort((a,b)=>a-b);
    const exactOrdered = positional ? nums.join(",") === anchorKey : sorted.join(",") === normalizedKey;
    const normalizedMatch = positional && sorted.join(",") === normalizedKey;
    const positions = positional ? nums.map((value,index)=>value===anchorNumbers[index] ? index : -1).filter(index=>index>=0) : [];
    const overlap = positional
      ? nums.reduce((count,value,index)=>count+(value===anchorNumbers[index] ? 1 : 0),0)
      : nums.filter(value=>anchorSet.has(value)).length;
    let include = false;
    if (scope === "all") include = positional ? (positions.length > 0 || exactOrdered) : overlap > 0;
    else if (scope === "exact") include = exactOrdered;
    else if (scope === "normalized") include = normalizedMatch;
    else if (positionIndex >= 0) include = nums[positionIndex] === anchorNumbers[positionIndex];
    else if (overlapFilter !== null) include = overlap === overlapFilter;
    if (!include) continue;
    rows.push({ draw, index:i, direction:directionOf(i), overlap,
      exact:exactOrdered, normalized:normalizedMatch, positions });
  }
  return { mode:"matches", rows, priorCount, laterCount };
}

function historyStudyDrawText(game, draw) {
  const main = formatCombo(game, draw.numbers);
  const special = game.config.special && draw.special != null
    ? " · "+game.config.special.label+" "+pad2(draw.special) : "";
  return main + special;
}

function renderHistoryStudy() {
  const game = currentGame();
  const anchor = selectedDraw(game);
  if (!anchor) {
    featureContent.innerHTML = '<section class="panel"><h3>History study</h3><p class="empty">No anchor drawing is loaded.</p></section>';
    return;
  }
  const view = state.historyStudy;
  const options = historyStudyScopeOptions(game);
  if (!options.some(([value]) => value === view.scope)) {
    view.scope = "all"; view.subset = null; view.offset = 0;
  }
  const scopeOptions = options.map(([value,label]) =>
    '<option value="'+esc(value)+'" '+(view.scope===value?'selected':'')+'>'+esc(label)+'</option>').join("");
  const directionOptions = [["all","Earlier and later"],["before","Earlier only"],["after","Later only"]]
    .map(([value,label])=>'<option value="'+value+'" '+(view.direction===value?'selected':'')+'>'+label+'</option>').join("");
  const anchorOrder = historyStudyDrawText(game, anchor);
  const normalized = allowsRepeatedMainNumbers(game.config)
    ? '<div><b>Normalized digits:</b> '+esc(anchor.numbers.slice().sort((a,b)=>a-b).join(""))+'</div>'
    : '<div><b>Normalized set:</b> '+esc(anchor.numbers.slice().sort((a,b)=>a-b).map(pad2).join(" · "))+'</div>';
  const chronologicalIndex = state.selectedIndex + 1;
  const scopeKey = view.subset ? view.scope+":"+view.subset.join(",") : view.scope;
  const reviewScope = scopeKey;
  const cacheKey = [game.config.key, anchor.date, anchor.originalSession||"draw", view.direction, scopeKey].join("|");
  let result = view.cache.get(cacheKey);
  if (!result) {
    result = historyStudyBuild(game, state.selectedIndex, view.scope, view.direction, view.subset);
    view.cache.set(cacheKey,result);
    if (view.cache.size > 24) view.cache.delete(view.cache.keys().next().value);
  }
  const rows = result.rows || result.groups || [];
  const total = rows.length;
  const pageSize = 100;
  const start = Math.min(view.offset, total ? Math.floor((total-1)/pageSize)*pageSize : 0);
  const page = rows.slice(start, start+pageSize);
  const end = Math.min(start+pageSize,total);
  let summary = '<div class="study-anchor"><b>'+esc(game.config.title)+' · '+esc(anchor.date)+' · '+esc(sessionLabel(anchor))+'</b>'
    +'<div><b>Actual drawing:</b> '+esc(anchorOrder)+'</div>'+normalized
    +'<div class="muted">Chronological draw '+chronologicalIndex.toLocaleString()+' of '+game.draws.length.toLocaleString()
    +' · '+(result.mode === "combo-gap" ? 'the anchor is included as an occurrence' : 'comparison excludes the anchor itself')+' · historical sessions remain as recorded.</div></div>';
  if (result.mode === "travel-groups") {
    summary += '<p class="summary-line">Generated all '+total.toLocaleString()+' possible '+result.size+'-number subsets from the normalized 12-number anchor. Each count is a historical drawing containing every number in that subset. Groups are listed in combination order, not ranked.</p>';
  } else if (result.mode === "travel-detail") {
    summary += '<p class="summary-line">Every drawing containing all numbers in subset '+result.subset.map(pad2).join(" · ")+'. Actual drawing order is retained.</p>';
  } else if (result.mode === "combo-gap") {
    const mean = result.meanGap == null ? "—" : result.meanGap.toFixed(1);
    const median = result.medianGap == null ? "—" : result.medianGap.toLocaleString();
    const min = result.minGap == null ? "—" : result.minGap.toLocaleString();
    const max = result.maxGap == null ? "—" : result.maxGap.toLocaleString();
    summary += '<p class="summary-line">Found '+result.occurrenceCount.toLocaleString()+' occurrences of this same '+(result.normalized?'normalized':'exact')+' combination across the full history, including the anchor. '+result.intervalCount.toLocaleString()+' consecutive-occurrence gaps were measured. Gap values below count the drawings between matches, not including either matching draw.</p>';
    summary += '<div class="study-gap-metrics"><div><b>'+mean+'</b><small>Mean intervening draws</small></div><div><b>'+median+'</b><small>Median intervening draws</small></div><div><b>'+min+'–'+max+'</b><small>Observed range</small></div></div>';
  } else if (result.mode === "sequence") {
    const pattern = result.anchorPattern.map(x=>result.normalized?x.split(",").map(Number).join(""):x).join(" → ");
    summary += '<p class="summary-line">Anchor sequence ('+result.length+' consecutive chronological draws): '+esc(pattern)
      +'. Matching windows cannot overlap the anchor sequence.</p>';
  } else {
    summary += '<p class="summary-line">'+result.priorCount.toLocaleString()+' earlier drawings · '+result.laterCount.toLocaleString()+' later drawings available for comparison.</p>';
  }
  let tableHead, tableRows;
  if (result.mode === "travel-groups") {
    tableHead = "<tr><th>Subset</th><th>Earlier</th><th>Later</th><th>Total</th><th></th></tr>";
    tableRows = page.map(item=>'<tr><td class="number">'+item.subset.map(pad2).join(" · ")+'</td>'
      +'<td>'+item.prior.toLocaleString()+'</td><td>'+item.later.toLocaleString()+'</td>'
      +'<td><b>'+item.total.toLocaleString()+'</b></td><td><button class="button" data-study-subset="'+item.subset.join(",")+'">View drawings</button></td></tr>').join("");
  } else if (result.mode === "combo-gap") {
    tableHead = "<tr><th>Reviewed</th><th>Occurrence</th><th>Date</th><th>Session</th><th>Actual combo</th><th>Draws between</th><th>Days since previous</th><th>Previous occurrence</th></tr>";
    tableRows = page.map(item => {
      const draw = item.draw;
      const checked = historyStudyIsChecked(game,anchor,reviewScope,draw);
      const previous = item.previous
        ? esc(item.previous.draw.date+" "+sessionLabel(item.previous.draw))
        : "First recorded occurrence";
      const gap = item.drawsBetween == null ? "—" : item.drawsBetween.toLocaleString();
      const days = item.calendarDays == null ? "—" : item.calendarDays.toLocaleString();
      const anchorMark = item.isAnchor ? ' <span class="study-anchor-mark">ANCHOR</span>' : "";
      return '<tr><td><input type="checkbox" data-study-check="1" data-study-date="'+draw.date+'" data-study-session="'+(draw.originalSession||"draw")+'" '+(checked?'checked':'')+' aria-label="Mark occurrence reviewed"></td>'
        +'<td>'+item.occurrence.toLocaleString()+anchorMark+'</td><td>'+draw.date+'</td><td>'+esc(sessionLabel(draw))+'</td>'
        +'<td class="study-actual-drawing">'+esc(historyStudyDrawText(game,draw))+'</td><td><b>'+gap+'</b></td><td>'+days+'</td><td>'+previous+'</td></tr>';
    }).join("");
  } else if (result.mode === "sequence") {
    tableHead = "<tr><th>Reviewed</th><th>Start → End</th><th>Actual drawings in sequence</th></tr>";
    tableRows = page.map(item=>{
      const startDraw=item.sequence[0], endDraw=item.sequence[item.sequence.length-1];
      const checked=historyStudyIsChecked(game,anchor,reviewScope,endDraw);
      const pattern=item.sequence.map(draw=>result.normalized
        ? draw.numbers.slice().sort((a,b)=>a-b).join("")
        : String(draw.numbers[result.positionName==="H"? (game.config.count===3?0:1) : result.positionName==="T"? (game.config.count===3?1:2) : result.positionName==="O"?game.config.count-1:0]));
      return '<tr><td><input type="checkbox" data-study-check="1" data-study-date="'+endDraw.date+'" data-study-session="'+(endDraw.originalSession||"draw")+'" '+(checked?'checked':'')+' aria-label="Mark sequence reviewed"></td>'
        +'<td>'+startDraw.date+' → '+endDraw.date+'</td><td class="study-actual-sequence">'+item.sequence.map(d=>esc(d.date+' '+sessionLabel(d)+' ['+historyStudyDrawText(game,d)+']')).join('<br>')+'</td></tr>';
    }).join("");
  } else {
    tableHead = "<tr><th>Reviewed</th><th>Date</th><th>Session</th><th>Direction</th><th>Actual drawing</th><th>Match evidence</th></tr>";
    tableRows = page.map(item=>{
      const draw=item.draw, checked=historyStudyIsChecked(game,anchor,reviewScope,draw);
      let evidence=[];
      if (allowsRepeatedMainNumbers(game.config)) {
        if (item.exact) evidence.push("Exact ordered combination");
        if (item.normalized && !item.exact) evidence.push("Same digits in a different order");
        if (item.positions.length) evidence.push("Same-position digits: "+item.positions.map(i=>"P"+(i+1)+"="+anchor.numbers[i]).join(", "));
        if (view.scope.startsWith("position:")) evidence.push("Selected position repeated");
      } else {
        if (item.exact) evidence.push("Exact main-number set");
        evidence.push("Shared main numbers: "+item.overlap+"/"+game.config.count);
      }
      return '<tr><td><input type="checkbox" data-study-check="1" data-study-date="'+draw.date+'" data-study-session="'+(draw.originalSession||"draw")+'" '+(checked?'checked':'')+' aria-label="Mark drawing reviewed"></td>'
        +'<td>'+draw.date+'</td><td>'+esc(sessionLabel(draw))+'</td><td>'+item.direction+'</td>'
        +'<td class="study-actual-drawing">'+esc(historyStudyDrawText(game,draw))+'</td><td>'+esc(evidence.join(" · ")||"Match")+'</td></tr>';
    }).join("");
  }
  const pager = '<div class="toolbar study-pager"><button class="button" data-study-page="-1" '+(view.offset<=0?'disabled':'')+'>Previous</button>'
    +'<span>'+ (total? (start+1).toLocaleString()+"–"+end.toLocaleString():"0")+' of '+total.toLocaleString()+'</span>'
    +'<button class="button" data-study-page="1" '+(end>=total?'disabled':'')+'>Next</button></div>';
  const gapDistribution = result.mode === "combo-gap"
    ? '<section class="study-gap-distribution"><h4>Observed gap frequency</h4><p class="muted">Top 30 gap lengths across all consecutive occurrences in the full history, regardless of the direction filter above.</p><div class="grid-scroll"><table><thead><tr><th>Intervening draws</th><th>Occurrences</th><th>Share of gaps</th><th>Average calendar days</th></tr></thead><tbody>'
      +(result.distribution.length
        ? result.distribution.slice(0,30).map(item=>'<tr><td>'+item.gap.toLocaleString()+'</td><td>'+item.count.toLocaleString()+'</td><td>'+((item.count/result.intervalCount)*100).toFixed(2)+'%</td><td>'+item.averageDays.toFixed(1)+'</td></tr>').join("")
        : '<tr><td colspan="4" class="empty">A second occurrence has not been recorded yet.</td></tr>')
      +'</tbody></table></div></section>'
    : "";
  const detailButton = result.mode==="travel-detail"
    ? '<button class="button" data-study-back>Back to subset list</button>' : "";
  featureContent.innerHTML = '<section class="panel history-study-panel"><h3>History Study</h3>'
    +'<p class="panel-note">The selected drawing is the anchor. Compare it with the entire loaded history while preserving the source session and original number order.</p>'
    +drawControls(game)
    +'<div class="toolbar study-controls"><label for="historyStudyScope">Study</label><select id="historyStudyScope">'+scopeOptions+'</select>'
    +'<label for="historyStudyDirection">Direction</label><select id="historyStudyDirection">'+directionOptions+'</select>'+detailButton+'</div>'
    +summary
    +gapDistribution
    +(result.error?'<div class="empty">'+esc(result.error)+'</div>':(result.mode==="travel-groups" || total? pager:'<p class="empty">No matching historical drawings were found.</p>'))
    +'<div class="grid-scroll study-table-wrap"><table class="study-table"><thead>'+tableHead+'</thead><tbody>'
    +(tableRows||'<tr><td colspan="6" class="empty">No results on this page.</td></tr>')+'</tbody></table></div>'
    +(result.mode==="travel-groups" || total?pager:"")
    +'<p class="muted study-footnote">Review checkboxes are saved on this device in the app’s local storage. Bonus and special balls are shown when present, but are not included in main-number matching.</p></section>';
}

function renderSpecial() {
  const game = currentGame();
  const { config, derived, draws } = game;
  if (!config.special) return;
  const lastSequence = draws.length;
  const rows = derived.specialValues.map((ball, index) => {
    const stat = derived.specialStats.get(ball);
    const currentGap = lastSequence - (derived.specialHistory.slice().reverse().find(event => event.ball === ball)?.sequence || 0);
    const counts = new Map();
    for (const gap of stat.gaps) counts.set(gap, (counts.get(gap) || 0) + 1);
    const typical = [...counts].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0] ?? "—";
    return `<tr><td>${index + 1}</td><td class="number">${pad2(ball)}</td><td>${stat.calls}</td><td>${esc(stat.lastDate || "Never")}</td><td>${currentGap}</td><td>${typical}</td></tr>`;
  }).join("");
  const history = derived.specialHistory.slice(-100).reverse().map(event => `<tr><td>${event.sequence}</td><td>${esc(event.date)}</td><td>${pad2(event.ball)}</td><td>${event.gap ?? "—"}</td></tr>`).join("");
  featureContent.innerHTML = `
    <section class="panel"><h3>${esc(config.special.label)} queue</h3><p class="panel-note">The queue follows observed special-ball values in draw order.</p>
      <div class="grid-scroll"><table><thead><tr><th>Queue position</th><th>${esc(config.special.label)}</th><th>Calls</th><th>Last called</th><th>Current gap</th><th>Typical gap</th></tr></thead><tbody>${rows}</tbody></table></div>
    </section>
    <section class="panel"><h3>Recent ${esc(config.special.label)} history</h3><div class="grid-scroll"><table><thead><tr><th>Sequence</th><th>Date</th><th>${esc(config.special.label)}</th><th>Gap</th></tr></thead><tbody>${history}</tbody></table></div></section>`;
}

function drawControls(game) {
  const draw = selectedDraw(game);
  if (!draw) return `<div class="empty">No draw history.</div>`;
  const bounds = sessionBounds(game, state.selectedIndex);
  return `<div class="draw-focus"><div><strong>${esc(dayOfWeekName(draw.date))} · ${esc(draw.date)} · ${esc(sessionLabel(draw))}</strong><span>Actual combo ${esc(draw.combo)} · draw ${draw.sequence} of ${game.draws.length}</span></div>
    <div class="nav-controls"><button data-action="session-first" ${state.selectedIndex === 0 ? "disabled" : ""}>⏮ First session</button><button data-action="session-prev" ${bounds.first === 0 ? "disabled" : ""}>‹ Previous session</button><button data-action="session-next" ${bounds.last >= game.draws.length - 1 ? "disabled" : ""}>Next session ›</button><button data-action="session-last" ${state.selectedIndex >= game.draws.length - 1 ? "disabled" : ""}>Latest session ⏭</button></div></div>`;
}

function getDialStats(game, position) {
  const isSpecial = position === game.config.count && game.config.special;
  const rangeMin = isSpecial ? (game.config.special.min ?? 1) : game.config.min;
  const rangeMax = isSpecial ? game.config.special.max : game.config.max;
  const events = [];
  const counts = new Map();
  const lastIndex = new Map();
  const lastUseValue = new Map();
  const lastUseClass = new Map();
  game.draws.forEach((draw, index) => {
    const value = isSpecial ? draw.special : draw.numbers[position];
    if (value == null) return;
    const use = { index, date: draw.date, session: draw.originalSession || "draw" };
    events.push({ index, value, date: draw.date, session: use.session });
    counts.set(value, (counts.get(value) || 0) + 1);
    lastIndex.set(value, index);
    lastUseValue.set(value, use);
    lastUseClass.set(value % 10, use);
  });
  const transitions = new Map();
  for (let i = 1; i < events.length; i++) {
    const from = events[i - 1].value % 10;
    const to = events[i].value % 10;
    const key = `${from},${to}`;
    transitions.set(key, (transitions.get(key) || 0) + 1);
  }
  const selected = game.draws[state.selectedIndex];
  const currentValue = isSpecial ? selected?.special : selected?.numbers[position];
  const currentClass = currentValue == null ? null : currentValue % 10;
  const nextClassCounts = Array.from({ length: 10 }, (_, digit) => ({
    digit,
    count: currentClass == null ? 0 : (transitions.get(`${currentClass},${digit}`) || 0),
  })).sort((a, b) => b.count - a.count || a.digit - b.digit);
  const best = nextClassCounts[0]?.count ? nextClassCounts[0].digit : null;
  const valuesByClass = Array.from({ length: 10 }, (_, digit) => ({
    digit,
    values: Array.from({ length: rangeMax - rangeMin + 1 }, (_, index) => rangeMin + index)
      .filter(value => value % 10 === digit)
      .sort((a, b) => (lastIndex.get(b) ?? -1) - (lastIndex.get(a) ?? -1) || a - b),
  }));
  const bestNumber = best == null ? null : valuesByClass[best].values
    .sort((a, b) => (counts.get(b) || 0) - (counts.get(a) || 0) || a - b)[0] ?? null;
  return { currentValue, currentClass, bestClass: best, bestNumber, valuesByClass, counts, lastIndex, lastUseValue, lastUseClass, total: events.length };
}

function renderDial() {
  const game = currentGame();
  featureContent.innerHTML = `
    <section class="panel"><h3>Sliding dial</h3><p class="panel-note">Each position has one aligned value only. The other columns are mates, not additional alignments.</p>
      ${sessionLegendHTML()}
      ${drawControls(game)}
      <div id="dialContent"></div>
    </section>`;
  drawWheel(game);
}

function dialShift(length, rotation) {
  return (((rotation / 36) % length) + length) % length;
}

const DIAL_SESSION_SHORT = { morning: "mor", day: "day", evening: "eve", night: "nit" };
function dialUseText(use, compact = false) {
  if (!use?.date) return "—";
  const parts = use.date.split("-");
  const md = `${parts[1]}-${parts[2]}`;
  const session = String(use.session || "").toLowerCase();
  if (!session || session === "draw") return md;
  const short = DIAL_SESSION_SHORT[session] || session.slice(0, 3);
  return compact ? `${md}·${short[0].toUpperCase()}` : `${md} ${short}`;
}

function dialSessionClass(use) {
  const session = String(use?.session || "").toLowerCase();
  return session && session !== "draw" ? `session-${session}` : "session-draw";
}

function sessionLegendHTML() {
  const items = [...SESSIONS.map(session => [session, session]), ["draw", "draw"]];
  return `<div class="session-legend">${items.map(([key, label]) => `<span><i class="swatch-${key}"></i>${esc(label[0].toUpperCase() + label.slice(1))}</span>`).join("")}</div>`;
}

function dialClassCellsHTML(data, rotation) {
  const length = 10;
  const shiftIndex = (((Math.round(rotation / 36) % length) + length) % length);
  return Array.from({ length }, (_, index) => {
    const value = (index + shiftIndex) % length;
    const ending = value % 10;
    const use = data.lastUseClass?.get(value);
    const members = (data.valuesByClass?.[value]?.values || []).filter(number => (data.counts?.get(number) || 0) > 0);
    const memberText = members.length ? members.map(number => String(number).padStart(2, "0")).join(", ") : "None used yet";
    const title = `Ending digit ${value}: used numbers ${memberText}. Latest call: ${dialUseText(use)}`;
    const classes = [ending === data.currentClass ? "current-class" : "", ending === data.bestClass ? "best-class" : "", value === data.currentValue ? "exact" : "", dialSessionClass(use)].filter(Boolean).join(" ");
    return `<div class="dial-cell ${classes}" title="${esc(title)}"><b>${value}</b><small class="dial-members">${esc(memberText)}</small><small class="dial-use ${dialSessionClass(use)}">${dialUseText(use)}</small></div>`;
  }).join("");
}

function dialRotationFor(position) {
  return state.dialRotations[String(position)] || 0;
}

function setDialStripTransform(strip) {
  const length = Number(strip.dataset.length) || 1;
  const shift = dialShift(length, dialRotationFor(Number(strip.dataset.position)));
  strip.style.transform = `translateX(${-(length + shift) * 36}px)`;
}

function paintDialStrip(strip) {
  const length = Number(strip.dataset.length) || 1;
  const position = Number(strip.dataset.position);
  const shiftIndex = (((Math.round(dialRotationFor(position) / 36) % length) + length) % length);
  const byCoordinate = new Map(Array.from(strip.children, cell => [Number(cell.dataset.coordinate), cell]));
  for (let index = 0; index < length; index++) {
    const cell = byCoordinate.get((index + shiftIndex) % length);
    if (cell) strip.appendChild(cell);
  }
}

function animateDialRow(position, direction) {
  const key = String(position);
  const strip = document.querySelector(`#dialContent .dial-strip[data-position="${position}"]`);
  if (!strip) return;
  if (state.dialAnimations[key] != null) cancelAnimationFrame(state.dialAnimations[key]);
  const start = dialRotationFor(position);
  const target = direction === 0 ? (Number(strip.dataset.auto) || 0) : start + direction * 36;
  const began = performance.now();
  const duration = 420;
  const paint = () => {
    if (strip.dataset.classMode === "1") {
      const game = currentGame();
      if (game) strip.innerHTML = dialClassCellsHTML(getDialStats(game, position), state.dialRotations[key]);
    } else {
      paintDialStrip(strip);
    }
  };
  const frame = now => {
    const progress = Math.min(1, (now - began) / duration);
    const eased = progress * progress * (3 - 2 * progress);
    state.dialRotations[key] = start + (target - start) * eased;
    paint();
    if (progress < 1) state.dialAnimations[key] = requestAnimationFrame(frame);
    else {
      state.dialRotations[key] = target;
      state.dialAnimations[key] = null;
      paint();
      updateDialColumnStatuses();
    }
  };
  state.dialAnimations[key] = requestAnimationFrame(frame);
}

function drawWheel(game) {
  const host = document.getElementById("dialContent");
  if (!host) return;
  const positions = Array.from({ length: game.config.count }, (_, position) => position);
  if (game.config.special) positions.push(game.config.count);
  const specialMin = game.config.special?.min ?? 1;
  const specialPool = game.config.special
    ? Array.from({ length: game.config.special.max - specialMin + 1 }, (_, index) => specialMin + index)
    : [];
  const hasAonClassification = game.config.key === "allornothing"
    && Boolean(selectedDraw(game)?.numbers?.length === game.config.count);
  // Large-range games use ten ending-digit groups (0–9) instead of rendering every value.
  // Pick 3 and Daily 4 retain their individual digit-position columns.
  const classMode = !["pick3", "daily4"].includes(game.config.key);
  const rows = positions.map(position => {
    const data = getDialStats(game, position);
    const useClasses = classMode;
    const label = position === game.config.count ? esc(game.config.special.label) : `P${position + 1}`;
    const current = data.currentValue == null ? "—" : useClasses ? data.currentValue : pad2(data.currentValue);
    const key = String(position);
    const hasRotation = Object.prototype.hasOwnProperty.call(state.dialRotations, key);
    let autoRotation = 0;
    let strip;
    if (useClasses) {
      const shiftIndex = data.currentClass == null ? 0 : data.currentClass;
      autoRotation = shiftIndex * 36;
      if (!hasRotation) state.dialRotations[key] = autoRotation;
      strip = `<div class="dial-strip dial-class-strip" data-position="${position}" data-length="10" data-class-mode="1" data-auto="${autoRotation}">${dialClassCellsHTML(data, dialRotationFor(position))}</div>`;
    } else {
      const pool = position < game.config.count
        ? Array.from({ length: game.config.max - game.config.min + 1 }, (_, index) => game.config.min + index)
        : specialPool;
      const length = Math.max(pool.length, 1);
      const mainColumnCount = game.config.max - game.config.min + 1;
      const scrollPadding = position >= game.config.count ? Math.max(0, mainColumnCount - length) : 0;
      let coordinate = pool.findIndex(value => data.currentValue != null && value === data.currentValue);
      if (coordinate < 0) coordinate = pool.findIndex(value => value != null && data.currentClass != null && value % 10 === data.currentClass);
      if (coordinate < 0) coordinate = 0;
      const autoShift = coordinate % length;
      autoRotation = autoShift * 36;
      if (!hasRotation) state.dialRotations[key] = autoRotation;
      const shiftIndex = dialShift(length, dialRotationFor(position));
      const cells = Array.from({ length }, (_, index) => {
        const cellCoordinate = (index + shiftIndex) % length;
        const value = pool[cellCoordinate];
        const use = data.lastUseValue?.get(value);
        const isExact = cellCoordinate === coordinate && value === data.currentValue;
        const classes = [isExact ? "exact" : "", dialSessionClass(use)].filter(Boolean).join(" ");
        const shown = value == null ? "—" : game.config.max <= 9 ? String(value) : pad2(value);
        const cellRole = isExact ? "Single alignment value" : "Mate";
        return '<div class="dial-cell ' + classes + '" data-coordinate="' + cellCoordinate + '" title="' + cellRole + ' · ' + esc(dialUseText(use)) + '"><b>' + shown + '</b><small class="dial-use ' + dialSessionClass(use) + '">' + dialUseText(use, true) + '</small></div>';
      }).join("");
      strip = `<div class="dial-strip dial-scroll-strip" data-position="${position}" data-length="${length}" data-scroll-padding="${scrollPadding}" style="--dial-scroll-padding:${scrollPadding * 36}px" data-auto="${autoRotation}">${cells}</div>`;
    }
    return `<div class="dial-strip-wrap${useClasses ? " dial-class-wrap" : " dial-scroll-wrap"}"><div class="dial-strip-label"><b>${label}</b><small>${current}</small><span class="dial-shift-bar"><button type="button" class="dial-shift-btn" data-dial-position="${position}" data-dial-dir="-1" title="Shift left">‹</button><button type="button" class="dial-shift-btn" data-dial-position="${position}" data-dial-dir="1" title="Shift right">›</button><button type="button" class="dial-shift-btn" data-dial-position="${position}" data-dial-dir="0" title="Reset row">↺</button></span></div>${strip}</div>`;
  }).join("");
  const statusLegend = game.config.key === "pick3" || game.config.key === "daily4"
    ? '<div class="dial-column-legend"><span><b class="column-status straight">STR</b> Straight</span><span><b class="column-status boxed">BOX</b> Boxed</span><span><b class="column-status fresh">NEW</b> Fresh</span></div>'
    : game.config.key === "allornothing"
      ? '<div class="dial-column-legend"><span><b class="column-status side-a">A</b> Side A</span><span><b class="column-status side-b">B</b> Side B (complement)</span><span><b class="column-status fresh">NEW</b> Fresh</span></div>'
      : '<div class="dial-column-legend"><span><b class="column-status played">PLAYED</b> Played in any order</span><span><b class="column-status fresh">NEW</b> Fresh</span></div>';
  const sharedScrollWidth = (classMode ? 10 : game.config.max - game.config.min + 1) * 36;
  const sharedScrollbar = classMode ? "" : `<div class="dial-shared-scroll-wrap"><div class="dial-strip-label dial-shared-scroll-label" aria-hidden="true"></div><div id="dialSharedScrollbar" class="dial-shared-scrollbar" role="region" aria-label="Shared horizontal scrollbar for all dial rows" tabindex="0"><div class="dial-shared-scrollbar-spacer" style="width:${sharedScrollWidth}px"></div></div></div>`;
  const dialNote = classMode
    ? "Each row has ten base columns, 0–9. A column groups every main number (and special-ball value, where present) ending in that digit. Dates show the latest call in that ending group. Shift rows independently."
    : "One alignment only: the outlined number in each position row is its aligned value. Every other column contains mate numbers, not another alignment. Each main-number position repeats the full-column played status; the extra ball row is excluded from the check. Use the single scrollbar below to move all rows together.";
  host.innerHTML = '<p class="summary-line">' + dialNote + '</p>' + statusLegend + rows + sharedScrollbar;
  if (!classMode) attachDialMainRowScrollSync(game);
  if (!classMode) updateDialColumnStatuses();
}

function dialColumnHistoryStatus(game, column) {
  const config = game.config;
  const key = comboKey(column);
  let latest = null;
  const fullRange = config.key === "allornothing"
    ? Array.from({ length: config.max - config.min + 1 }, (_, index) => config.min + index)
    : null;

  game.draws.forEach((draw, index) => {
    if (!draw.numbers || draw.numbers.length !== config.count) return;
    let type = "";
    if (config.key === "pick3" || config.key === "daily4") {
      if (draw.numbers.join(",") === column.join(",")) type = "straight";
      else if (comboKey(draw.numbers) === key) type = "boxed";
    } else if (config.key === "allornothing") {
      if (comboKey(draw.numbers) === key) type = "side-a";
      else {
        const included = new Set(draw.numbers);
        const complement = fullRange.filter(number => !included.has(number));
        if (complement.length === config.count && comboKey(complement) === key) type = "side-b";
      }
    } else if (comboKey(draw.numbers) === key) {
      type = "played";
    }
    if (!type) return;
    const sequence = Number(draw.sequence ?? index);
    if (!latest || sequence > latest.sequence) latest = { type, date: draw.date, session: draw.originalSession, sequence };
  });

  if (!latest) return { type: "fresh", label: "FRESH", title: "Fresh: this complete column has not appeared in the loaded draw history." };
  // Always expose the full latest catch date and source session on every dial view.
  const shortDate = latest.date || "";
  const matchedSession = latest.session ? sessionLabel({ originalSession: latest.session }) : "Draw";
  const names = {
    straight: "STR",
    boxed: "BOX",
    "side-a": "A",
    "side-b": "B",
    played: "PLAYED",
  };
  return {
    type: latest.type,
    label: names[latest.type] + (shortDate ? " · " + shortDate : "") + (matchedSession ? " · " + matchedSession : ""),
    title: names[latest.type] + " · last played " + latest.date + (matchedSession ? " · " + matchedSession : "") + " · one complete main-number column; order rules applied for this game.",
    date: latest.date,
    session: latest.session,
  };
}

function updateDialColumnStatuses() {
  const game = currentGame();
  if (game && !["pick3", "daily4"].includes(game.config.key)) return;
  const host = document.getElementById("dialContent");
  if (!game || !host) return;
  const config = game.config;
  const strips = Array.from(host.querySelectorAll(".dial-scroll-strip[data-position]"))
    .filter(strip => Number(strip.dataset.position) < config.count)
    .sort((a, b) => Number(a.dataset.position) - Number(b.dataset.position));
  if (strips.length !== config.count) return;
  const columnCount = config.max - config.min + 1;
  const isAllOrNothing = config.key === "allornothing";

  for (let columnIndex = 0; columnIndex < columnCount; columnIndex++) {
    const cells = strips.map(strip => strip.children[columnIndex] || null);
    if (cells.some(cell => !cell)) continue;
    const column = cells.map(cell => config.min + Number(cell.dataset.coordinate));
    const status = dialColumnHistoryStatus(game, column);
    cells.forEach(cell => {
      for (const type of ["straight", "boxed", "side-a", "side-b", "played", "fresh"]) {
        cell.classList.remove("column-" + type);
      }
      cell.dataset.columnStatus = status.type;
      if (isAllOrNothing) cell.classList.add("column-" + status.type);
    });

    cells.forEach((cell, positionIndex) => {
      if (!cell.dataset.columnBaseTitle) cell.dataset.columnBaseTitle = cell.title;
      let marker = cell.querySelector(".dial-column-status");
      if (!marker) {
        marker = document.createElement("small");
        marker.className = "dial-column-status";
        cell.insertBefore(marker, cell.firstChild);
      }
      marker.className = "dial-column-status " + status.type;
      marker.textContent = status.label;
      marker.title = status.title;
      cell.title = status.title + " · position " + (positionIndex + 1) + " · " + cell.dataset.columnBaseTitle;
    });
  }
}

function attachDialMainRowScrollSync(game) {
  const host = document.getElementById("dialContent");
  if (!host) return;
  const strips = Array.from(host.querySelectorAll(".dial-scroll-strip[data-position]"));
  const scrollbar = host.querySelector("#dialSharedScrollbar");
  if (!scrollbar || !strips.length) return;

  const spacer = scrollbar.querySelector(".dial-shared-scrollbar-spacer");
  const mainWidth = Math.max(...strips
    .filter(strip => Number(strip.dataset.position) < game.config.count)
    .map(strip => strip.scrollWidth));
  if (spacer && mainWidth > 0) spacer.style.width = mainWidth + "px";

  let lastScrollLeft = -1;
  scrollbar.addEventListener("scroll", () => {
    const nextLeft = scrollbar.scrollLeft;
    if (nextLeft !== lastScrollLeft) {
      lastScrollLeft = nextLeft;
      strips.forEach(strip => {
        if (strip.scrollLeft !== nextLeft) strip.scrollLeft = nextLeft;
      });
    }
    updateDialColumnStatuses();
  }, { passive: true });

  strips.forEach(strip => { strip.scrollLeft = scrollbar.scrollLeft; });
}

function orderRotationFor(position) {
  return state.orderRotations[String(position)] || 0;
}

function setOrderStripTransform(strip) {
  const length = Number(strip.dataset.length) || 1;
  const shift = dialShift(length, orderRotationFor(Number(strip.dataset.position)));
  strip.style.transform = `translateX(${-(length + shift) * 36}px)`;
}

function paintOrderStrip(strip) {
  const length = Number(strip.dataset.length) || 1;
  const position = Number(strip.dataset.position);
  const shiftIndex = (((Math.round(orderRotationFor(position) / 36) % length) + length) % length);
  const byCoordinate = new Map(Array.from(strip.children, cell => [Number(cell.dataset.coordinate), cell]));
  for (let index = 0; index < length; index++) {
    const cell = byCoordinate.get((index + shiftIndex) % length);
    if (cell) strip.appendChild(cell);
  }
}

function animateOrderDialRow(position, direction) {
  const key = String(position);
  const strip = document.querySelector(`#slideContent .order-strip[data-position="${position}"]`);
  if (!strip) return;
  if (state.orderAnimations[key] != null) cancelAnimationFrame(state.orderAnimations[key]);
  const start = orderRotationFor(position);
  const target = direction === 0 ? (Number(strip.dataset.auto) || 0) : start + direction * 36;
  const began = performance.now();
  const duration = 420;
  const frame = now => {
    const progress = Math.min(1, (now - began) / duration);
    const eased = progress * progress * (3 - 2 * progress);
    state.orderRotations[key] = start + (target - start) * eased;
    paintOrderStrip(strip);
    if (progress < 1) state.orderAnimations[key] = requestAnimationFrame(frame);
    else {
      state.orderRotations[key] = target;
      state.orderAnimations[key] = null;
      paintOrderStrip(strip);
    }
  };
  state.orderAnimations[key] = requestAnimationFrame(frame);
}

function weekStartIso(dateText) {
  const [year, month, day] = dateText.split("-").map(Number);
  const date = new Date(year, month - 1, day);
  const weekday = date.getDay();
  date.setDate(date.getDate() - ((weekday + 6) % 7));
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

function mondayOfToday() {
  const today = new Date();
  today.setDate(today.getDate() - ((today.getDay() + 6) % 7));
  return `${today.getFullYear()}-${pad2(today.getMonth() + 1)}-${pad2(today.getDate())}`;
}

function scheduleWorkWeekRollover() {
  if (workWeekRolloverTimer != null) clearTimeout(workWeekRolloverTimer);
  const now = new Date();
  const daysUntilMonday = (8 - now.getDay()) % 7 || 7;
  const nextMonday = new Date(now.getFullYear(), now.getMonth(), now.getDate() + daysUntilMonday, 0, 0, 0, 100);
  const delay = Math.max(1, nextMonday.getTime() - now.getTime());
  workWeekRolloverTimer = window.setTimeout(() => {
    const game = currentGame();
    if (game?.draws.length && state.selectedIndex === game.draws.length - 1) {
      state.orderModel = null;
      state.alignmentIndex = 0n;
      if (state.feature === "templates") renderSlideGroup();
    }
    scheduleWorkWeekRollover();
  }, delay);
}

function eligibleSourceIndices(game, cutoff = null, limit = 24) {
  const recent = [];
  const uniqueCombos = new Set();
  for (let index = game.draws.length - 1; index >= 0; index--) {
    const draw = game.draws[index];
    if ((cutoff && draw.date >= cutoff) || draw.numbers.length !== game.config.count) continue;
    const [year, month, day] = draw.date.split("-").map(Number);
    if (new Date(year, month - 1, day).getDay() === 0) continue;
    if (!allowsRepeatedMainNumbers(game.config) && new Set(draw.numbers).size !== draw.numbers.length) continue;
    const comboKey = [...draw.numbers].sort((a, b) => a - b).join(",");
    if (uniqueCombos.has(comboKey)) continue;
    uniqueCombos.add(comboKey);
    recent.push({ draw, index });
    if (recent.length >= limit) break;
  }
  return recent.reverse();
}

function minimumCoordinateAssignment(costs) {
  const n = costs.length;
  const u = Array(n + 1).fill(0n);
  const v = Array(n + 1).fill(0n);
  const p = Array(n + 1).fill(0);
  const way = Array(n + 1).fill(0);

  for (let i = 1; i <= n; i++) {
    p[0] = i;
    let j0 = 0;
    const minv = Array(n + 1).fill(null);
    const used = Array(n + 1).fill(false);
    do {
      used[j0] = true;
      const i0 = p[j0];
      let delta = null;
      let j1 = -1;
      for (let j = 1; j <= n; j++) {
        if (used[j]) continue;
        const cost = costs[i0 - 1][j - 1];
        if (cost != null) {
          const current = cost - u[i0] - v[j];
          if (minv[j] == null || current < minv[j]) {
            minv[j] = current;
            way[j] = j0;
          }
        }
        if (minv[j] != null && (delta == null || minv[j] < delta)) {
          delta = minv[j];
          j1 = j;
        }
      }
      if (delta == null || j1 < 0) return null;
      for (let j = 0; j <= n; j++) {
        if (used[j]) {
          u[p[j]] += delta;
          v[j] -= delta;
        } else if (minv[j] != null) {
          minv[j] -= delta;
        }
      }
      j0 = j1;
    } while (p[j0] !== 0);

    do {
      const j1 = way[j0];
      p[j0] = p[j1];
      j0 = j1;
    } while (j0 !== 0);
  }

  const assignment = Array(n).fill(-1);
  for (let j = 1; j <= n; j++) if (p[j]) assignment[p[j] - 1] = j - 1;
  if (assignment.some((column, row) => column < 0 || costs[row][column] == null)) return null;
  return assignment;
}

function actualAlignmentForDraw(game, drawIndex) {
  const draw = game.draws[drawIndex];
  if (!draw || draw.numbers.length !== game.config.count) return null;
  const sourceInfo = orderSourceForDraw(game, drawIndex);
  const source = sourceInfo.source;
  const poolSize = source.length;
  const cacheKey = `${game.config.key}:${drawIndex}:${sourceInfo.startDate || "no-start"}:${sourceInfo.endDate || "no-end"}`;
  if (state.actualAlignmentCache.has(cacheKey)) return state.actualAlignmentCache.get(cacheKey);

  let result = null;
  if (poolSize) {
    const poolValues = Array.from({ length: game.config.count }, (_, position) => source.map(item => item.draw.numbers[position] ?? null));
    const count = draw.numbers.length;
    const base = BigInt(poolSize);
    const stepWeight = base ** BigInt(count);
    const placeWeights = Array(count).fill(1n);
    for (let position = count - 2; position >= 0; position--) placeWeights[position] = placeWeights[position + 1] * base;
    const coordinateByValue = poolValues.map(row => {
      const coordinates = new Map();
      row.forEach((value, poolIndex) => {
        if (value == null) return;
        const coordinate = poolSize - 1 - poolIndex;
        const prior = coordinates.get(value);
        if (prior == null || coordinate < prior) coordinates.set(value, coordinate);
      });
      return coordinates;
    });
    const costs = coordinateByValue.map((coordinates, position) => draw.numbers.map(value => {
      const coordinate = coordinates.get(value);
      if (coordinate == null) return null;
      return BigInt(coordinate) * stepWeight + BigInt(coordinate) * placeWeights[position];
    }));
    const assignment = minimumCoordinateAssignment(costs);
    if (assignment) {
      result = assignment.map((comboIndex, position) => coordinateByValue[position].get(draw.numbers[comboIndex]));
    }
  }
  state.actualAlignmentCache.set(cacheKey, result);
  return result;
}

function workingWeekSessionRanges(game, source, cutoff) {
  const relevantWeeks = new Set(source.map(item => weekStartIso(item.draw.date)));
  const ranges = new Map();
  for (const draw of game.draws) {
    if (draw.date >= cutoff || draw.numbers.length !== game.config.count) continue;
    const week = weekStartIso(draw.date);
    if (!relevantWeeks.has(week)) continue;
    const [year, month, day] = draw.date.split("-").map(Number);
    if (new Date(year, month - 1, day).getDay() === 0) continue;
    if (!allowsRepeatedMainNumbers(game.config) && new Set(draw.numbers).size !== draw.numbers.length) continue;
    const range = ranges.get(week);
    if (range) range.last = draw;
    else ranges.set(week, { first: draw, last: draw });
  }
  return ranges;
}

const THREE_DAY_POOL_GAME_KEYS = new Set(["pick3", "daily4", "allornothing"]);

const WORKING_GROUND_DAYS = 3;

function calendarDateOffset(dateText, offsetDays) {
  const [year, month, day] = String(dateText || "").split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + offsetDays));
  return `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())}`;
}

function calendarDayBefore(dateText) {
  return calendarDateOffset(dateText, -1);
}

function lowerBoundDrawDate(draws, dateText) {
  let low = 0, high = draws.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (draws[middle].date < dateText) low = middle + 1;
    else high = middle;
  }
  return low;
}

function validPoolDraw(game, index) {
  const draw = game.draws[index];
  return draw.numbers.length === game.config.count
    && (allowsRepeatedMainNumbers(game.config) || new Set(draw.numbers).size === draw.numbers.length);
}

function drawIndicesForDate(game, dateText) {
  const start = lowerBoundDrawDate(game.draws, dateText);
  const stop = lowerBoundDrawDate(game.draws, calendarDateOffset(dateText, 1));
  const rows = [];
  for (let index = start; index < stop; index++) {
    if (validPoolDraw(game, index)) rows.push({ draw: game.draws[index], index });
  }
  return rows;
}

function numberCoverage(game, source) {
  const found = new Set();
  for (const item of source) {
    for (const number of item.draw.numbers) {
      if (number >= game.config.min && number <= game.config.max) found.add(number);
    }
  }
  const total = game.config.max - game.config.min + 1;
  const missing = [];
  for (let number = game.config.min; number <= game.config.max; number++) {
    if (!found.has(number)) missing.push(number);
  }
  return { covered: total - missing.length, total, missing, complete: missing.length === 0 };
}

function coveragePoolSource(game, targetDate) {
  let source = [];
  let startDate = "";
  const endDate = calendarDayBefore(targetDate);

  if (THREE_DAY_POOL_GAME_KEYS.has(game.config.key)) {
    const minimumStartDate = calendarDateOffset(targetDate, -WORKING_GROUND_DAYS);
    let dateIndex = lowerBoundDrawDate(game.draws, targetDate) - 1;
    while (dateIndex >= 0) {
      const dateText = game.draws[dateIndex].date;
      const coverage = numberCoverage(game, source);
      if (dateText < minimumStartDate && source.length && coverage.complete) break;
      const dayRows = drawIndicesForDate(game, dateText);
      if (dayRows.length) source.unshift(...dayRows);
      startDate = dateText;
      dateIndex = lowerBoundDrawDate(game.draws, dateText) - 1;
    }
  } else {
    const allUnique = eligibleSourceIndices(game, targetDate, Math.max(1, game.draws.length));
    if (allUnique.length) {
      const firstRecentIndex = Math.max(0, allUnique.length - 24);
      let boundaryDate = allUnique[firstRecentIndex].draw.date;
      source = allUnique.filter(item => item.draw.date >= boundaryDate);
      let coverage = numberCoverage(game, source);
      let cursor = firstRecentIndex - 1;
      while (cursor >= 0 && allUnique[cursor].draw.date >= boundaryDate) cursor--;
      while (!coverage.complete && cursor >= 0) {
        const dateText = allUnique[cursor].draw.date;
        const dayRows = [];
        while (cursor >= 0 && allUnique[cursor].draw.date === dateText) {
          dayRows.unshift(allUnique[cursor]);
          cursor--;
        }
        source.unshift(...dayRows);
        boundaryDate = dateText;
        coverage = numberCoverage(game, source);
      }
      startDate = boundaryDate;
    }
  }

  const coverage = numberCoverage(game, source);
  const sourceDates = [...new Set(source.map(item => item.draw.date))];
  return {
    source,
    startDate: sourceDates[0] || startDate,
    endDate: sourceDates.at(-1) || endDate,
    sourceDates,
    coverage,
    cutoff: targetDate,
  };
}

function workingGroundNote(sourceInfo) {
  if (!sourceInfo.source.length) return "No earlier complete drawings are available for this working ground.";
  const start = sourceInfo.startDate || sourceInfo.source[0].draw.date;
  const end = sourceInfo.endDate || sourceInfo.source[sourceInfo.source.length - 1].draw.date;
  const coverage = sourceInfo.coverage;
  const status = coverage.complete
    ? "All " + coverage.total + " main play numbers covered."
    : "Coverage " + coverage.covered + "/" + coverage.total + "; still missing: " + coverage.missing.join(", ") + ".";
  return "Working ground: " + sourceInfo.source.length + " drawings from " + start + " through " + end + ". " + status;
}
function orderSourceForDraw(game, drawIndex) {
  const target = game.draws[drawIndex];
  return coveragePoolSource(game, target.date);
}

function makeOrderModel(game) {
  const target = game.draws[state.selectedIndex];
  if (!target || target.numbers.length !== game.config.count) return { error: "This draw does not contain the current number of main positions." };
  const sourceInfo = orderSourceForDraw(game, state.selectedIndex);
  const source = sourceInfo.source;
  const poolSize = source.length;
  if (!poolSize) return { error: "No earlier complete drawings are available for this working ground." };
  const sourceNote = workingGroundNote(sourceInfo);
  const poolValues = Array.from({ length: game.config.count }, (_, position) => source.map(item => item.draw.numbers[position] ?? null));
  const values = [...new Set(target.numbers)];
  const valueIndex = new Map(values.map((value, index) => [value, index]));
  const startCounts = values.map(value => target.numbers.filter(item => item === value).length);
  const rowOptions = poolValues.map((row, position) => row.flatMap((value, poolIndex) => valueIndex.has(value) ? [{ poolIndex, value, slot: valueIndex.get(value), position }] : []));
  const memo = new Map();
  function countFrom(rowIndex, remaining) {
    const key = `${rowIndex}|${remaining.join(",")}`;
    if (memo.has(key)) return memo.get(key);
    let total = 0n;
    if (rowIndex === rowOptions.length) total = remaining.every(amount => amount === 0) ? 1n : 0n;
    else {
      for (const option of rowOptions[rowIndex]) {
        if (remaining[option.slot] <= 0) continue;
        const next = remaining.slice(); next[option.slot]--;
        total += countFrom(rowIndex + 1, next);
      }
    }
    memo.set(key, total);
    return total;
  }
  const total = countFrom(0, startCounts);
  function offsetsFor(rank) {
    const offsets = [];
    let remaining = startCounts.slice();
    let choice = rank;
    for (let rowIndex = 0; rowIndex < rowOptions.length; rowIndex++) {
      let found = false;
      const options = rowOptions[rowIndex];
      for (let i = options.length - 1; i >= 0; i--) {
        const option = options[i];
        if (remaining[option.slot] <= 0) continue;
        const next = remaining.slice(); next[option.slot]--;
        const branch = memo.get(`${rowIndex + 1}|${next.join(",")}`) || 0n;
        if (choice < branch) {
          offsets.push(poolSize - 1 - option.poolIndex);
          remaining = next;
          found = true;
          break;
        }
        choice -= branch;
      }
      if (!found) return null;
    }
    return offsets;
  }
  const latestPrior = [...game.draws.slice(0, state.selectedIndex)].reverse().find(draw => draw.family.join(",") === target.family.join(","));
  let slideTypes = null;
  if (allowsRepeatedMainNumbers(game.config) && total <= 500000n) {
    slideTypes = { actual: [], boxed: [] };
    const seenOrdered = new Set(game.draws.map(draw => draw.numbers.join(",")));
    for (let rank = 0n; rank < total; rank++) {
      const rankOffsets = offsetsFor(rank);
      if (!rankOffsets) continue;
      const aligned = rankOffsets.map((coordinate, position) => poolValues[position][poolSize - 1 - coordinate]);
      slideTypes[seenOrdered.has(aligned.join(",")) ? "actual" : "boxed"].push(rank);
    }
  }
  return { source, sourceNote, poolSize, poolValues, rowOptions, total, offsetsFor, latestPrior, cutoff: sourceInfo.cutoff || sourceInfo.sourceDate, sourceInfo, slideTypes };
}

function slideModeFor(game) {
  return allowsRepeatedMainNumbers(game.config) ? (state.slideMode || "all") : "all";
}

function slidePositionFor(game, model) {
  const mode = slideModeFor(game);
  const ranks = mode === "all" ? null : model.slideTypes?.[mode];
  if (mode === "all" || !ranks) {
    const count = model.total;
    const index = count ? state.alignmentIndex % count : 0n;
    return { mode: mode === "all" ? "all" : "all", count, index, rank: index };
  }
  const count = BigInt(ranks.length);
  const index = count ? state.alignmentIndex % count : 0n;
  const rank = count ? ranks[Number(index)] : 0n;
  return { mode, count, index, rank };
}

function renderSlideGroup() {
  const game = currentGame();
  const isTemplates = state.feature === "templates";
  featureContent.innerHTML = `
    <section class="panel">
      <h3>${isTemplates ? "Coordinate templates" : "Slide by order"}</h3>
      <p class="panel-note">${isTemplates ? "Inspect the most frequent low-step coordinate templates and their next-pool combos." : "Slide through historical matches using the selected drawing pool and its coordinate scale."}</p>
      <div id="slideContent"></div>
    </section>`;
  if (isTemplates) renderTemplates(game);
  else renderOrder(game);
}

function animateOrderRows(fromOffsets) {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const poolSize = state.orderModel?.poolSize || 24;
  const cells = featureContent.querySelectorAll(".pool-matrix td.active[data-pool-position]");
  cells.forEach(cell => {
    const position = Number(cell.dataset.poolPosition);
    const fromIndex = poolSize - 1 - fromOffsets[position];
    const toIndex = Number(cell.dataset.poolIndex);
    let circularDistance = fromIndex - toIndex;
    if (circularDistance > poolSize / 2) circularDistance -= poolSize;
    if (circularDistance < -poolSize / 2) circularDistance += poolSize;
    if (circularDistance === 0) return;
    const columnWidth = cell.getBoundingClientRect().width || 84;
    cell.animate(
      [
        { transform: `translateX(${circularDistance * columnWidth}px)`, opacity: 0.62 },
        { transform: "translateX(0)", opacity: 1 },
      ],
      { duration: 520, easing: "cubic-bezier(.22,.8,.25,1)" },
    );
  });
}

function renderOrder(game) {
  const host = document.getElementById("slideContent");
  if (!host) return;
  const model = state.orderModel || (state.orderModel = makeOrderModel(game));
  const draw = selectedDraw(game);
  const sourceSummary = model.sourceNote || (model.source ? `${model.source.length} pooled draws` : "");
  if (model.error) {
    host.innerHTML = `${drawControls(game)}<div class="empty">${esc(model.error)}</div>`;
    return;
  }
  const slide = slidePositionFor(game, model);
  const alignmentAvailable = slide.count > 0n;
  state.alignmentIndex = alignmentAvailable ? slide.index : 0n;
  const offsets = alignmentAvailable ? model.offsetsFor(slide.rank) : null;
  const aligned = offsets ? offsets.map((coordinate, position) => {
    const poolIndex = model.poolSize - 1 - coordinate;
    return model.poolValues[position][poolIndex];
  }) : [];
  const alignedCombo = aligned.length ? formatCombo(game, aligned) : "No complete match";
  const actualCoordinates = actualAlignmentForDraw(game, state.selectedIndex);
  const actualCoordinatesText = actualCoordinates
    ? coordinateMapText(actualCoordinates)
    : "No complete alignment is available from this drawing pool.";
  const actualFamilyCountText = allowsRepeatedMainNumbers(game.config)
    ? `Same-family draws through this actual, in any order and including this draw: ${draw.familyDrawCount}.`
    : "";
  const slidingCoordinatesText = offsets ? coordinateMapText(offsets) : "No complete alignment.";
  const slideKey = `${slide.mode}:${slide.index}`;
  if (state.orderSlideKey !== slideKey) {
    state.orderSlideKey = slideKey;
    state.orderRotations = {};
    for (const id of Object.values(state.orderAnimations)) cancelAnimationFrame(id);
    state.orderAnimations = {};
  }
  const orderSource = model.source.slice().reverse();
  const poolSize = model.poolSize;
  const positionCount = model.poolValues.length;
  const orderRows = positionCount ? model.poolValues.map((values, position) => {
    const pool = values.slice().reverse();
    const length = Math.max(pool.length, 1);
    const key = String(position);
    const hasRotation = Object.prototype.hasOwnProperty.call(state.orderRotations, key);
    const targetCoordinate = state.orderAlignActual
      ? (actualCoordinates?.[position] ?? offsets?.[position] ?? 0)
      : (offsets?.[position] ?? actualCoordinates?.[position] ?? 0);
    const autoRotation = (((targetCoordinate % length) + length) % length) * 36;
    if (!hasRotation) state.orderRotations[key] = autoRotation;
    const shiftIndex = (((Math.round(orderRotationFor(position) / 36) % length) + length) % length);
    const cells = Array.from({ length }, (_, index) => {
      const coordinate = (index + shiftIndex) % length;
      const value = pool[coordinate];
      const sourceItem = orderSource[coordinate];
      const use = sourceItem?.draw ? { date: sourceItem.draw.date, session: sourceItem.draw.originalSession || "draw" } : null;
      const isAnchor = actualCoordinates?.[position] === coordinate;
      const isSlide = offsets?.[position] === coordinate;
      const classes = [isAnchor ? "anchor" : "", isSlide ? "slide-active" : "", value != null && value === aligned[position] ? "exact" : "", dialSessionClass(use)].filter(Boolean).join(" ");
      return `<div class="dial-cell order-cell ${classes}" data-coordinate="${coordinate}" title="Coor ${coordinate} · P${position + 1}${isAnchor ? " · actual" : ""}${isSlide ? " · aligned" : ""} · ${esc(dialUseText(use))}"><small>C${coordinate}</small><b>${value == null ? "—" : pad2(value)}</b><small class="dial-use ${dialSessionClass(use)}">${dialUseText(use, true)}</small></div>`;
    }).join("");
    return `<div class="dial-strip-wrap order-strip-wrap"><div class="dial-strip-label"><b>P${position + 1}</b><small>${aligned[position] == null ? "—" : pad2(aligned[position])}</small><span class="dial-shift-bar"><button type="button" class="order-shift-btn" data-order-position="${position}" data-order-dir="-1" title="Shift left">‹</button><button type="button" class="order-shift-btn" data-order-position="${position}" data-order-dir="1" title="Shift right">›</button><button type="button" class="order-shift-btn" data-order-position="${position}" data-order-dir="0" title="Reset row">↺</button></span></div><div class="order-strip dial-strip" data-position="${position}" data-length="${length}" data-auto="${autoRotation}">${cells}</div></div>`;
  }).join("") : "";
  const slideModeButtons = allowsRepeatedMainNumbers(game.config)
    ? ["all", "actual", "boxed"].map(mode => `<button type="button" class="button slide-mode-button${slide.mode === mode ? " active" : ""}" data-slide-mode="${mode}">${mode === "all" ? "All" : mode === "actual" ? "Actual" : "Boxed"}</button>`).join("")
    : "";
  const slideCountText = slide.count
    ? `${(slide.index + 1n).toLocaleString()} of ${slide.count.toLocaleString()} ${slide.mode === "all" ? "alignments" : `${slide.mode} slidings`}`
    : "No complete alignment";
  host.innerHTML = `
    ${drawControls(game)}
    <p class="summary-line">${esc(sourceSummary)} · rows show the numbers from the applicable source date, with dial-style shift bars; green = actual alignment, highlighted = current sliding; coordinate 0 is newest.</p>
    ${sessionLegendHTML()}
    <div class="draw-focus actual-coordinates"><div><strong>Actual alignment coordinates</strong><span>Actual combo ${esc(draw.combo)} · ${esc(dayOfWeekName(draw.date))} · ${esc(draw.date)} · ${esc(sessionLabel(draw))}</span><div class="candidate-coordinates">${esc(actualCoordinatesText)}</div>${actualFamilyCountText ? `<small class="muted">${esc(actualFamilyCountText)}</small>` : ""}</div></div>
    <div class="toolbar">${slideModeButtons}<button class="button" data-action="alignment-first" ${!alignmentAvailable ? "disabled" : ""}>First alignment</button><button class="button" data-action="alignment-prev" ${!alignmentAvailable ? "disabled" : ""}>Previous sliding</button><span class="pill">${slideCountText}</span><button class="button primary" data-action="alignment-next" ${!alignmentAvailable ? "disabled" : ""}>Next sliding</button></div>
    <div class="draw-focus"><div><strong>Actual combo ${esc(draw.combo)}</strong><span>Aligned combo ${esc(alignedCombo)} · ${esc(dayOfWeekName(draw.date))} · ${esc(draw.date)} · ${esc(sessionLabel(draw))}</span><div class="candidate-coordinates">${esc(slidingCoordinatesText)}</div></div></div>
    ${orderRows}`;
}

function factorial(number) {
  let result = 1n;
  for (let value = 2; value <= number; value++) result *= BigInt(value);
  return result;
}

function permutationCount(counts) {
  const length = counts.reduce((sum, value) => sum + value, 0);
  let ways = factorial(length);
  for (const count of counts) ways /= factorial(count);
  return ways;
}

function permutationRank(values) {
  const sorted = [...new Set(values)].sort((a, b) => a - b);
  const counts = sorted.map(value => values.filter(item => item === value).length);
  let rank = 0n;
  for (const value of values) {
    for (let index = 0; index < sorted.length; index++) {
      if (sorted[index] >= value) break;
      if (!counts[index]) continue;
      counts[index]--;
      rank += permutationCount(counts);
      counts[index]++;
    }
    counts[sorted.indexOf(value)]--;
  }
  return { sorted, counts: sorted.map(value => values.filter(item => item === value).length), rank };
}

function permutationAtRank(sorted, initialCounts, rank) {
  const counts = initialCounts.slice();
  const result = [];
  let residual = rank;
  for (let slot = 0; slot < initialCounts.reduce((sum, count) => sum + count, 0); slot++) {
    for (let index = 0; index < sorted.length; index++) {
      if (!counts[index]) continue;
      counts[index]--;
      const ways = permutationCount(counts);
      if (residual < ways) { result.push(sorted[index]); break; }
      residual -= ways;
      counts[index]++;
    }
  }
  return result;
}

function latestCoordinatePool(game) {
  const draw = selectedDraw(game);
  const sourceInfo = draw
    ? coveragePoolSource(game, draw.date)
    : { source: [], startDate: "", endDate: "", sourceDates: [], coverage: numberCoverage(game, []) };
  const recent = sourceInfo.source.slice().reverse();
  return {
    recent,
    sourceInfo,
    values: Array.from({ length: game.config.count }, (_, position) => recent.map(item => item.draw.numbers[position] ?? null)),
  };
}

function comboAtTemplate(pool, coords) {
  if (!coords || coords.some((coordinate, position) => coordinate >= pool.values[position].length || pool.values[position][coordinate] == null)) return null;
  return coords.map((coordinate, position) => pool.values[position][coordinate]);
}

function comboKey(numbers) {
  return numbers ? [...numbers].sort((a, b) => a - b).join(",") : "";
}

function mateColumnComboKeys(game, numbers) {
  if (!numbers || numbers.length !== game.config.count) return [];
  const minimum = game.config.min;
  const rangeSize = game.config.max - minimum + 1;
  const keys = new Set();
  const numberSet = new Set(numbers);

  // Column zero is the actual. Each following shared column shifts every
  // position row by the same amount, producing one complete mate combo.
  for (let column = 0; column < rangeSize; column++) {
    const mate = numbers.map(value => minimum + (((value - minimum + column) % rangeSize + rangeSize) % rangeSize));
    if (!allowsRepeatedMainNumbers(game.config) && new Set(mate).size !== mate.length) continue;
    keys.add(comboKey(mate));
    if (game.config.key === "allornothing") {
      const opposite = Array.from({ length: rangeSize }, (_, index) => minimum + index)
        .filter(value => !new Set(mate).has(value));
      if (opposite.length === game.config.count) keys.add(comboKey(opposite));
    }
  }
  if (game.config.key === "allornothing" && numberSet.size === game.config.count) {
    const opposite = Array.from({ length: rangeSize }, (_, index) => minimum + index)
      .filter(value => !numberSet.has(value));
    if (opposite.length === game.config.count) keys.add(comboKey(opposite));
  }
  return [...keys];
}

function comboHitInfo(game, numbers) {
  if (!numbers || numbers.length !== game.config.count) return null;
  const key = numbers.join(",");
  const family = comboKey(numbers);
  const info = { actualCount: 0, boxedCount: 0, lastActual: "", lastBoxed: "" };
  for (const draw of game.draws) {
    if (!draw.numbers || draw.numbers.length !== game.config.count) continue;
    if (comboKey(draw.numbers) !== family) continue;
    if (draw.numbers.join(",") === key) {
      info.actualCount += 1;
      if (draw.date > info.lastActual) info.lastActual = draw.date;
    } else {
      info.boxedCount += 1;
      if (draw.date > info.lastBoxed) info.lastBoxed = draw.date;
    }
  }
  return info;
}

function latestFullComboMatch(game, numbers) {
  if (!numbers || numbers.length !== game.config.count) return null;
  const key = comboKey(numbers);
  let latest = null;
  for (const draw of game.draws) {
    if (!draw.numbers || draw.numbers.length !== game.config.count) continue;
    if (comboKey(draw.numbers) !== key) continue;
    latest = {
      date: draw.date,
      session: draw.originalSession || "draw",
      type: draw.numbers.join(",") === numbers.join(",") ? "Straight" : "Boxed",
      combo: draw.combo,
    };
  }
  return latest;
}

function playableMatchMarkup(game, numbers) {
  const match = latestFullComboMatch(game, numbers);
  if (!match) return '<span class="hit-badge hit-new" title="No complete historical drawing matched this combination.">No prior full-combo match</span>';
  return '<span class="hit-badge hit-actual" title="Latest complete match: ' + esc(match.combo) + ' · ' + esc(match.date) + ' · ' + esc(sessionLabel({ originalSession: match.session })) + '">Latest ' + esc(match.type) + ' · ' + esc(match.date) + ' · ' + esc(sessionLabel({ originalSession: match.session })) + '</span>';
}

function comboHitBadge(game, numbers) {
  const info = comboHitInfo(game, numbers);
  if (!info) return "";
  const times = count => `${count.toLocaleString()} time${count === 1 ? "" : "s"}`;
  if (info.actualCount) {
    const boxedTitle = info.boxedCount ? `; same digits in other orders appeared ${times(info.boxedCount)}; last ${esc(info.lastBoxed)}` : "";
    const boxedLabel = info.boxedCount ? ` <small>+${info.boxedCount.toLocaleString()} boxed</small>` : "";
    return `<span class="hit-badge hit-actual" title="Exact ordered combo appeared ${times(info.actualCount)}; last ${esc(info.lastActual)}${boxedTitle}">Actual ${info.actualCount.toLocaleString()}× · ${esc(info.lastActual.slice(5))}${boxedLabel}</span>`;
  }
  if (info.boxedCount) {
    return `<span class="hit-badge hit-boxed" title="Same digits in any order appeared ${times(info.boxedCount)}; last ${esc(info.lastBoxed)}">Boxed ${info.boxedCount.toLocaleString()}× · ${esc(info.lastBoxed.slice(5))}</span>`;
  }
  return `<span class="hit-badge hit-new" title="This combo has not appeared in the loaded draw history.">No prior hit</span>`;
}

function repeatExclusions(game) {
  if (allowsRepeatedMainNumbers(game.config)) {
    const selected = selectedDraw(game);
    return new Set(selected ? [comboKey(selected.numbers)] : []);
  }
  const cached = state.historicalComboExclusions.get(game.config.key);
  if (cached) return cached;
  const excluded = new Set();
  for (const draw of game.draws) {
    if (draw.numbers.length !== game.config.count || new Set(draw.numbers).size !== draw.numbers.length) continue;
    for (const key of mateColumnComboKeys(game, draw.numbers)) excluded.add(key);
  }
  state.historicalComboExclusions.set(game.config.key, excluded);
  return excluded;
}

function repeatPolicyNote(game) {
  const specialNote = game.config.special ? " Special balls are not part of the check." : "";
  if (allowsRepeatedMainNumbers(game.config)) {
    return `Pick 3 and Daily 4 can repeat past combos; the selected actual combo is skipped so it is not shown as its own next combo.${specialNote}`;
  }
  if (game.config.key === "allornothing") {
    return "Do Not Replay includes each historical actual, every mate column, and the complement of each complete 12-number column." + specialNote;
  }
  return "Do Not Replay includes each historical actual and every mate column, regardless of number order." + specialNote;
}

function isNewAssumption(game, numbers, excludedCombos) {
  return Boolean(numbers)
    && numbers.length === game.config.count
    && (allowsRepeatedMainNumbers(game.config) || new Set(numbers).size === numbers.length)
    && !excludedCombos.has(comboKey(numbers));
}

function findPlayableLegalCombo(game, excludedCombos) {
  const minimum = game.config.min;
  const rangeSize = game.config.max - minimum + 1;
  const count = game.config.count;
  if (count > rangeSize) return null;

  let seed = (state.selectedIndex + 1) >>> 0;
  for (const character of game.config.key) seed = (Math.imul(seed, 31) + character.charCodeAt(0)) >>> 0;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  // Deterministic samples find an open legal combo quickly even with a large DNR set.
  for (let attempt = 0; attempt < 8192; attempt++) {
    const available = Array.from({ length: rangeSize }, (_, index) => minimum + index);
    for (let index = 0; index < count; index++) {
      const pick = index + Math.floor(random() * (rangeSize - index));
      [available[index], available[pick]] = [available[pick], available[index]];
    }
    const candidate = available.slice(0, count).sort((a, b) => a - b);
    if (isNewAssumption(game, candidate, excludedCombos)) return candidate;
  }

  // Exhaust the legal combination space if sampling does not find a playable combo.
  const indexes = Array.from({ length: count }, (_, index) => index);
  while (true) {
    const candidate = indexes.map(index => minimum + index);
    if (isNewAssumption(game, candidate, excludedCombos)) return candidate;
    let position = count - 1;
    while (position >= 0 && indexes[position] === rangeSize - count + position) position--;
    if (position < 0) break;
    indexes[position]++;
    for (let next = position + 1; next < count; next++) indexes[next] = indexes[next - 1] + 1;
  }
  return null;
}

function coordinateMapText(coordinates) {
  return coordinates.map((coordinate, position) => ({
    coordinate,
    position,
  }))
    .sort((left, right) => left.coordinate - right.coordinate || left.position - right.position)
    .map(({ coordinate, position }, index) => `${pad2(index + 1)}:Coor ${coordinate}| Pos ${position + 1}`)
    .join(" - ");
}

function findNextUnseenTemplate(game, pool, templates, startIndex, direction, excludedCombos) {
  if (!templates.length) return null;
  for (let offset = 0; offset < templates.length; offset++) {
    const index = (startIndex + direction * offset + templates.length * 2) % templates.length;
    const row = templates[index];
    const combo = comboAtTemplate(pool, row.coordinates);
    if (!isNewAssumption(game, combo, excludedCombos)) continue;
    return { index, combo, rank: permutationRank(row.coordinates).rank };
  }
  return null;
}

function findUnseenPermutation(game, pool, coordinates, excludedCombos, startRank, direction) {
  const permutation = permutationRank(coordinates);
  const total = permutationCount(permutation.counts);
  if (!total) return null;
  const first = ((startRank % total) + total) % total;
  const checks = Number(total < 4096n ? total : 4096n);
  for (let offset = 0; offset < checks; offset++) {
    const rank = (first + BigInt(direction * offset) + total) % total;
    const assignment = permutationAtRank(permutation.sorted, permutation.counts, rank);
    const combo = comboAtTemplate(pool, assignment);
    if (isNewAssumption(game, combo, excludedCombos)) return { rank, total, assignment, combo };
  }
  return null;
}

function renderComboFinder(game, results) {
  const config = game.config;
  const gameKey = config.key;
  const storedValues = state.comboFinderValues.get(gameKey);
  const values = Array.from({ length: config.count }, (_, index) => storedValues?.[index] ?? "");
  const inputs = values.map((value, index) =>
    '<label class="combo-finder-field"><span>P' + (index + 1) + '</span>'
    + '<input type="text" inputmode="numeric" pattern="[0-9]*" maxlength="' + String(config.max).length
    + '" class="combo-finder-input" data-combo-input="' + index + '" value="' + esc(value)
    + '" aria-label="Main number position ' + (index + 1) + '" placeholder="' + (index + 1) + '"></label>'
  ).join("");

  const result = state.comboFinderResults.get(gameKey);
  let resultMarkup = "";
  if (result) {
    if (result.message) {
      resultMarkup = '<div class="combo-finder-result not-found">' + esc(result.message) + '</div>';
    } else if (!result.found) {
      resultMarkup = '<div class="combo-finder-result not-found">No original seed batch contains '
        + esc(formatCombo(game, result.numbers)) + '.</div>';
    } else {
      const owner = result.owner;
      const root = results.roots.find(item => item.seedIndex === owner.seedIndex);
      const sourceText = owner.source === "SEED"
        ? "The entered combo is the original seed."
        : owner.source === "COMPLEMENT"
          ? "The entered combo is the complement of dial column " + owner.offset + "."
          : "The entered combo is dial column " + owner.offset + ".";
      resultMarkup = root
        ? '<div class="combo-finder-result found"><strong>Original seed found</strong>'
          + '<div class="candidate-value">' + esc(formatCombo(game, root.seedNumbers)) + '</div>'
          + '<span>Seed date ' + esc(root.seedDate) + ' · ' + esc(sourceText) + '</span>'
          + '<small>Entered combo: ' + esc(formatCombo(game, result.numbers)) + '</small></div>'
        : '<div class="combo-finder-result not-found">The seed owner is unavailable in this history result.</div>';
    }
  }

  return '<section class="panel combo-finder-panel"><h4>Combo Finder</h4>'
    + '<p class="panel-note">Enter ' + config.count + ' main numbers to find the earliest original seed whose sliding-dial batch contains that combo. Order does not matter. The extra/special ball is not included.</p>'
    + '<div class="combo-finder-grid">' + inputs + '</div>'
    + '<div class="toolbar"><button class="button primary" data-action="find-seed">Find seed</button>'
    + '<button class="button" data-action="clear-seed-search">Clear</button></div>'
    + resultMarkup + '</section>';
}

function renderTemplates(game) {
  const host = document.getElementById("slideContent");
  if (!host) return;
  const gameKey = game.config.key;
  const status = state.templateStatus.get(gameKey);
  const results = state.templateResults.get(gameKey);

  if (!status) {
    state.templateStatus.set(gameKey, "working");
    startTemplateWorker(game);
    host.innerHTML = drawControls(game) + '<p class="muted">Building seed batches from the actual main-number drawings…</p>';
    return;
  }
  if (status === "working") {
    const progress = state.templateStatus.get(gameKey + ":progress") || { done: 0, total: game.draws.length };
    const percent = progress.total ? Math.round(progress.done / progress.total * 100) : 0;
    host.innerHTML = drawControls(game)
      + '<h3>Sliding-dial seed templates</h3>'
      + '<p class="panel-note">Building one batch from each original actual drawing, using only its main-number dial rows.</p>'
      + '<progress class="progress" max="100" value="' + percent + '"></progress>'
      + '<p class="muted">' + progress.done.toLocaleString() + ' of ' + progress.total.toLocaleString() + ' actual drawings</p>';
    return;
  }
  if (status === "error" || !results) {
    host.innerHTML = drawControls(game) + '<div class="empty">Seed-template analysis could not finish. Reload the app and try again.</div>';
    return;
  }

  const selectedDraw = game.draws[state.selectedIndex];
  const rootIndex = results.seedRootIndices?.[state.selectedIndex] ?? state.selectedIndex;
  const root = results.roots.find(item => item.seedIndex === rootIndex);
  if (!selectedDraw || !root) {
    host.innerHTML = drawControls(game) + '<div class="empty">No valid main-number seed batch is available for this drawing.</div>';
    return;
  }

  const inherited = rootIndex !== state.selectedIndex;
  const seedText = formatCombo(game, root.seedNumbers);
  const selectedText = formatCombo(game, selectedDraw.numbers);
  const templates = root.templates || [];
  const query = (state.templateSearches.get(gameKey) || "").trim().toLowerCase();
  const filtered = templates.filter(item => [
    item.source, item.offset, formatCombo(game, item.numbers), item.matches,
    item.straightHits, item.boxedHits, item.sideAHits, item.sideBHits,
    item.firstHit, item.lastHit,
  ].join(" ").toLowerCase().includes(query));
  const pageSize = 50;
  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const page = Math.min(state.templatePages.get(gameKey) || 0, totalPages - 1);
  state.templatePages.set(gameKey, page);
  const visible = filtered.slice(page * pageSize, (page + 1) * pageSize);

  const hitBreakdown = item => {
    if (gameKey === "pick3" || gameKey === "daily4") return "STR " + item.straightHits + " · BOX " + item.boxedHits;
    if (gameKey === "allornothing") return "A " + item.sideAHits + " · B " + item.sideBHits;
    return item.matches + " hit" + (item.matches === 1 ? "" : "s");
  };
  const rows = visible.map(item => {
    const sourceLabel = item.source === "SEED"
      ? "Original seed"
      : item.source === "COMPLEMENT"
        ? "Complement · column " + item.offset
        : "Dial column " + item.offset;
    return '<tr><td>' + item.offset + '</td><td>' + esc(sourceLabel) + '</td>'
      + '<td class="number">' + esc(formatCombo(game, item.numbers)) + '</td>'
      + '<td>' + item.matches.toLocaleString() + '</td><td>' + esc(hitBreakdown(item)) + '</td>'
      + '<td>' + esc(item.firstHit || "—") + '</td><td>' + esc(item.lastHit || "—") + '</td></tr>';
  }).join("");

  const ownerNote = inherited
    ? "The selected drawing (" + selectedText + ") is already inside an earlier seed's dial batch. The original seed is kept first: " + seedText + " from " + root.seedDate + ". This drawing does not create a second batch."
    : "This selected actual drawing is the original seed for its batch: " + seedText + " from " + root.seedDate + ".";
  const matchRule = gameKey === "pick3" || gameKey === "daily4"
    ? "Straight and boxed history matches are counted separately."
    : gameKey === "allornothing"
      ? "Side A matches and complement Side B matches are counted separately."
      : "A match is the same main-number set, regardless of order.";
  const emptyText = templates.length
    ? "No matched templates fit this filter."
    : "No dial columns from this seed matched the loaded draw history.";

  host.innerHTML = [
    drawControls(game),
    renderComboFinder(game, results),
    '<h3>Sliding-dial seed templates</h3>',
    '<p class="panel-note">The actual drawing is the seed. Its main-number rows move together through the legal dial columns; special/extra balls are not part of a seed or template. A dial column becomes a template only when its main-number combo matches an actual drawing at any date in the loaded history. ' + esc(matchRule) + '</p>',
    '<div class="selected-actual"><small>Selected drawing · ' + esc(selectedDraw.date) + ' · ' + esc(sessionLabel(selectedDraw)) + '</small>',
    '<strong>' + (inherited ? "Original seed takes priority" : "Original seed") + '</strong>',
    '<div class="candidate-value">' + esc(seedText) + '</div><p>' + esc(ownerNote) + '</p>',
    '<small>' + root.batchSize.toLocaleString() + ' unique main-number combos in this seed batch · ' + templates.length.toLocaleString() + ' matched templates · ' + results.seedCount.toLocaleString() + ' original seed batches across the history</small></div>',
    '<div class="toolbar template-table-tools"><label for="templateSearch">Filter templates</label>',
    '<input id="templateSearch" type="search" value="' + esc(state.templateSearches.get(gameKey) || "") + '" placeholder="Combo, column, match count, or date" aria-label="Filter seed templates">',
    '<span class="muted">' + filtered.length.toLocaleString() + ' of ' + templates.length.toLocaleString() + ' matched templates</span></div>',
    '<div class="toolbar"><button class="button" data-action="template-prev-page" ' + (page <= 0 ? "disabled" : "") + '>Previous templates</button>',
    '<span class="muted">Page ' + (page + 1) + ' of ' + totalPages + '</span>',
    '<button class="button" data-action="template-next-page" ' + ((page + 1) * pageSize >= filtered.length ? "disabled" : "") + '>More templates</button></div>',
    '<div class="grid-scroll"><table class="coordinate-table"><thead><tr><th>Dial column</th><th>Created by</th><th>Main-number combo</th><th>History matches</th><th>Match type</th><th>First hit</th><th>Last hit</th></tr></thead>',
    '<tbody>' + (rows || '<tr><td colspan="7" class="empty">' + esc(emptyText) + '</td></tr>') + '</tbody></table></div>',
  ].join("");
}

function startTemplateWorker(game) {
  if (typeof Worker === "undefined") {
    state.templateStatus.set(game.config.key, "error");
    renderFeature();
    return;
  }
  if (state.workers.has(game.config.key)) return;
  const worker = new Worker("coordinate-worker.js?v=sliding-dial-only-8");
  state.workers.set(game.config.key, worker);
  worker.onmessage = event => {
    const message = event.data;
    if (message.key !== game.config.key) return;
    if (message.type === "progress") {
      state.templateStatus.set(`${message.key}:progress`, { done: message.done, total: message.total });
      if (state.gameKey === message.key && state.feature === "templates") renderFeature();
    } else if (message.type === "complete") {
      state.workers.delete(message.key);
      state.templateResults.set(message.key, message.result);
      state.templateStatus.set(message.key, "complete");
      state.templatePages.set(message.key, 0);
      state.selectedTemplate.delete(message.key);
      state.candidateRanks.delete(message.key);
      if (state.gameKey === message.key && state.feature === "templates") renderFeature();
    } else if (message.type === "error") {
      state.workers.delete(message.key);
      state.templateStatus.set(message.key, "error");
      if (state.gameKey === message.key && state.feature === "templates") renderFeature();
    }
  };
  worker.onerror = () => {
    state.workers.delete(game.config.key);
    state.templateStatus.set(game.config.key, "error");
    if (state.gameKey === game.config.key) renderFeature();
  };
  worker.postMessage({
    key: game.config.key,
    count: game.config.count,
    allowRepeats: allowsRepeatedMainNumbers(game.config),
    min: game.config.min,
    max: game.config.max,
    draws: game.draws.map(draw => ({ date: draw.date, numbers: draw.numbers })),
  });
}

function refreshVisible() {
  if (state.feature === "templates") renderSlideGroup();
  else renderFeature();
}

gameTabs.addEventListener("click", event => {
  const button = event.target.closest("[data-game]");
  if (!button || !state.games.has(button.dataset.game)) return;
  for (const id of Object.values(state.dialAnimations)) cancelAnimationFrame(id);
  for (const id of Object.values(state.orderAnimations)) cancelAnimationFrame(id);
  state.dialAnimations = {};
  state.orderAnimations = {};
  state.gameKey = button.dataset.game;
  state.historyStudy.offset = 0;
  state.historyStudy.subset = null;
  state.selectedIndex = Math.max(0, currentGame().draws.length - 1);
  state.queueMode = state.gameKey === "pick3" || state.gameKey === "daily4" ? "position" : "ending";
  state.sumFilter = "All";
  state.sumSearch = "";
  if (state.feature === "sumFamily" && !currentGame().derived.sumFamily) state.feature = "queues";
  if (state.feature === "special" && !currentGame().config.special) state.feature = "queues";
  state.historyPage = 0;
  state.orderModel = null;
  state.alignmentIndex = 0n;
  state.slideMode = "all";
  state.dialRotations = {};
  state.orderRotations = {};
  state.orderSlideKey = null;
  state.orderAlignActual = true;
  render();
});

featureTabs.addEventListener("click", event => {
  const button = event.target.closest("[data-feature]");
  if (!button) return;
  state.feature = button.dataset.feature;
  renderFeatureTabs();
  renderFeature();
});

featureContent.addEventListener("click", event => {
  const studyPage = event.target.closest("[data-study-page]");
  if (studyPage) {
    state.historyStudy.offset = Math.max(0, state.historyStudy.offset + Number(studyPage.dataset.studyPage) * 100);
    renderHistoryStudy();
    return;
  }
  const studySubset = event.target.closest("[data-study-subset]");
  if (studySubset) {
    state.historyStudy.subset = studySubset.dataset.studySubset.split(",").map(Number);
    state.historyStudy.offset = 0;
    renderHistoryStudy();
    return;
  }
  if (event.target.closest("[data-study-back]")) {
    state.historyStudy.subset = null;
    state.historyStudy.offset = 0;
    renderHistoryStudy();
    return;
  }
  const slideModeButton = event.target.closest("[data-slide-mode]");
  if (slideModeButton) {
    state.slideMode = slideModeButton.dataset.slideMode;
    state.alignmentIndex = 0n;
    renderSlideGroup();
    return;
  }
  const familySortButton = event.target.closest("[data-family-sort]");
  if (familySortButton) {
    const gameKey = currentGame().config.key;
    const sortKey = familySortButton.dataset.familySort;
    const current = state.familySorts.get(gameKey);
    state.familySorts.set(gameKey, {
      key: sortKey,
      direction: current?.key === sortKey ? -current.direction : (sortKey === "created" ? -1 : 1),
    });
    renderSlideGroup();
    return;
  }
  const familyFilter = event.target.closest("[data-family-filter]");
  if (familyFilter) {
    const gameKey = currentGame().config.key;
    state.templateSearches.set(gameKey, familyFilter.dataset.familyFilter);
    state.templatePages.set(gameKey, 0);
    renderSlideGroup();
    return;
  }
  const sortButton = event.target.closest("[data-template-sort]");
  if (sortButton) {
    const gameKey = currentGame().config.key;
    const key = sortButton.dataset.templateSort;
    const current = state.templateSorts.get(gameKey);
    state.templateSorts.set(gameKey, {
      key,
      direction: current?.key === key ? -current.direction : 1,
    });
    state.templatePages.set(gameKey, 0);
    renderSlideGroup();
    return;
  }
  const row = event.target.closest("[data-draw-index]");
  if (row) { setSelectedDraw(Number(row.dataset.drawIndex)); return; }
  const templateRow = event.target.closest("[data-template-index]");
  if (templateRow) {
    const gameKey = currentGame().config.key;
    const index = Number(templateRow.dataset.templateIndex);
    state.selectedTemplate.set(gameKey, index);
    const template = state.templateResults.get(gameKey)?.rows[index];
    if (template) state.candidateRanks.set(gameKey, permutationRank(template.coordinates).rank);
    state.candidateDirections.set(gameKey, 1);
    renderSlideGroup();
    return;
  }
  const orderButton = event.target.closest(".order-shift-btn");
  if (orderButton) { animateOrderDialRow(Number(orderButton.dataset.orderPosition), Number(orderButton.dataset.orderDir)); return; }
  const dialButton = event.target.closest(".dial-shift-btn");
  if (dialButton) { animateDialRow(Number(dialButton.dataset.dialPosition), Number(dialButton.dataset.dialDir)); return; }
  const diyColumn = event.target.closest("[data-diy-column]");
  if (diyColumn) {
    state.diyOffsets.set(currentGame().config.key, Number(diyColumn.dataset.diyColumn));
    updateDIYDial(currentGame());
    return;
  }
  const diyRemove = event.target.closest("[data-diy-remove]");
  if (diyRemove) {
    const key = currentGame().config.key;
    const saved = (state.diySavedCombos.get(key) || []).slice();
    saved.splice(Number(diyRemove.dataset.diyRemove), 1);
    state.diySavedCombos.set(key, saved);
    renderDIYSlidingDial();
    return;
  }
  const action = event.target.closest("[data-action]")?.dataset.action;
  if (!action) return;
  const game = currentGame();
  if (action === "seed-open-diy") {
    state.feature = "diy";
    renderFeatureTabs();
    renderFeature();
    return;
  }
  if (action === "seed-use-selected") {
    const draw = selectedDraw(game);
    if (draw?.numbers?.length === game.config.count) {
      state.diySeedValues.set(game.config.key, draw.numbers.map(String));
      state.diyAppliedSeeds.set(game.config.key, draw.numbers.slice());
      state.diyOffsets.set(game.config.key, 0);
      renderFeature();
    }
    return;
  }
  if (action === "diy-use-selected") {
    const draw = selectedDraw(game);
    if (!draw?.numbers || draw.numbers.length !== game.config.count) return;
    state.diySeedValues.set(game.config.key, draw.numbers.map(String));
    state.diyAppliedSeeds.set(game.config.key, draw.numbers.slice());
    state.diyOffsets.set(game.config.key, 0);
    state.diyErrors.delete(game.config.key);
    renderDIYSlidingDial();
    return;
  }
  if (action === "diy-apply-seed") {
    const key = game.config.key;
    const config = game.config;
    const values = state.diySeedValues.get(key) || [];
    const numbers = values.map(value => String(value).trim() === "" ? NaN : Number(value));
    const validCount = numbers.length === config.count && numbers.every(Number.isInteger);
    const validRange = validCount && numbers.every(value => value >= config.min && value <= config.max);
    const validUnique = allowsRepeatedMainNumbers(config) || new Set(numbers).size === config.count;
    if (!validCount || !validRange || !validUnique) {
      state.diyErrors.set(key, !validCount ? "Enter every seed position as a whole number."
        : !validRange ? "Each seed number must be in the range " + config.min + "–" + config.max + "."
        : "This game requires unique main numbers.");
      renderDIYSlidingDial();
      return;
    }
    state.diyAppliedSeeds.set(key, numbers);
    state.diyOffsets.set(key, 0);
    state.diyErrors.delete(key);
    renderDIYSlidingDial();
    return;
  }
  if (action === "diy-clear-seed") {
    const key = game.config.key;
    state.diySeedValues.set(key, Array(game.config.count).fill(""));
    state.diyAppliedSeeds.delete(key);
    state.diyOffsets.set(key, 0);
    state.diyErrors.delete(key);
    renderDIYSlidingDial();
    return;
  }
  if (action === "diy-previous" || action === "diy-next") {
    const key = game.config.key;
    const maximum = game.config.max - game.config.min;
    const offset = state.diyOffsets.get(key) || 0;
    state.diyOffsets.set(key, Math.max(0, Math.min(maximum, offset + (action === "diy-next" ? 1 : -1))));
    updateDIYDial(game);
    return;
  }
  if (action === "diy-save-combo" || action === "diy-save-complement") {
    const key = game.config.key;
    const current = diyCurrentCombo(game);
    if (!current) return;
    let numbers = current;
    if (action === "diy-save-complement" && game.config.key === "allornothing") {
      const included = new Set(current);
      numbers = Array.from({ length: game.config.max - game.config.min + 1 }, (_, i) => game.config.min + i)
        .filter(number => !included.has(number));
    }
    const saved = (state.diySavedCombos.get(key) || []).slice();
    const identity = diyComboIdentity(game, numbers);
    if (!saved.some(entry => entry.identity === identity)) {
      saved.push({ numbers: numbers.slice(), offset: state.diyOffsets.get(key) || 0, identity });
    }
    state.diySavedCombos.set(key, saved);
    renderDIYSlidingDial();
    return;
  }
  if (action === "diy-clear-combos") {
    state.diySavedCombos.set(game.config.key, []);
    renderDIYSlidingDial();
    return;
  }
  if (action === "find-seed") {
    const config = game.config;
    const gameKey = config.key;
    const values = state.comboFinderValues.get(gameKey) || [];
    if (values.length !== config.count || values.some(value => String(value).trim() === "")) {
      state.comboFinderResults.set(gameKey, { found: false, numbers: [], message: "Enter every main-number position." });
      renderSlideGroup();
      return;
    }
    const numbers = values.map(value => Number(String(value).trim()));
    const validRange = numbers.every(value => Number.isInteger(value) && value >= config.min && value <= config.max);
    const validUnique = allowsRepeatedMainNumbers(config) || new Set(numbers).size === config.count;
    if (!validRange || !validUnique) {
      state.comboFinderResults.set(gameKey, { found: false, numbers, message: !validRange
        ? "Each value must be a whole number in the selected game's main-number range."
        : "This game requires unique main numbers." });
      renderSlideGroup();
      return;
    }
    const results = state.templateResults.get(gameKey);
    if (!results?.memberOwners) {
      state.comboFinderResults.set(gameKey, { found: false, numbers, message: "Seed batches have not finished building." });
      renderSlideGroup();
      return;
    }
    const owner = results.memberOwners[comboKey(numbers)];
    state.comboFinderResults.set(gameKey, { found: Boolean(owner), numbers, owner: owner || null });
    renderSlideGroup();
    return;
  }
  if (action === "clear-seed-search") {
    const gameKey = game.config.key;
    state.comboFinderValues.set(gameKey, Array(game.config.count).fill(""));
    state.comboFinderResults.delete(gameKey);
    renderSlideGroup();
    return;
  }
  if (action === "playable-use-seed") {
    const key = game.config.key;
    const index = Number(event.target.closest("[data-playable-seed]")?.dataset.playableSeed);
    const candidates = makePlayableCandidates(game, repeatExclusions(game), 12);
    const numbers = candidates[index];
    if (!numbers) return;
    state.diySeedValues.set(key, numbers.map(String));
    state.diyAppliedSeeds.set(key, numbers.slice());
    state.diyOffsets.set(key, 0);
    state.diyErrors.delete(key);
    state.feature = "diy";
    renderFeatureTabs();
    renderFeature();
    return;
  }
  if (action === "refresh-playable") {
    state.playableAssumptionSeed++;
    renderPlayableAssumptions();
    return;
  }
  if (action === "dnr-prev-page" || action === "dnr-next-page") {
    const key = game.config.key;
    const current = state.doNotReplayPages.get(key) || 0;
    state.doNotReplayPages.set(key, Math.max(0, current + (action === "dnr-next-page" ? 1 : -1)));
    renderPlayableAssumptions();
    return;
  }
  if (action === "received-newer" || action === "received-older" || action === "received-latest" || action === "received-oldest") {
    const key = game.config.key;
    const page = state.receivedPages.get(key) || 0;
    const totalPages = Math.max(1, Math.ceil(game.draws.length / 50));
    state.receivedPages.set(key, action === "received-latest" ? 0 : action === "received-oldest" ? totalPages - 1 : Math.max(0, Math.min(totalPages - 1, page + (action === "received-older" ? 1 : -1))));
    renderReceivedOrder();
    return;
  }
  if (action === "session-first") setSelectedDraw(0);
  else if (action === "session-prev") setSelectedDraw(previousSessionIndex(game, state.selectedIndex));
  else if (action === "session-next") setSelectedDraw(nextSessionIndex(game, state.selectedIndex));
  else if (action === "session-last") setSelectedDraw(game.draws.length - 1);
  else if (action === "history-newer") { state.historyPage = Math.max(0, state.historyPage - 1); renderHistory(); }
  else if (action === "history-older") { state.historyPage++; renderHistory(); }
  else if (action === "alignment-first" && state.orderModel) {
    const slide = slidePositionFor(game, state.orderModel);
    const from = slide.count ? state.orderModel.offsetsFor(slide.rank) : null;
    state.alignmentIndex = 0n;
    state.orderAlignActual = false;
    renderOrder(game);
    animateOrderRows(from);
  }
  else if (action === "alignment-prev" && state.orderModel) {
    const slide = slidePositionFor(game, state.orderModel);
    if (!slide.count) return;
    const from = state.orderModel.offsetsFor(slide.rank);
    state.alignmentIndex = (slide.index - 1n + slide.count) % slide.count;
    state.orderAlignActual = false;
    renderOrder(game);
    animateOrderRows(from);
  }
  else if (action === "alignment-next" && state.orderModel) {
    const slide = slidePositionFor(game, state.orderModel);
    if (!slide.count) return;
    const from = state.orderModel.offsetsFor(slide.rank);
    state.alignmentIndex = (slide.index + 1n) % slide.count;
    state.orderAlignActual = false;
    renderOrder(game);
    animateOrderRows(from);
  }
  else if (action === "template-prev-page" || action === "template-next-page") {
    const key = game.config.key; const page = state.templatePages.get(key) || 0;
    state.templatePages.set(key, Math.max(0, page + (action === "template-next-page" ? 1 : -1)));
    renderSlideGroup();
  } else if (action === "candidate-prev" || action === "candidate-next") {
    const key = game.config.key;
    const direction = action === "candidate-next" ? 1 : -1;
    const count = state.candidateCounts.get(key) || 0n;
    const templates = state.templateResults.get(key)?.rows || [];
    const selectedRank = state.selectedTemplate.get(key) || 0;
    state.candidateDirections.set(key, direction);
    if (count > 1n) {
      const rank = state.candidateRanks.get(key) || 0n;
      state.candidateRanks.set(key, (rank + BigInt(direction) + count) % count);
    } else if (templates.length > 1) {
      const pool = latestCoordinatePool(game);
      const excludedCombos = repeatExclusions(game);
      const next = findNextUnseenTemplate(game, pool, templates, (selectedRank + direction + templates.length) % templates.length, direction, excludedCombos);
      if (next) {
        state.selectedTemplate.set(key, next.index);
        state.candidateRanks.set(key, next.rank);
      }
    }
    renderSlideGroup();
  }
});

featureContent.addEventListener("input", event => {
  if (event.target.matches("[data-diy-seed]")) {
    const key = currentGame().config.key;
    const values = (state.diySeedValues.get(key) || Array(currentGame().config.count).fill("")).slice();
    values[Number(event.target.dataset.diySeed)] = event.target.value.replace(/[^0-9]/g, "").slice(0, String(currentGame().config.max).length);
    state.diySeedValues.set(key, values);
    state.diyErrors.delete(key);
  } else if (event.target.id === "diyColumn") {
    state.diyOffsets.set(currentGame().config.key, Number(event.target.value));
    updateDIYDial(currentGame());
  } else if (event.target.matches("[data-combo-input]")) {
    const gameKey = currentGame().config.key;
    const values = (state.comboFinderValues.get(gameKey) || Array(currentGame().config.count).fill("")).slice();
    values[Number(event.target.dataset.comboInput)] = event.target.value.replace(/[^0-9]/g, "").slice(0, String(currentGame().config.max).length);
    state.comboFinderValues.set(gameKey, values);
    state.comboFinderResults.delete(gameKey);
  } else if (event.target.id === "doNotReplaySearch") {
    const key = currentGame().config.key;
    const cursor = event.target.selectionStart;
    state.doNotReplaySearches.set(key, event.target.value);
    state.doNotReplayPages.set(key, 0);
    renderPlayableAssumptions();
    const replacement = document.getElementById("doNotReplaySearch");
    replacement?.focus();
    if (replacement && cursor != null) replacement.setSelectionRange(cursor, cursor);
  } else if (event.target.id === "queueSearch") {
    state.queueSearch = event.target.value;
    renderQueueContent();
  } else if (event.target.id === "sumSearch") {
    const cursor = event.target.selectionStart;
    state.sumSearch = event.target.value;
    renderSumFamily();
    const replacement = document.getElementById("sumSearch");
    replacement?.focus();
    if (replacement && cursor != null) replacement.setSelectionRange(cursor, cursor);
  } else if (event.target.id === "templateSearch") {
    const key = currentGame().config.key;
    const cursor = event.target.selectionStart;
    state.templateSearches.set(key, event.target.value);
    state.templatePages.set(key, 0);
    renderSlideGroup();
    const replacement = document.getElementById("templateSearch");
    replacement?.focus();
    if (replacement && cursor != null) replacement.setSelectionRange(cursor, cursor);
  }
});

featureContent.addEventListener("change", event => {
  if (event.target.id === "historyStudyScope") {
    state.historyStudy.scope = event.target.value;
    state.historyStudy.subset = null;
    state.historyStudy.offset = 0;
    renderHistoryStudy();
  } else if (event.target.id === "historyStudyDirection") {
    state.historyStudy.direction = event.target.value;
    state.historyStudy.subset = null;
    state.historyStudy.offset = 0;
    renderHistoryStudy();
  } else if (event.target.matches("[data-study-check]")) {
    const game = currentGame(), anchor = selectedDraw(game), box = event.target;
    const draw = game.draws.find(item => item.date === box.dataset.studyDate
      && (item.originalSession || "draw") === box.dataset.studySession);
    const reviewScope = state.historyStudy.subset
      ? state.historyStudy.scope+":"+state.historyStudy.subset.join(",")
      : state.historyStudy.scope;
    const saved = draw && historyStudySaveCheck(game, anchor, reviewScope, draw, box.checked);
    const status = featureContent.querySelector(".study-footnote");
    if (status) status.textContent = saved
      ? "Review status saved on this device."
      : "Could not save review status in local storage.";
    if (!saved) box.checked = !box.checked;
  } else if (event.target.id === "queueMode") { state.queueMode = event.target.value; renderQueueContent(); }
  else if (event.target.id === "sumFilter") { state.sumFilter = event.target.value; renderSumFamily(); }
  else if (event.target.id === "assumptionMode") { state.assumptionMode = event.target.value; renderAssumptions(); }
});

window.addEventListener("resize", () => {
  if (state.feature === "dial") drawWheel(currentGame());
});

renderGameTabs();
renderFeatureTabs();
scheduleWorkWeekRollover();
loadGames().catch(error => {
  loadStatus.textContent = `Could not load local draw history: ${error.message}`;
  loadStatus.classList.add("error");
});
