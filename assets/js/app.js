const STORAGE_KEY = 'fittracker_v2';
const REMINDER_KEY = 'fittracker_reminder_v1';

const MEASUREMENTS = [
  { key: 'poids', label: 'Poids', unit: 'kg' },
  { key: 'poitrine', label: 'Poitrine', unit: 'cm' },
  { key: 'taille', label: 'Taille', unit: 'cm' },
  { key: 'hanches', label: 'Hanches', unit: 'cm' },
  { key: 'epaules', label: 'Épaules', unit: 'cm' },
  { key: 'cou', label: 'Cou', unit: 'cm' },
  { key: 'bras_g', label: 'Bras G', unit: 'cm' },
  { key: 'bras_d', label: 'Bras D', unit: 'cm' },
  { key: 'avantbras_g', label: 'Avant-bras G', unit: 'cm' },
  { key: 'avantbras_d', label: 'Avant-bras D', unit: 'cm' },
  { key: 'cuisse_g', label: 'Cuisse G', unit: 'cm' },
  { key: 'cuisse_d', label: 'Cuisse D', unit: 'cm' },
  { key: 'mollet_g', label: 'Mollet G', unit: 'cm' },
  { key: 'mollet_d', label: 'Mollet D', unit: 'cm' },
];

const INVERT = ['taille']; // métriques où baisser = progression positive

const MEASUREMENT_GROUPS = [
  { title: 'Poids corporel', layout: 'single-featured', keys: ['poids'] },
  { title: 'Tronc', layout: '', keys: ['poitrine', 'taille', 'hanches', 'epaules', 'cou'] },
  { title: 'Bras', layout: 'paired', keys: ['bras_g', 'bras_d', 'avantbras_g', 'avantbras_d'] },
  { title: 'Jambes', layout: 'paired', keys: ['cuisse_g', 'cuisse_d', 'mollet_g', 'mollet_d'] },
];

// ── STATE ──────────────────────────────────────────────
let db = load();
let activeTab = 0;
let chartMetric = 'poids';
let chartRange = 'all';
let chartInstance = null;
let editingId = null;
let toastTimer = null;
let confirmResolve = null;

// ── PERSISTENCE ────────────────────────────────────────
function normalize(data) {
  return {
    entries: Array.isArray(data && data.entries)
      ? data.entries
          .filter(e => e && typeof e.date === 'string')
          .map((e, i) => ({ ...e, id: Number.isFinite(Number(e.id)) ? Number(e.id) : i + 1 }))
      : [],
    goals: data && data.goals && typeof data.goals === 'object' && !Array.isArray(data.goals)
      ? data.goals
      : {}
  };
}

function load() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? normalize(JSON.parse(raw)) : { entries: [], goals: {} };
  } catch {
    return { entries: [], goals: {} };
  }
}

function persist() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
  } catch {
    toast('Stockage local plein ou indisponible : exporte tes données.', 'error');
  }
}

// ── HELPERS ────────────────────────────────────────────
const $ = id => document.getElementById(id);

function esc(value) {
  return (value === undefined || value === null ? '' : String(value))
    .replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function today() {
  const now = new Date();
  const offset = now.getTimezoneOffset() * 60000;
  return new Date(now - offset).toISOString().split('T')[0];
}

function fmtDate(d) {
  return new Date(d + 'T00:00:00').toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' });
}

function fmtDateShort(d) {
  return new Date(d + 'T00:00:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
}

function fmtNum(v) {
  return Number(v).toLocaleString('fr-FR', { maximumFractionDigits: 1 });
}

function relativeAge(d) {
  const target = new Date(d + 'T00:00:00');
  const now = new Date(today() + 'T00:00:00');
  const diff = Math.round((now - target) / 86400000);
  if (diff === 0) return 'Aujourd’hui';
  if (diff === 1) return 'Hier';
  if (diff > 1 && diff < 7) return `Il y a ${diff} j`;
  if (diff >= 7 && diff < 30) return `Il y a ${Math.floor(diff / 7)} sem.`;
  return '';
}

function monthLabel(ym) {
  const [year, month] = ym.split('-').map(Number);
  return new Date(year, month - 1, 1).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' });
}

function sortedEntries() {
  return [...db.entries].sort((a, b) => b.date.localeCompare(a.date));
}

function deltaHTML(val, unit, key) {
  if (val === null || val === undefined || isNaN(val)) return '';
  const n = +Number(val).toFixed(1);
  if (n === 0) return `<span class="delta-flat">0 ${esc(unit)}</span>`;
  const up = n > 0;
  const cls = (up ? 'delta-up' : 'delta-down') + (INVERT.includes(key) ? ' inv' : '');
  return `<span class="${cls}">${up ? '+' : '−'}${fmtNum(Math.abs(n))}${unit ? ' ' + esc(unit) : ''}</span>`;
}

function toast(message, type = 'info') {
  const el = $('toast');
  if (!el) return;
  clearTimeout(toastTimer);
  el.textContent = message;
  el.className = 'toast show ' + type;
  toastTimer = setTimeout(() => el.classList.remove('show'), 3200);
}

function askConfirm(message, label = 'Confirmer', { danger = false } = {}) {
  const dialog = $('confirm-dialog');
  $('confirm-msg').textContent = message;
  const okBtn = $('dialog-ok');
  okBtn.textContent = label;
  okBtn.classList.toggle('danger', danger);

  return new Promise(resolve => {
    if (!dialog || typeof dialog.showModal !== 'function') {
      resolve(window.confirm(message));
      return;
    }
    confirmResolve = resolve;
    dialog.showModal();
  });
}

function closeConfirm(result) {
  const dialog = $('confirm-dialog');
  if (dialog && dialog.open) dialog.close();
  if (confirmResolve) {
    const resolve = confirmResolve;
    confirmResolve = null;
    resolve(result);
  }
}

// ── NAVIGATION ─────────────────────────────────────────
function switchTab(i) {
  activeTab = i;
  document.querySelectorAll('.tab-btn').forEach(btn => {
    const on = Number(btn.dataset.tab) === i;
    btn.classList.toggle('active', on);
    btn.setAttribute('aria-selected', String(on));
    btn.tabIndex = on ? 0 : -1;
  });
  document.querySelectorAll('.panel').forEach((panel, j) => {
    const on = j === i;
    panel.classList.toggle('active', on);
    panel.setAttribute('aria-hidden', String(!on));
  });
  if (i === 1) renderChart();
  if (i === 2) buildGoalsGrid();
  if (i === 3) renderHistory();
  updateSubtitle();
}

function handleTabKeys(event) {
  const btn = event.target.closest && event.target.closest('.tab-btn');
  if (!btn || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
  const list = btn.closest('.tabs, .tabbar');
  if (!list) return;
  const buttons = [...list.querySelectorAll('.tab-btn')];
  const current = buttons.indexOf(btn);
  let next = current;
  if (event.key === 'ArrowRight') next = (current + 1) % buttons.length;
  if (event.key === 'ArrowLeft') next = (current - 1 + buttons.length) % buttons.length;
  if (event.key === 'Home') next = 0;
  if (event.key === 'End') next = buttons.length - 1;
  event.preventDefault();
  switchTab(next);
  buttons[next].focus();
}

function updateSubtitle() {
  const n = db.entries.length;
  $('subtitle').textContent = `${n} relevé${n > 1 ? 's' : ''} · stockage local`;
}

// ── TAB 0: SAISIR ──────────────────────────────────────
function getReferenceEntry() {
  const selected = $('input-date').value || today();
  const sorted = sortedEntries().filter(e => e.id !== editingId);
  return sorted.find(e => e.date < selected) || sorted[0] || null;
}

function buildSaisirGrid() {
  $('grid-saisir').innerHTML = MEASUREMENT_GROUPS.map(g => `
    <div class="segment">
      <div class="segment-head">
        <span class="segment-title">${esc(g.title)}</span>
      </div>
      <div class="grid ${g.layout}">
        ${g.keys.map(k => {
          const m = MEASUREMENTS.find(x => x.key === k);
          return `
            <div class="grid-cell" id="cell-${k}">
              <div class="cell-top">
                <label for="f-${k}">${esc(m.label)}</label>
                <span class="unit-tag">${esc(m.unit)}</span>
              </div>
              <input type="number" step="0.1" min="0" inputmode="decimal" placeholder="0,0" id="f-${k}" data-key="${k}">
              <div class="cell-foot">
                <span id="prev-${k}"></span>
                <span class="live-delta" id="delta-${k}"></span>
              </div>
            </div>`;
        }).join('')}
      </div>
    </div>`).join('');

  refreshInputHints();
}

function refreshInputHints() {
  const ref = getReferenceEntry();
  let filledCount = 0;

  for (const m of MEASUREMENTS) {
    const input = $(`f-${m.key}`);
    const cell = $(`cell-${m.key}`);
    const prevEl = $(`prev-${m.key}`);
    const deltaEl = $(`delta-${m.key}`);
    if (!input) continue;

    const prevVal = ref && ref[m.key] !== undefined ? Number(ref[m.key]) : null;
    prevEl.textContent = prevVal !== null ? `Préc. ${fmtNum(prevVal)}` : '';

    const raw = input.value.trim();
    const hasVal = raw !== '';
    cell.classList.toggle('filled', hasVal);

    if (hasVal) {
      filledCount++;
      const v = parseFloat(raw);
      if (Number.isFinite(v) && prevVal !== null) {
        deltaEl.innerHTML = deltaHTML(v - prevVal, '', m.key);
      } else {
        deltaEl.textContent = '';
      }
    } else {
      deltaEl.textContent = '';
    }
  }

  const label = $('btn-save-label');
  if (editingId) {
    label.textContent = filledCount
      ? `Mettre à jour (${filledCount} mesure${filledCount > 1 ? 's' : ''})`
      : 'Mettre à jour le relevé';
  } else {
    label.textContent = filledCount
      ? `Enregistrer (${filledCount} mesure${filledCount > 1 ? 's' : ''})`
      : 'Enregistrer le relevé';
  }
}

async function saveEntry() {
  const wasEditing = Boolean(editingId);
  const date = $('input-date').value || today();
  const note = $('input-note').value.trim();
  const values = {};
  let hasVal = false;

  for (const m of MEASUREMENTS) {
    const raw = $(`f-${m.key}`).value.trim();
    if (raw === '') continue;
    const v = parseFloat(raw);
    if (!Number.isFinite(v) || v < 0) {
      toast(`Valeur invalide pour ${m.label}.`, 'error');
      $(`f-${m.key}`).focus();
      return;
    }
    values[m.key] = v;
    hasVal = true;
  }

  if (!hasVal) {
    toast('Saisis au moins une mesure avant d’enregistrer.', 'error');
    $('f-poids').focus();
    return;
  }

  if (editingId) {
    const other = db.entries.findIndex(e => e.date === date && e.id !== editingId);
    if (other !== -1) {
      const ok = await askConfirm('Un autre relevé existe déjà à cette date. Voulez-vous le remplacer ?', 'Remplacer', { danger: true });
      if (!ok) return;
      db.entries.splice(other, 1);
    }
    const idx = db.entries.findIndex(e => e.id === editingId);
    const entry = { id: editingId, date, note, ...values };
    if (idx !== -1) db.entries[idx] = entry;
    else db.entries.push(entry);
  } else {
    const existing = db.entries.findIndex(e => e.date === date);
    if (existing !== -1) {
      const ok = await askConfirm('Un relevé existe déjà pour cette date. Voulez-vous le remplacer ?', 'Remplacer', { danger: true });
      if (!ok) return;
      db.entries.splice(existing, 1);
    }
    db.entries.push({ id: Date.now(), date, note, ...values });
  }

  db.entries.sort((a, b) => b.date.localeCompare(a.date));
  persist();

  MEASUREMENTS.forEach(m => { $(`f-${m.key}`).value = ''; });
  $('input-note').value = '';
  setEditingUI(null);
  refreshInputHints();
  renderDaySummary();
  updateSubtitle();
  toast(wasEditing ? 'Relevé mis à jour.' : 'Relevé enregistré.', 'success');
  if (activeTab === 3) renderHistory();
}

function setEditingUI(id, dateStr = '') {
  editingId = id || null;
  const btn = $('btn-save');
  const cancel = $('btn-cancel-edit');
  const banner = $('edit-banner');

  if (editingId) {
    btn.classList.add('editing');
    cancel.hidden = false;
    banner.hidden = false;
    $('edit-banner-date').textContent = fmtDate(dateStr || $('input-date').value);
  } else {
    btn.classList.remove('editing');
    cancel.hidden = true;
    banner.hidden = true;
  }
  refreshInputHints();
}

function editEntry(id) {
  const e = db.entries.find(x => x.id === id);
  if (!e) return;
  MEASUREMENTS.forEach(m => {
    $(`f-${m.key}`).value = e[m.key] !== undefined ? e[m.key] : '';
  });
  $('input-date').value = e.date;
  $('input-note').value = e.note || '';
  switchTab(0);
  setEditingUI(id, e.date);
  renderDaySummary();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function cancelEdit() {
  MEASUREMENTS.forEach(m => { $(`f-${m.key}`).value = ''; });
  $('input-note').value = '';
  $('input-date').value = today();
  setEditingUI(null);
  renderDaySummary();
}

function repopulateLast() {
  const last = sortedEntries()[0];
  if (!last) {
    toast('Aucun relevé précédent à reprendre.', 'error');
    return;
  }
  MEASUREMENTS.forEach(m => {
    $(`f-${m.key}`).value = last[m.key] !== undefined ? last[m.key] : '';
  });
  $('input-date').value = today();
  $('input-note').value = last.note || '';
  setEditingUI(null);
  refreshInputHints();
  toast('Valeurs du dernier relevé pré-remplies.');
  $('f-poids').focus();
}

function renderDaySummary() {
  const el = $('day-summary');
  if (!el) return;
  const sorted = sortedEntries();
  if (!sorted.length) {
    el.innerHTML = '';
    return;
  }

  const selected = $('input-date').value;
  const last = sorted.find(e => e.date === selected) || sorted[0];
  const prev = sorted[sorted.indexOf(last) + 1] || null;
  const count = MEASUREMENTS.filter(m => last[m.key] !== undefined).length;
  const poidsText = last.poids !== undefined ? ` · <strong>${fmtNum(last.poids)} kg</strong>` : '';

  const groups = MEASUREMENT_GROUPS.map(g => {
    const rows = g.keys.map(k => {
      const m = MEASUREMENTS.find(x => x.key === k);
      if (last[k] === undefined) return '';
      const delta = prev && prev[k] !== undefined ? deltaHTML(last[k] - prev[k], '', k) : '';

      let goal = '';
      if (db.goals[k] !== undefined) {
        const gv = parseFloat(db.goals[k]);
        if (Number.isFinite(gv)) {
          const ok = INVERT.includes(k) ? last[k] <= gv : last[k] >= gv;
          goal = `<span class="sum-goal ${ok ? 'ok' : 'no'}" title="Objectif : ${esc(fmtNum(gv))} ${esc(m.unit)}">${ok ? '✓' : '·'}</span>`;
        }
      }
      return `
        <div class="sum-row">
          <span class="sum-name">${esc(m.label)}</span>
          <span class="sum-val">${fmtNum(last[k])} <span class="unit">${esc(m.unit)}</span></span>
          ${delta}${goal}
        </div>`;
    }).filter(Boolean).join('');

    if (!rows) return '';
    return `
      <div>
        <div class="sum-group-title">${esc(g.title)}</div>
        ${rows}
      </div>`;
  }).filter(Boolean).join('');

  el.innerHTML = `
    <details class="summary-disclosure">
      <summary>
        <div class="sum-summary-left">
          <span class="sum-pill">Dernier relevé</span>
          <span class="sum-meta">${fmtDate(last.date)}${poidsText} · ${count} mesure${count > 1 ? 's' : ''}</span>
        </div>
        <svg class="sum-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg>
      </summary>
      <div class="sum-body">
        <div class="sum-groups">${groups}</div>
        ${last.note ? `<div class="sum-note">« ${esc(last.note)} »</div>` : ''}
      </div>
    </details>`;
}

// ── TAB 1: GRAPHIQUES ──────────────────────────────────
function buildChips() {
  const container = $('chips-metrics');
  container.innerHTML = '';

  MEASUREMENTS.forEach(m => {
    const count = db.entries.filter(e => e[m.key] !== undefined).length;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'chip' + (m.key === chartMetric ? ' active' : '') + (count === 0 ? ' empty-metric' : '');
    btn.setAttribute('aria-pressed', String(m.key === chartMetric));
    btn.innerHTML = `${count > 0 ? '<span class="chip-dot"></span>' : ''}<span>${esc(m.label)}</span>`;
    btn.addEventListener('click', () => {
      chartMetric = m.key;
      buildChips();
      renderChart();
    });
    container.appendChild(btn);
  });
}

function filterByRange(entries) {
  if (chartRange === 'all') return entries;
  const days = Number(chartRange);
  const cutoff = Date.now() - days * 86400000;
  return entries.filter(e => new Date(e.date + 'T00:00:00').getTime() >= cutoff);
}

function renderChart() {
  buildChips();
  const m = MEASUREMENTS.find(x => x.key === chartMetric);
  const allEntries = db.entries
    .filter(e => e[chartMetric] !== undefined)
    .sort((a, b) => a.date.localeCompare(b.date));
  const entries = filterByRange(allEntries);

  const points = entries.map(e => ({
    label: fmtDateShort(e.date),
    full: fmtDate(e.date),
    y: Number(e[chartMetric])
  }));

  // KPI cards
  const pills = $('stat-pills');
  const latest = entries.length ? entries[entries.length - 1][chartMetric] : null;
  const first = entries.length ? entries[0][chartMetric] : null;
  const prev = entries.length > 1 ? entries[entries.length - 2][chartMetric] : null;
  const goal = db.goals[chartMetric] !== undefined ? parseFloat(db.goals[chartMetric]) : null;
  const hasGoal = goal !== null && Number.isFinite(goal);

  if (latest !== null) {
    const vals = points.map(p => p.y);
    const min = Math.min(...vals);
    const max = Math.max(...vals);
    const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
    const deltaLast = prev !== null ? latest - prev : null;
    const deltaPeriod = entries.length > 1 ? latest - first : null;

    let goalCard = `
      <div class="kpi-card">
        <div class="kpi-label">Moyenne</div>
        <div class="kpi-val">${fmtNum(avg)} ${esc(m.unit)}</div>
        <div class="kpi-sub">${entries.length} relevé${entries.length > 1 ? 's' : ''}</div>
      </div>`;

    if (hasGoal) {
      const diffGoal = latest - goal;
      let pct = 0;
      if (first !== null && first !== goal) {
        pct = Math.max(0, Math.min(100, ((latest - first) / (goal - first)) * 100));
      } else if (latest === goal) {
        pct = 100;
      }
      goalCard = `
        <div class="kpi-card">
          <div class="kpi-label">Objectif · ${fmtNum(goal)} ${esc(m.unit)}</div>
          <div class="kpi-val">${deltaHTML(diffGoal, m.unit, chartMetric)}</div>
          <div class="kpi-progress"><div class="kpi-progress-bar" style="width:${pct.toFixed(0)}%"></div></div>
        </div>`;
    }

    pills.innerHTML = `
      <div class="kpi-card">
        <div class="kpi-label">Dernière mesure</div>
        <div class="kpi-val" style="color:var(--accent-bright)">${fmtNum(latest)} ${esc(m.unit)}</div>
        <div class="kpi-sub">${fmtDateShort(entries[entries.length - 1].date)}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Dernière variation</div>
        <div class="kpi-val">${deltaLast !== null ? deltaHTML(deltaLast, m.unit, chartMetric) : '—'}</div>
        <div class="kpi-sub">${deltaPeriod !== null ? `Période : ${deltaHTML(deltaPeriod, m.unit, chartMetric)}` : '1 seul relevé'}</div>
      </div>
      ${goalCard}
      <div class="kpi-card">
        <div class="kpi-label">Min / Max</div>
        <div class="kpi-val">${fmtNum(min)} – ${fmtNum(max)}</div>
        <div class="kpi-sub">Amplitude : ${fmtNum(max - min)} ${esc(m.unit)}</div>
      </div>`;
    pills.hidden = false;
  } else {
    pills.innerHTML = '';
    pills.hidden = true;
  }

  // Chart canvas
  const box = $('chart-box');
  const empty = $('chart-empty');

  if (typeof Chart === 'undefined') {
    box.hidden = true;
    empty.hidden = false;
    $('chart-empty-msg').textContent = 'Graphiques indisponibles (Chart.js manquant).';
    return;
  }

  if (points.length < 2) {
    box.hidden = true;
    empty.hidden = false;
    $('chart-empty-msg').textContent = points.length === 1
      ? 'Un seul relevé sur cette période'
      : (allEntries.length > 0 ? 'Aucun relevé sur cette période' : `Aucune donnée pour ${m.label}`);
    return;
  }

  box.hidden = false;
  empty.hidden = true;
  $('chart-title').textContent = `${m.label} (${m.unit})`;
  $('chart-sub').textContent = `${points.length} relevés · du ${points[0].full} au ${points[points.length - 1].full}`;

  if (chartInstance) chartInstance.destroy();
  const ctx = $('myChart').getContext('2d');
  const gradient = ctx.createLinearGradient(0, 0, 0, 260);
  gradient.addColorStop(0, 'rgba(16, 185, 129, 0.28)');
  gradient.addColorStop(1, 'rgba(16, 185, 129, 0.0)');

  const datasets = [{
    label: m.label,
    data: points.map(p => p.y),
    borderColor: '#34d399',
    backgroundColor: gradient,
    borderWidth: 2.2,
    pointBackgroundColor: '#090d12',
    pointBorderColor: '#34d399',
    pointBorderWidth: 2,
    pointRadius: points.length > 25 ? 2.5 : 4,
    pointHoverRadius: 6,
    pointHoverBackgroundColor: '#34d399',
    tension: 0.32,
    fill: true,
  }];

  if (hasGoal) {
    datasets.push({
      label: `Objectif (${fmtNum(goal)} ${m.unit})`,
      data: points.map(() => goal),
      borderColor: '#fbbf24',
      borderWidth: 1.5,
      borderDash: [5, 5],
      pointRadius: 0,
      pointHoverRadius: 0,
      tension: 0,
      fill: false,
    });
  }

  chartInstance = new Chart(ctx, {
    type: 'line',
    data: { labels: points.map(p => p.label), datasets },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { intersect: false, mode: 'index' },
      plugins: {
        legend: {
          display: datasets.length > 1,
          align: 'end',
          labels: { color: '#7e8e9d', boxWidth: 12, usePointStyle: true, font: { size: 11 } }
        },
        tooltip: {
          backgroundColor: '#111720',
          borderColor: 'rgba(255,255,255,0.14)',
          borderWidth: 1,
          padding: 10,
          titleColor: '#eef3f7',
          bodyColor: '#34d399',
          displayColors: false,
          callbacks: {
            title: items => points[items[0].dataIndex].full,
            label: c => `${c.dataset.label} : ${fmtNum(c.parsed.y)} ${m.unit}`
          }
        }
      },
      scales: {
        x: {
          border: { display: false },
          ticks: { color: '#7e8e9d', font: { size: 11 }, maxTicksLimit: 7 },
          grid: { display: false }
        },
        y: {
          border: { display: false },
          ticks: { color: '#7e8e9d', font: { size: 11 }, padding: 8 },
          grid: { color: 'rgba(255,255,255,0.06)' }
        }
      }
    }
  });
}

// ── TAB 2: OBJECTIFS ───────────────────────────────────
function buildGoalsGrid() {
  const latest = sortedEntries()[0] || null;
  $('grid-goals').innerHTML = MEASUREMENT_GROUPS.map(g => `
    <div class="segment">
      <div class="segment-head">
        <span class="segment-title">${esc(g.title)}</span>
      </div>
      <div class="grid ${g.layout}">
        ${g.keys.map(k => {
          const m = MEASUREMENTS.find(x => x.key === k);
          const val = db.goals[k] !== undefined ? db.goals[k] : '';
          const cur = latest && latest[k] !== undefined ? `Actuel : ${fmtNum(latest[k])}` : 'Aucune mesure';
          return `
            <div class="grid-cell goal-cell">
              <div class="cell-top">
                <label for="g-${k}">${esc(m.label)}</label>
                <span class="unit-tag">${esc(m.unit)}</span>
              </div>
              <input class="goal-input" type="number" step="0.1" min="0" inputmode="decimal" placeholder="Cible" id="g-${k}" value="${esc(val)}">
              <div class="cell-foot"><span>${cur}</span></div>
            </div>`;
        }).join('')}
      </div>
    </div>`).join('');
}

function saveGoals() {
  MEASUREMENTS.forEach(m => {
    const raw = $(`g-${m.key}`).value.trim();
    if (raw !== '' && Number.isFinite(parseFloat(raw))) db.goals[m.key] = parseFloat(raw);
    else delete db.goals[m.key];
  });
  persist();
  renderDaySummary();
  if (activeTab === 1) renderChart();
  toast('Objectifs sauvegardés.', 'success');
}

// ── TAB 3: HISTORIQUE ──────────────────────────────────
function renderHistory() {
  const list = $('history-list');
  const query = ($('history-search').value || '').trim().toLocaleLowerCase('fr');
  $('btn-clear-search').hidden = query === '';

  const all = sortedEntries();
  const entries = query
    ? all.filter(e =>
        fmtDate(e.date).toLocaleLowerCase('fr').includes(query)
        || (e.note || '').toLocaleLowerCase('fr').includes(query)
      )
    : all;

  $('history-count').textContent = `${entries.length} relevé${entries.length > 1 ? 's' : ''}`;

  if (!all.length) {
    list.innerHTML = `
      <div class="card empty">
        <div class="empty-icon" aria-hidden="true">
          <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/></svg>
        </div>
        <p class="empty-title">Aucun relevé enregistré</p>
        <p class="empty-desc">Commence par enregistrer tes mensurations dans l'onglet Saisir.</p>
      </div>`;
    return;
  }

  if (!entries.length) {
    list.innerHTML = `
      <div class="card empty">
        <p class="empty-title">Aucun résultat pour « ${esc(query)} »</p>
        <p class="empty-desc">Essaie une autre date ou un mot-clé de tes notes.</p>
      </div>`;
    return;
  }

  let html = '';
  let currentMonth = '';
  for (const e of entries) {
    const month = e.date.slice(0, 7);
    if (month !== currentMonth) {
      currentMonth = month;
      html += `<div class="month-label">${esc(monthLabel(month))}</div>`;
    }
    html += entryCard(e);
  }
  list.innerHTML = html;
}

function entryCard(e) {
  const age = relativeAge(e.date);
  const vals = MEASUREMENTS.filter(m => e[m.key] !== undefined)
    .map(m => `
      <span class="metric-tag ${m.key === 'poids' ? 'primary' : ''}">
        <span>${esc(m.label)}</span>
        <strong>${fmtNum(e[m.key])} ${esc(m.unit)}</strong>
      </span>`).join('');

  return `
    <article class="entry-card" data-id="${e.id}">
      <div class="entry-header">
        <div>
          <div class="entry-date-row">
            <span class="entry-date">${fmtDate(e.date)}</span>
            ${age ? `<span class="entry-age">${esc(age)}</span>` : ''}
          </div>
          ${e.note ? `<div class="entry-note">${esc(e.note)}</div>` : ''}
        </div>
        <div class="entry-actions">
          <button type="button" class="icon-btn" data-action="edit" data-id="${e.id}" aria-label="Modifier le relevé du ${esc(fmtDate(e.date))}" title="Modifier">
            <svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>
          </button>
          <button type="button" class="icon-btn danger" data-action="delete" data-id="${e.id}" aria-label="Supprimer le relevé du ${esc(fmtDate(e.date))}" title="Supprimer">
            <svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>
          </button>
        </div>
      </div>
      <div class="entry-vals">${vals || '<span class="hint">Aucune mesure</span>'}</div>
    </article>`;
}

async function deleteEntry(id) {
  const target = db.entries.find(e => e.id === id);
  if (!target) return;
  const ok = await askConfirm(
    `Supprimer définitivement le relevé du ${fmtDate(target.date)} ?`,
    'Supprimer',
    { danger: true }
  );
  if (!ok) return;

  db.entries = db.entries.filter(e => e.id !== id);
  if (editingId === id) cancelEdit();
  persist();
  renderHistory();
  updateSubtitle();
  renderDaySummary();
  refreshInputHints();
  toast('Relevé supprimé.');
}

// ── EXPORT / IMPORT ────────────────────────────────────
function download(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function exportJSON() {
  download(new Blob([JSON.stringify(db, null, 2)], { type: 'application/json' }), `fittracker_backup_${today()}.json`);
  toast('Sauvegarde JSON téléchargée.', 'success');
}

async function importJSON(event) {
  const file = event.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = async ev => {
    let data;
    try { data = JSON.parse(ev.target.result); }
    catch { toast('Fichier JSON invalide.', 'error'); return; }
    if (!data || !Array.isArray(data.entries)) {
      toast('Fichier invalide : aucun relevé trouvé.', 'error');
      return;
    }
    const ok = await askConfirm(
      `Importer ${data.entries.length} relevé(s) ? Tes données actuelles seront remplacées.`,
      'Importer',
      { danger: true }
    );
    if (!ok) return;

    db = normalize(data);
    persist();
    buildGoalsGrid();
    renderDaySummary();
    refreshInputHints();
    renderHistory();
    updateSubtitle();
    if (activeTab === 1) renderChart();
    toast(`Import réussi : ${db.entries.length} relevé(s).`, 'success');
  };
  reader.readAsText(file);
  event.target.value = '';
}

function csvCell(value) {
  const s = value === undefined || value === null ? '' : String(value);
  return /[";\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function exportCSV() {
  const headers = ['date', 'note', ...MEASUREMENTS.map(m => m.key)];
  const rows = db.entries.map(e => headers.map(h => csvCell(e[h])).join(';'));
  const csv = '\uFEFF' + [headers.join(';'), ...rows].join('\r\n');
  download(new Blob([csv], { type: 'text/csv;charset=utf-8;' }), `fittracker_${today()}.csv`);
  toast('Export CSV téléchargé.', 'success');
}

// ── RAPPEL ─────────────────────────────────────────────
function reminderState() {
  try { return JSON.parse(localStorage.getItem(REMINDER_KEY)) || null; } catch { return null; }
}

function syncReminderUI() {
  const s = reminderState();
  const active = Boolean(s && s.enabled);
  const badge = $('reminder-status');
  $('btn-reminder-on').hidden = active;
  $('btn-reminder-off').hidden = !active;
  if (badge) {
    badge.textContent = active ? `Actif · ${s.time}` : 'Inactif';
    badge.classList.toggle('active', active);
  }
  if (s) {
    $('reminder-time').value = s.time || '08:00';
    $('reminder-freq').value = s.freq || 'daily';
  }
}

async function enableReminder() {
  const time = $('reminder-time').value || '08:00';
  const freq = $('reminder-freq').value || 'daily';
  if (!('Notification' in window)) {
    toast('Notifications non prises en charge par ce navigateur.', 'error');
    return;
  }
  let permission = Notification.permission;
  if (permission === 'default') permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    toast('Notifications refusées dans les réglages du navigateur.', 'error');
    return;
  }
  localStorage.setItem(REMINDER_KEY, JSON.stringify({ enabled: true, time, freq }));
  syncReminderUI();
  pushReminder();
  const freqLabel = { daily: 'tous les jours', weekly: 'chaque semaine', monthly: 'chaque mois' }[freq];
  toast(`Rappel activé à ${time} (${freqLabel}).`, 'success');
}

function disableReminder() {
  localStorage.removeItem(REMINDER_KEY);
  syncReminderUI();
  cancelPush();
  toast('Rappel désactivé.');
}

function pushReminder() {
  if (!('serviceWorker' in navigator)) return;
  const s = reminderState();
  if (!s || !s.enabled) return;
  navigator.serviceWorker.ready.then(reg => {
    if (reg.active) reg.active.postMessage({ type: 'setReminder', time: s.time, freq: s.freq });
  });
}

function cancelPush() {
  if (!('serviceWorker' in navigator)) return;
  navigator.serviceWorker.ready.then(reg => {
    if (reg.active) reg.active.postMessage({ type: 'clearReminder' });
  });
}

// ── INIT & EVENTS ──────────────────────────────────────
document.querySelectorAll('.tab-btn').forEach(btn => {
  btn.addEventListener('click', () => switchTab(Number(btn.dataset.tab)));
});

$('input-date').value = today();
$('input-date').addEventListener('change', () => {
  renderDaySummary();
  refreshInputHints();
});

$('grid-saisir').addEventListener('input', e => {
  if (e.target.matches('input')) refreshInputHints();
});

$('grid-saisir').addEventListener('keydown', e => {
  if (e.key === 'Enter' && e.target.matches('input')) {
    e.preventDefault();
    saveEntry();
  }
});

$('btn-save').addEventListener('click', saveEntry);
$('btn-cancel-edit').addEventListener('click', cancelEdit);
$('btn-cancel-edit-top').addEventListener('click', cancelEdit);
$('btn-repopulate').addEventListener('click', repopulateLast);
$('btn-empty-add').addEventListener('click', () => switchTab(0));
$('btn-save-goals').addEventListener('click', saveGoals);
$('btn-reminder-on').addEventListener('click', enableReminder);
$('btn-reminder-off').addEventListener('click', disableReminder);
$('btn-export-json').addEventListener('click', exportJSON);
$('btn-export-csv').addEventListener('click', exportCSV);
$('import-file').addEventListener('change', importJSON);

$('range-filter').addEventListener('click', e => {
  const btn = e.target.closest('.seg-btn');
  if (!btn) return;
  chartRange = btn.dataset.range;
  $('range-filter').querySelectorAll('.seg-btn').forEach(b => b.classList.toggle('active', b === btn));
  renderChart();
});

$('history-search').addEventListener('input', renderHistory);
$('btn-clear-search').addEventListener('click', () => {
  $('history-search').value = '';
  renderHistory();
  $('history-search').focus();
});

$('history-list').addEventListener('click', e => {
  const btn = e.target.closest('[data-action]');
  if (!btn) return;
  const id = Number(btn.dataset.id);
  if (btn.dataset.action === 'edit') editEntry(id);
  if (btn.dataset.action === 'delete') deleteEntry(id);
});

$('dialog-ok').addEventListener('click', () => closeConfirm(true));
$('dialog-cancel').addEventListener('click', () => closeConfirm(false));
$('confirm-dialog').addEventListener('close', () => closeConfirm(false));
document.addEventListener('keydown', handleTabKeys);

buildSaisirGrid();
buildGoalsGrid();
buildChips();
renderHistory();
renderDaySummary();
updateSubtitle();
syncReminderUI();
pushReminder();
switchTab(0);

// ── SERVICE WORKER ─────────────────────────────────────
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch(err => console.error('Échec SW:', err));
  });
}