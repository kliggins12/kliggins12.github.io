function comboKey(numbers) {
  return numbers.slice().sort((a, b) => a - b).join(",");
}

function isValidSeed(numbers, count, allowRepeats) {
  return Array.isArray(numbers)
    && numbers.length === count
    && numbers.every(Number.isInteger)
    && (allowRepeats || new Set(numbers).size === count);
}

function complementOf(numbers, min, max) {
  const picked = new Set(numbers);
  const values = [];
  for (let value = min; value <= max; value++) {
    if (!picked.has(value)) values.push(value);
  }
  return values;
}

function createHistoryIndex(key, count, min, max, draws) {
  const index = new Map();
  const add = (numbers, record) => {
    const keyText = comboKey(numbers);
    const rows = index.get(keyText) || [];
    rows.push(record);
    index.set(keyText, rows);
  };

  for (let drawIndex = 0; drawIndex < draws.length; drawIndex++) {
    const draw = draws[drawIndex];
    const numbers = draw.numbers.slice(0, count);
    if (!isValidSeed(numbers, count, key === "pick3" || key === "daily4")) continue;
    const ordered = numbers.join(",");
    add(numbers, {
      drawIndex,
      date: draw.date,
      order: ordered,
      side: "A",
    });

    if (key === "allornothing") {
      const opposite = complementOf(numbers, min, max);
      if (opposite.length === count) {
        add(opposite, {
          drawIndex,
          date: draw.date,
          order: opposite.join(","),
          side: "B",
        });
      }
    }
  }
  return index;
}

function makeSeedBatch(key, seedNumbers, count, min, max, allowRepeats) {
  const range = max - min + 1;
  const members = new Map();

  // The actual draw is column zero. Every next column moves every main
  // position by the same dial step. Special/extra balls are never included.
  for (let offset = 0; offset < range; offset++) {
    const numbers = seedNumbers.map(value => min + (((value - min + offset) % range + range) % range));
    if (!isValidSeed(numbers, count, allowRepeats)) continue;
    const keyText = comboKey(numbers);
    if (!members.has(keyText)) {
      members.set(keyText, {
        key: keyText,
        numbers,
        offset,
        source: offset === 0 ? "SEED" : "DIAL",
      });
    }

    if (key === "allornothing") {
      const opposite = complementOf(numbers, min, max);
      if (opposite.length === count && isValidSeed(opposite, count, false)) {
        const oppositeKey = comboKey(opposite);
        if (!members.has(oppositeKey)) {
          members.set(oppositeKey, {
            key: oppositeKey,
            numbers: opposite,
            offset,
            source: "COMPLEMENT",
          });
        }
      }
    }
  }
  return [...members.values()];
}

function summarizeMatches(gameKey, member, hits) {
  let straightHits = 0;
  let boxedHits = 0;
  let sideAHits = 0;
  let sideBHits = 0;

  for (const hit of hits) {
    if (gameKey === "pick3" || gameKey === "daily4") {
      if (hit.order === member.numbers.join(",")) straightHits++;
      else boxedHits++;
    } else if (gameKey === "allornothing") {
      if (hit.side === "B") sideBHits++;
      else sideAHits++;
    } else {
      sideAHits++;
    }
  }

  const dates = hits.map(hit => hit.date).sort();
  return {
    ...member,
    matches: hits.length,
    straightHits,
    boxedHits,
    sideAHits,
    sideBHits,
    firstHit: dates[0] || "",
    lastHit: dates.at(-1) || "",
  };
}

function processSeeds(key, count, allowRepeats, min, max, draws) {
  const history = createHistoryIndex(key, count, min, max, draws);
  const ownerByCombo = new Map();
  const ownerMemberByCombo = new Map();
  const seedRootIndices = Array(draws.length).fill(-1);
  const roots = [];
  const progressStep = 100;

  for (let seedIndex = 0; seedIndex < draws.length; seedIndex++) {
    const seedDraw = draws[seedIndex];
    const seedNumbers = seedDraw.numbers.slice(0, count);
    if (!isValidSeed(seedNumbers, count, allowRepeats)) {
      seedRootIndices[seedIndex] = seedIndex;
      continue;
    }

    const seedKey = comboKey(seedNumbers);
    const existingOwner = ownerByCombo.get(seedKey);
    if (existingOwner != null) {
      // This actual draw is already part of an earlier seed's batch.
      // Preserve that original seed; do not create a competing batch.
      seedRootIndices[seedIndex] = existingOwner;
      continue;
    }

    const root = {
      seedIndex,
      seedDate: seedDraw.date,
      seedNumbers,
      seedKey,
      batchSize: 0,
      templates: [],
    };
    const members = makeSeedBatch(key, seedNumbers, count, min, max, allowRepeats);
    root.batchSize = members.length;

    for (const member of members) {
      if (!ownerByCombo.has(member.key)) {
        ownerByCombo.set(member.key, seedIndex);
        ownerMemberByCombo.set(member.key, {
          seedIndex,
          offset: member.offset,
          source: member.source,
        });
      }
      const hits = history.get(member.key) || [];
      if (hits.length) root.templates.push(summarizeMatches(key, member, hits));
    }

    root.templates.sort((a, b) =>
      a.offset - b.offset
      || a.source.localeCompare(b.source)
      || a.key.localeCompare(b.key, undefined, { numeric: true })
    );
    roots.push(root);
    seedRootIndices[seedIndex] = seedIndex;

    if ((seedIndex + 1) % progressStep === 0 || seedIndex === draws.length - 1) {
      self.postMessage({
        type: "progress",
        key,
        done: seedIndex + 1,
        total: draws.length,
      });
    }
  }

  return {
    roots,
    seedRootIndices,
    seedCount: roots.length,
    memberOwners: Object.fromEntries(ownerMemberByCombo),
  };
}

self.onmessage = event => {
  const { key, count, allowRepeats, min, max, draws } = event.data;
  try {
    const result = processSeeds(
      key,
      count,
      Boolean(allowRepeats),
      min,
      max,
      draws,
    );
    self.postMessage({ type: "complete", key, result });
  } catch (error) {
    self.postMessage({
      type: "error",
      key,
      error: String(error?.message || error),
    });
  }
};
