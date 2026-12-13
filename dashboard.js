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
  csvFetchBase: "",
  dataFetchBase: "",
  slideView: "order",
  selectedIndex: 0,
  queueMode: "ending",
  queueSearch: "",
  sumFilter: "All",
  sumSearch: "",
  historyPage: 0,
  receivedPages: new Map(),
  sumOrderPages: new Map(),
  assumptionMode: "frequency",
  dialRotations: {},
  orderModel: null,
  alignmentIndex: 0n,
  slideMode: "all",
  actualAlignmentCache: new Map(),
  numberGridHistoryCache: new Map(),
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
  diyLibraryPages: new Map(),
  diyLibraryGroups: new Map(),
  diyLibraryViews: new Map(),
  diyLibrarySorts: new Map(),
  diyLibraryEndingDigits: new Map(),
  diyLibraryPatternFilters: new Map(),
  diyLibraryFilteredPages: new Map(),
  diyLibraryPatternModels: new Map(),
  diyLibrarySearches: new Map(),
  diyErrors: new Map(),
  doNotReplayPages: new Map(),
  doNotReplaySearches: new Map(),
  workers: new Map(),
  dialAnimations: {},
  orderRotations: {},
  orderAnimations: {},
  orderSlideKey: null,
  orderAlignActual: true,
};
let workWeekRolloverTimer = null;

const gameTabs = document.getElementById("gameTabs");
const featureTabs = document.getElementById("featureTabs");
const gameHeading = document.getElementById("gameHeading");
const featureContent = document.getElementById("featureContent");
const loadStatus = document.getElementById("loadStatus");
const fetchDataButton = document.getElementById("fetchCsvs");

const CSV_CACHE_DB = "combo-piece-csv-cache";
const CSV_CACHE_STORE = "histories";

function openCsvCache() {
  return new Promise((resolve, reject) => {
    if (!window.indexedDB) return reject(new Error("This device does not support local CSV storage."));
    const request = indexedDB.open(CSV_CACHE_DB, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(CSV_CACHE_STORE)) db.createObjectStore(CSV_CACHE_STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("Could not open local CSV storage."));
  });
}

async function readCachedCsv(path) {
  const db = await openCsvCache();
  try {
    return await new Promise((resolve, reject) => {
      const request = db.transaction(CSV_CACHE_STORE, "readonly").objectStore(CSV_CACHE_STORE).get(path);
      request.onsuccess = () => resolve(typeof request.result === "string" ? request.result : null);
      request.onerror = () => reject(request.error);
    });
  } finally { db.close(); }
}

async function writeCachedCsv(path, text) {
  const db = await openCsvCache();
  try {
    await new Promise((resolve, reject) => {
      const tx = db.transaction(CSV_CACHE_STORE, "readwrite");
      tx.objectStore(CSV_CACHE_STORE).put(text, path);
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error || new Error("Could not save " + path));
      tx.onabort = () => reject(tx.error || new Error("Saving " + path + " was cancelled."));
    });
  } finally { db.close(); }
}

async function fetchLatestData() {
  if (!fetchDataButton) return;
  fetchDataButton.disabled = true;
  loadStatus.classList.remove("error");
  loadStatus.title = "";
  loadStatus.textContent = "Downloading latest official Texas Lottery CSVs…";
  try {
    const nativeCapacitor = location.protocol === "https:" && location.hostname === "localhost" && !location.port;
    const apiBase = nativeCapacitor
      ? "https://main.tail085272.ts.net"
      : location.origin;
    // Verify that the endpoint is the ComboPiece Linux server, not a stale
    // server from another device/application on the same tailnet.
    let ping;
    try {
      const pingResponse = await fetch(apiBase + "/api/ping", {
        cache: "no-store", mode: "cors",
      });
      if (!pingResponse.ok) throw new Error("HTTP " + pingResponse.status);
      ping = await pingResponse.json();
    } catch (error) {
      throw new Error("Cannot reach the ComboPiece Linux refresh server at " +
        apiBase + ". Check that Tailscale is connected and the main computer is online. " +
        error.message);
    }
    if (ping.app !== "combo-piece-linux") {
      throw new Error("The refresh address responded with a different application (" +
        (ping.app || "unknown server") + "). The ComboPiece Linux endpoint was not reached.");
    }
    const response = await fetch(apiBase + "/api/fetch-csv", {
      method: "POST",
      mode: "cors",
      cache: "no-store",
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const detail = data.failed?.[0]?.error || data.error || ("HTTP " + response.status);
      throw new Error(detail);
    }
    const failed = Array.isArray(data.failed) ? data.failed : [];
    if (failed.length || Number(data.ok) !== Number(data.total)) {
      const detail = failed.slice(0, 3).map(item => item.file + ": " + item.error).join("; ");
      throw new Error("Only " + (data.ok || 0) + " of " + (data.total || "?") +
        " CSV files refreshed" + (detail ? " — " + detail : ""));
    }

    // The refresh endpoint has staged and validated every CSV. Fetch those
    // files into this app's local cache before rebuilding the game histories.
    state.csvFetchBase = apiBase;
    await loadGames();
    const failedGames = [...state.games.values()].filter(game => game.error);
    if (failedGames.length) {
      throw new Error("Some refreshed histories could not be loaded: " +
        failedGames.map(game => game.config.title).join(", "));
    }
    const drawCount = [...state.games.values()].reduce((total, game) => total + game.draws.length, 0);
    loadStatus.classList.remove("error");
    loadStatus.textContent = "Refresh complete. Downloaded " + data.ok +
      " CSV files and reloaded " + drawCount.toLocaleString() + " drawings.";
    loadStatus.title = "Latest official histories are cached on this device for offline use.";
  } catch (error) {
    loadStatus.classList.add("error");
    loadStatus.textContent = "Refresh failed: " + error.message +
      ". Previously saved and bundled histories remain available.";
    loadStatus.title = error.stack || String(error);
  } finally {
    fetchDataButton.disabled = false;
  }
}
if (fetchDataButton) fetchDataButton.addEventListener("click", fetchLatestData);
window.addEventListener("message", event => {
  const frame = document.getElementById("numberGridFrame");
  if (event.source !== frame?.contentWindow) return;
  if (event.data?.type === "number-grid-ready") {
    publishNumberGridHistory();
    return;
  }
  if (event.data?.type === "number-grid-game-select") {
    selectDashboardGame(event.data.gameKey);
  }
});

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
  const specialStats = new Map(specialValues.map(number => [number, { calls: 0, lastDate: "", gaps: [], bySession: new Map() }]));
  const specialHistory = [];
  const sessions = config.sessions?.length ? config.sessions.slice() : ["draw"];
  const sessionDrawCounts = new Map(sessions.map(session => [session, 0]));
  const events = new Map(Array.from(numberStats.keys(), number => [number, new Map()]));

  for (let index = 0; index < draws.length; index++) {
    const draw = draws[index];
    const session = drawSessionKey(game, draw);
    const sessionSequence = (sessionDrawCounts.get(session) || 0) + 1;
    sessionDrawCounts.set(session, sessionSequence);
    // A repeated digit in one Pick 3/Daily 4 draw is one draw occurrence
    // for gap calculations, not multiple calls at the same session sequence.
    for (const number of new Set(draw.numbers)) {
      if (!numberStats.has(number)) continue;
      let bySession = events.get(number).get(session);
      if (!bySession) { bySession = []; events.get(number).set(session, bySession); }
      bySession.push({ sequence: sessionSequence, index, date: draw.date });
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
      let sessionStat = stat.bySession.get(session);
      if (!sessionStat) {
        sessionStat = { calls: 0, lastDate: "", lastSequence: 0, gaps: [] };
        stat.bySession.set(session, sessionStat);
      }
      const gap = sessionStat.lastSequence ? sessionSequence - sessionStat.lastSequence : null;
      stat.calls++;
      stat.lastDate = draw.date;
      sessionStat.calls++;
      sessionStat.lastDate = draw.date;
      if (gap != null) {
        stat.gaps.push(gap);
        sessionStat.gaps.push(gap);
      }
      sessionStat.lastSequence = sessionSequence;
      specialHistory.push({ sequence: index + 1, sessionSequence, date: draw.date, ball: draw.special, session, gap });
      const ballIndex = specialValues.indexOf(draw.special);
      if (ballIndex >= 0) { specialValues.splice(ballIndex, 1); specialValues.push(draw.special); }
    }
  }

  const assumptions = [];
  for (const [number, bySession] of events) {
    for (const session of sessions) {
      const seen = bySession.get(session) || [];
      const gaps = seen.slice(1).map((item, index) => item.sequence - seen[index].sequence);
      const frequencies = new Map();
      for (const gap of gaps) frequencies.set(gap, (frequencies.get(gap) || 0) + 1);
      const modalGap = [...frequencies].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0] || null;
      const sessionCount = sessionDrawCounts.get(session) || 0;
      const lastSeen = seen.at(-1) || null;
      const currentGap = lastSeen ? sessionCount - lastSeen.sequence : sessionCount;
      assumptions.push({
        number,
        session,
        currentGap,
        typicalGap: modalGap?.[0] ?? null,
        typicalCount: modalGap?.[1] ?? 0,
        exactCount: frequencies.get(currentGap) || 0,
        intervals: gaps.length,
        calls: seen.length,
        lastDate: lastSeen?.date || "Never",
      });
    }
  }
  return {
    endingQueues, numberStats, positionQueue, specialValues, specialStats,
    specialHistory, sessionDrawCounts, assumptions, sumFamily: buildSumFamilyQueues(game),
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
  state.numberGridHistoryCache.clear();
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
  state.sumOrderPages.clear();
  state.diyLibraryPatternModels.clear();
  state.diyLibraryFilteredPages.clear();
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
          if (state.csvFetchBase) {
            const csvPath = path.endsWith(".data") ? path.slice(0, -5) + ".csv" : path;
            const csvUrl = state.csvFetchBase.replace(/\/+$/, "") + "/" + csvPath;
            const response = await fetch(csvUrl, { cache: "no-store", mode: "cors" });
            if (!response.ok) throw new Error(`HTTP ${response.status} while downloading refreshed CSV`);
            const text = await response.text();
            const parsed = parseDrawData(text, config, path);
            if (!parsed.length) throw new Error("Refreshed CSV contains no valid drawing rows");
            rowsByKey.get(config.key).push(...parsed);
            await writeCachedCsv(path, text).catch(() => {});
            loaded = true;
          } else {
            const cachedText = await readCachedCsv(path).catch(() => null);
            if (cachedText) {
              rowsByKey.get(config.key).push(...parseDrawData(cachedText, config, path));
              loaded = true;
            } else {
              const response = await fetch(path, { cache: "no-store" });
              if (!response.ok) throw new Error(`HTTP ${response.status}`);
              const text = await response.text();
              rowsByKey.get(config.key).push(...parseDrawData(text, config, path));
              await writeCachedCsv(path, text).catch(() => {});
              loaded = true;
            }
          }
        } catch (error) {
          lastError = error;
          if (attempt === 0) await new Promise(resolve => setTimeout(resolve, 200));
        }
      }
      if (!loaded && state.csvFetchBase) {
        const cachedText = await readCachedCsv(path).catch(() => null);
        if (cachedText) {
          rowsByKey.get(config.key).push(...parseDrawData(cachedText, config, path));
          loaded = true;
        } else {
          try {
            const response = await fetch(path, { cache: "no-store" });
            if (!response.ok) throw new Error("HTTP " + response.status + " for bundled fallback");
            const text = await response.text();
            rowsByKey.get(config.key).push(...parseDrawData(text, config, path));
            loaded = true;
          } catch (fallbackError) {
            lastError = fallbackError;
          }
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

function drawSessionKey(game, draw) {
  return game?.config?.sessions?.length ? (draw?.originalSession || "draw") : "draw";
}

function selectedSessionContext(game) {
  const target = game?.draws?.[state.selectedIndex] || null;
  const session = drawSessionKey(game, target);
  const priorDraws = game?.draws
    ? game.draws.slice(0, Math.max(0, state.selectedIndex))
      .filter(draw => drawSessionKey(game, draw) === session)
    : [];
  return { target, session, priorDraws };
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
  state.selectedIndex = Math.max(0, Math.min(index, game.draws.length - 1));
  state.diyLibraryPatternModels.clear();
  state.diyLibraryFilteredPages.clear();
  state.orderModel = null;
  state.alignmentIndex = 0n;
  state.dialRotations = {};
  state.orderRotations = {};
  state.orderAnimations = {};
  state.orderSlideKey = null;
  state.orderAlignActual = true;
  state.historyPage = Math.max(0, Math.floor((game.draws.length - 1 - state.selectedIndex) / 50));
  renderFeature();
  // Keep the embedded Number Grid in lockstep with date/session navigation.
  // Its automatic actual/mate sets are rebuilt only through the selected draw,
  // so moving backward also removes highlights from later sessions.
  publishNumberGridHistory();
}

function mateColumnOrderedCombos(game, numbers) {
  if (!numbers || numbers.length !== game.config.count) return [];
  const minimum = game.config.min;
  const rangeSize = game.config.max - minimum + 1;
  const actualKey = numbers.join(",");
  const seen = new Set();
  const combos = [];
  const isAllOrNothing = game.config.key === "allornothing";
  const add = candidate => {
    if (!candidate || candidate.length !== game.config.count) return;
    if (!isAllOrNothing && !allowsRepeatedMainNumbers(game.config) && new Set(candidate).size !== candidate.length) return;
    const key = candidate.join(",");
    if (key === actualKey || seen.has(key)) return;
    seen.add(key);
    combos.push(candidate.slice());
  };
  for (let column = 1; column < rangeSize; column++) {
    add(numbers.map(value =>
      minimum + (((value - minimum + column) % rangeSize + rangeSize) % rangeSize)
    ));
  }
  if (isAllOrNothing) {
    const allNumbers = Array.from({ length: rangeSize }, (_, index) => minimum + index);
    const originalComplement = allNumbers.filter(value => !numbers.includes(value));
    const mainMates = combos.slice();
    for (const candidate of mainMates) {
      const column = ((candidate[0] - numbers[0]) % rangeSize + rangeSize) % rangeSize;
      add(originalComplement.map(value =>
        minimum + (((value - minimum + column) % rangeSize + rangeSize) % rangeSize)
      ).sort((a,b)=>a-b));
    }
    add(originalComplement);
  }
  return combos;
}

function evaluateMatePrizeTier(game, ticketNumbers, ticketSpecial, outcome, sharedResultSet) {
  const key = game.config.key;
  const resultNumbers = outcome?.numbers || [];
  const resultSet = sharedResultSet || new Set(resultNumbers);
  const matches = ticketNumbers.reduce((count, value) => count + (resultSet.has(value) ? 1 : 0), 0);
  const bonusMatch = ticketSpecial != null && outcome?.special != null && ticketSpecial === outcome.special;
  const tier = (name, rank) => ({ name, rank });
  if (key === "pick3" || key === "daily4") {
    if (ticketNumbers.length !== resultNumbers.length) return null;
    if (ticketNumbers.every((value, index) => value === resultNumbers[index])) return tier("Straight / exact order", 1);
    const a = ticketNumbers.slice().sort((x, y) => x - y).join(",");
    const b = resultNumbers.slice().sort((x, y) => x - y).join(",");
    return a === b ? tier("Box / any order", 2) : null;
  }
  if (key === "cashfive") {
    if (matches === 5) return tier("5 of 5", 1);
    if (matches === 4) return tier("4 of 5", 2);
    if (matches === 3) return tier("3 of 5", 3);
    if (matches === 2) return tier("2 of 5 · free Cash Five Quick Pick", 4);
    return null;
  }
  if (key === "lottotexas") {
    if (matches === 6) return tier("6 of 6", 1);
    if (matches === 5) return tier("5 of 6", 2);
    if (matches === 4) return tier("4 of 6", 3);
    if (matches === 3) return tier("3 of 6", 4);
    return null;
  }
  if (key === "twostep") {
    if (matches === 4 && bonusMatch) return tier("4 of 4 + Bonus Ball", 1);
    if (matches === 4) return tier("4 of 4", 2);
    if (matches === 3 && bonusMatch) return tier("3 of 4 + Bonus Ball", 3);
    if (matches === 3) return tier("3 of 4", 4);
    if (matches === 2 && bonusMatch) return tier("2 of 4 + Bonus Ball", 5);
    if (matches === 1 && bonusMatch) return tier("1 of 4 + Bonus Ball", 6);
    if (matches === 0 && bonusMatch) return tier("0 of 4 + Bonus Ball", 7);
    return null;
  }
  if (key === "allornothing") {
    if (matches === 12 || matches === 0) return tier("12 or 0 matches", 1);
    if (matches === 11 || matches === 1) return tier("11 or 1 matches", 2);
    if (matches === 10 || matches === 2) return tier("10 or 2 matches", 3);
    if (matches === 9 || matches === 3) return tier("9 or 3 matches", 4);
    if (matches === 8 || matches === 4) return tier("8 or 4 matches", 5);
    return null;
  }
  if (key === "powerball") {
    if (matches === 5 && bonusMatch) return tier("5 of 5 + Powerball", 1);
    if (matches === 5) return tier("5 of 5", 2);
    if (matches === 4 && bonusMatch) return tier("4 of 5 + Powerball", 3);
    if (matches === 4) return tier("4 of 5", 4);
    if (matches === 3 && bonusMatch) return tier("3 of 5 + Powerball", 5);
    if (matches === 3) return tier("3 of 5", 6);
    if (matches === 2 && bonusMatch) return tier("2 of 5 + Powerball", 7);
    if (matches === 1 && bonusMatch) return tier("1 of 5 + Powerball", 8);
    if (matches === 0 && bonusMatch) return tier("0 of 5 + Powerball", 9);
    return null;
  }
  if (key === "megamillions") {
    if (matches === 5 && bonusMatch) return tier("5 of 5 + Mega Ball", 1);
    if (matches === 5) return tier("5 of 5", 2);
    if (matches === 4 && bonusMatch) return tier("4 of 5 + Mega Ball", 3);
    if (matches === 4) return tier("4 of 5", 4);
    if (matches === 3 && bonusMatch) return tier("3 of 5 + Mega Ball", 5);
    if (matches === 3) return tier("3 of 5", 6);
    if (matches === 2 && bonusMatch) return tier("2 of 5 + Mega Ball", 7);
    if (matches === 1 && bonusMatch) return tier("1 of 5 + Mega Ball", 8);
    if (matches === 0 && bonusMatch) return tier("0 of 5 + Mega Ball", 9);
    return null;
  }
  return null;
}

function prizeTierRankCount(gameKey) {
  return ({
    pick3: 2, daily4: 2, cashfive: 4, lottotexas: 4,
    twostep: 7, allornothing: 5, powerball: 9, megamillions: 9
  })[gameKey] || 1;
}

function buildNumberGridHistory(game, throughIndex = game.draws.length - 1) {
  const key = game.config.key;
  const normalized = key === "pick3" || key === "daily4";
  const includeSpecial = !normalized && Boolean(game.config.special);
  const positionCount = game.config.count + (includeSpecial ? 1 : 0);
  const availableDraws = (game.draws || []).slice(0, Math.max(-1, Math.min(throughIndex, game.draws.length - 1)) + 1)
    .filter(draw => draw?.numbers && draw.numbers.length === game.config.count);
  const selectedSourceDraw = availableDraws.at(-1) || null;
  const selectedSession = game.config.sessions?.length
    ? (selectedSourceDraw?.originalSession || "draw")
    : "draw";
  const draws = availableDraws.filter(draw => !game.config.sessions?.length
    || (draw.originalSession || "draw") === selectedSession);
  const rangeFor = position => position === game.config.count && includeSpecial
    ? { min: game.config.special.min ?? 1, max: game.config.special.max }
    : { min: game.config.min, max: game.config.max };
  const positionActuals = Array.from({length:positionCount},()=>new Set());
  const positionMates = Array.from({length:positionCount},()=>new Set());
  const actualOrders = new Map(), mateOrders = new Map();
  const exactHistory = new Set(draws.map(draw=>draw.numbers.join(",")));
  const actualLast = Array.from({length:positionCount},()=>new Map());
  const mateEvidence = Array.from({length:positionCount},()=>new Map());
  // The selected drawing is held out of training and mate-tier tests.
  const modelDraws=draws.slice(0,Math.max(0,draws.length-1));
  const stats = Array.from({length:positionCount},(_,position)=>{
    const {min,max}=rangeFor(position);
    return Array.from({length:max-min+1},(_,i)=>({number:min+i,calls:0,seen:[],currentGap:modelDraws.length,avgGap:0,similarity:0,gapFit:0,matePrizeScore:0,score:0}));
  });
  for(let i=0;i<modelDraws.length;i++){
    const draw=modelDraws[i];
    draw.numbers.forEach((n,pos)=>{const st=stats[pos][n-rangeFor(pos).min];if(st){st.calls++;st.seen.push(i);}});
    if(includeSpecial&&draw.special!=null){const st=stats[game.config.count][draw.special-rangeFor(game.config.count).min];if(st){st.calls++;st.seen.push(i);}}
  }
  const positionPrizeMetrics=Array.from({length:positionCount},()=>new Map());
  const comboWinHistory=new Map();
  let testedMateTickets=0,mateTierWins=0,bestMateTierRank=null,bestMateTierName="",comboGapTotal=0,comboGapCount=0;
  for(let seedIndex=0;seedIndex<modelDraws.length-1;seedIndex++){
    const seed=modelDraws[seedIndex],outcome=modelDraws[seedIndex+1],targetIndex=seedIndex+1;
    const outcomeSet=new Set(outcome.numbers);
    const candidates=mateColumnOrderedCombos(game,seed.numbers);
    for(const mate of candidates){
      testedMateTickets++;
      const result=evaluateMatePrizeTier(game,mate,seed.special,outcome,outcomeSet);
      for(let pos=0;pos<mate.length;pos++){
        const value=mate[pos];
        let metric=positionPrizeMetrics[pos].get(value);
        if(!metric){metric={trials:0,wins:0,bestTierRank:null,bestTierName:"",lastWinIndex:-1,gapTotal:0,gapCount:0};positionPrizeMetrics[pos].set(value,metric);}
        metric.trials++;
        if(result){
          metric.wins++;
          if(metric.bestTierRank==null||result.rank<metric.bestTierRank){metric.bestTierRank=result.rank;metric.bestTierName=result.name;}
          if(metric.lastWinIndex>=0&&targetIndex>metric.lastWinIndex){metric.gapTotal+=targetIndex-metric.lastWinIndex;metric.gapCount++;}
          metric.lastWinIndex=Math.max(metric.lastWinIndex,targetIndex);
        }
      }
      if(includeSpecial&&seed.special!=null){
        const pos=game.config.count,value=seed.special;
        let metric=positionPrizeMetrics[pos].get(value);
        if(!metric){metric={trials:0,wins:0,bestTierRank:null,bestTierName:"",lastWinIndex:-1,gapTotal:0,gapCount:0};positionPrizeMetrics[pos].set(value,metric);}
        metric.trials++;
        if(result){
          metric.wins++;
          if(metric.bestTierRank==null||result.rank<metric.bestTierRank){metric.bestTierRank=result.rank;metric.bestTierName=result.name;}
          if(metric.lastWinIndex>=0&&targetIndex>metric.lastWinIndex){metric.gapTotal+=targetIndex-metric.lastWinIndex;metric.gapCount++;}
          metric.lastWinIndex=Math.max(metric.lastWinIndex,targetIndex);
        }
      }
      if(result){
        mateTierWins++;
        if(bestMateTierRank==null||result.rank<bestMateTierRank){bestMateTierRank=result.rank;bestMateTierName=result.name;}
        const comboKey=mate.join(",");
        let history=comboWinHistory.get(comboKey);
        if(!history){history={lastWinIndex:-1};comboWinHistory.set(comboKey,history);}
        if(history.lastWinIndex>=0&&targetIndex>history.lastWinIndex){comboGapTotal+=targetIndex-history.lastWinIndex;comboGapCount++;}
        history.lastWinIndex=Math.max(history.lastWinIndex,targetIndex);
      }
    }
  }
  const matePrizeSummary={
    testedMateTickets,mateTierWins,bestTier:bestMateTierName,
    averageGapDraws:comboGapCount?comboGapTotal/comboGapCount:null,
    repeatedWinningMateCombos:comboGapCount
  };
  const referenceDraw=modelDraws.at(-1)||null;
  const referenceSet=new Set(referenceDraw?.numbers||[]);
  const similarityByDraw=modelDraws.map(draw=>{
    if(!referenceDraw||!draw.numbers?.length)return 0;
    if(key==="pick3"||key==="daily4"){
      let same=0;
      for(let i=0;i<Math.min(draw.numbers.length,referenceDraw.numbers.length);i++)if(draw.numbers[i]===referenceDraw.numbers[i])same++;
      return same/Math.max(1,game.config.count);
    }
    const drawSet=new Set(draw.numbers);
    let shared=0;for(const value of drawSet)if(referenceSet.has(value))shared++;
    const union=drawSet.size+referenceSet.size-shared;
    return union?shared/union:0;
  });
  const tierRankCount=prizeTierRankCount(key);
  const positionTargets=stats.map((arr,pos)=>{
    const scored=arr.map(st=>{
      const gaps=st.seen.slice(1).map((v,i)=>v-st.seen[i]);
      st.currentGap=st.seen.length?modelDraws.length-1-st.seen.at(-1):modelDraws.length;
      st.avgGap=gaps.length?gaps.reduce((a,b)=>a+b,0)/gaps.length:Math.max(1,modelDraws.length);
      st.similarity=st.seen.length?st.seen.reduce((sum,index)=>sum+similarityByDraw[index],0)/st.seen.length:0;
      const prize=positionPrizeMetrics[pos].get(st.number)||{trials:0,wins:0,bestTierRank:null,bestTierName:"",lastWinIndex:-1,gapTotal:0,gapCount:0};
      st.matePrizeTrials=prize.trials;
      st.matePrizeWins=prize.wins;
      st.bestPrizeTierRank=prize.bestTierRank;
      st.bestPrizeTier=prize.bestTierName||"";
      st.lastPrizeGap=prize.lastWinIndex>=0?modelDraws.length-1-prize.lastWinIndex:null;
      st.avgPrizeGap=prize.gapCount?prize.gapTotal/prize.gapCount:null;
      const gapRatio=st.currentGap/Math.max(1,st.avgGap);
      st.gapFit=1/(1+Math.abs(1-gapRatio));
      const prizeRate=prize.trials?prize.wins/prize.trials:0;
      const tierQuality=prize.bestTierRank==null?0:(tierRankCount-prize.bestTierRank+1)/tierRankCount;
      const prizeGapFit=st.avgPrizeGap>0&&st.lastPrizeGap!=null?1/(1+Math.abs(1-st.lastPrizeGap/st.avgPrizeGap)):0;
      st.matePrizeScore=.55*prizeRate+.30*tierQuality+.15*prizeGapFit;
      const frequencyScore=st.calls/Math.max(1,modelDraws.length);
      st.score=.15*frequencyScore+.40*st.similarity+.20*st.gapFit+.25*st.matePrizeScore;
      return st;
    });
    const fraction=.64;
    return {fraction,limit:Math.max(1,Math.floor(arr.length*fraction)),metrics:scored};
  });
  const actualCellCount=()=>positionActuals.map(x=>x.size);
  const mateCellCount=()=>positionMates.map(x=>x.size);
  const remainingFor=(pos)=>positionTargets[pos].limit-positionActuals[pos].size-positionMates[pos].size;
  let processedDraws=0,stopped=false,stopDate="",stopSession="",stopReason="";
  const addActual=(number,pos,drawIndex)=>{
    const value=String(number);positionActuals[pos].add(value);
    actualLast[pos].set(value,drawIndex);
  };
  const addMate=(number,pos)=>{
    const value=String(number);if(!positionActuals[pos].has(value))positionMates[pos].add(value);
  };
  for(let index=draws.length-1;index>=0;index--){
    const draw=draws[index];
    const qualifyingMates=mateColumnOrderedCombos(game,draw.numbers).filter(m=>exactHistory.has(m.join(",")));
    processedDraws++;
    draw.numbers.forEach((n,pos)=>{if(positionActuals[pos].has(String(n))||remainingFor(pos)>0)addActual(n,pos,index);});
    if(includeSpecial&&draw.special!=null){const pos=game.config.count;if(positionActuals[pos].has(String(draw.special))||remainingFor(pos)>0)addActual(draw.special,pos,index);}
    for(const mate of qualifyingMates){
      mate.forEach((n,pos)=>{
        if(remainingFor(pos)<=0)return;
        const st=positionTargets[pos].metrics[n-rangeFor(pos).min];
        if(!st)return;
        const keyN=String(n);
        const prior=mateEvidence[pos].get(keyN)||{count:0,last:-1};
        prior.count++;prior.last=Math.max(prior.last,index);mateEvidence[pos].set(keyN,prior);
      });
    }
    if(positionTargets.every((t,pos)=>positionActuals[pos].size+positionMates[pos].size>=t.limit)){
      stopped=true;stopDate=draw.date||"";stopSession=draw.originalSession||draw.aliasSession||"draw";
      stopReason="Adaptive coverage target reached in every position";break;
    }
  }
  // Rank mate candidates by call frequency, similarity, number gap fit, and tier evidence
  // current gap is to the number's historical interval. Actuals always win.
  for(let pos=0;pos<positionCount;pos++){
    const ranked=[...mateEvidence[pos]].map(([value,evidence])=>{
      const st=positionTargets[pos].metrics[Number(value)-rangeFor(pos).min];
      const score=st.score;
      return {value,score};
    }).sort((a,b)=>b.score-a.score||Number(a.value)-Number(b.value));
    for(const item of ranked){if(remainingFor(pos)<=0)break;if(!positionActuals[pos].has(item.value))positionMates[pos].add(item.value);}
  }
  // Keep normalized combo metadata aligned with the selected position cells.
  for(let i=draws.length-1;i>=0;i--){
    const draw=draws[i],cell=draw.numbers.slice().sort((a,b)=>a-b).join(""),ordered=draw.numbers.map(String).join("");
    if(draw.numbers.every((n,pos)=>positionActuals[pos].has(String(n)))){
      if(!actualOrders.has(cell))actualOrders.set(cell,new Set());actualOrders.get(cell).add(ordered);
    }
  }
  const positionRecencyRanks=Array.from({length:positionCount},(_,pos)=>{
    const range=rangeFor(pos);
    const lastSeen=new Map();
    draws.forEach((draw,index)=>{
      const value=pos===game.config.count&&includeSpecial?draw.special:draw.numbers[pos];
      if(value!=null)lastSeen.set(value,index);
    });
    // Rank every possible value. Seen numbers go newest to oldest; never-seen
    // values follow at the bottom in ascending numeric order.
    const ordered=Array.from({length:range.max-range.min+1},(_,i)=>range.min+i)
      .sort((a,b)=>(lastSeen.get(b)??-1)-(lastSeen.get(a)??-1)||a-b);
    return Object.fromEntries(ordered.map((number,rank)=>[String(number),rank+1]));
  });
  const positionPrizeEvidence=positionTargets.map(target=>Object.fromEntries(
    target.metrics.map(st=>[String(st.number),{
      trials:st.matePrizeTrials,wins:st.matePrizeWins,bestTier:st.bestPrizeTier,
      averageGap:st.avgPrizeGap,currentGap:st.lastPrizeGap,similarity:st.similarity
    }])
  ));
  const serialize=map=>Object.fromEntries([...map].map(([k,v])=>[k,[...v].sort()]));
  const positionActualArrays=positionActuals.map(x=>[...x].map(Number).sort((a,b)=>a-b));
  const positionMateArrays=positionMates.map(x=>[...x].map(Number).sort((a,b)=>a-b));
  // FRESH means outside this position's active Actual + Mate coverage.
  // It is not an all-time never-drawn test: every Pick 3/Daily 4 digit has
  // appeared historically, but some values remain outside current coverage.
  const positionFreshValues=positionActualArrays.map((actualValues,pos)=>{
    const covered=new Set([...actualValues,...positionMateArrays[pos]].map(String));
    const range=rangeFor(pos);
    return Array.from({length:range.max-range.min+1},(_,i)=>String(range.min+i))
      .filter(value=>!covered.has(value));
  });
  const actuals=normalized?[...new Set(positionActualArrays.flat().map(String))]:positionActualArrays.flat().map(String);
  const mates=normalized?[...new Set(positionMateArrays.flat().map(String))]:positionMateArrays.flat().map(String);
  const totalCells=stats.reduce((n,a)=>n+a.length,0);
  const used=positionActuals.reduce((n,a)=>n+a.size,0)+positionMates.reduce((n,a)=>n+a.size,0);
  const coverage=positionTargets.map((t,pos)=>({fraction:t.fraction,limit:t.limit,actual:positionActuals[pos].size,mates:positionMates[pos].size,remaining:Math.max(0,t.limit-positionActuals[pos].size-positionMates[pos].size)}));
  return {
    gameKey:key,normalized,totalCells,actuals,mates,
    selectedSession,
    positionActuals:positionActualArrays,positionMates:positionMateArrays,
    positionLabels:Array.from({length:positionCount},(_,pos)=>pos===game.config.count&&includeSpecial?game.config.special.label:"Position "+(pos+1)),
    positionRanges:Array.from({length:positionCount},(_,pos)=>rangeFor(pos)),
    actualOrders:serialize(actualOrders),mateOrders:serialize(mateOrders),
    processedDraws,historyDrawCount:draws.length,remaining:totalCells-used,
    stopTarget:null,stopped,stopDate,stopSession,stopReason,
    positionRecencyRanks,positionFreshValues,positionPrizeEvidence,matePrizeSummary,
    scoringWeights:{frequency:0.15,similarity:0.40,numberGapFit:0.20,matePrizeTier:0.25},
    coverage,coverageModel:"frequency-gap-similarity-mate-prize-tier"
  };
}

function publishNumberGridHistory() {
  const frame = document.getElementById("numberGridFrame");
  if (!frame?.contentWindow || !state.games.size) return;
  const games = {};
  for (const game of state.games.values()) {
    const key = game.config.key;
    const throughIndex = key === state.gameKey ? state.selectedIndex : game.draws.length - 1;
    const cacheKey = key + ":" + throughIndex;
    if (!state.numberGridHistoryCache.has(cacheKey)) {
      state.numberGridHistoryCache.set(cacheKey, buildNumberGridHistory(game, throughIndex));
    }
    games[key] = state.numberGridHistoryCache.get(cacheKey);
  }
  frame.contentWindow.postMessage({
    type: "combo-piece-actual-mates",
    selectedGameKey: state.gameKey,
    selectedIndex: state.selectedIndex,
    selectedDate: selectedDraw(currentGame())?.date || "",
    selectedSession: selectedDraw(currentGame())?.originalSession || "draw",
    games,
  }, "*");
}
function render() {
  renderGameTabs();
  renderGameHeading();
  renderFeatureTabs();
  renderFeature();
  publishNumberGridHistory();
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
  const isSmallSumGame = ["pick3", "daily4"].includes(state.gameKey);
  const tabs = [
    ...(isSmallSumGame ? [["sumAssumption", "Sum Assumption"]] : []),
    ["dial", "Sliding Dial"],
    ["received", "By Order Received"],
    ["order", "Slide by Order"],
    ...(isSmallSumGame ? [
      ["straight", "Straight Sliding Dial"], ["boxed", "Box Sliding Dial"]
    ] : []),
    ["diy", "DIY Sliding Dial"],
    ["assumptions", "Number Gaps"],
    ["playable", "Playable Assumptions"],
    ["templates", "Coordinate Templates"],
    ...(isSmallSumGame ? [
      ["sumSliding", "Sliding Sum"], ["sumOrder", "Sum by Order"], ["sumGap", "Sum Gap"]
    ] : []),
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
    received: renderReceivedOrder,
    sumSliding: renderSlidingSum,
    sumOrder: renderSumByOrder,
    sumGap: renderSumGap,
    sumAssumption: renderSumAssumption,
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


function buildSessionSumRows(game) {
  const { config, draws } = game;
  const maxSum = config.count * config.max;
  const scopedDraws = draws.slice(0, Math.max(0, state.selectedIndex));
  return config.sessions.map(session => {
    const entries = [];
    const stats = Array.from({ length: maxSum + 1 }, (_, sum) => ({
      sum, calls: 0, lastDate: "", lastSequence: 0, gaps: [], currentGap: 0,
      typicalGap: null, averageGap: null, rank: 0, score: 0,
    }));
    for (const draw of scopedDraws) {
      if (drawSessionKey(game, draw) !== session) continue;
      const sessionSequence = entries.length + 1;
      const entry = { sum: draw.sum, date: draw.date, combo: draw.combo, sequence: sessionSequence, globalSequence: draw.sequence };
      entries.push(entry);
      const stat = stats[draw.sum];
      if (!stat) continue;
      if (stat.lastSequence) stat.gaps.push(sessionSequence - stat.lastSequence);
      stat.calls++;
      stat.lastSequence = sessionSequence;
      stat.lastDate = draw.date;
    }
    for (const stat of stats) {
      stat.currentGap = stat.lastSequence ? entries.length - stat.lastSequence : entries.length;
      if (stat.gaps.length) {
        const sorted = stat.gaps.slice().sort((a, b) => a - b);
        const mid = Math.floor(sorted.length / 2);
        stat.typicalGap = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
        stat.averageGap = stat.gaps.reduce((total, gap) => total + gap, 0) / stat.gaps.length;
      }
    }
    const maxCalls = Math.max(1, ...stats.map(stat => stat.calls));
    for (const stat of stats) {
      const frequencyFit = stat.calls / maxCalls;
      const gapFit = stat.typicalGap == null ? 0 : 1 / (1 + Math.abs(stat.currentGap - stat.typicalGap) / Math.max(1, stat.typicalGap));
      stat.score = stat.gaps.length ? (frequencyFit * 0.5 + gapFit * 0.5) : 0;
    }
    const ranked = stats.slice().sort((a, b) => b.score - a.score || b.calls - a.calls || a.sum - b.sum);
    ranked.forEach((stat, index) => { stat.rank = index + 1; });
    return { session, entries, drawCount: entries.length, stats, ranked, latest: entries.at(-1) || null };
  });
}




function normalizedCombinationsForSum(game, targetSum) {
  const count = game.config.count;
  const results = [];
  const visit = (prefix, minimumDigit, remaining) => {
    const slots = count - prefix.length;
    if (slots === 0) {
      if (remaining === 0) results.push(prefix.join(""));
      return;
    }
    for (let digit = minimumDigit; digit <= 9; digit++) {
      const next = remaining - digit;
      const rest = slots - 1;
      if (next < digit * rest || next > 9 * rest) continue;
      visit(prefix.concat(digit), digit, next);
    }
  };
  visit([], 0, targetSum);
  return results;
}

function openNormalizedSumPopup(sum, session) {
  const game = currentGame();
  if (!game || !["pick3", "daily4"].includes(game.config.key)) return;
  const combos = normalizedCombinationsForSum(game, sum);
  document.getElementById("sumGroupPopup")?.remove();
  const popup = document.createElement("div");
  popup.id = "sumGroupPopup";
  popup.className = "sum-group-backdrop";
  const title = `Sum ${sum} · ${game.config.title} · ${sessionLabel({ originalSession: session })}`;
  const chips = combos.map(combo => `<span class="sum-normalized-combo">${esc(combo)}</span>`).join("");
  popup.innerHTML = `<section class="sum-group-dialog" role="dialog" aria-modal="true" aria-labelledby="sumGroupTitle">
    <header class="sum-group-header"><div><h3 id="sumGroupTitle">${esc(title)}</h3><small>${combos.length} normalized combinations</small></div>
      <button type="button" class="sum-group-close" data-sum-popup-close aria-label="Close normalized combinations">×</button>
    </header>
    <div class="sum-group-list">${chips || '<span class="sum-group-empty">No normalized combinations for this sum.</span>'}</div>
  </section>`;
  featureContent.append(popup);
  popup.querySelector("[data-sum-popup-close]")?.focus();
}

function sumsLatestFirst(stats) {
  return stats.slice().sort((a, b) =>
    (b.lastSequence || 0) - (a.lastSequence || 0) || a.sum - b.sum
  );
}

function sumDateLabel(dateText) {
  const match = String(dateText || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return match ? `${match[2]}/${match[3]}/${match[1]}` : "Never";
}

function sumSessionRow(label, content, extraClass = "") {
  const safeLabel = esc(label);
  const displayLabel = esc(sessionLabel({ originalSession: label }));
  const selectedGame = currentGame();
  const activeSession = drawSessionKey(selectedGame, selectedDraw(selectedGame));
  const isSelectedSession = label === activeSession;
  return `<div class="sum-session-row ${extraClass} ${isSelectedSession ? "current-session" : ""}" data-sum-session-row="${safeLabel}" ${isSelectedSession ? 'aria-current="true"' : ""}>
    <div class="sum-session-label"><b>${displayLabel}${isSelectedSession ? ' · CURRENT' : ""}</b>
      <span class="sum-session-controls">
        <button type="button" class="sum-slide-btn" data-sum-session="${safeLabel}" data-sum-move="first" title="First sum">⏮</button>
        <button type="button" class="sum-slide-btn" data-sum-session="${safeLabel}" data-sum-move="left" title="Slide left">‹</button>
        <button type="button" class="sum-slide-btn" data-sum-session="${safeLabel}" data-sum-move="right" title="Slide right">›</button>
        <button type="button" class="sum-slide-btn" data-sum-session="${safeLabel}" data-sum-move="last" title="Last sum">⏭</button>
      </span>
    </div>
    <div class="sum-session-track" data-sum-track="${safeLabel}">${content}</div>
  </div>`;
}

function renderSlidingSum() {
  const game = currentGame();
  const rows = buildSessionSumRows(game);
  const maxSum = game.config.count * game.config.max;
  const body = rows.map(row => {
    const cells = sumsLatestFirst(row.stats).map(stat => {
      const active = row.latest?.sum === stat.sum;
      const title = `Sum ${stat.sum} · ${stat.calls} calls · current gap ${stat.currentGap} · last ${stat.lastDate || "Never"}`;
      return `<div class="sum-value-cell sum-group-trigger ${active ? "is-latest" : ""}" role="button" tabindex="0" data-sum-group="${stat.sum}" data-sum-session="${esc(row.session)}" title="${esc(title)} · Open normalized combinations"><b>${stat.sum}</b><small>${stat.calls} calls</small><small class="sum-last-date">${esc(sumDateLabel(stat.lastDate))}</small></div>`;
    }).join("");
    return sumSessionRow(row.session, cells, "sum-range-row");
  }).join("");
  featureContent.innerHTML = `<section class="panel fill-panel"><h3>Sliding Sum · 0–${maxSum}</h3><div class="sum-session-board">${body}</div></section>`;
}

function renderSumByOrder() {
  const game = currentGame();
  const rows = buildSessionSumRows(game);
  const pageSize = 24;
  const key = game.config.key;
  const page = state.sumOrderPages.get(key) || 0;
  const totalPages = Math.max(1, ...rows.map(row => Math.ceil(row.entries.length / pageSize)));
  const body = rows.map(row => {
    const rowPages = Math.max(1, Math.ceil(row.entries.length / pageSize));
    const rowPage = Math.min(page, rowPages - 1);
    const end = Math.max(0, row.entries.length - rowPage * pageSize);
    const start = Math.max(0, end - pageSize);
    const cells = row.entries.slice(start, end).reverse().map(entry =>
      `<div class="sum-order-cell sum-group-trigger" role="button" tabindex="0" data-sum-group="${entry.sum}" data-sum-session="${esc(row.session)}" title="${esc(entry.date)} · ${esc(entry.combo)} · session draw ${entry.sequence} · overall draw ${entry.globalSequence} · Open normalized combinations"><b>${entry.sum}</b><small class="sum-last-date">${esc(sumDateLabel(entry.date))}</small><small>#${entry.sequence}</small></div>`
    ).join("") || `<span class="sum-empty">—</span>`;
    return sumSessionRow(row.session, cells, "sum-order-row");
  }).join("");
  featureContent.innerHTML = `<section class="panel fill-panel"><h3>Sum by Order</h3><div class="toolbar"><button type="button" class="button" data-action="sum-order-newer" ${page === 0 ? "disabled" : ""}>Newer</button><span class="muted">Page ${page + 1} of ${totalPages}</span><button type="button" class="button" data-action="sum-order-older" ${page >= totalPages - 1 ? "disabled" : ""}>Older</button></div><div class="sum-session-board">${body}</div></section>`;
}

function renderSumGap() {
  const game = currentGame();
  const rows = buildSessionSumRows(game);
  const maxSum = game.config.count * game.config.max;
  const body = rows.map(row => {
    const cells = sumsLatestFirst(row.stats).map(stat => {
      const typical = stat.typicalGap == null ? "—" : Number.isInteger(stat.typicalGap) ? stat.typicalGap : stat.typicalGap.toFixed(1);
      const title = `Sum ${stat.sum} · ${stat.calls} calls · last ${stat.lastDate || "Never"} · current gap ${stat.currentGap} · median gap ${typical} · ${stat.gaps.length} intervals`;
      return `<div class="sum-gap-cell sum-group-trigger ${row.latest?.sum === stat.sum ? "is-latest" : ""}" role="button" tabindex="0" data-sum-group="${stat.sum}" data-sum-session="${esc(row.session)}" title="${esc(title)} · Open normalized combinations"><b>${stat.sum}</b><strong>${stat.currentGap}</strong><small>Typical ${typical}</small><small class="sum-last-date">${esc(sumDateLabel(stat.lastDate))}</small></div>`;
    }).join("");
    return sumSessionRow(row.session, cells, "sum-gap-row");
  }).join("");
  featureContent.innerHTML = `<section class="panel fill-panel"><h3>Sum Gap · 0–${maxSum}</h3><div class="sum-session-board">${body}</div></section>`;
}

function renderSumAssumption() {
  const game = currentGame();
  const rows = buildSessionSumRows(game);
  const maxSum = game.config.count * game.config.max;
  const body = rows.map(row => {
    const cells = sumsLatestFirst(row.stats).map(stat => {
      const title = `Sum ${stat.sum} · rank ${stat.rank} · calls ${stat.calls} · current gap ${stat.currentGap} · median gap ${stat.typicalGap == null ? "not established" : stat.typicalGap} · historical fit index ${(stat.score * 100).toFixed(1)}`;
      return `<div class="sum-assumption-cell sum-group-trigger ${stat.rank <= 5 && stat.calls ? "top-ranked" : ""} ${row.latest?.sum === stat.sum ? "is-latest" : ""}" role="button" tabindex="0" data-sum-group="${stat.sum}" data-sum-session="${esc(row.session)}" title="${esc(title)} · Open normalized combinations"><small>#${stat.rank}</small><b>${stat.sum}</b><small>${stat.calls} calls</small><small class="sum-last-date">${esc(sumDateLabel(stat.lastDate))}</small></div>`;
    }).join("");
    return sumSessionRow(row.session, cells, "sum-assumption-row");
  }).join("");
  featureContent.innerHTML = drawControls(game) + `<section class="panel fill-panel"><h3>Sum Assumption · 0–${maxSum}</h3><p class="panel-note">Each row is calculated only from its own session. The row marked CURRENT is the selected drawing session; the selected result is held out, so the ranking uses earlier drawings only.</p><div class="sum-session-board">${body}</div></section>`;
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
  const rows = Array.from({ length: game.config.count + (game.config.special ? 1 : 0) }, (_, position) => {
    const isSpecial = position === game.config.count && Boolean(game.config.special);
    const label = isSpecial ? game.config.special.label : `P${position + 1}`;
    const cells = visible.map(draw => {
      const number = isSpecial ? draw.special : draw.numbers?.[position];
      const drawIndex = draws.indexOf(draw);
      const drawSession = draw.originalSession || "draw";
      let previousDraw = null;
      for (let priorIndex = drawIndex - 1; priorIndex >= 0; priorIndex--) {
        const candidate = draws[priorIndex];
        if ((candidate.originalSession || "draw") === drawSession) {
          previousDraw = candidate;
          break;
        }
      }
      const previousNumber = previousDraw ? (isSpecial ? previousDraw.special : previousDraw.numbers?.[position]) : null;
      const rawGap = number == null || previousNumber == null ? null : Math.abs(number - previousNumber);
      const gapGroup = rawGap == null ? null : rawGap % 10;
      const session = sessionLabel(draw);
      return `<div class="received-order-cell" title="Draw ${draw.sequence} · ${draw.date} · ${session} · number that appeared: ${number == null ? "not available" : number} · previous number: ${previousNumber == null ? "not available" : previousNumber} · absolute number gap: ${rawGap == null ? "not available" : rawGap} · gap group: ${gapGroup == null ? "—" : gapGroup}"><b>${gapGroup == null ? "—" : gapGroup}</b><small>Gap group</small><small>Number: ${number == null ? "—" : pad2(number)}</small><small>Prev: ${previousNumber == null ? "—" : pad2(previousNumber)} · Gap: ${rawGap == null ? "—" : rawGap}</small><small>${esc(draw.date)}</small><small>${esc(session)}</small><small class="received-sequence">Draw #${draw.sequence}</small></div>`;
    }).join("");
    return `<div class="received-order-row"><div class="received-order-label"><strong>${esc(label)}</strong><small>${isSpecial ? "Special" : "Position " + (position + 1)}</small></div><div class="received-order-track">${cells || '<span class="muted">No draws loaded.</span>'}</div></div>`;
  }).join("");
  featureContent.innerHTML = `<section class="panel"><h3>By Order Received</h3><p class="panel-note">Each cell shows the absolute difference from the previous draw in the same position and the same session, grouped by its last digit (0–9). The actual number that appeared is printed in the cell; hover for the previous number and full gap. The first historical draw has no previous gap. Newest draw is first on the left.</p><div class="toolbar"><button type="button" class="button" data-action="received-newer" ${page === 0 ? "disabled" : ""}>Newer draws</button><span class="muted">Page ${page + 1} of ${totalPages} · draws ${start + 1}–${end} of ${draws.length}</span><button type="button" class="button" data-action="received-older" ${end <= pageSize ? "disabled" : ""}>Older draws</button><button type="button" class="button" data-action="received-oldest" ${page >= totalPages - 1 ? "disabled" : ""}>Oldest</button><button type="button" class="button" data-action="received-latest">Latest</button></div><p class="summary-line">${draws.length.toLocaleString()} chronological draws · ${pageSize} draws per page · newest first</p><div class="received-order-board">${rows}</div></section>`;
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
  const body = rows.map((row, i) => '<tr><td>' + (i + 1) + '</td><td>' + (row.offset + 1) + '</td><td class="number">' + esc(formatCombo(game, row.numbers)) + '</td><td>' + esc(row.status.label) + '</td><td data-sort-value="' + esc(row.status.date||"") + '">' + (row.status.date?esc(row.status.date):"—") + '</td><td>' + row.numbers.reduce((a,b)=>a+b,0) + '</td></tr>').join("");
  featureContent.innerHTML = drawControls(game) + '<section class="panel"><h3>' + (kind === "straight" ? "Straight" : "Box") + ' Sliding Dial</h3><p class="panel-note">Seed: <strong>' + esc(formatCombo(game, seed)) + '</strong>. These are complete combinations generated from the seed by shifting every digit position together. Straight pages show exact positional historical matches; Box pages show the same digits in a different order. This is historical classification, not a forecast.</p><div class="toolbar"><button class="button" data-action="seed-open-diy">Edit seed</button><button class="button" data-action="seed-use-selected">Use selected drawing as seed</button></div><div class="grid-scroll"><table><thead><tr><th>#</th><th>Shift</th><th>Combination</th><th>History status</th><th>Last Seen</th><th>Sum</th></tr></thead><tbody>' + (body || '<tr><td colspan="6" class="empty">No ' + kind + ' matches in this seed dial.</td></tr>') + '</tbody></table></div></section>';
}


const DIY_LIBRARY_PAGE_SIZE = 100;

function diyChoose(n, r) {
  if (r < 0 || n < 0 || r > n) return 0;
  r = Math.min(r, n-r);
  let total = 1;
  for (let i = 1; i <= r; i++) total = total * (n-r+i) / i;
  return Math.round(total);
}

function diyCombinationAtRank(n, r, rank) {
  const total = diyChoose(n,r);
  if (!Number.isInteger(rank) || rank < 0 || rank >= total) return null;
  const result = [];
  let next = 1;
  let remainingRank = rank;
  for (let position = 0; position < r; position++) {
    const remaining = r-position-1;
    const lastPossible = n-remaining;
    let selected = false;
    for (let value = next; value <= lastPossible; value++) {
      const block = diyChoose(n-value,remaining);
      if (remainingRank < block) {
        result.push(value);
        next = value+1;
        selected = true;
        break;
      }
      remainingRank -= block;
    }
    if (!selected) return null;
  }
  return result;
}

function diyEndGroupMaximums(game, endDigit) {
  const {min,max,count}=game.config;
  const firstMaximum=min+count-1;
  return Array.from({length:Math.max(0,max-firstMaximum+1)},(_,index)=>firstMaximum+index)
    .filter(maximum=>maximum%10===endDigit);
}

function diyEndGroupPossibleCount(game, endDigit) {
  const {min,count}=game.config;
  return diyEndGroupMaximums(game,endDigit)
    .reduce((sum,maximum)=>sum+diyChoose(maximum-min,count-1),0);
}

function diyEndGroupPage(game, endDigit, page, pageSize=DIY_LIBRARY_PAGE_SIZE) {
  const {min,count}=game.config;
  let skip=page*pageSize;
  const result=[];
  for (const maximum of diyEndGroupMaximums(game,endDigit)) {
    const block=diyChoose(maximum-min,count-1);
    if (skip>=block) { skip-=block; continue; }
    const startRank=skip;
    skip=0;
    const take=Math.min(block-startRank,pageSize-result.length);
    for(let offset=0;offset<take;offset++) {
      const firstNumbers=diyCombinationAtRank(maximum-min,count-1,startRank+offset);
      if(firstNumbers) result.push([...firstNumbers.map(number=>number+min-1),maximum]);
    }
    if(result.length>=pageSize) break;
  }
  return result;
}

function diyEndingDigitAssumption(game, endGroup, targetEndingDigit) {
  // Hold out the selected drawing; use only earlier main-number drawings.
  const {count}=game.config;
  const priorDraws=game.draws.slice(0,Math.max(0,state.selectedIndex));
  const groupDraws=[];
  for (const draw of priorDraws) {
    if (!draw.numbers || draw.numbers.length!==count) continue;
    const sorted=draw.numbers.slice().sort((a,b)=>a-b);
    if (sorted.at(-1)%10!==endGroup) continue;
    groupDraws.push({
      count:sorted.filter(number=>number%10===targetEndingDigit).length,
      date:draw.date||"",
      session:draw.originalSession||"draw",
    });
  }
  const buckets=Array.from({length:count+1},(_,numberCount)=>({
    count:numberCount, times:0, share:0, currentGap:null, typicalGap:null,
    lastSeen:"", lastSession:"", score:0, intervals:[],
  }));
  const positions=Array.from({length:count+1},()=>[]);
  groupDraws.forEach((draw,index)=>{
    if (positions[draw.count]) positions[draw.count].push(index);
  });
  const maxTimes=Math.max(1,...positions.map(items=>items.length));
  for (let numberCount=0;numberCount<=count;numberCount++) {
    const hits=positions[numberCount];
    const bucket=buckets[numberCount];
    bucket.times=hits.length;
    bucket.share=groupDraws.length?100*hits.length/groupDraws.length:0;
    if (hits.length) {
      const lastIndex=hits.at(-1);
      bucket.currentGap=groupDraws.length-1-lastIndex;
      bucket.lastSeen=groupDraws[lastIndex].date;
      bucket.lastSession=groupDraws[lastIndex].session;
    } else {
      bucket.currentGap=groupDraws.length;
    }
    if (hits.length>1) {
      bucket.intervals=hits.slice(1).map((value,index)=>value-hits[index]);
      bucket.typicalGap=bucket.intervals.reduce((sum,value)=>sum+value,0)/bucket.intervals.length;
    }
    const frequencyScore=45*bucket.times/maxTimes;
    let gapFitScore=0;
    let gapPressureScore=0;
    if (bucket.typicalGap!=null && bucket.times>1) {
      gapFitScore=35*Math.exp(-Math.abs(bucket.currentGap-bucket.typicalGap)/Math.max(1,bucket.typicalGap));
      gapPressureScore=20*Math.min(bucket.currentGap/Math.max(1,bucket.typicalGap),1);
    }
    bucket.score=frequencyScore+gapFitScore+gapPressureScore;
  }
  const ranked=buckets.slice().sort((a,b)=>b.score-a.score||b.times-a.times||a.count-b.count);
  return {
    sampleSize:groupDraws.length,
    targetDate:selectedDraw(game)?.date||"",
    targetSession:selectedDraw(game)?.originalSession||"draw",
    buckets:ranked,
    top:ranked[0]||null,
    scoring:"45% frequency fit + 35% typical-gap fit + 20% current-gap pressure; the score ranks historical patterns and is not a probability.",
  };
}

function diyEndingDigitDistribution(game, endGroup, targetEndingDigit, stat) {
  const {min,count}=game.config;
  const buckets=Array.from({length:count+1},(_,numberCount)=>({count:numberCount,possible:0,distinct:0,occurrences:0}));
  for (const maximum of diyEndGroupMaximums(game,endGroup)) {
    const eligible=maximum-min;
    let matching=0;
    for (let number=min;number<maximum;number++) if (number%10===targetEndingDigit) matching++;
    const other=eligible-matching;
    const mandatory=maximum%10===targetEndingDigit?1:0;
    for (let inDraw=0;inDraw<=count-1;inDraw++) {
      const totalMatching=inDraw+mandatory;
      if (inDraw>matching || (count-1-inDraw)>other) continue;
      buckets[totalMatching].possible += diyChoose(matching,inDraw)*diyChoose(other,count-1-inDraw);
    }
  }
  if (stat?.byCombo) {
    for (const [identity,comboStat] of stat.byCombo) {
      const numbers=identity.split(",").map(Number);
      const matching=numbers.filter(number=>number%10===targetEndingDigit).length;
      if (!buckets[matching]) continue;
      buckets[matching].distinct++;
      buckets[matching].occurrences += comboStat.count||0;
    }
  }
  return buckets;
}

function diyNumberCoverage(game, endGroup, stat) {
  const {min,max,count}=game.config;
  const historical=Array.from({length:max-min+1},()=>({distinct:0,occurrences:0}));
  if (stat?.byCombo) {
    for (const [identity,comboStat] of stat.byCombo) {
      for (const number of identity.split(",").map(Number)) {
        if (number>=min && number<=max) {
          historical[number-min].distinct++;
          historical[number-min].occurrences += comboStat.count||0;
        }
      }
    }
  }
  return Array.from({length:max-min+1},(_,index)=>{
    const number=min+index;
    let possible=0;
    for (const maximum of diyEndGroupMaximums(game,endGroup)) {
      if (number>maximum) continue;
      possible += number===maximum
        ? diyChoose(maximum-min,count-1)
        : diyChoose(maximum-min-1,count-2);
    }
    return {number,possible,distinct:historical[index].distinct,occurrences:historical[index].occurrences};
  });
}

function diyPatternSignature(numbers) {
  const profile=Array(10).fill(0);
  for (const number of numbers) profile[number%10]++;
  return profile.join(",");
}

function diyConsecutiveCount(numbers) {
  const sorted=numbers.slice().sort((a,b)=>a-b);
  let count=0;
  for(let index=1;index<sorted.length;index++) if(sorted[index]-sorted[index-1]===1) count++;
  return count;
}

function diyHistoricalPatternModel(game,endGroup) {
  const cacheKey=game.config.key+":"+endGroup+":"+state.selectedIndex;
  const cached=state.diyLibraryPatternModels?.get(cacheKey);
  if(cached) return cached;
  const priorDraws=game.draws.slice(0,Math.max(0,state.selectedIndex));
  const sums=[];
  const consecutiveCounts=new Set();
  const endProfiles=new Set();
  let sampleSize=0;
  for(const draw of priorDraws) {
    if(!draw.numbers || draw.numbers.length!==game.config.count) continue;
    const numbers=draw.numbers.slice().sort((a,b)=>a-b);
    if(numbers.at(-1)%10!==endGroup) continue;
    sampleSize++;
    sums.push(numbers.reduce((total,value)=>total+value,0));
    consecutiveCounts.add(diyConsecutiveCount(numbers));
    endProfiles.add(diyPatternSignature(numbers));
  }
  sums.sort((a,b)=>a-b);
  const quantile=(values,p)=>values.length?values[Math.floor((values.length-1)*p)]:null;
  const model={
    cacheKey,sampleSize,
    sumLow:quantile(sums,.025),
    sumHigh:quantile(sums,.975),
    consecutiveCounts,
    endProfiles,
  };
  if(!state.diyLibraryPatternModels) state.diyLibraryPatternModels=new Map();
  state.diyLibraryPatternModels.set(cacheKey,model);
  return model;
}

function diyEndProfileSimilar(numbers,observedProfiles) {
  const profile=numbers.reduce((counts,number)=>{counts[number%10]++;return counts;},Array(10).fill(0));
  const signature=profile.join(",");
  if(observedProfiles.has(signature)) return true;
  // Distance 1 means one number can move from one ending-digit bucket to
  // another and the resulting 0–9 count profile matches a prior drawing.
  for(let from=0;from<10;from++) {
    if(profile[from]===0) continue;
    profile[from]--;
    for(let to=0;to<10;to++) {
      if(to===from) continue;
      profile[to]++;
      if(observedProfiles.has(profile.join(","))) { profile[to]--; profile[from]++; return true; }
      profile[to]--;
    }
    profile[from]++;
  }
  return false;
}

function diyScreenCombination(numbers,model,settings) {
  const reasons=[];
  if(settings.sum && model.sampleSize && (numbers.reduce((total,value)=>total+value,0)<model.sumLow || numbers.reduce((total,value)=>total+value,0)>model.sumHigh)) reasons.push("sum");
  if(settings.consecutive && model.sampleSize && !model.consecutiveCounts.has(diyConsecutiveCount(numbers))) reasons.push("consecutive");
  if(settings.ending && model.sampleSize && !diyEndProfileSimilar(numbers,model.endProfiles)) reasons.push("ending");
  return reasons;
}

function diyEndGroupCombinationAtRank(game,endDigit,rank) {
  const {min,count}=game.config;
  for(const maximum of diyEndGroupMaximums(game,endDigit)) {
    const block=diyChoose(maximum-min,count-1);
    if(rank>=block) { rank-=block; continue; }
    const leading=diyCombinationAtRank(maximum-min,count-1,rank);
    return leading?[...leading.map(number=>number+min-1),maximum]:null;
  }
  return null;
}

function diyFilteredEndGroupPage(game,endDigit,page,model,settings,cacheKey,pageSize=DIY_LIBRARY_PAGE_SIZE) {
  if(!state.diyLibraryFilteredPages) state.diyLibraryFilteredPages=new Map();
  const pages=state.diyLibraryFilteredPages.get(cacheKey)||[];
  const possible=diyEndGroupPossibleCount(game,endDigit);
  while(pages.length<=page) {
    const previous=pages.at(-1);
    const startRank=previous?previous.nextRank:0;
    const acceptedBefore=previous?previous.acceptedThrough:0;
    let rank=startRank;
    const combinations=[];
    const blocked={sum:0,consecutive:0,ending:0};
    let scanned=0;
    while(rank<possible && combinations.length<pageSize) {
      const numbers=diyEndGroupCombinationAtRank(game,endDigit,rank);
      if(!numbers) break;
      const reasons=diyScreenCombination(numbers,model,settings);
      if(!reasons.length) combinations.push(numbers);
      else reasons.forEach(reason=>blocked[reason]++);
      rank++;
      scanned++;
    }
    pages.push({
      combinations, startRank, nextRank:rank, acceptedBefore,
      acceptedThrough:acceptedBefore+combinations.length,
      scanned, blocked, hasNext:rank<possible,
    });
    if(rank>=possible) break;
  }
  state.diyLibraryFilteredPages.set(cacheKey,pages);
  return pages[page]||{combinations:[],startRank:0,nextRank:0,acceptedBefore:0,acceptedThrough:0,scanned:0,blocked:{sum:0,consecutive:0,ending:0},hasNext:false};
}

function diyLibraryDrawnStats(game) {
  const stats=new Map();
  const key=game.config.key;
  const {count}=game.config;
  const positionSensitive=key==="pick3"||key==="daily4";
  for(const draw of game.draws) {
    if(!draw.numbers||draw.numbers.length!==count) continue;
    const numbers=positionSensitive?draw.numbers.slice():draw.numbers.slice().sort((a,b)=>a-b);
    const group=positionSensitive?"all":String(numbers.at(-1)%10);
    const identity=positionSensitive?numbers.map(String).join(""):numbers.join(",");
    let stat=stats.get(group);
    if(!stat) { stat={occurrences:0,unique:new Set(),byCombo:new Map()}; stats.set(group,stat); }
    stat.occurrences++;
    stat.unique.add(identity);
    const comboStat=stat.byCombo.get(identity)||{count:0,lastSeen:""};
    comboStat.count++;
    if(draw.date && (!comboStat.lastSeen || draw.date>comboStat.lastSeen)) comboStat.lastSeen=draw.date;
    stat.byCombo.set(identity,comboStat);
  }
  return stats;
}

function diyLibrarySummary(possible,stat) {
  const unique=stat?.unique.size||0;
  const occurrences=stat?.occurrences||0;
  return {
    unique,
    occurrences,
    remaining:Math.max(0,possible-unique),
  };
}

function renderDIYCombinationLibrary(game) {
  const key=game.config.key;
  const pageSize=DIY_LIBRARY_PAGE_SIZE;
  const drawnStats=diyLibraryDrawnStats(game);

  if(key==="pick3"||key==="daily4") {
    const digits=game.config.count;
    const possible=10**digits;
    const search=(state.diyLibrarySearches.get(key)||"").replace(/[^0-9]/g,"").slice(0,digits);
    const matches=[];
    // The complete library is only 1,000 or 10,000 entries; enumerate in
    // numeric order so 000/0000 remain intact and page boundaries are stable.
    for(let value=0;value<possible;value++) {
      const combo=String(value).padStart(digits,"0");
      if(!search||combo.includes(search)) matches.push(combo);
    }
    const totalPages=Math.max(1,Math.ceil(matches.length/pageSize));
    const page=Math.max(0,Math.min(totalPages-1,state.diyLibraryPages.get(key)||0));
    state.diyLibraryPages.set(key,page);
    const start=page*pageSize;
    const visible=matches.slice(start,start+pageSize);
    const stat=drawnStats.get("all");
    const counts=diyLibrarySummary(possible,stat);
    const rows=visible.map((combo,index)=>{
      const comboStat=stat?.byCombo.get(combo);
      const occurrences=comboStat?.count||0;
      const lastSeen=comboStat?.lastSeen||"";
      return '<tr><td>'+(start+index+1).toLocaleString()+'</td>'+
        '<td class="number diy-library-combo">'+combo+'</td>'+
        '<td>'+occurrences.toLocaleString()+'</td>'+
        '<td data-sort-value="'+esc(lastSeen)+'">'+(lastSeen?esc(lastSeen):"—")+'</td>'+
        '<td><button type="button" class="button" data-diy-library-load="1" data-diy-library-kind="digits" data-diy-library-combo="'+combo+'">Load as Seed</button></td></tr>';
    }).join("");
    return '<section class="panel diy-combination-library">'+
      '<div class="toolbar"><h4>Complete Combination Library</h4><span class="muted">'+possible.toLocaleString()+' possible</span></div>'+
      '<p class="panel-note">'+game.config.title+' library: every ordered digit sequence from '+
      String(0).padStart(digits,"0")+' through '+String(possible-1).padStart(digits,"0")+
      ', including repeats and leading zeroes. Drawn counts use the loaded history across all available sessions.</p>'+
      '<div class="diy-library-summary">'+
      '<div><small>Possible</small><b>'+possible.toLocaleString()+'</b></div>'+
      '<div><small>Distinct drawn</small><b>'+counts.unique.toLocaleString()+'</b></div>'+
      '<div><small>Draw occurrences</small><b>'+counts.occurrences.toLocaleString()+'</b></div>'+
      '<div><small>Not yet drawn</small><b>'+counts.remaining.toLocaleString()+'</b></div></div>'+
      '<div class="toolbar"><label for="diyLibrarySearch">Find sequence</label>'+
      '<input id="diyLibrarySearch" type="search" inputmode="numeric" maxlength="'+digits+
      '" value="'+esc(search)+'" placeholder="Optional digit filter">'+
      '<span class="muted">'+matches.length.toLocaleString()+' matches</span></div>'+
      '<div class="toolbar"><button type="button" class="button" data-diy-library-page="prev" '+(page<=0?'disabled':'')+'>Previous 100</button>'+
      '<span class="muted">Page '+(page+1).toLocaleString()+' of '+totalPages.toLocaleString()+
      ' · '+(matches.length?(start+1).toLocaleString()+'–'+(start+visible.length).toLocaleString():'0')+'</span>'+
      '<button type="button" class="button" data-diy-library-page="next" '+((page+1)*pageSize>=matches.length?'disabled':'')+'>Next 100</button></div>'+
      '<div class="grid-scroll diy-library-scroll"><table><thead><tr><th>#</th><th>Combination</th><th>Times drawn</th><th>Last Seen</th><th></th></tr></thead><tbody>'+
      (rows||'<tr><td colspan="5" class="empty">No combinations match this search.</td></tr>')+
      '</tbody></table></div></section>';
  }

  if(key!=="pick3"&&key!=="daily4") {
    const selectedGroup=state.diyLibraryGroups.has(key)?state.diyLibraryGroups.get(key):0;
    state.diyLibraryGroups.set(key,selectedGroup);
    const pageKey=key+":"+selectedGroup;
    const view=state.diyLibraryViews.get(pageKey)||"all";
    const showDrawnOnly=view==="drawn";
    const sortDirection=state.diyLibrarySorts.get(pageKey)||"desc";
    const screenSettings=state.diyLibraryPatternFilters.get(pageKey)||{sum:true,consecutive:true,ending:true};
    const screenModel=diyHistoricalPatternModel(game,selectedGroup);
    const screeningActive=!showDrawnOnly&&(screenSettings.sum||screenSettings.consecutive||screenSettings.ending);
    const screenCacheKey=pageKey+":"+state.selectedIndex+":"+[screenSettings.sum?1:0,screenSettings.consecutive?1:0,screenSettings.ending?1:0].join("");
    const possible=diyEndGroupPossibleCount(game,selectedGroup);
    const stat=drawnStats.get(String(selectedGroup));
    const counts=diyLibrarySummary(possible,stat);
    const numberCoverage=diyNumberCoverage(game,selectedGroup,stat);
    const endingDigitKey=pageKey;
    const targetEndingDigit=state.diyLibraryEndingDigits.get(endingDigitKey)??0;
    const endingDigitDistribution=diyEndingDigitDistribution(game,selectedGroup,targetEndingDigit,stat);
    const endingDigitAssumption=diyEndingDigitAssumption(game,selectedGroup,targetEndingDigit);
    const endingDigitNumbers=Array.from({length:game.config.max-game.config.min+1},(_,index)=>game.config.min+index).filter(number=>number%10===targetEndingDigit);
    const totalAll=diyChoose(game.config.max-game.config.min+1,game.config.count);
    // Each end-number group is indexed and sorted independently. Drawn-only
    // mode sorts all historical entries in this group before pagination.
    const drawnEntries=stat?[...stat.byCombo.entries()].map(([identity,comboStat])=>({
      identity,
      numbers:identity.split(",").map(Number),
      count:comboStat.count||0,
      lastSeen:comboStat.lastSeen||"",
    })).sort((a,b)=>{
      const dateOrder=a.lastSeen.localeCompare(b.lastSeen);
      if(dateOrder) return sortDirection==="asc"?dateOrder:-dateOrder;
      return b.count-a.count||a.identity.localeCompare(b.identity);
    }):[];
    const page=Math.max(0,state.diyLibraryPages.get(pageKey)||0);
    state.diyLibraryPages.set(pageKey,page);
    let filteredPage=null;
    if(screeningActive) filteredPage=diyFilteredEndGroupPage(game,selectedGroup,page,screenModel,screenSettings,screenCacheKey,pageSize);
    const viewCount=showDrawnOnly?drawnEntries.length:screeningActive?filteredPage.acceptedThrough:possible;
    const totalPages=Math.max(1,Math.ceil(viewCount/pageSize));
    const start=page*pageSize;
    const drawnPage=showDrawnOnly?drawnEntries.slice(start,start+pageSize):null;
    const combinations=showDrawnOnly?drawnPage.map(item=>item.numbers):screeningActive?filteredPage.combinations:diyEndGroupPage(game,selectedGroup,page,pageSize);
    const hasNext=showDrawnOnly?(page+1)*pageSize<drawnEntries.length:screeningActive?filteredPage.hasNext:(page+1)*pageSize<possible;
    const filteredPageBlocked=filteredPage?.blocked||{sum:0,consecutive:0,ending:0};
    const rows=combinations.map((numbers,index)=>{
      const drawnItem=showDrawnOnly?drawnPage[index]:null;
      const identity=drawnItem?.identity||numbers.join(",");
      const comboStat=drawnItem||stat?.byCombo.get(identity);
      const occurrences=comboStat?.count||0;
      const lastSeen=comboStat?.lastSeen||"";
      const lastSeenLabel=lastSeen?esc(lastSeen):(occurrences?"Date unavailable":"Not drawn");
      return '<tr><td>'+(start+index+1).toLocaleString()+'</td>'+
        '<td class="number diy-library-combo">'+esc(formatCombo(game,numbers))+'</td>'+
        '<td>'+(numbers.at(-1)%10)+'</td><td>'+occurrences.toLocaleString()+'</td>'+
        '<td data-sort-value="'+esc(lastSeen)+'">'+lastSeenLabel+'</td>'+
        '<td><button type="button" class="button" data-diy-library-load="1" data-diy-library-kind="numbers" data-diy-library-combo="'+identity+'">Load as Seed</button></td></tr>';
    }).join("");
    const groups=Array.from({length:10},(_,digit)=>{
      const groupPossible=diyEndGroupPossibleCount(game,digit);
      const groupStat=drawnStats.get(String(digit));
      const groupCounts=diyLibrarySummary(groupPossible,groupStat);
      return '<button type="button" class="diy-library-group '+(digit===selectedGroup?'active':'')+
        '" data-diy-library-group="'+digit+'" aria-pressed="'+(digit===selectedGroup?'true':'false')+'">'+
        '<b>End '+digit+'</b><small>Built '+groupPossible.toLocaleString()+'</small>'+
        '<small>Unique drawn '+groupCounts.unique.toLocaleString()+'</small>'+
        '<small>Occurrences '+groupCounts.occurrences.toLocaleString()+'</small></button>';
    }).join("");
    return '<section class="panel diy-combination-library">'+
      '<div class="toolbar"><h4>'+esc(game.config.title)+' · Normalized Combination Library</h4><span class="muted">'+totalAll.toLocaleString()+' possible</span></div>'+
      '<p class="panel-note">All '+game.config.count+'-number combinations from '+game.config.min+'–'+game.config.max+' are included and normalized in ascending order. End-number groups 0–9 are based on the largest main number in each combination. Each group is analyzed separately. Bonus and special balls are excluded from this main-number study.</p>'+
      '<div class="diy-library-groups" aria-label="End-number groups">'+groups+'</div>'+
      '<div class="diy-library-summary">'+
      '<div><small>Possible in end '+selectedGroup+'</small><b>'+possible.toLocaleString()+'</b></div>'+
      '<div><small>Distinct drawn</small><b>'+counts.unique.toLocaleString()+'</b></div>'+
      '<div><small>Draw occurrences</small><b>'+counts.occurrences.toLocaleString()+'</b></div>'+
      '<div><small>Not yet drawn</small><b>'+counts.remaining.toLocaleString()+'</b></div></div>'+
      '<div class="toolbar diy-library-view-controls">'+
      '<strong>End-number group '+selectedGroup+'</strong>'+
      '<button type="button" class="button '+(showDrawnOnly?'active':'')+'" data-diy-library-view="drawn">Drawn only · '+drawnEntries.length.toLocaleString()+'</button>'+
      '<button type="button" class="button '+(!showDrawnOnly?'active':'')+'" data-diy-library-view="all">All combinations</button>'+
      (showDrawnOnly?'<button type="button" class="button" data-diy-library-sort="last-seen">Last Seen · '+(sortDirection==="desc"?"newest first":"oldest first")+'</button>':'')+
      '<span class="muted">'+(showDrawnOnly?'Historically drawn in this end group':'Complete group library')+'</span></div>'+
      '<section class="diy-pattern-screen"><h5>Historical combination screen</h5><div class="diy-pattern-screen-note">In All combinations view, combinations failing any enabled test are blocked from the browse list. Tests use earlier drawings in this End group only; the currently selected drawing is held out.</div><div class="diy-pattern-screen-controls">'+
      [['sum','Sum range'],['consecutive','Adjacent consecutive pairs'],['ending','End-digit profile']].map(([filter,label])=>'<button type="button" class="button '+(screenSettings[filter]?'active':'')+'" data-diy-pattern-filter="'+filter+'" aria-pressed="'+(screenSettings[filter]?'true':'false')+'">'+label+' · '+(screenSettings[filter]?'ON':'OFF')+'</button>').join('')+
      '</div><div class="diy-pattern-screen-note">Historical sample: '+screenModel.sampleSize.toLocaleString()+' drawings · sum 2.5th–97.5th percentile band '+(screenModel.sampleSize?screenModel.sumLow+'–'+screenModel.sumHigh:'not available')+' · allowed adjacent consecutive-pair counts '+(screenModel.consecutiveCounts.size?[...screenModel.consecutiveCounts].sort((a,b)=>a-b).join(', '):'none')+' · end-digit profile similarity: exact or within one number moved between ending digits.</div>'+
      (screeningActive?'<div class="diy-pattern-screen-note">Current page scan: '+filteredPage.scanned.toLocaleString()+' combinations checked · '+combinations.length.toLocaleString()+' passed · blocked by sum '+filteredPageBlocked.sum.toLocaleString()+' · consecutive '+filteredPageBlocked.consecutive.toLocaleString()+' · end-digit profile '+filteredPageBlocked.ending.toLocaleString()+'. A combination can fail more than one test.</div>':'<div class="diy-pattern-screen-note">Historical screening is off. All combinations are shown without these exclusions.</div>')+
      '</section>'+
      '<section class="diy-aon-ending-distribution"><h5>Combinations by count of matching ending digits</h5><p class="panel-note">Choose a last digit to count how many main numbers with that ending occur in each '+game.config.count+'-number combination. The results are ordered by how many matching numbers are in the combination.</p><div class="diy-aon-ending-digit-picks">'+
      Array.from({length:10},(_,digit)=>'<button type="button" class="button '+(digit===targetEndingDigit?'active':'')+'" data-diy-library-ending-digit="'+digit+'" aria-pressed="'+(digit===targetEndingDigit?'true':'false')+'">Ends in '+digit+'</button>').join('')+
      '</div><p class="panel-note">Selected ending: <strong>'+targetEndingDigit+'</strong> · matching main numbers: <strong>'+ (endingDigitNumbers.map(number=>String(number).padStart(2,"0")).join(', ')||'none') +'</strong></p><div class="grid-scroll"><table><thead><tr><th>How many in each combo</th><th>Possible combinations</th><th>Distinct drawn</th><th>Draw occurrences</th></tr></thead><tbody>'+
      endingDigitDistribution.map(item=>'<tr><td>'+item.count+'</td><td>'+item.possible.toLocaleString()+'</td><td>'+item.distinct.toLocaleString()+'</td><td>'+item.occurrences.toLocaleString()+'</td></tr>').join('')+
      '</tbody></table></div></section>'+
      '<section class="diy-aon-ending-assumption"><h5>Historical assumption · End '+selectedGroup+' / numbers ending in '+targetEndingDigit+'</h5><p class="panel-note">Uses '+endingDigitAssumption.sampleSize.toLocaleString()+' earlier '+esc(game.config.title)+' drawings in this end group. The currently selected drawing'+(endingDigitAssumption.targetDate?' ('+esc(endingDigitAssumption.targetDate)+' · '+esc(sessionLabel({originalSession:endingDigitAssumption.targetSession}))+')':'')+' is held out. Current and typical gaps are measured in drawings belonging to this end group.</p>'+
      (endingDigitAssumption.sampleSize?'<p class="diy-aon-assumption-lead">Top historical assumption: <strong>'+endingDigitAssumption.top.count+' number'+(endingDigitAssumption.top.count===1?'':'s')+' ending in '+targetEndingDigit+'</strong> · '+endingDigitAssumption.top.times.toLocaleString()+' calls · '+endingDigitAssumption.top.share.toFixed(1)+'% of this end group</p>':'<p class="diy-aon-assumption-lead">There are no earlier drawings in this end-number group for this selected history position.</p>')+
      '<div class="grid-scroll"><table><thead><tr><th>Rank</th><th>Matching numbers per combo</th><th>Times occurred</th><th>Share of group</th><th>Current gap</th><th>Typical gap</th><th>Last Seen</th><th>Score</th></tr></thead><tbody>'+
      endingDigitAssumption.buckets.map((item,index)=>'<tr><td>'+(index+1)+'</td><td>'+item.count+'</td><td>'+item.times.toLocaleString()+'</td><td>'+item.share.toFixed(1)+'%</td><td>'+(item.currentGap==null?'—':item.currentGap.toLocaleString())+'</td><td>'+(item.typicalGap==null?'—':item.typicalGap.toFixed(1))+'</td><td>'+(item.lastSeen?esc(item.lastSeen)+' · '+esc(sessionLabel({originalSession:item.lastSession})):'Never')+'</td><td>'+item.score.toFixed(1)+'</td></tr>').join('')+
      '</tbody></table></div><p class="panel-note">'+endingDigitAssumption.scoring+' A higher score is a historical ranking only; it does not predict or guarantee the next drawing.</p></section>'+
      '<section class="diy-aon-number-frequency"><h5>Number frequency inside End '+selectedGroup+'</h5><p class="panel-note">Each count is how many combinations in this end-number group contain that number. Possible counts cover the full group; drawn counts use historical combinations.</p><div class="diy-aon-number-frequency-grid">'+
      numberCoverage.map(item=>'<div class="diy-aon-number-frequency-item"><b>'+String(item.number).padStart(2,"0")+'</b><span>'+item.possible.toLocaleString()+' possible combos</span><small>'+item.distinct.toLocaleString()+' distinct drawn · '+item.occurrences.toLocaleString()+' draw occurrences</small></div>').join("")+
      '</div></section>'+
      '<div class="toolbar"><button type="button" class="button" data-diy-library-page="prev" '+(page<=0?'disabled':'')+'>Previous 100</button>'+
      '<span class="muted">Page '+(page+1).toLocaleString()+(screeningActive?' · matching #'+(combinations.length?start+1:0).toLocaleString()+'–'+(start+combinations.length).toLocaleString()+' · scanned '+(filteredPage?filteredPage.nextRank.toLocaleString():0).toLocaleString():' of '+totalPages.toLocaleString()+' · '+
      (viewCount?(start+1).toLocaleString()+'–'+Math.min(start+pageSize,viewCount).toLocaleString():"0")+' of '+viewCount.toLocaleString())+'</span>'+
      '<button type="button" class="button" data-diy-library-page="next" '+(!hasNext?'disabled':'')+'>'+ (screeningActive?'Next 100 matches':'Next 100')+'</button></div>'+
      '<div class="grid-scroll diy-library-scroll"><table><thead><tr><th># in group</th><th>Normalized combination</th><th>End digit</th><th>Times drawn</th><th data-diy-library-global-sort="last-seen" aria-sort="'+(sortDirection==="desc"?"descending":"ascending")+'">Last Seen</th><th></th></tr></thead><tbody>'+
      (rows||(showDrawnOnly?'<tr><td colspan="6" class="empty">No drawn combinations in this end-number group.</td></tr>':'<tr><td colspan="6" class="empty">No combinations in this group.</td></tr>'))+
      '</tbody></table></div></section>';
  }
  return '<section class="panel diy-combination-library"><h4>Combination Library</h4><p class="panel-note">Choose a supported game to view its combination-ending analysis.</p></section>';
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
  const historyContext = selectedSessionContext(game);
  const seedKey = seed ? key + ":" + historyContext.session + ":" + state.selectedIndex + ":" + seed.join(",") : "";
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

    const savedRows = saved.map((entry, index) => {
      const history=dialColumnHistoryStatus(game,entry.numbers);
      return '<tr><td>' + (index + 1) + '</td><td>' + (entry.offset + 1) + '</td>'
        + '<td class="number">' + esc(formatCombo(game, entry.numbers)) + '</td>'
        + '<td>' + esc(history.label) + '</td>'
        + '<td data-sort-value="' + esc(history.date||"") + '">' + (history.date?esc(history.date):"—") + '</td>'
        + '<td><button type="button" class="button" data-diy-remove="' + index + '">Remove</button></td></tr>';
    }).join("");
    savedMarkup = '<section class="panel diy-my-combos"><div class="toolbar"><h4>My Combos</h4><span class="muted">'
      + saved.length + ' saved</span><button type="button" class="button" data-action="diy-clear-combos" '
      + (saved.length ? '' : 'disabled') + '>Clear list</button></div>'
      + (saved.length ? '<div class="grid-scroll"><table><thead><tr><th>#</th><th>Dial column</th><th>Combo</th><th>History</th><th>Last Seen</th><th></th></tr></thead><tbody>'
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
    + '</section>'
    + renderDIYCombinationLibrary(game);

  if (seed) updateDIYDial(game);
}

function consecutiveSeedAssumption(game) {
  const target = game.draws[state.selectedIndex] || null;
  const session = drawSessionKey(game, target);
  const sessionDraws = game.draws.filter(draw => drawSessionKey(game, draw) === session);
  const sessionIndex = sessionDraws.findIndex(draw => draw === target);
  const seedDraw = sessionIndex > 0 ? sessionDraws[sessionIndex - 1] : null;
  if (!seedDraw?.numbers || seedDraw.numbers.length !== game.config.count || !target?.numbers) {
    return { target, seedDraw: null, straight: [], boxed: [], straightHit: false, boxedHit: false };
  }
  const seedKey = seedDraw.numbers.join(",");
  const patterns = new Map();
  for (let i = 0; i < sessionIndex - 1; i++) {
    const prior = sessionDraws[i];
    const next = sessionDraws[i + 1];
    if (!prior?.numbers || !next?.numbers || prior.numbers.join(",") !== seedKey) continue;
    const orderedKey = next.numbers.join(",");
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
  const straightHit = all.some(item => item.numbers.join(",") === targetOrdered);
  const boxedHit = !straightHit && boxed.some(item => comboKey(item.numbers) === targetSorted);
  return { target, seedDraw, straight: all, boxed, straightHit, boxedHit, sampleCount: all.reduce((n,x)=>n+x.count,0), session };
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
  return '<section class="panel"><h3>Consecutive-pattern assumption by seed</h3><p class="panel-note">The seed is the previous drawing in the selected session. The model searches earlier consecutive transitions within that same session where the exact ordered main-number seed appeared, then records the next drawing in that session. Only history before the seed is used; the selected outcome is held out for the catch check. Special balls are excluded.</p><div class="selected-actual"><small>Seed · '+esc(seed.date)+' · '+esc(sessionLabel(seed))+'</small><strong class="candidate-value">'+esc(formatCombo(game,seed.numbers))+'</strong><small>Outcome being checked · '+esc(target.date)+' · '+esc(sessionLabel(target))+'</small><strong class="candidate-value">'+esc(formatCombo(game,target.numbers))+'</strong><p>'+result.sampleCount+' prior next-draw observations from this exact seed.</p></div><h4>Straight next-combo patterns</h4><p class="panel-note">'+straightStatus+'</p><div class="grid-scroll"><table><thead><tr><th>Rank</th><th>Next combo</th><th>Times followed seed</th><th>Last Seen</th></tr></thead><tbody>'+(straightRows||'<tr><td colspan="4" class="empty">No earlier consecutive repeats of this exact seed.</td></tr>')+'</tbody></table></div><h4>Box next-combo patterns</h4><p class="panel-note">'+boxedStatus+'</p><div class="grid-scroll"><table><thead><tr><th>Rank</th><th>Next combo</th><th>Times followed seed</th><th>Last Seen</th></tr></thead><tbody>'+(boxedRows||'<tr><td colspan="4" class="empty">No earlier next-combo patterns for this seed.</td></tr>')+'</tbody></table></div></section>';
}

function endingDigitQueueAssumptionMarkup(game) {
  if (["pick3", "daily4"].includes(game.config.key)) return "";
  const queues = Array.from({ length: 10 }, (_, digit) => ({ digit, numbers: new Map() }));
  const { session: selectedSession, priorDraws: sessionDraws } = selectedSessionContext(game);
  const stream = [];
  sessionDraws.forEach((draw, drawIndex) => {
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
    const lastSeen = items[0]?.lastDate || "";
    return '<tr><td class="number"><strong>'+queue.digit+'</strong></td><td>'+next+'</td><td>'+items.length+'</td><td data-sort-value="'+esc(lastSeen)+'">'+(lastSeen?esc(lastSeen):"—")+'</td><td><div class="ending-number-queue">'+(numberQueue || '<span class="muted">No numbers recorded</span>')+'</div></td></tr>';
  }).join("");
  const prediction = likely.length ? likely.map(item => item.digit+' ('+item.count+')').join(' · ') : 'No repeated ending transition available';
  return '<section class="panel"><h3>Sequential ending-digit assumptions</h3><p class="panel-note">Main numbers are read in chronological order within the selected session only, position by position. Each actual number is placed into its ending-digit queue (0–9). Queues are shown with the most recently drawn number first; × is its historical call count. The transition count measures how often the latest observed ending digit in this session was followed by each ending digit in this same session. Special balls are excluded.</p><p class="summary-line">Last ending digit in sequence: <strong>'+(latestDigit == null ? '—' : latestDigit)+'</strong> · Most observed next endings: <strong>'+esc(prediction)+'</strong></p><div class="grid-scroll"><table><thead><tr><th>Ending</th><th>Next-ending transitions</th><th>Unique numbers queued</th><th>Last Seen</th><th>Actual-number queue · newest first</th></tr></thead><tbody>'+rows+'</tbody></table></div></section>';
}

function byOrderReceivedAssumptionMarkup(game) {
  const index = state.selectedIndex;
  const target = game.draws[index] || null;
  const session = drawSessionKey(game, target);
  const sessionDraws = game.draws.filter(draw => drawSessionKey(game, draw) === session);
  const sessionIndex = sessionDraws.findIndex(draw => draw === target);
  const seed = sessionIndex > 0 ? sessionDraws[sessionIndex - 1] : null;
  if (!seed || !target || !seed.numbers || !target.numbers) {
    return '<section class="panel"><h3>Assumptions by order received</h3><p class="panel-note">Select a later drawing. Its previous drawing in the same session supplies the position-by-position seed; the selected drawing is checked as the outcome.</p></section>';
  }
  const rows = Array.from({ length: game.config.count }, (_, position) => {
    const seedNumber = seed.numbers[position];
    const actual = target.numbers[position];
    const actualLastSeenDraw = sessionDraws.slice(0,sessionIndex).filter(draw=>draw.numbers?.[position]===actual).at(-1)||null;
    const actualLastSeen = actualLastSeenDraw?.date||"";
    const counts = new Map();
    for (let i = 0; i < sessionIndex - 1; i++) {
      const prior = sessionDraws[i];
      const next = sessionDraws[i + 1];
      if (prior?.numbers?.[position] !== seedNumber || next?.numbers?.[position] == null) continue;
      const number = next.numbers[position];
      const item = counts.get(number) || { number, count: 0, lastDate: next.date, lastSession: next.originalSession || "draw", lastIndex: i + 1 };
      item.count++;
      if (i + 1 >= item.lastIndex) { item.lastIndex = i + 1; item.lastDate = next.date; item.lastSession = next.originalSession || "draw"; }
      counts.set(number, item);
    }
    const ranked = [...counts.values()].sort((a,b) => b.count-a.count || b.lastIndex-a.lastIndex || a.number-b.number);
    const caught = counts.has(actual);
    const queue = ranked.map((item, rank) => '<span class="received-assumption-number '+(item.number === actual ? "is-actual" : "")+'" title="'+esc(item.count+" times · last "+item.lastDate+" · "+item.lastSession)+'"><b>'+pad2(item.number)+'</b><small>#'+(rank+1)+' · '+item.count+'× · '+esc(item.lastDate||"—")+'</small></span>').join("");
    return '<tr><td><strong>P'+(position+1)+'</strong></td><td class="number">'+pad2(seedNumber)+'</td><td class="number">'+pad2(actual)+'</td><td><span class="assumption-catch '+(caught ? "caught" : "missed")+'">'+(caught ? "IN QUEUE" : "NOT IN QUEUE")+'</span></td><td>'+(ranked.length ? ranked.length : 0)+'</td><td data-sort-value="'+esc(actualLastSeen)+'">'+(actualLastSeen?esc(actualLastSeen):"—")+'</td><td><div class="received-assumption-queue">'+(queue || '<span class="muted">No prior matching seed transitions in this session</span>')+'</div></td></tr>';
  }).join("");
  let specialMarkup = "";
  if (game.config.special && seed.special != null && target.special != null) {
    const specialCounts = new Map();
    for (let i = 0; i < sessionIndex - 1; i++) {
      const prior = sessionDraws[i];
      const next = sessionDraws[i + 1];
      if (prior?.special !== seed.special || next?.special == null) continue;
      const number = next.special;
      const item = specialCounts.get(number) || { number, count: 0, lastDate: next.date, lastSession: next.originalSession || "draw", lastIndex: i + 1 };
      item.count++;
      if (i + 1 >= item.lastIndex) { item.lastIndex = i + 1; item.lastDate = next.date; item.lastSession = next.originalSession || "draw"; }
      specialCounts.set(number, item);
    }
    const ranked = [...specialCounts.values()].sort((a,b) => b.count-a.count || b.lastIndex-a.lastIndex || a.number-b.number);
    const caught = specialCounts.has(target.special);
    const queue = ranked.map((item, rank) => '<span class="received-assumption-number '+(item.number === target.special ? "is-actual" : "")+'" title="'+esc(item.count+" times · last "+item.lastDate+" · "+item.lastSession)+'"><b>'+pad2(item.number)+'</b><small>#'+(rank+1)+' · '+item.count+'×</small></span>').join("");
    const min = game.config.special.min ?? 1;
    const max = game.config.special.max;
    const stats = [];
    for (let number = min; number <= max; number++) {
      const seen = sessionDraws.slice(0, sessionIndex).map((draw, i) => draw.special === number ? i + 1 : null).filter(value => value != null);
      const gaps = seen.slice(1).map((value, i) => value - seen[i]);
      const gapCounts = new Map();
      gaps.forEach(gap => gapCounts.set(gap, (gapCounts.get(gap) || 0) + 1));
      const typical = [...gapCounts].sort((a,b) => b[1]-a[1] || a[0]-b[0])[0]?.[0] ?? "—";
      const currentGap = sessionIndex - (seen.at(-1) || 0);
      stats.push({ number, calls: seen.length, lastIndex: seen.at(-1) || 0, lastDate: seen.length ? sessionDraws[seen.at(-1)-1].date : "Never", currentGap, typical });
    }
    stats.sort((a,b) => b.calls-a.calls || b.lastIndex-a.lastIndex || a.number-b.number);
    const queueStats = stats.map((item, rank) => '<tr><td>'+(rank+1)+'</td><td class="number">'+pad2(item.number)+'</td><td>'+item.calls+'</td><td>'+esc(item.lastDate)+'</td><td>'+item.currentGap+'</td><td>'+item.typical+'</td></tr>').join("");
    specialMarkup = '<section class="panel"><h3>'+esc(game.config.special.label)+' assumption by order received</h3><p class="panel-note">The previous drawing in the '+esc(sessionLabel(seed))+' session supplies the special-value seed. Historical transitions are searched within that same session only; the selected outcome is held out.</p><p class="summary-line">Seed: <strong>'+pad2(seed.special)+'</strong> · Actual: <strong>'+pad2(target.special)+'</strong> · <span class="assumption-catch '+(caught ? "caught" : "missed")+'">'+(caught ? "IN QUEUE" : "NOT IN QUEUE")+'</span> · '+ranked.length+' candidates</p><div class="received-assumption-queue">'+(queue || '<span class="muted">No prior matching special-value transitions in this session</span>')+'</div><h4>Special-value history queue</h4><p class="panel-note">Calls and gaps are calculated only within the selected drawing session.</p><div class="grid-scroll"><table><thead><tr><th>Rank</th><th>'+esc(game.config.special.label)+'</th><th>Calls</th><th>Last Seen</th><th>Current gap</th><th>Typical gap</th></tr></thead><tbody>'+queueStats+'</tbody></table></div></section>';
  }
  return '<section class="panel"><h3>Assumptions by order received</h3><p class="panel-note">The seed is the previous drawing in the selected session ('+esc(sessionLabel(seed))+'). Earlier transitions in that same session are searched for the seed number in each position, and the following drawing in that same session supplies the candidate. Other sessions are not mixed into these gap/transition counts. The selected outcome is held out.</p><div class="selected-actual"><small>Seed draw · '+esc(seed.date)+' · '+esc(sessionLabel(seed))+'</small><strong class="candidate-value">'+esc(formatCombo(game,seed.numbers))+'</strong><small>Outcome being checked · '+esc(target.date)+' · '+esc(sessionLabel(target))+'</small><strong class="candidate-value">'+esc(formatCombo(game,target.numbers))+'</strong></div><div class="grid-scroll"><table><thead><tr><th>Position</th><th>Seed number</th><th>Actual received</th><th>Catch</th><th>Queue size</th><th>Last Seen</th><th>Next-number queue · same session only</th></tr></thead><tbody>'+rows+'</tbody></table></div></section>'+specialMarkup;
}

function buildSelectedSessionNumberAssumptions(game) {
  const { target, session, priorDraws } = selectedSessionContext(game);
  const seenByNumber = new Map();
  let sessionSequence = 0;
  for (const draw of priorDraws) {
    sessionSequence++;
    // Repeated digits inside a single drawing count once for interval gaps.
    for (const number of new Set(draw.numbers || [])) {
      if (!seenByNumber.has(number)) seenByNumber.set(number, []);
      seenByNumber.get(number).push({ sequence: sessionSequence, date: draw.date });
    }
  }
  const stats = [];
  for (let number = game.config.min; number <= game.config.max; number++) {
    const seen = seenByNumber.get(number) || [];
    const gaps = seen.slice(1).map((item, index) => item.sequence - seen[index].sequence);
    const frequencies = new Map();
    for (const gap of gaps) frequencies.set(gap, (frequencies.get(gap) || 0) + 1);
    const modalGap = [...frequencies].sort((a,b) => b[1]-a[1] || a[0]-b[0])[0] || null;
    const lastSeen = seen.at(-1) || null;
    const currentGap = lastSeen ? priorDraws.length - lastSeen.sequence : priorDraws.length;
    stats.push({
      number,
      session,
      currentGap,
      typicalGap: modalGap?.[0] ?? null,
      typicalCount: modalGap?.[1] ?? 0,
      exactCount: frequencies.get(currentGap) || 0,
      intervals: gaps.length,
      calls: seen.length,
      lastDate: lastSeen?.date || "Never",
    });
  }
  return { target, session, priorDraws, stats };
}

function renderAssumptions() {
  const game = currentGame();
  const mode = state.assumptionMode;
  const context = buildSelectedSessionNumberAssumptions(game);
  const { target, session, priorDraws } = context;
  const items = context.stats.map(item => {
    const score = mode === "frequency"
      ? (item.intervals ? item.exactCount / item.intervals : 0)
      : (item.typicalGap == null ? Infinity : Math.abs(item.currentGap - item.typicalGap));
    return { ...item, score };
  }).sort((a, b) => mode === "frequency"
    ? b.score - a.score || b.exactCount - a.exactCount || a.number - b.number
    : a.score - b.score || b.typicalCount - a.typicalCount || a.number - b.number);

  const dataRows = items.map((row, index) =>
    '<tr><td>' + (index + 1) + '</td><td>' +
    esc(sessionLabel({ originalSession: row.session })) + '</td><td class="number">' +
    pad2(row.number) + '</td><td>' + (row.number % 10) + '</td><td>' + row.currentGap +
    '</td><td>' + (row.typicalGap ?? "—") + '</td><td>' + row.typicalCount +
    '</td><td>' + row.exactCount + '</td><td>' + row.intervals +
    '</td><td>' + esc(row.lastDate) + '</td><td>' + row.calls + '</td></tr>'
  ).join("");

  const sessionName = sessionLabel({ originalSession: session });
  const targetText = target
    ? 'Selected result held out: ' + esc(target.date) + ' · ' + esc(sessionName) + ' · ' + esc(formatCombo(game, target.numbers)) + '.'
    : 'No selected drawing is available.';
  const seedLibraryTitle = [ "pick3", "daily4" ].includes(game.config.key)
    ? 'SlideMate seed groups · ' + esc(sessionName) + ' session only'
    : 'Session-specific seed groups';

  featureContent.innerHTML = drawControls(game) +
    byOrderReceivedAssumptionMarkup(game) + consecutiveAssumptionMarkup(game) + endingDigitQueueAssumptionMarkup(game) +
    '<section class="panel" id="assumptionSeedLibrary">' +
      '<h3>' + seedLibraryTitle + '</h3>' +
      '<p class="panel-note">Groups are rebuilt from prior draws in the selected session only. Changing the selected drawing or session changes the seeds and mate groups. The selected result is not used to build this list.</p>' +
      '<div id="assumptionSeedGroups" class="empty">Building session-specific seed groups…</div></section>' +
    '<section class="panel"><h3>Number interval overview · ' + esc(sessionName) + '</h3>' +
      '<p class="panel-note">Only ' + esc(sessionName) + ' drawings before the selected result are counted (' + priorDraws.length.toLocaleString() +
      ' prior draws). Other sessions are excluded. ' + targetText +
      ' Repeated digits within one drawing count once for number-gap intervals.</p>' +
      '<div class="toolbar"><label for="assumptionMode">Order by</label><select id="assumptionMode">' +
      '<option value="frequency" ' + (mode === "frequency" ? "selected" : "") + '>Most common current gap</option>' +
      '<option value="typical" ' + (mode === "typical" ? "selected" : "") + '>Closest to typical gap</option></select>' +
      '<span class="muted">' + priorDraws.length.toLocaleString() + ' prior ' + esc(sessionName) + ' drawings · session only</span></div>' +
      '<div class="grid-scroll"><table><thead><tr><th>Rank</th><th>Session</th><th>Number</th><th>Ending</th><th>Current gap</th><th>Typical gap</th><th>Typical count</th><th>Current-gap matches</th><th>Intervals</th><th>Last Seen</th><th>Calls</th></tr></thead><tbody>' +
      (dataRows || '<tr><td colspan="11" class="empty">No prior drawings in this session for the selected result.</td></tr>') +
      '</tbody></table></div></section>';
  renderSessionSlideMateGroups(game);
}

function renderSessionSlideMateGroups(game) {
  const host = document.getElementById("assumptionSeedGroups");
  if (!host) return;
  if (![ "pick3", "daily4" ].includes(game.config.key)) {
    host.textContent = "Session-specific SlideMate seed groups are available for Pick 3 and Daily 4.";
    return;
  }
  const { session, priorDraws } = selectedSessionContext(game);
  const observedSeeds = new Map();
  for (const draw of priorDraws) {
    if (!draw.numbers || draw.numbers.length !== game.config.count) continue;
    const seed = draw.numbers.map(String).join("");
    const item = observedSeeds.get(seed) || { seed, calls: 0, lastDate: "" };
    item.calls++;
    if (draw.date >= item.lastDate) item.lastDate = draw.date;
    observedSeeds.set(seed, item);
  }

  const groups = new Map();
  for (const item of observedSeeds.values()) {
    const numbers = [...item.seed].map(Number);
    const mates = [item.seed, ...mateColumnOrderedCombos(game, numbers).map(values => values.map(String).join(""))];
    const uniqueMates = [...new Set(mates)].sort((a,b) => a.localeCompare(b, undefined, {numeric:true}));
    const signature = uniqueMates.join(";");
    const group = groups.get(signature) || { mates: uniqueMates, seeds: [], calls: 0, lastDate: "" };
    group.seeds.push(item);
    group.calls += item.calls;
    if (item.lastDate > group.lastDate) group.lastDate = item.lastDate;
    groups.set(signature, group);
  }
  const rankedGroups = [...groups.values()].sort((a,b) =>
    b.calls-a.calls || b.lastDate.localeCompare(a.lastDate) ||
    a.seeds[0].seed.localeCompare(b.seeds[0].seed, undefined, {numeric:true})
  );
  const cards = rankedGroups.map((group,index) => {
    group.seeds.sort((a,b) => b.calls-a.calls || b.lastDate.localeCompare(a.lastDate) ||
      a.seed.localeCompare(b.seed, undefined, {numeric:true}));
    const seeds = group.seeds.map(item =>
      '<span class="number" title="' + esc(item.calls + ' calls · last ' + item.lastDate) + '">' +
      esc(item.seed) + '<small> · ' + item.calls + '×</small></span>'
    ).join(' · ');
    return '<details class="dataset"><summary>Group ' + (index+1) + ' · ' +
      group.seeds.length + ' observed seeds · ' + group.calls + ' calls · last ' + esc(group.lastDate) + '</summary>' +
      '<p><strong>Seeds in this session:</strong> ' + seeds + '</p>' +
      '<p><strong>Shared ordered SlideMates:</strong> <span class="number">' + group.mates.map(esc).join(' · ') + '</span></p></details>';
  }).join("");
  host.innerHTML =
    '<p class="summary-line">' + priorDraws.length.toLocaleString() + ' prior ' + esc(sessionLabel({originalSession:session})) +
    ' draws · ' + observedSeeds.size.toLocaleString() + ' observed seeds · ' + rankedGroups.length.toLocaleString() + ' session-specific groups.</p>' +
    '<input id="assumptionSeedSearch" type="search" placeholder="Find a seed or group" aria-label="Find a seed or group">' +
    '<div id="assumptionSeedGroupList">' + (cards || '<div class="empty">No prior seeds in this session yet.</div>') + '</div>';
  const search = document.getElementById("assumptionSeedSearch");
  const list = document.getElementById("assumptionSeedGroupList");
  search?.addEventListener("input", () => {
    const query = search.value.trim().toLowerCase();
    list.querySelectorAll("details").forEach(card => {
      card.hidden = Boolean(query) && !card.textContent.toLowerCase().includes(query);
      if (query && !card.hidden) card.open = true;
    });
  });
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

  const { priorDraws } = selectedSessionContext(game);
  for (const draw of priorDraws) {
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


function playableComboIdentity(game, numbers) {
  return allowsRepeatedMainNumbers(game.config) ? numbers.join(",") : comboKey(numbers);
}

function buildPlayableHistoryFit(game) {
  const context = selectedSessionContext(game);
  const positional = allowsRepeatedMainNumbers(game.config);
  const count = positional ? game.config.count : 1;
  const seenMaps = Array.from({ length: count }, () => new Map());
  let sequence = 0;

  for (const draw of context.priorDraws) {
    sequence++;
    if (positional) {
      for (let position = 0; position < game.config.count; position++) {
        const value = draw.numbers?.[position];
        if (value == null) continue;
        if (!seenMaps[position].has(value)) seenMaps[position].set(value, []);
        seenMaps[position].get(value).push({ sequence, date: draw.date });
      }
    } else {
      for (const value of new Set(draw.numbers || [])) {
        if (!seenMaps[0].has(value)) seenMaps[0].set(value, []);
        seenMaps[0].get(value).push({ sequence, date: draw.date });
      }
    }
  }

  const valueScores = seenMaps.map(seenByValue => {
    const records = [];
    let maxCalls = 1;
    for (let value = game.config.min; value <= game.config.max; value++) {
      const seen = seenByValue.get(value) || [];
      maxCalls = Math.max(maxCalls, seen.length);
      const gaps = seen.slice(1).map((item, index) => item.sequence - seen[index].sequence).sort((a,b)=>a-b);
      const middle = Math.floor(gaps.length / 2);
      const typicalGap = gaps.length
        ? (gaps.length % 2 ? gaps[middle] : (gaps[middle-1] + gaps[middle]) / 2)
        : null;
      const last = seen.at(-1) || null;
      const currentGap = last ? context.priorDraws.length - last.sequence : context.priorDraws.length;
      records.push({ value, calls: seen.length, typicalGap, currentGap, lastDate: last?.date || "Never" });
    }
    return new Map(records.map(item => {
      const frequencyFit = item.calls / maxCalls;
      const gapFit = item.typicalGap == null
        ? (item.calls ? 0.25 : 0)
        : 1 / (1 + Math.abs(item.currentGap - item.typicalGap) / Math.max(1, item.typicalGap));
      const recencyScale = Math.max(1, item.typicalGap ?? context.priorDraws.length ?? 1);
      const recencyFit = item.calls ? 1 / (1 + item.currentGap / recencyScale) : 0;
      const score = item.calls
        ? frequencyFit * 0.45 + gapFit * 0.35 + recencyFit * 0.20
        : 0;
      return [item.value, { ...item, score }];
    }));
  });

  return {
    target: context.target,
    session: context.session,
    priorDraws: context.priorDraws,
    positional,
    valueScores
  };
}

function scorePlayableCombo(game, numbers, fit) {
  const scores = numbers.map((value, position) => {
    const map = fit.valueScores[fit.positional ? position : 0];
    return map.get(value)?.score || 0;
  });
  return scores.reduce((sum, score) => sum + score, 0) / Math.max(1, scores.length);
}

function makePlayableCandidates(game, excludedCombos, limit = 12) {
  const config = game.config;
  const minimum = config.min;
  const rangeSize = config.max - minimum + 1;
  const count = config.count;
  if (count > rangeSize) return [];

  const fit = buildPlayableHistoryFit(game);
  const found = new Map();
  const add = values => {
    const numbers = fit.positional ? values.slice() : values.slice().sort((a,b)=>a-b);
    const key = playableComboIdentity(game, numbers);
    if (found.has(key) || !isNewPlayableCandidate(game, numbers, excludedCombos)) return;
    numbers.playableScore = scorePlayableCombo(game, numbers, fit);
    found.set(key, numbers);
  };

  if (fit.positional) {
    // Full ordered search for Pick 3/Daily 4 preserves each digit position.
    const total = rangeSize ** count;
    for (let code = 0; code < total; code++) {
      let remainder = code;
      const numbers = Array(count);
      for (let position = count - 1; position >= 0; position--) {
        numbers[position] = minimum + (remainder % rangeSize);
        remainder = Math.floor(remainder / rangeSize);
      }
      add(numbers);
    }
  } else {
    // Weighted deterministic sampling is based on the selected session's
    // observed number frequencies and gaps, not on a session-blind random pool.
    const seedText = [
      config.key, fit.session, fit.target?.date || "start",
      fit.target?.sequence || 0, fit.priorDraws.length, state.playableAssumptionSeed
    ].join("|");
    let seed = 2166136261;
    for (const ch of seedText) {
      seed ^= ch.charCodeAt(0);
      seed = Math.imul(seed, 16777619) >>> 0;
    }
    const random = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const scoreMap = fit.valueScores[0];
    const attempts = Math.max(30000, limit * 5000);
    for (let attempt = 0; attempt < attempts; attempt++) {
      const available = Array.from({ length: rangeSize }, (_, index) => minimum + index);
      const numbers = [];
      while (numbers.length < count && available.length) {
        const weights = available.map(value => {
          const score = scoreMap.get(value)?.score || 0;
          return 0.025 + score * score;
        });
        const weightTotal = weights.reduce((sum, value) => sum + value, 0);
        let pick = random() * weightTotal;
        let chosen = weights.length - 1;
        for (let index = 0; index < weights.length; index++) {
          pick -= weights[index];
          if (pick <= 0) { chosen = index; break; }
        }
        numbers.push(available.splice(chosen, 1)[0]);
      }
      if (numbers.length === count) add(numbers);
    }
  }

  return [...found.values()]
    .sort((a,b) => b.playableScore - a.playableScore ||
      playableComboIdentity(game,a).localeCompare(playableComboIdentity(game,b), undefined, {numeric:true}))
    .slice(0, limit);
}

function renderPlayableAssumptions() {
  const game = currentGame();
  const config = game.config;
  const allowsRepeats = allowsRepeatedMainNumbers(config);
  const excluded = selectedSessionRepeatExclusions(game);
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

  const candidateRows = candidates.map((numbers, index) => {
    const lastMatch=latestFullComboMatch(game,numbers);
    return "<tr><td>" + (index + 1) + "</td>"
      + '<td class="number">' + esc(formatCombo(game, numbers)) + "</td>"
      + "<td>" + numbers.reduce((sum, value) => sum + value, 0) + "</td>"
      + '<td><strong>' + (numbers.playableScore * 100).toFixed(1) + '%</strong></td>'
      + '<td data-sort-value="' + esc(lastMatch?.date||"") + '">' + (lastMatch?.date?esc(lastMatch.date):"—") + '</td>'
      + '<td>' + playableMatchMarkup(game, numbers) + '</td>'
      + '<td><button type="button" class="button" data-action="playable-use-seed" data-playable-seed="' + index + '">Use as Seed</button></td></tr>';
  }).join("");

  const firstSeed = candidates[0] || null;
  const seedMarkup = firstSeed
    ? '<section class="selected-actual playable-seed"><small>Playable assumption seed · candidate 1</small>'
      + '<strong class="candidate-value">' + esc(formatCombo(game, firstSeed)) + "</strong>"
      + '<small>Selected-session historical fit: ' + (firstSeed.playableScore * 100).toFixed(1) + '%</small>'
      + '<div class="candidate-hits">' + playableMatchMarkup(game, firstSeed) + '</div>'
      + "<p>Load this playable combination into DIY Sliding Dial as the starting seed. The dial then shifts all main-number rows together.</p>"
      + '<button type="button" class="button primary" data-action="playable-use-seed" data-playable-seed="0">Use as DIY Seed</button></section>'
    : '<div class="empty">No playable seed found in the searched legal range.</div>';

  const seedSummary = ["pick3", "daily4"].includes(config.key) ? (() => {
    const seed = selectedDraw(game)?.numbers?.slice() || null;
    if (!seed) return '<section class="panel"><h3>Seed-based straight and box assumptions</h3><p class="panel-note">Select a drawing to use its session-specific actual as the seed.</p></section>';
    const byType = seedDialRows(game, seed);
    const makeRows = type => byType.filter(row => row.status.type === type).map(row => '<tr><td>' + (row.offset + 1) + '</td><td class="number">' + esc(formatCombo(game, row.numbers)) + '</td><td>' + esc(row.status.label) + '</td><td data-sort-value="' + esc(row.status.date||"") + '">' + (row.status.date?esc(row.status.date):"—") + '</td><td>' + row.numbers.reduce((a,b)=>a+b,0) + '</td></tr>').join("");
    const straight = makeRows("straight"), boxed = makeRows("boxed");
    return '<section class="panel"><h3>Seed-based straight and box assumptions</h3><p class="panel-note">Selected-session seed: <strong>' + esc(formatCombo(game, seed)) + '</strong>. Candidate columns are generated from this selected drawing and checked against earlier drawings in this session only. Straight means exact position order; Box means the same digits in another order. These are historical matches, not guaranteed next draws.</p><div class="grid-scroll"><h4>Next straight combinations</h4><table><thead><tr><th>Shift</th><th>Combination</th><th>History status</th><th>Last Seen</th><th>Sum</th></tr></thead><tbody>' + (straight || '<tr><td colspan="5" class="empty">No straight matches in this seed dial.</td></tr>') + '</tbody></table><h4>Next box combinations</h4><table><thead><tr><th>Shift</th><th>Combination</th><th>History status</th><th>Last Seen</th><th>Sum</th></tr></thead><tbody>' + (boxed || '<tr><td colspan="5" class="empty">No box matches in this seed dial.</td></tr>') + '</tbody></table></div></section>';
  })() : "";

  const complementNote = config.key === "allornothing"
    ? " All complement sets are also blocked, including the same 12 numbers in any order."
    : "";
  const dnrMarkup = allowsRepeats
    ? '<section class="panel"><h3>Repeat rules</h3>'
      + '<p class="panel-note">Pick 3 and Daily 4 allow repeated digits. Historical actuals and mate columns are not blocked; only the currently selected actual combo is skipped.</p>'
      + '<p class="summary-line">' + excluded.size.toLocaleString() + " selected combo skipped while generating playable seeds.</p></section>"
    : '<section class="panel"><h3>Do Not Replay</h3>'
      + '<p class="panel-note">Prior actual combinations and every complete mate column from the selected session are blocked, regardless of number order. Other sessions are not mixed in.' + esc(complementNote) + "</p>"
      + '<p class="summary-line"><strong>' + excluded.size.toLocaleString() + "</strong> unique combinations blocked · " + filteredDetails.length.toLocaleString() + " match the current filter.</p>"
      + '<div class="toolbar"><button type="button" class="button primary" data-action="refresh-playable">Find another set of playable combinations</button>'
      + '<input id="doNotReplaySearch" type="search" value="' + esc(state.doNotReplaySearches.get(gameKey) || "") + '" placeholder="Search combo, type, sum, or date" aria-label="Search Do Not Replay list"></div>'
      + '<div class="toolbar"><button type="button" class="button" data-action="dnr-prev-page" ' + (page <= 0 ? "disabled" : "") + '>Previous blocked combos</button>'
      + "<span class=\"muted\">Page " + (page + 1) + " of " + totalPages + " · " + pageSize + " per page</span>"
      + '<button type="button" class="button" data-action="dnr-next-page" ' + ((page + 1) * pageSize >= filteredDetails.length ? "disabled" : "") + '>More blocked combos</button></div>'
      + '<div class="grid-scroll"><table><thead><tr><th>Reason</th><th>Combination</th><th>Sum</th><th>Last Seen</th></tr></thead><tbody>'
      + (blockedRows || '<tr><td colspan="4" class="empty">No historical combinations match this filter.</td></tr>')
      + "</tbody></table></div>"
      + '<small class="muted">The selected session’s prior Do Not Replay set is used when checking every playable candidate; the selected result is held out.</small></section>';

  const rules = allowsRepeats
    ? "Pick 3 and Daily 4 retain P1/P2/P3/P4 order and allow repeated digits. Each position is ranked from this session’s own frequency and gap history."
    : "Candidates contain the required number of unique main numbers and are ranked from the selected session’s number frequency and gap history. Prior actuals and mate columns are excluded.";

  const playableContext = selectedSessionContext(game);
  const playableSessionName = sessionLabel({ originalSession: playableContext.session });
  featureContent.innerHTML = drawControls(game)
    + '<section class="panel"><h3>Playable assumptions · ' + esc(playableSessionName) + '</h3><p class="panel-note">Historical fit uses ' + playableContext.priorDraws.length.toLocaleString() + ' earlier ' + esc(playableSessionName) + ' drawings only. The selected result (' + esc(playableContext.target?.date || "—") + ') is held out. Fit index = frequency 45% + typical-gap fit 35% + current-gap recency 20%. Pick 3 and Daily 4 score each position separately and preserve digit order. This is a historical fit index, not a winning probability.</p></section>'
    + seedSummary + dnrMarkup
    + '<section class="panel"><h3>Playable assumption seed</h3>'
    + '<p class="panel-note">This generated combination is a playable starting seed, not a forecast. You can load it directly into DIY Sliding Dial.</p>'
    + seedMarkup
    + '<div class="toolbar"><button type="button" class="button primary" data-action="refresh-playable">Generate another playable seed set</button></div>'
    + "<h3>Other playable combinations</h3><p class=\"panel-note\">" + rules + "</p>"
    + '<div class="grid-scroll"><table><thead><tr><th>#</th><th>Playable combination</th><th>Sum</th><th>Session fit</th><th>Last Seen</th><th>Full-combo match</th><th></th></tr></thead><tbody>'
    + (candidateRows || '<tr><td colspan="7" class="empty">No playable combinations found in the searched legal range.</td></tr>')
    + "</tbody></table></div></section>";
}

function renderSpecial() {
  const game = currentGame();
  const { config } = game;
  if (!config.special) return;
  const { target, session, priorDraws } = selectedSessionContext(game);
  const min = config.special.min ?? 1;
  const max = config.special.max;
  const stats = [];
  for (let ball = min; ball <= max; ball++) {
    const seen = [];
    priorDraws.forEach((draw,index) => {
      if (draw.special === ball) seen.push({ sequence:index+1,date:draw.date });
    });
    const gaps = seen.slice(1).map((item,index) => item.sequence-seen[index].sequence);
    const gapCounts = new Map();
    for (const gap of gaps) gapCounts.set(gap,(gapCounts.get(gap)||0)+1);
    const typical = [...gapCounts].sort((a,b)=>b[1]-a[1]||a[0]-b[0])[0]?.[0] ?? "—";
    const last = seen.at(-1);
    stats.push({ball,calls:seen.length,lastSequence:last?.sequence||0,lastDate:last?.date||"Never",
      currentGap:last?priorDraws.length-last.sequence:priorDraws.length,typical});
  }
  stats.sort((a,b)=>b.calls-a.calls||b.lastSequence-a.lastSequence||a.ball-b.ball);
  const rows = stats.map((stat,index) =>
    "<tr><td>" + esc(sessionLabel({originalSession:session})) + "</td><td>" + (index+1) +
    "</td><td class=\"number\">" + pad2(stat.ball) + "</td><td>" + stat.calls + "</td><td>" +
    esc(stat.lastDate) + "</td><td>" + stat.currentGap + "</td><td>" + stat.typical + "</td></tr>"
  ).join("");
  const lastSpecialSequence = new Map();
  const historyRecords = priorDraws.map((draw,index) => {
    const sequence = index + 1;
    const ball = draw.special;
    const gap = ball == null || !lastSpecialSequence.has(ball)
      ? null
      : sequence - lastSpecialSequence.get(ball);
    if (ball != null) lastSpecialSequence.set(ball, sequence);
    return { draw, sequence, gap };
  });
  const history = historyRecords.slice(-100).reverse().map(item =>
    "<tr><td>" + esc(sessionLabel({originalSession:session})) + "</td><td>" +
    (game.draws.indexOf(item.draw)+1) + "</td><td>" + item.sequence + "</td><td>" +
    esc(item.draw.date) + "</td><td>" + (item.draw.special==null?"—":pad2(item.draw.special)) +
    "</td><td>" + (item.gap ?? "—") + "</td></tr>"
  ).join("");
  const targetText = target
    ? " · target held out: " + esc(target.date) + " · " + esc(sessionLabel(target)) + " · " + esc(formatCombo(game,target.numbers))
    : "";
  featureContent.innerHTML =
    "<section class=\"panel\"><h3>" + esc(config.special.label) + " queue · " +
    esc(sessionLabel({originalSession:session})) + "</h3><p class=\"panel-note\">Rankings and gaps use only prior drawings in the selected session. Other sessions and the selected result are excluded.</p><p class=\"summary-line\">" +
    priorDraws.length.toLocaleString() + " prior session drawings" + targetText + "</p>" +
    "<div class=\"grid-scroll\"><table><thead><tr><th>Session</th><th>Queue position</th><th>" + esc(config.special.label) +
    "</th><th>Calls</th><th>Last Seen</th><th>Current gap</th><th>Typical gap</th></tr></thead><tbody>" + rows +
    "</tbody></table></div></section><section class=\"panel\"><h3>Recent " + esc(config.special.label) +
    " history · " + esc(sessionLabel({originalSession:session})) + "</h3><div class=\"grid-scroll\"><table><thead><tr><th>Session</th><th>Global sequence</th><th>Session sequence</th><th>Date</th><th>" +
    esc(config.special.label) + "</th><th>Session gap</th></tr></thead><tbody>" + history + "</tbody></table></div></section>";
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
  const selectedDrawForSession = game.draws[state.selectedIndex];
  const selectedSession = drawSessionKey(game, selectedDrawForSession);
  game.draws.forEach((draw, globalIndex) => {
    const drawSession = drawSessionKey(game, draw);
    if (globalIndex >= state.selectedIndex || drawSession !== selectedSession) return;
    const value = isSpecial ? draw.special : draw.numbers[position];
    if (value == null) return;
    const index = events.length;
    const use = { index, globalIndex, date: draw.date, session: draw.originalSession || "draw" };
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
  return { currentValue, currentClass, bestClass: best, bestNumber, valuesByClass, counts, lastIndex, lastUseValue, lastUseClass, total: events.length, session: selectedSession };
}

function renderDialComboFamily(game) {
  const draw = selectedDraw(game);
  const host = document.getElementById("dialComboFamily");
  if (!host || !draw?.numbers?.length) return;

  const normalized = draw.numbers.slice().sort((a, b) => a - b);
  const normalizedKey = normalized.join(",");
  const normalizedText = normalized.map(number => pad2(number)).join(" · ");
  const isSmallOrderedGame = ["pick3", "daily4"].includes(game.config.key);

  if (isSmallOrderedGame) {
    const counts = new Map();
    normalized.forEach(number => counts.set(number, (counts.get(number) || 0) + 1));
    const permutations = [];
    const build = prefix => {
      if (prefix.length === normalized.length) {
        permutations.push(prefix.slice());
        return;
      }
      for (const [number, count] of counts) {
        if (!count) continue;
        counts.set(number, count - 1);
        prefix.push(number);
        build(prefix);
        prefix.pop();
        counts.set(number, count);
      }
    };
    build([]);

    const rows = permutations.map(numbers => {
      const key = numbers.join(",");
      const occurrences = game.draws.filter(item => item.numbers?.join(",") === key);
      const latest = occurrences.at(-1);
      const isSelected = key === draw.numbers.join(",");
      return "<tr class=\"" + (isSelected ? "selected-row" : "") + "\"><td class=\"number\">" +
        numbers.map(number => String(number)).join("") + (isSelected ? " · selected" : "") +
        "</td><td>" + occurrences.length + "</td><td>" +
        (latest ? esc(latest.date + " · " + sessionLabel(latest)) : "Not seen in loaded history") +
        "</td></tr>";
    }).join("");

    host.innerHTML = "<section class=\"panel\"><h3>Permutation family and mates</h3>" +
      "<p class=\"panel-note\">Normalized family: <strong class=\"number\">" +
      normalized.map(number => String(number)).join("") +
      "</strong>. Each distinct ordering is listed once. The selected straight is marked; other orderings are its mates. Only exact ordered history matches count as occurrences.</p>" +
      "<div class=\"grid-scroll\"><table><thead><tr><th>Permutation</th><th>Exact calls</th><th>Last Seen</th></tr></thead><tbody>" +
      rows + "</tbody></table></div></section>";
    return;
  }

  if (game.config.key === "allornothing") {
    host.innerHTML = "";
    return;
  }

  const matches = game.draws.filter(item =>
    item.numbers?.length === normalized.length &&
    item.numbers.slice().sort((a, b) => a - b).join(",") === normalizedKey
  );
  const rows = matches.slice().reverse().map(item =>
    "<tr><td>" + esc(item.date) + "</td><td>" + esc(sessionLabel(item)) +
    "</td><td class=\"number\">" + esc(item.combo || item.numbers.map(number => pad2(number)).join(" · ")) +
    "</td></tr>"
  ).join("");

  host.innerHTML = "<section class=\"panel\"><h3>Normalized combination and mates</h3>" +
    "<p class=\"panel-note\">Large-game combinations are order-independent. This normalized combination appears once as the primary entry; matching historical arrangements are grouped below as its mates. Special balls are not included.</p>" +
    "<p class=\"summary-line\"><strong class=\"number\">" + esc(normalizedText) +
    "</strong> · " + matches.length + " matching historical appearance" + (matches.length === 1 ? "" : "s") + "</p>" +
    "<div class=\"grid-scroll\"><table><thead><tr><th>Date</th><th>Session</th><th>Draw arrangement (mate)</th></tr></thead><tbody>" +
    (rows || "<tr><td colspan=\"3\" class=\"empty\">No matching appearances in loaded history.</td></tr>") +
    "</tbody></table></div></section>";
}

function renderDial() {
  const game = currentGame();
  featureContent.innerHTML = `
    <section class="panel"><h3>Sliding dial</h3><p class="panel-note">Each position has one aligned value only. The other columns are mates, not additional alignments.</p>
      <div class="session-legend dial-class-legend"><span><i class="swatch-used"></i>Used number</span><span>Each number shows days since last seen in this session; hover for date/session</span><span><b class="dial-member-hit">HIT</b> Selected draw number</span></div>
      ${drawControls(game)}
      <div id="dialContent"></div>
    </section>
    <div id="dialComboFamily"></div>`;
  drawWheel(game);
  renderDialComboFamily(game);
}

function dialShift(length, rotation) {
  return (((rotation / 36) % length) + length) % length;
}

function dialDaysAgoText(use) {
  if (!use?.date) return "—";
  const raw = String(use.date).trim();
  let year, month, day;
  let match = raw.match(/^([0-9]{4})-([0-9]{1,2})-([0-9]{1,2})$/);
  if (match) {
    year = Number(match[1]); month = Number(match[2]); day = Number(match[3]);
  } else {
    match = raw.match(/^([0-9]{1,2})\/([0-9]{1,2})\/([0-9]{4})$/);
    if (!match) return "—";
    month = Number(match[1]); day = Number(match[2]); year = Number(match[3]);
  }
  const drawn = new Date(Date.UTC(year, month - 1, day));
  if (drawn.getUTCFullYear() !== year || drawn.getUTCMonth() !== month - 1 || drawn.getUTCDate() !== day) return "—";
  const now = new Date();
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const elapsed = Math.floor((today - drawn.getTime()) / 86400000);
  if (elapsed < 0) return "Future";
  return elapsed === 1 ? "1 day ago" : elapsed + " days ago";
}

function dialUseText(use) {
  if (!use?.date) return "—";
  const rawDate = String(use.date);
  const isoDate = rawDate.match(/^([0-9]{4})-([0-9]{1,2})-([0-9]{1,2})$/);
  const displayDate = isoDate
    ? `${isoDate[2].padStart(2, "0")}/${isoDate[3].padStart(2, "0")}/${isoDate[1]}`
    : rawDate;
  const session = String(use.session || "").toLowerCase();
  if (!session || session === "draw") return displayDate;
  return `${displayDate}${session[0].toUpperCase()}`;
}

function dialSessionClass(use) {
  const session = String(use?.session || "").toLowerCase();
  return session && session !== "draw" ? `session-${session}` : "session-draw";
}

function sessionLegendHTML() {
  const items = [...SESSIONS.map(session => [session, session]), ["draw", "draw"]];
  return `<div class="session-legend">${items.map(([key, label]) => `<span><i class="swatch-${key}"></i>${esc(label[0].toUpperCase() + label.slice(1))}</span>`).join("")}</div>`;
}

function dialColumnRecencyRanks(values, getUse, preferredValue) {
  const ordered = values.slice().sort((a, b) => {
    const aIndex = getUse(a)?.index ?? -1;
    const bIndex = getUse(b)?.index ?? -1;
    if (aIndex !== bIndex) return bIndex - aIndex;
    if (a === preferredValue && b !== preferredValue) return -1;
    if (b === preferredValue && a !== preferredValue) return 1;
    return a - b;
  });
  return new Map(ordered.map((value, index) => [value, index + 1]));
}

function dialClassCellsHTML(data, rotation, position) {
  const length = 10;
  const shiftIndex = (((Math.round(rotation / 36) % length) + length) % length);
  const game = currentGame();
  const draw = game ? selectedDraw(game) : null;
  const selectedHitValue = game && position === game.config.count && game.config.special
    ? draw?.special
    : draw?.numbers?.[position];
  const rankByEnding = dialColumnRecencyRanks(
    Array.from({ length }, (_, ending) => ending),
    ending => data.lastUseClass?.get(ending),
    data.currentClass
  );
  return Array.from({ length }, (_, index) => {
    const value = (index + shiftIndex) % length;
    const ending = value % 10;
    const use = data.lastUseClass?.get(value);
    const members = (data.valuesByClass?.[value]?.values || []).filter(number => (data.counts?.get(number) || 0) > 0);
    const memberText = members.length ? members.map(number => pad2(number)).join(", ") : "None used yet";
    const memberCells = members.length
      ? members.map(number => {
          const numberUse = data.lastUseValue?.get(number);
          const dateText = dialUseText(numberUse);
          const ageText = dialDaysAgoText(numberUse);
          const selectedHit = number === data.currentValue && number === selectedHitValue;
          const hitLabel = selectedHit ? '<small class="dial-member-hit">HIT</small>' : "";
          return `<span class="dial-member-cell${selectedHit ? " selected-hit" : ""}" title="Number ${pad2(number)} · last seen ${esc(dateText)} · ${esc(ageText)}">` +
            `<b>${pad2(number)}</b><small class="dial-member-age">${esc(ageText)}</small>${hitLabel}</span>`;
        }).join("")
      : '<span class="dial-member-empty">—</span>';
    const title = `Ending digit ${value}: used numbers ${memberText}. Latest call: ${dialUseText(use)}`;
    const classes = [ending === data.currentClass ? "current-class" : "", ending === data.bestClass ? "best-class" : "", value === data.currentValue ? "exact" : "", dialSessionClass(use)].filter(Boolean).join(" ");
    return "<div class=\"dial-cell " + classes + "\" title=\"" + esc(title) + "\"><small class=\"dial-column-order\" title=\"Recency rank: " + rankByEnding.get(value) + " of 10\">" + rankByEnding.get(value) + "</small><b>" + value + "</b><div class=\"dial-members\">" + memberCells + "</div></div>";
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
      if (game) strip.innerHTML = dialClassCellsHTML(getDialStats(game, position), state.dialRotations[key], position);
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
      strip = `<div class="dial-strip dial-class-strip" data-position="${position}" data-length="10" data-class-mode="1" data-auto="${autoRotation}">${dialClassCellsHTML(data, dialRotationFor(position), position)}</div>`;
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
      const rankValues = pool.filter(value => value != null);
      const rankByValue = dialColumnRecencyRanks(
        rankValues,
        value => data.lastUseValue?.get(value),
        data.currentValue
      );
      const cells = Array.from({ length }, (_, index) => {
        const cellCoordinate = (index + shiftIndex) % length;
        const value = pool[cellCoordinate];
        const use = data.lastUseValue?.get(value);
        const isExact = cellCoordinate === coordinate && value === data.currentValue;
        const classes = [isExact ? "exact" : "", use?.date ? "used-number" : "unused-number", dialSessionClass(use)].filter(Boolean).join(" ");
        const shown = value == null ? "—" : game.config.max <= 9 ? String(value) : pad2(value);
        const cellRole = isExact ? "Single alignment value" : "Mate";
        const recencyRank = value == null ? "" : rankByValue.get(value);
        return '<div class="dial-cell ' + classes + '" data-coordinate="' + cellCoordinate + '" title="' + cellRole + ' · recency rank ' + (recencyRank || "—") + ' of 10 · ' + esc(dialUseText(use)) + '"><small class="dial-column-order">' + (recencyRank || "—") + '</small><b>' + shown + '</b><small class="dial-use ' + dialSessionClass(use) + '">' + dialDaysAgoText(use) + '</small>' + (isExact ? '<small class="dial-hit-label">HIT</small>' : '') + '</div>';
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
    ? "Each row has ten base columns, 0–9. A column groups every main number (and special-ball value, where present) ending in that digit. Dates and gaps use this selected session only. Column labels rank recency: 1 is most recent/current and 10 is oldest. Shift rows independently."
    : "One alignment only: the outlined number in each position row is its aligned value. Every other column contains mate numbers, not another alignment. Column labels rank recency: 1 is most recent/current and 10 is oldest. Ages and gaps use this selected session only. Each main-number position repeats the full-column played status; the extra ball row is excluded from the check. Use the single scrollbar below to move all rows together.";
  host.innerHTML = '<p class="summary-line">' + dialNote + '</p>' + statusLegend + rows + sharedScrollbar;
  if (!classMode) attachDialMainRowScrollSync(game);
  if (!classMode) updateDialColumnStatuses();
}

function dialColumnHistoryStatus(game, column) {
  const config = game.config;
  const key = comboKey(column);
  const { session, priorDraws } = selectedSessionContext(game);
  let latest = null;
  const fullRange = config.key === "allornothing"
    ? Array.from({ length: config.max - config.min + 1 }, (_, index) => config.min + index)
    : null;

  priorDraws.forEach((draw, index) => {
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
    const sequence = index + 1;
    if (!latest || sequence > latest.sequence) {
      latest = { type, date: draw.date, session, sequence };
    }
  });

  const sessionName = sessionLabel({ originalSession: session });
  if (!latest) return {
    type: "fresh",
    label: "FRESH · " + sessionName,
    title: "Fresh: this complete column has not appeared in prior " + sessionName + " drawings. The selected result is held out."
  };
  const shortDate = latest.date || "";
  const names = {
    straight: "STR",
    boxed: "BOX",
    "side-a": "A",
    "side-b": "B",
    played: "PLAYED",
  };
  return {
    type: latest.type,
    label: names[latest.type] + (shortDate ? " · " + shortDate : "") + " · " + sessionName,
    title: names[latest.type] + " · last played " + latest.date + " · " + sessionName +
      " · prior selected-session history only; selected result held out.",
    date: latest.date,
    session,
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
  const { priorDraws } = selectedSessionContext(game);
  for (const draw of priorDraws) {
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

function selectedSessionRepeatExclusions(game) {
  if (allowsRepeatedMainNumbers(game.config)) {
    const selected = selectedDraw(game);
    return new Set(selected ? [playableComboIdentity(game, selected.numbers)] : []);
  }
  const excluded = new Set();
  const { priorDraws } = selectedSessionContext(game);
  for (const draw of priorDraws) {
    if (draw.numbers.length !== game.config.count || new Set(draw.numbers).size !== draw.numbers.length) continue;
    for (const key of mateColumnComboKeys(game, draw.numbers)) excluded.add(key);
  }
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

function isNewPlayableCandidate(game, numbers, excludedCombos) {
  return Boolean(numbers)
    && numbers.length === game.config.count
    && (allowsRepeatedMainNumbers(game.config) || new Set(numbers).size === numbers.length)
    && !excludedCombos.has(playableComboIdentity(game, numbers));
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
    '<div class="grid-scroll"><table class="coordinate-table"><thead><tr><th>Dial column</th><th>Created by</th><th>Main-number combo</th><th>History matches</th><th>Match type</th><th>First hit</th><th>Last Seen</th></tr></thead>',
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

function selectDashboardGame(gameKey) {
  if (!state.games.has(gameKey)) return;
  for (const id of Object.values(state.dialAnimations)) cancelAnimationFrame(id);
  for (const id of Object.values(state.orderAnimations)) cancelAnimationFrame(id);
  state.dialAnimations = {};
  state.orderAnimations = {};
  state.gameKey = gameKey;
  state.selectedIndex = Math.max(0, currentGame().draws.length - 1);
  state.diyLibraryPatternModels.clear();
  state.diyLibraryFilteredPages.clear();
  state.queueMode = state.gameKey === "pick3" || state.gameKey === "daily4" ? "position" : "ending";
  state.sumFilter = "All";
  state.sumSearch = "";
  state.sumOrderPages.set(gameKey, 0);
  if (state.feature === "sumFamily" && !currentGame().derived.sumFamily) state.feature = "dial";
  if (["sumSliding", "sumOrder", "sumGap", "sumAssumption"].includes(state.feature) && !["pick3", "daily4"].includes(gameKey)) state.feature = "dial";
  if (state.feature === "special" && !currentGame().config.special) state.feature = "dial";
  state.historyPage = 0;
  state.orderModel = null;
  state.alignmentIndex = 0n;
  state.slideMode = "all";
  state.dialRotations = {};
  state.orderRotations = {};
  state.orderSlideKey = null;
  state.orderAlignActual = true;
  render();
}

gameTabs.addEventListener("click", event => {
  const button = event.target.closest("[data-game]");
  if (!button || !state.games.has(button.dataset.game)) return;
  selectDashboardGame(button.dataset.game);
});

featureTabs.addEventListener("click", event => {
  const button = event.target.closest("[data-feature]");
  if (!button) return;
  state.feature = button.dataset.feature;
  renderFeatureTabs();
  renderFeature();
});


function decorateSortableTableHeaders(root=featureContent) {
  root.querySelectorAll("table thead th").forEach(header=>{
    if(header.querySelector("button,a,input,select")) return;
    const label=(header.textContent||"").trim();
    if(!label) return;
    const button=document.createElement("button");
    button.type="button";
    button.className="table-sort";
    button.dataset.tableSort="1";
    button.textContent=label;
    button.setAttribute("aria-label","Sort by "+label);
    header.replaceChildren(button);
    header.setAttribute("scope","col");
  });
}

const sortableHeaderObserver = new MutationObserver(()=>{
  decorateSortableTableHeaders();
});
sortableHeaderObserver.observe(featureContent,{childList:true,subtree:true});
decorateSortableTableHeaders();

function sortDashboardTableByHeader(header) {
  const table=header.closest("table");
  const body=table?.tBodies?.[0];
  if(!table||!body||!header.closest("thead")) return false;
  const column=header.cellIndex;
  if(column<0||!header.textContent.trim()) return false;
  const headers=Array.from(table.querySelectorAll("thead th"));
  const direction=table.dataset.sortColumn===String(column)&&table.dataset.sortDirection==="asc"?"desc":"asc";
  const collator=new Intl.Collator(undefined,{numeric:true,sensitivity:"base"});
  const rows=Array.from(body.rows).filter(row=>!row.querySelector(".empty"));
  const emptyRows=Array.from(body.rows).filter(row=>row.querySelector(".empty"));
  const values=rows.map((row,index)=>{
    const cell=row.cells[column];
    const raw=(cell?.dataset.sortValue??cell?.textContent??"").replace(/\s+/g," ").trim();
    if(!raw||["—","-","n/a","never"].includes(raw.toLowerCase())) return {row,index,kind:"empty",value:null};
    const dateMatch=raw.match(/^(\d{4}-\d{2}-\d{2})(?:\b|$)/);
    if(dateMatch) return {row,index,kind:"date",value:Date.parse(dateMatch[1]+"T00:00:00Z")||0};
    const numeric=raw.replace(/,/g,"").match(/^[-+]?(?:\d+\.?\d*|\.\d+)\s*%?$/);
    if(numeric) return {row,index,kind:"number",value:Number(numeric[0].replace("%","").trim())};
    return {row,index,kind:"text",value:raw};
  });
  const nonEmpty=values.filter(item=>item.kind!=="empty");
  const kind=nonEmpty.every(item=>item.kind==="number")?"number":
    nonEmpty.every(item=>item.kind==="date")?"date":"text";
  values.sort((a,b)=>{
    if(a.kind==="empty"||b.kind==="empty") return a.kind==="empty"?(b.kind==="empty"?a.index-b.index:1):-1;
    let result=0;
    if(kind==="number"&&a.kind==="number"&&b.kind==="number") result=a.value-b.value;
    else if(kind==="date"&&a.kind==="date"&&b.kind==="date") result=a.value-b.value;
    else result=collator.compare(String(a.value),String(b.value));
    return result===0?a.index-b.index:(direction==="asc"?result:-result);
  });
  // Move complete rows as units so cells, links, badges and controls stay together.
  const fragment=document.createDocumentFragment();
  values.forEach(item=>fragment.appendChild(item.row));
  emptyRows.forEach(row=>fragment.appendChild(row));
  body.replaceChildren(fragment);

  // Re-number rank/index columns after sorting without changing original sequence fields.
  const firstHeader=(headers[0]?.textContent||"").trim();
  if(/^(?:#|rank|# in group)$/i.test(firstHeader)) {
    Array.from(body.rows).filter(row=>!row.querySelector(".empty")).forEach((row,index)=>{
      if(row.cells[0]) row.cells[0].textContent=(index+1).toLocaleString();
    });
  }
  headers.forEach(cell=>cell.removeAttribute("aria-sort"));
  header.setAttribute("aria-sort",direction==="asc"?"ascending":"descending");
  table.dataset.sortColumn=String(column);
  table.dataset.sortDirection=direction;
  let caption=table.querySelector("caption.table-sort-status");
  if(!caption) {
    caption=document.createElement("caption");
    caption.className="table-sort-status";
    table.insertBefore(caption,table.firstChild);
  }
  caption.textContent="Sorted by "+header.textContent.trim()+" · "+(direction==="asc"?"ascending":"descending");
  return true;
}

featureContent.addEventListener("click", event => {
  const diyGlobalSortHeader = event.target.closest("th[data-diy-library-global-sort]");
  if (diyGlobalSortHeader) {
    const key = currentGame().config.key;
    const group = state.diyLibraryGroups.get(key) ?? 0;
    const pageKey = key + ":" + group;
    state.diyLibrarySorts.set(pageKey, (state.diyLibrarySorts.get(pageKey) || "desc") === "desc" ? "asc" : "desc");
    state.diyLibraryPages.set(pageKey, 0);
    renderDIYSlidingDial();
    return;
  }
  const sortControl=event.target.closest("button[data-table-sort]");
  if(sortControl) {
    if(sortDashboardTableByHeader(sortControl.closest("th"))) return;
  }
  const clickedTableHeader=event.target.closest("th");
  if(clickedTableHeader && !event.target.closest("button,a,input,[data-family-sort],[data-template-sort]")) {
    if(sortDashboardTableByHeader(clickedTableHeader)) return;
  }
  const libraryGroup = event.target.closest("[data-diy-library-group]");
  if (libraryGroup) {
    const key = currentGame().config.key;
    state.diyLibraryGroups.set(key, Number(libraryGroup.dataset.diyLibraryGroup));
    state.diyLibraryPages.set(key + ":" + libraryGroup.dataset.diyLibraryGroup, 0);
    renderDIYSlidingDial();
    return;
  }
  const endingDigitFilter = event.target.closest("[data-diy-library-ending-digit]");
  if (endingDigitFilter) {
    const key = currentGame().config.key;
    const group = state.diyLibraryGroups.get(key) ?? 0;
    const pageKey = key + ":" + group;
    state.diyLibraryEndingDigits.set(pageKey, Number(endingDigitFilter.dataset.diyLibraryEndingDigit));
    renderDIYSlidingDial();
    return;
  }
  const patternFilter = event.target.closest("[data-diy-pattern-filter]");
  if (patternFilter) {
    const key=currentGame().config.key;
    const group=state.diyLibraryGroups.get(key)??0;
    const pageKey=key+":"+group;
    const settings={...(state.diyLibraryPatternFilters.get(pageKey)||{sum:true,consecutive:true,ending:true})};
    const filter=patternFilter.dataset.diyPatternFilter;
    if (!(filter in settings)) return;
    settings[filter]=!settings[filter];
    state.diyLibraryPatternFilters.set(pageKey,settings);
    state.diyLibraryPages.set(pageKey,0);
    renderDIYSlidingDial();
    return;
  }
  const libraryView = event.target.closest("[data-diy-library-view]");
  if (libraryView) {
    const key = currentGame().config.key;
    const group = state.diyLibraryGroups.get(key) ?? 0;
    const pageKey = key + ":" + group;
    state.diyLibraryViews.set(pageKey, libraryView.dataset.diyLibraryView);
    state.diyLibraryPages.set(pageKey, 0);
    renderDIYSlidingDial();
    return;
  }
  const librarySort = event.target.closest("[data-diy-library-sort]");
  if (librarySort) {
    const key = currentGame().config.key;
    const group = state.diyLibraryGroups.get(key) ?? 0;
    const pageKey = key + ":" + group;
    state.diyLibrarySorts.set(pageKey, (state.diyLibrarySorts.get(pageKey) || "desc") === "desc" ? "asc" : "desc");
    state.diyLibraryPages.set(pageKey, 0);
    renderDIYSlidingDial();
    return;
  }
  const libraryPage = event.target.closest("[data-diy-library-page]");
  if (libraryPage) {
    const game = currentGame();
    const key = game.config.key;
    const group = state.diyLibraryGroups.get(key) ?? 0;
    const pageKey = key + ":" + group;
    const current = state.diyLibraryPages.get(pageKey) || 0;
    const direction = libraryPage.dataset.diyLibraryPage === "next" ? 1 : -1;
    state.diyLibraryPages.set(pageKey, Math.max(0, current + direction));
    renderDIYSlidingDial();
    return;
  }
  const libraryLoad = event.target.closest("[data-diy-library-load]");
  if (libraryLoad) {
    const game = currentGame();
    const key = game.config.key;
    const values = libraryLoad.dataset.diyLibraryKind === "digits"
      ? [...libraryLoad.dataset.diyLibraryCombo].map(Number)
      : libraryLoad.dataset.diyLibraryCombo.split(",").map(Number);
    if (values.length !== game.config.count || values.some(value => !Number.isInteger(value) || value < game.config.min || value > game.config.max)) return;
    if (!allowsRepeatedMainNumbers(game.config) && new Set(values).size !== game.config.count) return;
    state.diySeedValues.set(key, values.map(String));
    state.diyAppliedSeeds.set(key, values.slice());
    state.diyOffsets.set(key, 0);
    state.diyErrors.delete(key);
    renderDIYSlidingDial();
    return;
  }
  const popupClose = event.target.closest("[data-sum-popup-close]");
  if (popupClose) { document.getElementById("sumGroupPopup")?.remove(); return; }
  if (event.target.classList?.contains("sum-group-backdrop")) { event.target.remove(); return; }
  const sumGroupTrigger = event.target.closest("[data-sum-group]");
  if (sumGroupTrigger) {
    openNormalizedSumPopup(Number(sumGroupTrigger.dataset.sumGroup), sumGroupTrigger.dataset.sumSession || "draw");
    return;
  }
  const sumSlideButton = event.target.closest("[data-sum-session][data-sum-move]");
  if (sumSlideButton) {
    const session = sumSlideButton.dataset.sumSession;
    const track = featureContent.querySelector(`[data-sum-track="${session}"]`);
    if (!track) return;
    const move = sumSlideButton.dataset.sumMove;
    const step = Math.max(120, Math.round(track.clientWidth * 0.72));
    if (move === "first") track.scrollTo({ left: 0, behavior: "smooth" });
    else if (move === "last") track.scrollTo({ left: track.scrollWidth, behavior: "smooth" });
    else track.scrollBy({ left: move === "right" ? step : -step, behavior: "smooth" });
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
    const candidates = makePlayableCandidates(game, selectedSessionRepeatExclusions(game), 12);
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
  if (action === "sum-order-newer" || action === "sum-order-older") {
    const key = game.config.key;
    const page = state.sumOrderPages.get(key) || 0;
    state.sumOrderPages.set(key, Math.max(0, page + (action === "sum-order-older" ? 1 : -1)));
    renderSumByOrder();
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


featureContent.addEventListener("keydown", event => {
  const trigger = event.target.closest("[data-sum-group]");
  if (trigger && (event.key === "Enter" || event.key === " ")) {
    event.preventDefault();
    openNormalizedSumPopup(Number(trigger.dataset.sumGroup), trigger.dataset.sumSession || "draw");
    return;
  }
  if (event.key === "Escape") document.getElementById("sumGroupPopup")?.remove();
});

featureContent.addEventListener("input", event => {
  if (event.target.id === "diyLibrarySearch") {
    const key = currentGame().config.key;
    const cursor = event.target.selectionStart;
    state.diyLibrarySearches.set(key, event.target.value.replace(/[^0-9]/g,""));
    state.diyLibraryPages.set(key,0);
    renderDIYSlidingDial();
    const replacement = document.getElementById("diyLibrarySearch");
    replacement?.focus();
    if(replacement && cursor!=null) replacement.setSelectionRange(cursor,cursor);
  } else if (event.target.matches("[data-diy-seed]")) {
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
  if (event.target.id === "queueMode") { state.queueMode = event.target.value; renderQueueContent(); }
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