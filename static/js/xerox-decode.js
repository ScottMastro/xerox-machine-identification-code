// Xerox DocuColor MIC decoding — the single source of truth for the algorithm.
// Based on EFF research: https://w2.eff.org/Privacy/printers/docucolor/
//
// A grid is 8 rows x 15 columns of 0/1. Row 0 is the parity row and column 0
// is the parity column. Each data column (2-15) encodes a 7-bit value from
// rows 1-7 (MSB first). See the Column Reference table in index.html.

const MONTHS = ['', 'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_FULL = ['', 'January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

// The year column holds only the last two digits; the century is not encoded.
// Of the years ending in those digits, take the one nearest the current year
// (ties go to the past), but never before DocuColor-era tracking dots existed.
// Future years are allowed — the printer's clock may be wrong — and flagged.
const XEROX_FIRST_YEAR = 1990;

function interpretYear(raw, nowYear = new Date().getFullYear()) {
  if (raw > 99) return null;
  const past = nowYear - ((nowYear - raw) % 100 + 100) % 100;   // latest year <= now
  const future = past + 100;
  if (past < XEROX_FIRST_YEAR) return future;
  return future - nowYear < nowYear - past ? future : past;
}

// Parse a CSV text file into an 8x15 grid of 0/1, or null if malformed.
function parseGridFromText(text) {
  const lines = text.trim().split('\n').filter(l => l.trim());
  const g = lines.map(l => l.trim().split(',').map(v => parseInt(v.trim())));
  if (g.length !== 8 || g.some(r => r.length !== 15)) return null;
  if (g.some(r => r.some(v => v !== 0 && v !== 1))) return null;
  return g;
}

// Decode an 8x15 grid into { serial, yearRaw, year, month, day, hour, minute }.
// `year` is the best reading of the two-digit year, or null when it isn't one.
function decodeGridData(g) {
  const colValues = {};
  for (let ci = 1; ci < 15; ci++) {
    const colNum = ci + 1;
    let val = 0;
    for (let ri = 1; ri < 8; ri++) {
      val |= (g[ri][ci] << (6 - (ri - 1)));
    }
    colValues[colNum] = val;
  }
  const minute = colValues[2] || 0;
  const hour = colValues[5] || 0;
  const day = colValues[6] || 0;
  const month = colValues[7] || 0;
  const yearRaw = colValues[8] || 0;
  const year = interpretYear(yearRaw);

  const serialParts = [];
  [15, 14, 13, 12, 11].forEach(cn => {
    const v = colValues[cn] || 0;
    serialParts.push(String(Math.floor(v / 10)) + String(v % 10));
  });
  const serial = serialParts.join(' ');

  return { colValues, serial, yearRaw, year, month, day, hour, minute };
}

// Decode the live grid and paint the Serial / Printed fields under it.
function decodeLocally() {
  const total = grid.flat().reduce((a, b) => a + b, 0);
  const serialEl = document.getElementById('res-serial');
  const timestampEl = document.getElementById('res-timestamp');

  if (total === 0) {
    serialEl.innerHTML = '&mdash;';
    timestampEl.innerHTML = '&mdash;';
    renderColumnValues(null);
    return;
  }

  const d = decodeGridData(grid);
  renderColumnValues(d);
  serialEl.textContent = d.serial;

  const pad = (n) => String(n).padStart(2, '0');
  const validMonth = d.month >= 1 && d.month <= 12;
  const validDay = d.day >= 1 && d.day <= 31;
  const validHour = d.hour >= 0 && d.hour <= 23;
  const validMinute = d.minute >= 0 && d.minute <= 59;

  const monthStr = validMonth ? MONTHS[d.month] : '<span class="invalid">' + d.month + '</span>';
  const dayStr = validDay ? String(d.day) : '<span class="invalid">' + d.day + '</span>';
  const hourMinStr = (validHour && validMinute)
    ? pad(d.hour) + ':' + pad(d.minute)
    : '<span class="invalid">' + pad(d.hour) + ':' + pad(d.minute) + '</span>';

  // Best reading of the year; the raw digits are listed in the Column Reference.
  const rawYear = pad(d.yearRaw);
  const yearStr = d.year === null
    ? '<span class="invalid" title="Not a 2-digit year">' + rawYear + '</span>'
    : String(d.year);

  timestampEl.innerHTML = dayStr + ' ' + monthStr + ' ' + yearStr + ', ' + hourMinStr;
}

// Fill the Column Reference's "Decoded" cells with the exact value each column
// holds, plus how that value is read. Pass null to blank them.
function renderColumnValues(d) {
  const set = (key, html) => { document.getElementById('ref-val-' + key).innerHTML = html; };
  if (!d) {
    ['1', '2', '3-4', '5', '6', '7', '8', '9', '10', '11-14', '15'].forEach(k => set(k, '&mdash;'));
    return;
  }
  const v = d.colValues;
  const bad = s => '<span class="invalid">' + s + '</span>';
  const ranged = (n, lo, hi) => (n >= lo && n <= hi ? String(n) : bad(n));
  const arrow = '<span class="ref-arrow">&rarr;</span>';
  const pad = n => String(n).padStart(2, '0');

  const rowErrors = getParityErrors().rowErrors.size;
  set('1', rowErrors ? bad(rowErrors + ' row' + (rowErrors > 1 ? 's' : '') + ' fail') : 'OK');
  set('2', ranged(v[2], 0, 59));
  set('3-4', v[3] + ' &middot; ' + v[4]);
  set('5', ranged(v[5], 0, 23));
  set('6', ranged(v[6], 1, 31));
  set('7', v[7] >= 1 && v[7] <= 12 ? v[7] + ' ' + arrow + ' ' + MONTHS_FULL[v[7]] : bad(v[7]));
  set('8', pad(d.yearRaw) + ' ' + arrow + ' ' + (d.year === null
    ? bad('not a 2-digit year')
    : d.year + (d.year > new Date().getFullYear() ? ' <span class="ref-note">(future)</span>' : '')));
  set('9', String(v[9]));
  set('10', String(v[10]));
  set('11-14', [14, 13, 12, 11].map(c => (v[c] > 99 ? bad(v[c]) : pad(v[c]))).join(' &middot; '));
  set('15', v[15] > 99 ? bad(v[15]) : pad(v[15]));
}
