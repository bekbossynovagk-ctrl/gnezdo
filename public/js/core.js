// Общие помощники интерфейса «Гнездо».
export const state = { me: null, users: [], settings: {}, stores: [], today: '', route: { section: '', sub: '', params: {} }, embed: false, demo: false };

// В артефакте запросы обрабатывает встроенный backend страницы, а не сервер.
let apiImpl = null;
export function setApiImpl(fn) { apiImpl = fn; state.embed = true; }

export async function api(path, { method = 'GET', body } = {}) {
  if (apiImpl) {
    try { return await apiImpl(method, path, body); }
    catch (e) { if (e.status === 401) window.dispatchEvent(new Event('gnezdo:logout')); throw new Error(e.message || 'Ошибка'); }
  }
  const res = await fetch(path, {
    method, credentials: 'same-origin',
    headers: { 'x-gnezdo': '1', ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && path !== '/api/login') { window.dispatchEvent(new Event('gnezdo:logout')); }
  if (!res.ok) throw new Error(data.error || `Ошибка ${res.status}`);
  return data;
}

export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const isAdmin = () => state.me && state.me.role === 'admin';
export const canMenu = () => isAdmin() || !!state.me.can_edit_menu;
export const userById = id => state.users.find(u => u.id === Number(id));
export const userName = id => (userById(id) || {}).name || 'Любой';
export const money = n => `${Math.round(Number(n) || 0).toLocaleString('ru-RU')} ${state.settings.currency || '₸'}`;

// ---------- Даты (Asia/Qyzylorda) ----------
const TZ = 'Asia/Qyzylorda';
export const WD = ['', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
export const WD_FULL = ['', 'Понедельник', 'Вторник', 'Среда', 'Четверг', 'Пятница', 'Суббота', 'Воскресенье'];
const parse = d => new Date(d + 'T00:00:00Z');
export const addDays = (d, n) => { const x = parse(d); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
export const weekday = d => { const w = parse(d).getUTCDay(); return w === 0 ? 7 : w; };
export const weekStart = d => addDays(d, 1 - weekday(d));
export const addMonths = (d, n) => { const x = parse(d.slice(0, 7) + '-01'); x.setUTCMonth(x.getUTCMonth() + n); return x.toISOString().slice(0, 10); };
export function today() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}
export function fmtDate(d, opts = {}) {
  if (!d) return 'без срока';
  const t = today();
  if (!opts.full) { if (d === t) return 'сегодня'; if (d === addDays(t, 1)) return 'завтра'; if (d === addDays(t, -1)) return 'вчера'; }
  return parse(d).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', weekday: opts.noWd ? undefined : 'short', timeZone: 'UTC', ...(opts.year ? { year: 'numeric' } : {}) });
}
export function fmtMonth(d) { return parse(d.slice(0, 7) + '-01').toLocaleDateString('ru-RU', { month: 'long', year: 'numeric', timeZone: 'UTC' }); }
export function fmtStamp(iso) {
  if (!iso) return '';
  return new Date(iso).toLocaleString('ru-RU', { timeZone: TZ, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}
export const fmtDateTime = s => s ? `${fmtDate(s.slice(0, 10))}, ${s.slice(11, 16)}` : '';

// ---------- Отрисовка ----------
export function avatar(idOrUser, cls = '') {
  const u = typeof idOrUser === 'object' ? idOrUser : userById(idOrUser);
  if (!u) return `<span class="av av-any ${cls}" title="Любой">∗</span>`;
  return `<span class="av ${cls}" style="--c:${esc(u.color)}" title="${esc(u.name)}">${esc(u.name[0])}</span>`;
}
export function chip(id) {
  const u = userById(id);
  return u ? `<span class="chip" style="--c:${esc(u.color)}">${esc(u.name)}</span>` : '<span class="chip chip-any">Любой</span>';
}
/** Галочка: хранит кто и когда отметил. */
export function checkBtn({ kind, ref, period = 'once', check, label = '', big = false }) {
  const who = check ? userById(check.user_id) : null;
  const tip = check ? `Отметил(а): ${who ? who.name : '?'}, ${fmtStamp(check.at)}` : 'Отметить выполненным';
  return `<button class="chk ${check ? 'on' : ''} ${big ? 'big' : ''}" data-a="check" data-kind="${kind}" data-ref="${ref}" data-period="${esc(period)}" data-done="${check ? 1 : 0}" title="${esc(tip)}" aria-pressed="${!!check}" aria-label="${esc(label || tip)}">
    <span class="box">${check ? '✓' : ''}</span></button>`;
}
export function checkedBy(check) {
  if (!check) return '';
  return `<span class="done-by">${avatar(check.user_id, 'xs')} ${esc(fmtStamp(check.at))}</span>`;
}
export const empty = (text, extra = '') => `<div class="empty">${esc(text)}${extra}</div>`;
export const tabsBar = (items, active, base) => `<nav class="tabs" role="tablist">${items.map(([k, l]) => `<a href="#/${base}/${k}" class="tab ${k === active ? 'on' : ''}" role="tab">${esc(l)}</a>`).join('')}</nav>`;
export function weekNav(week, base) {
  const end = addDays(week, 6);
  return `<div class="weeknav">
    <a class="btn ghost sm" href="${base}week=${addDays(week, -7)}" aria-label="Предыдущая неделя">‹</a>
    <span>${fmtDate(week, { full: true, noWd: true })} — ${fmtDate(end, { full: true, noWd: true })}</span>
    <a class="btn ghost sm" href="${base}week=${addDays(week, 7)}" aria-label="Следующая неделя">›</a>
    ${week !== weekStart(today()) ? `<a class="btn ghost sm" href="${base}week=${weekStart(today())}">Сегодня</a>` : ''}
  </div>`;
}
export function userOptions(withAny = true, filter = () => true) {
  return [...(withAny ? [['', 'Любой («кто первый»)']] : []), ...state.users.filter(filter).map(u => [u.id, u.name])];
}
export function bar(value, max, cls = '') {
  const pct = max > 0 ? Math.min(100, Math.round(value / max * 100)) : 0;
  return `<div class="bar ${cls}" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"><span style="width:${pct}%"></span></div>`;
}

/** Пастельная «обложка» карточки в духе доски с пинами: цвет и высота зависят от названия. */
const DISH_EMOJI = [['каш', '🥣'], ['сырник', '🥞'], ['блин', '🥞'], ['омлет', '🍳'], ['яйц', '🍳'], ['плов', '🍛'], ['рис', '🍚'], ['борщ', '🍲'], ['суп', '🍲'],
  ['кур', '🍗'], ['лагман', '🍜'], ['макарон', '🍝'], ['паст', '🍝'], ['мант', '🥟'], ['пельмен', '🥟'], ['торт', '🎂'], ['салат', '🥗'], ['греч', '🌾'], ['рыб', '🐟'], ['пирог', '🥧']];
export function cover(name, emoji) {
  const s = String(name || '');
  let h = 0; for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const e = emoji || (DISH_EMOJI.find(([k]) => s.toLowerCase().includes(k)) || [, '🍽️'])[1];
  const ar = ['4/3', '1/1', '3/2', '5/4', '4/5'][h % 5];
  return `<div class="cover" style="--ar:${ar};background:linear-gradient(135deg,hsl(${h % 360} 75% 88%),hsl(${(h + 40) % 360} 70% 80%))" aria-hidden="true">${e}</div>`;
}

// ---------- Действия (делегирование кликов) ----------
const handlers = {};
export function act(map) { Object.assign(handlers, map); }
document.addEventListener('click', async e => {
  const el = e.target.closest('[data-a]');
  if (!el || !handlers[el.dataset.a]) return;
  e.preventDefault();
  if (el.dataset.busy) return;
  el.dataset.busy = '1';
  try { await handlers[el.dataset.a](el, e); } catch (err) { toast(err.message, 'err'); } finally { delete el.dataset.busy; }
});
act({
  async check(el) {
    const done = el.dataset.done !== '1';
    el.classList.toggle('on', done);
    await api('/api/check', { method: 'POST', body: { kind: el.dataset.kind, ref_id: Number(el.dataset.ref), period: el.dataset.period, done } });
    if (done && navigator.vibrate) navigator.vibrate(15);
    rerender();
  },
});

let renderFn = () => {};
export function setRenderer(fn) { renderFn = fn; }
export function rerender() { return renderFn(); }

export function toast(msg, type = 'ok') {
  const t = document.createElement('div');
  t.className = `toast ${type}`; t.textContent = msg; t.setAttribute('role', 'status');
  document.body.appendChild(t);
  setTimeout(() => t.classList.add('show'), 10);
  setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 300); }, 3200);
}

/** Подтверждение внутри страницы (системный confirm() в артефакте не работает). */
export function askConfirm(text, okLabel = 'Да') {
  return new Promise(resolve => {
    const dlg = document.createElement('dialog');
    dlg.className = 'modal confirm';
    dlg.innerHTML = `<form method="dialog"><div class="modal-body"><p class="confirm-text">${esc(text)}</p></div>
      <footer><span class="grow"></span><button type="button" class="btn ghost" data-no>Отмена</button><button type="submit" class="btn primary" data-yes>${esc(okLabel)}</button></footer></form>`;
    document.body.appendChild(dlg);
    dlg.showModal();
    const done = v => { dlg.close(); dlg.remove(); resolve(v); };
    dlg.querySelector('[data-no]').onclick = () => done(false);
    dlg.addEventListener('cancel', e => { e.preventDefault(); done(false); });
    dlg.querySelector('form').onsubmit = e => { e.preventDefault(); done(true); };
    dlg.querySelector('[data-yes]').focus();
  });
}
export const fileUrl = f => f.url || `/api/files/${f.id}`;

// ---------- Модальные формы ----------
const parseIngredients = text => text.split('\n').map(l => l.trim()).filter(Boolean).map(l => {
  const [name, qty, unit] = l.split(/[;|]/).map(s => (s || '').trim());
  return { name, qty: Number(String(qty || '').replace(',', '.')) || 0, unit: unit || '' };
});
const fmtIngredients = list => (list || []).map(i => `${i.name}; ${i.qty ?? ''}; ${i.unit ?? ''}`).join('\n');
const parseSchedule = text => text.split('\n').map(l => l.trim()).filter(Boolean).map(l => {
  const m = l.match(/^(\S+)\s+(\d{1,2}:\d{2})/);
  if (!m) return null;
  const wd = WD.findIndex(w => w && w.toLowerCase() === m[1].slice(0, 2).toLowerCase());
  return wd > 0 ? { weekday: wd, time: m[2].padStart(5, '0') } : null;
}).filter(Boolean);
const fmtSchedule = list => (list || []).map(s => `${WD[s.weekday]} ${s.time}`).join('\n');

function fieldHtml(f, i) {
  const id = `f_${i}_${f.name}`;
  const v = f.value ?? '';
  const req = f.required ? 'required' : '';
  const label = `<label for="${id}">${esc(f.label)}${f.required ? ' *' : ''}</label>`;
  const hint = f.hint ? `<small class="hint">${esc(f.hint)}</small>` : '';
  switch (f.type) {
    case 'select':
      return `<div class="field">${label}<select id="${id}" name="${f.name}" ${req}>${f.options.map(([ov, ol]) => `<option value="${esc(ov)}" ${String(ov) === String(v) ? 'selected' : ''}>${esc(ol)}</option>`).join('')}</select>${hint}</div>`;
    case 'textarea': case 'ingredients': case 'schedule':
      return `<div class="field">${label}<textarea id="${id}" name="${f.name}" rows="${f.rows || 3}" ${req} placeholder="${esc(f.placeholder || '')}">${esc(f.type === 'ingredients' ? fmtIngredients(v) : f.type === 'schedule' ? fmtSchedule(v) : v)}</textarea>${hint}</div>`;
    case 'checkbox':
      return `<div class="field check-field"><label><input type="checkbox" name="${f.name}" ${v ? 'checked' : ''}> ${esc(f.label)}</label>${hint}</div>`;
    case 'weekdays': {
      const set = new Set(String(v).split(',').filter(Boolean));
      return `<div class="field">${label}<div class="wd-pick">${[1, 2, 3, 4, 5, 6, 7].map(d => `<label><input type="checkbox" name="${f.name}" value="${d}" ${set.has(String(d)) ? 'checked' : ''}><span>${WD[d]}</span></label>`).join('')}</div>${hint}</div>`;
    }
    case 'multi': {
      const set = new Set((v || []).map(String));
      return `<div class="field">${label}<div class="multi">${f.options.map(([ov, ol]) => `<label><input type="checkbox" name="${f.name}" value="${esc(ov)}" ${set.has(String(ov)) ? 'checked' : ''}> ${esc(ol)}</label>`).join('')}</div>${hint}</div>`;
    }
    case 'file':
      return `<div class="field">${label}<input type="file" id="${id}" name="${f.name}" accept="${esc(f.accept || '')}">${hint}</div>`;
    case 'info':
      return `<div class="field info">${f.html}</div>`;
    default:
      return `<div class="field">${label}<input id="${id}" type="${f.type || 'text'}" name="${f.name}" value="${esc(v)}" ${req} ${f.step ? `step="${f.step}"` : ''} ${f.min != null ? `min="${f.min}"` : ''} placeholder="${esc(f.placeholder || '')}" ${f.type === 'password' ? 'autocomplete="new-password"' : ''}>${hint}</div>`;
  }
}
const readFile = file => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.onerror = rej; r.readAsDataURL(file); });

export function openForm({ title, fields, submitLabel = 'Сохранить', onSubmit, onDelete, deleteLabel = 'Удалить', wide = false }) {
  const dlg = document.createElement('dialog');
  dlg.className = `modal ${wide ? 'wide' : ''}`;
  dlg.innerHTML = `<form method="dialog" novalidate>
    <header><h2>${esc(title)}</h2><button type="button" class="btn ghost icon" data-close aria-label="Закрыть">✕</button></header>
    <div class="modal-body">${fields.map(fieldHtml).join('')}<p class="form-err" role="alert"></p></div>
    <footer>${onDelete ? `<button type="button" class="btn danger ghost" data-del>${esc(deleteLabel)}</button>` : ''}<span class="grow"></span>
      <button type="button" class="btn ghost" data-close>Отмена</button><button type="submit" class="btn primary">${esc(submitLabel)}</button></footer>
  </form>`;
  document.body.appendChild(dlg);
  dlg.showModal();
  const close = () => { dlg.close(); dlg.remove(); };
  dlg.addEventListener('cancel', close);
  dlg.querySelectorAll('[data-close]').forEach(b => b.onclick = close);
  const errEl = dlg.querySelector('.form-err');
  if (onDelete) dlg.querySelector('[data-del]').onclick = async () => {
    if (!await askConfirm('Удалить безвозвратно?', 'Удалить')) return;
    try { await onDelete(); close(); toast('Удалено'); rerender(); } catch (e) { errEl.textContent = e.message; }
  };
  const form = dlg.querySelector('form');
  form.onsubmit = async ev => {
    ev.preventDefault();
    const data = {};
    for (const f of fields) {
      if (f.type === 'info') continue;
      const els = form.querySelectorAll(`[name="${f.name}"]`);
      if (f.type === 'checkbox') data[f.name] = els[0].checked;
      else if (f.type === 'weekdays') data[f.name] = [...els].filter(e => e.checked).map(e => e.value).join(',');
      else if (f.type === 'multi') data[f.name] = [...els].filter(e => e.checked).map(e => isNaN(e.value) ? e.value : Number(e.value));
      else if (f.type === 'ingredients') data[f.name] = parseIngredients(els[0].value);
      else if (f.type === 'schedule') data[f.name] = parseSchedule(els[0].value);
      else if (f.type === 'file') { const file = els[0].files[0]; data[f.name] = file ? { name: file.name, mime: file.type, data: await readFile(file), size: file.size } : null; }
      else if (f.type === 'number') data[f.name] = els[0].value === '' ? null : Number(els[0].value);
      else data[f.name] = els[0].value;
      if (f.required && (data[f.name] === '' || data[f.name] == null)) { errEl.textContent = `Заполните поле «${f.label}»`; return; }
      if (f.num && data[f.name] !== '' && data[f.name] != null) data[f.name] = Number(data[f.name]);
    }
    const btn = form.querySelector('[type=submit]'); btn.disabled = true;
    try { await onSubmit(data); close(); toast('Сохранено'); rerender(); } catch (e) { errEl.textContent = e.message; btn.disabled = false; }
  };
  setTimeout(() => { const first = form.querySelector('input:not([type=checkbox]),select,textarea'); if (first) first.focus(); }, 30);
}

export const REPEAT = [['none', 'Без повтора'], ['daily', 'Каждый день'], ['days', 'По дням недели'], ['weekly', 'Раз в неделю'], ['monthly', 'Раз в месяц']];
export function repeatLabel(t) {
  if (t.repeat === 'days') return String(t.repeat_days || '').split(',').filter(Boolean).map(d => WD[d]).join(', ');
  if (t.repeat === 'weekly' && t.due_date) return `Еженедельно, ${WD[weekday(t.due_date)]}`;
  if (t.repeat === 'monthly' && t.due_date) return `Ежемесячно, ${Number(t.due_date.slice(8))}-го`;
  return (REPEAT.find(r => r[0] === t.repeat) || [, ''])[1];
}
