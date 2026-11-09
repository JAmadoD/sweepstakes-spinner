function parseDelimited(text, delimiter) {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];

    if (ch === '"') {
      if (inQuotes && text[i + 1] === '"') {
        field += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }

    if (!inQuotes && ch === delimiter) {
      row.push(field);
      field = '';
      continue;
    }

    if (!inQuotes && (ch === '\n' || ch === '\r')) {
      if (ch === '\r' && text[i + 1] === '\n') {
        i += 1;
      }
      row.push(field);
      field = '';
      const hasAnyValue = row.some((cell) => String(cell).trim().length > 0);
      if (hasAnyValue) {
        rows.push(row);
      }
      row = [];
      continue;
    }

    field += ch;
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    const hasAnyValue = row.some((cell) => String(cell).trim().length > 0);
    if (hasAnyValue) {
      rows.push(row);
    }
  }

  return rows;
}

function parseCsv(text) {
  const cleanText = text.replace(/^\uFEFF/, '');
  const matrix = parseDelimited(cleanText, ',');
  if (!matrix.length) return { headers: [], rows: [] };

  const headers = matrix[0].map((cell) => String(cell || '').trim());
  const rows = matrix.slice(1).map((cells) => {
    const obj = {};
    headers.forEach((header, index) => {
      obj[header] = String(cells[index] || '').trim();
    });
    return obj;
  });

  return { headers, rows };
}

function normalizeHeaderKey(header) {
  return String(header || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function cleanText(value) {
  return String(value == null ? '' : value).trim().replace(/\s+/g, ' ');
}

function escapeHtml(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[ch]);
}

function safeImageUrl(value) {
  const text = cleanText(value);
  return /^https?:\/\//i.test(text) ? text : '';
}

function toPersonKey(name) {
  return cleanText(name).toLowerCase();
}

const HEADER_ALIASES = {
  name: ['name', 'full_name', 'entrant_name'],
  first_name: ['first_name', 'firstname'],
  last_name: ['last_name', 'lastname'],
  phone: ['phone', 'phone_number', 'phonenumber', 'mobile', 'mobile_number'],
  email: ['email', 'email_address'],
  carrier_name: ['carrier_name', 'current_phone_carrier', 'current_carrier', 'carrier'],
  carrier_price: ['carrier_price', 'current_carrier_price', 'current_carrier_price_per_month'],
  picture_url: [
    'picture_url',
    'photo_url',
    'image_url',
    'upload_a_photo_of_the_sales_receipt_or_the_donations_being_made',
  ],
};

function getFirstValue(rowMap, aliases) {
  for (const alias of aliases) {
    const value = cleanText(rowMap[alias] || '');
    if (value) return value;
  }
  return '';
}

function normalizeRowMap(rawRow) {
  const rowMap = {};
  Object.entries(rawRow || {}).forEach(([header, value]) => {
    const key = normalizeHeaderKey(header);
    if (!key) return;
    rowMap[key] = cleanText(value);
  });
  return rowMap;
}

function extractMainName(rowMap) {
  const explicitName = getFirstValue(rowMap, HEADER_ALIASES.name);
  if (explicitName) return explicitName;

  const firstName = getFirstValue(rowMap, HEADER_ALIASES.first_name);
  const lastName = getFirstValue(rowMap, HEADER_ALIASES.last_name);
  return cleanText([firstName, lastName].filter(Boolean).join(' '));
}

function extractAdditionalNames(rowMap) {
  const buckets = new Map();

  Object.entries(rowMap).forEach(([key, value]) => {
    const firstMatch = key.match(/^full_name_(\d+)_first_name$/);
    const lastMatch = key.match(/^full_name_(\d+)_last_name$/);
    const fullMatch = key.match(/^full_name_(\d+)$/);

    if (firstMatch) {
      const idx = Number(firstMatch[1]);
      const item = buckets.get(idx) || { first: '', last: '', full: '' };
      item.first = value;
      buckets.set(idx, item);
      return;
    }

    if (lastMatch) {
      const idx = Number(lastMatch[1]);
      const item = buckets.get(idx) || { first: '', last: '', full: '' };
      item.last = value;
      buckets.set(idx, item);
      return;
    }

    if (fullMatch) {
      const idx = Number(fullMatch[1]);
      const item = buckets.get(idx) || { first: '', last: '', full: '' };
      item.full = value;
      buckets.set(idx, item);
    }
  });

  const sorted = Array.from(buckets.entries()).sort((a, b) => a[0] - b[0]);
  return sorted
    .map(([, item]) => {
      if (item.full) return cleanText(item.full);
      return cleanText([item.first, item.last].filter(Boolean).join(' '));
    })
    .filter(Boolean);
}

function createImportStats() {
  return {
    rowsRead: 0,
    validRows: 0,
    skippedRows: 0,
    entrantCount: 0,
    bonusMatchesTotal: 0,
  };
}

function buildEntrantsFromRows(rows) {
  const stats = createImportStats();
  const people = new Map();

  rows.forEach((rawRow) => {
    stats.rowsRead += 1;
    const rowMap = normalizeRowMap(rawRow);
    const mainName = extractMainName(rowMap);
    const mainKey = toPersonKey(mainName);

    if (!mainName || !mainKey) {
      stats.skippedRows += 1;
      return;
    }

    stats.validRows += 1;

    const phone = getFirstValue(rowMap, HEADER_ALIASES.phone);
    const email = getFirstValue(rowMap, HEADER_ALIASES.email);
    const carrierName = getFirstValue(rowMap, HEADER_ALIASES.carrier_name);
    const carrierPrice = getFirstValue(rowMap, HEADER_ALIASES.carrier_price);
    const pictureUrl = getFirstValue(rowMap, HEADER_ALIASES.picture_url);

    if (!people.has(mainKey)) {
      people.set(mainKey, {
        key: mainKey,
        name: mainName,
        phone,
        email,
        carrier_name: carrierName,
        carrier_price: carrierPrice,
        picture_url: pictureUrl,
        baseTickets: 0,
        bonusTickets: 0,
        totalTickets: 0,
        remainingTickets: 0,
        wins: 0,
        sourceRows: 0,
        additionalNameKeys: new Set(),
      });
    }

    const person = people.get(mainKey);

    person.baseTickets += 1;
    person.sourceRows += 1;

    if (!person.phone && phone) person.phone = phone;
    if (!person.email && email) person.email = email;
    if (!person.carrier_name && carrierName) person.carrier_name = carrierName;
    if (!person.carrier_price && carrierPrice) person.carrier_price = carrierPrice;
    if (!person.picture_url && pictureUrl) person.picture_url = pictureUrl;

    const additionalNames = extractAdditionalNames(rowMap);
    additionalNames.forEach((extraName) => {
      const extraKey = toPersonKey(extraName);
      if (!extraKey || extraKey === mainKey) return;
      person.additionalNameKeys.add(extraKey);
    });
  });

  const mainSubmitterKeys = new Set(people.keys());
  let totalBonusMatches = 0;

  const entrants = Array.from(people.values()).map((person) => {
    let matches = 0;
    person.additionalNameKeys.forEach((extraKey) => {
      if (mainSubmitterKeys.has(extraKey) && extraKey !== person.key) {
        matches += 1;
      }
    });

    person.bonusTickets = matches;
    person.totalTickets = Math.min(person.baseTickets + person.bonusTickets, 11);
    person.remainingTickets = person.totalTickets;
    totalBonusMatches += matches;

    return person;
  });

  entrants.sort((a, b) => a.name.localeCompare(b.name));

  stats.entrantCount = entrants.length;
  stats.bonusMatchesTotal = totalBonusMatches;

  return { entrants, stats };
}

function secureRandom() {
  // Uniform number in [0, 1) from the browser's cryptographic random source.
  const buf = new Uint32Array(2);
  crypto.getRandomValues(buf);
  return (buf[0] * 2 ** 21 + (buf[1] >>> 11)) / 2 ** 53;
}

function pickWeighted(entries, weightFn) {
  let totalWeight = 0;
  entries.forEach((entry) => {
    totalWeight += Math.max(0, Number(weightFn(entry)) || 0);
  });
  if (totalWeight <= 0) return null;

  let remaining = secureRandom() * totalWeight;
  for (const entry of entries) {
    const weight = Math.max(0, Number(weightFn(entry)) || 0);
    if (remaining < weight) return entry;
    remaining -= weight;
  }
  return entries[entries.length - 1] || null;
}

function csvEscape(value) {
  let text = String(value == null ? '' : value);
  // A cell starting with = + - @ (or a tab or carriage return) runs as a formula in spreadsheet apps.
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  if (/[",\n\r]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

async function parseRowsFromFile(file) {
  const lowerName = String(file.name || '').toLowerCase();

  if (lowerName.endsWith('.xlsx')) {
    if (typeof readXlsxFile === 'undefined') {
      throw new Error('Excel reader did not load. Keep the vendor folder next to index.html.');
    }

    const result = await readXlsxFile(file);
    // Newer versions return every sheet as [{ sheet, data }]; older ones return the first sheet's rows.
    const matrix = Array.isArray(result) && result.length && result[0] && Array.isArray(result[0].data)
      ? result[0].data
      : result;
    if (!Array.isArray(matrix) || !matrix.length) return [];

    const cellText = (cell) => {
      if (cell == null) return '';
      if (cell instanceof Date) return cell.toISOString().slice(0, 10);
      return String(cell);
    };
    const headers = matrix[0].map((cell) => cellText(cell).trim());
    return matrix.slice(1)
      .filter((cells) => cells.some((cell) => cellText(cell).trim()))
      .map((cells) => {
        const obj = {};
        headers.forEach((header, index) => {
          obj[header] = cellText(cells[index]).trim();
        });
        return obj;
      });
  }

  const text = await file.text();
  const { rows } = parseCsv(text);
  return rows;
}

// DOM elements
const fileInput = document.getElementById('fileInput');
const loadSampleBtn = document.getElementById('loadSample');
const entrantSummary = document.getElementById('entrantSummary');
const importDetails = document.getElementById('importDetails');
const spinButton = document.getElementById('spinButton');
const remainingCountEl = document.getElementById('remainingCount');
const ticketPoolCountEl = document.getElementById('ticketPoolCount');
const wheel = document.getElementById('wheel');
const wheelStatus = document.getElementById('wheelStatus');
const winnerPanel = document.getElementById('winnerPanel');
const winnerPicture = document.getElementById('winnerPicture');
const winnerName = document.getElementById('winnerName');
const winnerMeta = document.getElementById('winnerMeta');
const downloadWinnersBtn = document.getElementById('downloadWinners');
const winnerCountEl = document.getElementById('winnerCount');
const winnerTableContainer = document.getElementById('winnerTableContainer');

const prizeNameInput = document.getElementById('prizeNameInput');
const prizeWinnersInput = document.getElementById('prizeWinnersInput');
const addPrizeButton = document.getElementById('addPrizeButton');
const clearPrizesButton = document.getElementById('clearPrizesButton');
const prizeQueueContainer = document.getElementById('prizeQueueContainer');
const prizeSummary = document.getElementById('prizeSummary');
const currentPrizePill = document.getElementById('currentPrizePill');
const repeatWinnersToggle = document.getElementById('repeatWinnersToggle');

// Audio settings UI
const musicToggle = document.getElementById('musicToggle');
const sfxToggle = document.getElementById('sfxToggle');
const volumeSlider = document.getElementById('volumeSlider');

let entrants = [];
let winners = [];
let winnerKeys = new Set();
let prizeQueue = [];
let nextPrizeId = 1;
let importStats = createImportStats();
let spinning = false;
let currentRotation = 0;
let totalDrawCount = 0;

// Audio state
const audioSettingsKey = 'sweepstakes-audio-settings-v1';
let audioSettings = {
  musicEnabled: false,
  sfxEnabled: true,
  volume: 0.7,
};

const sessionKey = 'sweepstakes-session-v1';

function saveSession() {
  try {
    const data = {
      entrants: entrants.map((entrant) => {
        const { additionalNameKeys, ...rest } = entrant;
        return rest;
      }),
      winners,
      winnerKeys: Array.from(winnerKeys),
      prizeQueue,
      nextPrizeId,
      importStats,
      totalDrawCount,
      allowRepeats: !!repeatWinnersToggle.checked,
    };
    localStorage.setItem(sessionKey, JSON.stringify(data));
  } catch {
    // storage full or blocked: the app still works, it just will not survive a refresh
  }
}

function loadSession() {
  try {
    const raw = localStorage.getItem(sessionKey);
    if (!raw) return false;
    const data = JSON.parse(raw);
    if (!data || !Array.isArray(data.entrants)) return false;
    entrants = data.entrants;
    winners = Array.isArray(data.winners) ? data.winners : [];
    winnerKeys = new Set(Array.isArray(data.winnerKeys) ? data.winnerKeys : []);
    prizeQueue = Array.isArray(data.prizeQueue) ? data.prizeQueue : [];
    nextPrizeId = Number.isFinite(data.nextPrizeId) ? data.nextPrizeId : prizeQueue.length + 1;
    importStats = data.importStats || createImportStats();
    totalDrawCount = Number.isFinite(data.totalDrawCount) ? data.totalDrawCount : winners.length;
    repeatWinnersToggle.checked = data.allowRepeats !== false;
    return true;
  } catch {
    return false;
  }
}

function clearSession() {
  try {
    localStorage.removeItem(sessionKey);
  } catch {
    // ignore
  }
}

let musicAudio = null;
let spinAudio = null;
let winAudio = null;

function initAudio() {
  musicAudio = new Audio('https://actions.google.com/sounds/v1/ambiences/busy_street.ogg');
  musicAudio.loop = true;

  spinAudio = new Audio('https://actions.google.com/sounds/v1/cartoon/cartoon_boing.ogg');
  winAudio = new Audio('https://actions.google.com/sounds/v1/cartoon/clang_and_wobble.ogg');

  // Load sounds only when they first play, so nothing is fetched while sound is off.
  [musicAudio, spinAudio, winAudio].forEach((audio) => {
    audio.preload = 'none';
  });

  applyAudioSettings();
}

function loadAudioSettings() {
  try {
    const raw = localStorage.getItem(audioSettingsKey);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    audioSettings = {
      ...audioSettings,
      ...parsed,
    };
  } catch {
    // ignore malformed localStorage values
  }
}

function saveAudioSettings() {
  try {
    localStorage.setItem(audioSettingsKey, JSON.stringify(audioSettings));
  } catch {
    // ignore localStorage failures
  }
}

function applyAudioSettings() {
  const volume = typeof audioSettings.volume === 'number' ? audioSettings.volume : 0.7;
  if (musicAudio) {
    musicAudio.volume = volume;
    if (!audioSettings.musicEnabled && !musicAudio.paused) {
      musicAudio.pause();
    }
  }
  if (spinAudio) spinAudio.volume = volume;
  if (winAudio) winAudio.volume = volume;
}

function ensureMusicPlaying() {
  if (!musicAudio) return;
  if (audioSettings.musicEnabled && musicAudio.paused) {
    musicAudio.play().catch(() => {
      // autoplay restrictions can block this until further user interaction
    });
  }
}

function getCurrentPrize() {
  return prizeQueue.find((prize) => prize.drawnCount < prize.winnerCount) || null;
}

function getPendingPrizeSlots() {
  return prizeQueue.reduce((sum, prize) => {
    return sum + Math.max(0, prize.winnerCount - prize.drawnCount);
  }, 0);
}

function getEligibleEntrants() {
  const allowRepeats = !!repeatWinnersToggle.checked;
  return entrants.filter((entrant) => {
    if (entrant.remainingTickets <= 0) return false;
    if (!allowRepeats && winnerKeys.has(entrant.key)) return false;
    return true;
  });
}

function getEligibleTicketPool(eligible) {
  return eligible.reduce((sum, entrant) => sum + entrant.remainingTickets, 0);
}

function canSpinNow() {
  if (spinning) return false;
  if (!getCurrentPrize()) return false;
  const eligible = getEligibleEntrants();
  return getEligibleTicketPool(eligible) > 0;
}

function refreshWheelStatus() {
  if (spinning) {
    wheelStatus.textContent = 'Spinning...';
    return;
  }

  if (!entrants.length) {
    wheelStatus.textContent = 'Load entrants to start';
    return;
  }

  if (!prizeQueue.length) {
    wheelStatus.textContent = 'Add prizes to start drawing';
    return;
  }

  const currentPrize = getCurrentPrize();
  if (!currentPrize) {
    wheelStatus.textContent = 'All prize winners have been drawn';
    return;
  }

  const eligible = getEligibleEntrants();
  const ticketPool = getEligibleTicketPool(eligible);
  if (!eligible.length || ticketPool <= 0) {
    wheelStatus.textContent = 'No eligible tickets left for this draw';
    return;
  }

  wheelStatus.textContent = `Ready: ${currentPrize.name}`;
}

function renderPrizeQueue() {
  if (!prizeQueue.length) {
    prizeQueueContainer.innerHTML = '<div class="small">No prizes queued yet.</div>';
    prizeSummary.textContent = 'No prizes queued';
    currentPrizePill.textContent = 'Next prize: none';
    clearPrizesButton.disabled = true;
    refreshWheelStatus();
    spinButton.disabled = !canSpinNow();
    return;
  }

  const currentPrize = getCurrentPrize();
  const totalSlots = prizeQueue.reduce((sum, prize) => sum + prize.winnerCount, 0);
  const drawnSlots = prizeQueue.reduce((sum, prize) => sum + prize.drawnCount, 0);
  prizeSummary.textContent = `${prizeQueue.length} prizes, ${drawnSlots}/${totalSlots} winners drawn`;

  if (currentPrize) {
    const remainingForCurrent = currentPrize.winnerCount - currentPrize.drawnCount;
    currentPrizePill.textContent = `Next prize: ${currentPrize.name} (${remainingForCurrent} left)`;
  } else {
    currentPrizePill.textContent = 'Next prize: completed';
  }

  const rowsHtml = prizeQueue
    .map((prize) => {
      const isCurrent = currentPrize && currentPrize.id === prize.id;
      return `
        <div class="queue-item ${isCurrent ? 'current' : ''}">
          <span>${escapeHtml(prize.name)} (${prize.drawnCount}/${prize.winnerCount})</span>
          <button type="button" class="ghost" data-remove-prize-id="${prize.id}">Remove</button>
        </div>
      `;
    })
    .join('');

  prizeQueueContainer.innerHTML = rowsHtml;
  clearPrizesButton.disabled = false;

  refreshWheelStatus();
  spinButton.disabled = !canSpinNow();
}

function updateEntrantSummary() {
  if (!entrants.length) {
    entrantSummary.textContent = 'No entrants loaded';
    importDetails.textContent = 'Load a file to see import details.';
    remainingCountEl.textContent = '0';
    ticketPoolCountEl.textContent = '0';
    spinButton.disabled = true;
    refreshWheelStatus();
    return;
  }

  const eligible = getEligibleEntrants();
  const ticketPool = getEligibleTicketPool(eligible);

  entrantSummary.textContent = `${entrants.length} entrants loaded`;
  importDetails.textContent = `${importStats.rowsRead} rows read, ${importStats.validRows} valid, ${importStats.skippedRows} skipped, ${importStats.bonusMatchesTotal} matched-name bonus tickets`;

  remainingCountEl.textContent = String(eligible.length);
  ticketPoolCountEl.textContent = String(ticketPool);

  spinButton.disabled = !canSpinNow();
  refreshWheelStatus();
}

const OPTIONAL_WINNER_COLUMNS = ['carrier_name', 'carrier_price', 'picture_url'];

function visibleWinnerColumns(headers) {
  return headers.filter((header) => !OPTIONAL_WINNER_COLUMNS.includes(header)
    || winners.some((winner) => cleanText(winner[header])));
}

function updateWinnerHistory() {
  winnerCountEl.textContent = String(winners.length);
  downloadWinnersBtn.disabled = winners.length === 0;

  if (!winners.length) {
    winnerTableContainer.innerHTML = '<div class="small">No winners yet.</div>';
    return;
  }

  const headers = [
    'order',
    'draw_number',
    'prize_name',
    'name',
    'phone',
    'email',
    'carrier_name',
    'carrier_price',
    'picture_url',
    'source_rows',
    'base_tickets',
    'bonus_tickets',
    'total_tickets',
    'remaining_tickets_after_draw',
    'wins_for_person',
  ];

  const shown = visibleWinnerColumns(headers);
  const headerHtml = shown.map((header) => `<th>${escapeHtml(header)}</th>`).join('');
  const rowsHtml = winners
    .map((winner) => {
      const cells = shown.map((header) => winner[header] || winner[header] === 0 ? winner[header] : '');
      return `<tr>${cells.map((cell) => `<td>${escapeHtml(cell)}</td>`).join('')}</tr>`;
    })
    .join('');

  winnerTableContainer.innerHTML = `
    <table>
      <thead><tr>${headerHtml}</tr></thead>
      <tbody>${rowsHtml}</tbody>
    </table>
  `;
}

function showWinnerCard(winnerRecord) {
  const pictureUrl = safeImageUrl(winnerRecord.picture_url);
  if (pictureUrl) {
    winnerPicture.src = pictureUrl;
  } else {
    winnerPicture.removeAttribute('src');
  }

  winnerName.textContent = winnerRecord.name || 'Unknown';

  const meta = [
    winnerRecord.prize_name ? `Prize: ${winnerRecord.prize_name}` : '',
    winnerRecord.phone || '',
    winnerRecord.email || '',
    winnerRecord.remaining_tickets_after_draw != null ? `Tickets left: ${winnerRecord.remaining_tickets_after_draw}` : '',
    winnerRecord.wins_for_person != null ? `Wins: ${winnerRecord.wins_for_person}` : '',
  ]
    .filter(Boolean)
    .join(' | ');

  winnerMeta.textContent = meta;
  winnerPanel.style.display = 'flex';
}

function resetRunState() {
  winners = [];
  winnerKeys = new Set();
  totalDrawCount = 0;
  winnerPanel.style.display = 'none';

  prizeQueue = prizeQueue.map((prize) => ({
    ...prize,
    drawnCount: 0,
  }));

  updateWinnerHistory();
  renderPrizeQueue();
  updateEntrantSummary();
  saveSession();
}

function addPrizeToQueue(name, winnerCount) {
  const cleanName = cleanText(name);
  const cleanCount = Number.parseInt(String(winnerCount), 10);
  if (!cleanName) return;
  if (!Number.isFinite(cleanCount) || cleanCount < 1) return;

  prizeQueue.push({
    id: nextPrizeId,
    name: cleanName,
    winnerCount: cleanCount,
    drawnCount: 0,
  });
  nextPrizeId += 1;

  renderPrizeQueue();
  saveSession();
}

function removePrizeFromQueue(prizeId) {
  const before = prizeQueue.length;
  prizeQueue = prizeQueue.filter((prize) => prize.id !== prizeId);
  if (prizeQueue.length === before) return;

  renderPrizeQueue();
  updateEntrantSummary();
  saveSession();
}

function spinOnce() {
  if (!canSpinNow()) {
    refreshWheelStatus();
    return;
  }

  const currentPrize = getCurrentPrize();
  const eligible = getEligibleEntrants();
  const winnerEntrant = pickWeighted(eligible, (entry) => entry.remainingTickets);
  if (!currentPrize || !winnerEntrant) {
    refreshWheelStatus();
    return;
  }

  spinning = true;
  spinButton.disabled = true;
  wheelStatus.textContent = 'Spinning...';

  ensureMusicPlaying();
  if (audioSettings.sfxEnabled && spinAudio) {
    try {
      spinAudio.currentTime = 0;
      spinAudio.play();
    } catch {
      // ignore audio errors
    }
  }

  const extraTurns = 3 + Math.random() * 3;
  const randomOffset = Math.random() * 360;
  const newRotation = currentRotation + extraTurns * 360 + randomOffset;
  currentRotation = newRotation;
  wheel.style.transform = `rotate(${newRotation}deg)`;

  setTimeout(() => {
    spinning = false;

    winnerEntrant.wins += 1;
    winnerEntrant.remainingTickets = Math.max(0, winnerEntrant.remainingTickets - 1);
    winnerKeys.add(winnerEntrant.key);

    currentPrize.drawnCount += 1;
    totalDrawCount += 1;

    const winnerRecord = {
      order: winners.length + 1,
      draw_number: totalDrawCount,
      prize_name: currentPrize.name,
      name: winnerEntrant.name,
      phone: winnerEntrant.phone,
      email: winnerEntrant.email,
      carrier_name: winnerEntrant.carrier_name,
      carrier_price: winnerEntrant.carrier_price,
      picture_url: winnerEntrant.picture_url,
      source_rows: winnerEntrant.sourceRows,
      base_tickets: winnerEntrant.baseTickets,
      bonus_tickets: winnerEntrant.bonusTickets,
      total_tickets: winnerEntrant.totalTickets,
      remaining_tickets_after_draw: winnerEntrant.remainingTickets,
      wins_for_person: winnerEntrant.wins,
    };

    winners.push(winnerRecord);
    saveSession();

    if (audioSettings.sfxEnabled && winAudio) {
      try {
        winAudio.currentTime = 0;
        winAudio.play();
      } catch {
        // ignore audio errors
      }
    }

    showWinnerCard(winnerRecord);
    updateWinnerHistory();
    renderPrizeQueue();
    updateEntrantSummary();

    const nextPrize = getCurrentPrize();
    if (!nextPrize) {
      wheelStatus.textContent = 'All prize winners have been drawn';
    } else {
      refreshWheelStatus();
    }
  }, 4100);
}

function downloadWinnersCsv() {
  if (!winners.length) return;

  const headers = [
    'order',
    'draw_number',
    'prize_name',
    'name',
    'phone',
    'email',
    'carrier_name',
    'carrier_price',
    'picture_url',
    'source_rows',
    'base_tickets',
    'bonus_tickets',
    'total_tickets',
    'remaining_tickets_after_draw',
    'wins_for_person',
  ];

  const shown = visibleWinnerColumns(headers);
  const lines = [shown.join(',')];
  winners.forEach((winner) => {
    const cells = shown.map((header) => csvEscape(winner[header]));
    lines.push(cells.join(','));
  });

  const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'winners.csv';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

async function loadRows(rows) {
  const built = buildEntrantsFromRows(rows);
  entrants = built.entrants;
  importStats = built.stats;
  resetRunState();
}

spinButton.addEventListener('click', spinOnce);
downloadWinnersBtn.addEventListener('click', downloadWinnersCsv);

addPrizeButton.addEventListener('click', () => {
  addPrizeToQueue(prizeNameInput.value, prizeWinnersInput.value);
  prizeNameInput.value = '';
  prizeWinnersInput.value = '1';
  prizeNameInput.focus();
});

prizeNameInput.addEventListener('keydown', (event) => {
  if (event.key !== 'Enter') return;
  event.preventDefault();
  addPrizeToQueue(prizeNameInput.value, prizeWinnersInput.value);
  prizeNameInput.value = '';
  prizeWinnersInput.value = '1';
});

clearPrizesButton.addEventListener('click', () => {
  prizeQueue = [];
  renderPrizeQueue();
  updateEntrantSummary();
  saveSession();
});

const resetAllButton = document.getElementById('resetAllButton');
if (resetAllButton) {
  resetAllButton.addEventListener('click', () => {
    if (!window.confirm('Clear all entrants, prizes and winners? Download the winners CSV first if you need it.')) return;
    entrants = [];
    importStats = createImportStats();
    prizeQueue = [];
    nextPrizeId = 1;
    fileInput.value = '';
    resetRunState();
    clearSession();
  });
}

prizeQueueContainer.addEventListener('click', (event) => {
  const target = event.target;
  if (!(target instanceof HTMLElement)) return;
  const idText = target.getAttribute('data-remove-prize-id');
  if (!idText) return;
  const prizeId = Number.parseInt(idText, 10);
  if (!Number.isFinite(prizeId)) return;
  removePrizeFromQueue(prizeId);
});

repeatWinnersToggle.addEventListener('change', () => {
  updateEntrantSummary();
  renderPrizeQueue();
  saveSession();
});

fileInput.addEventListener('change', async (event) => {
  const target = event.target;
  const file = target.files && target.files[0];
  if (!file) return;

  try {
    const rows = await parseRowsFromFile(file);
    await loadRows(rows);
    refreshWheelStatus();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    entrantSummary.textContent = 'Import failed';
    importDetails.textContent = message;
    entrants = [];
    importStats = createImportStats();
    winners = [];
    winnerKeys = new Set();
    totalDrawCount = 0;
    updateWinnerHistory();
    updateEntrantSummary();
    saveSession();
  }
});

loadSampleBtn.addEventListener('click', async () => {
  const sample = [
    'First Name,Last Name,Phone,Email,Full Name 1 (First Name),Full Name 1 (Last Name),Full Name 2 (First Name),Full Name 2 (Last Name)',
    'Alice,Johnson,555-0101,alice@example.com,Bob,Smith,Charlie,Rivera',
    'Bob,Smith,555-0102,bob@example.com,Alice,Johnson,,',
    'Charlie,Rivera,555-0103,charlie@example.com,Alice,Johnson,,',
    'Alice,Johnson,555-0101,alice@example.com,Bob,Smith,,',
    'Dana,Lee,555-0104,dana@example.com,,,,',
    ',,555-0199,missing-name@example.com,,,,',
  ].join('\n');

  const { rows } = parseCsv(sample);
  await loadRows(rows);

  if (!prizeQueue.length) {
    addPrizeToQueue('Grand Prize', 1);
    addPrizeToQueue('Gift Card', 2);
  }

  refreshWheelStatus();
});

function syncSettingsUIFromState() {
  if (musicToggle) musicToggle.checked = !!audioSettings.musicEnabled;
  if (sfxToggle) sfxToggle.checked = !!audioSettings.sfxEnabled;
  if (volumeSlider) volumeSlider.value = String(audioSettings.volume ?? 0.7);
}

function initSettingsUI() {
  loadAudioSettings();
  syncSettingsUIFromState();
  initAudio();

  if (musicToggle) {
    musicToggle.addEventListener('change', () => {
      audioSettings.musicEnabled = !!musicToggle.checked;
      saveAudioSettings();
      applyAudioSettings();
      ensureMusicPlaying();
    });
  }

  if (sfxToggle) {
    sfxToggle.addEventListener('change', () => {
      audioSettings.sfxEnabled = !!sfxToggle.checked;
      saveAudioSettings();
      applyAudioSettings();
    });
  }

  if (volumeSlider) {
    volumeSlider.addEventListener('input', () => {
      const value = parseFloat(volumeSlider.value);
      audioSettings.volume = Number.isFinite(value) ? value : 0.7;
      saveAudioSettings();
      applyAudioSettings();
    });
  }
}

// initial state
const restored = loadSession();
updateWinnerHistory();
renderPrizeQueue();
updateEntrantSummary();
refreshWheelStatus();
if (restored && winners.length) showWinnerCard(winners[winners.length - 1]);
initSettingsUI();

// index.html#sample opens the app with sample data (handy for a first look or a live demo link).
if (!restored && window.location.hash === '#sample') {
  loadSampleBtn.click();
}
