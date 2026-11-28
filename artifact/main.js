// Точка входа «Гнезда» в артефакте: общая база семьи (db), выбор «кто я» (user), файлы (assets).
// Если общей базы нет (не вошли в аккаунт или доступ только на просмотр) — демо-режим в памяти браузера.
import { memoryStore, createBackend, TABLES } from './backend.js';
import { seedFamily } from './seed.js';
import { state, setApiImpl, esc, toast, rerender, api } from '../public/js/core.js';
import { boot, pollNotifications } from '../public/js/app.js';

const root = document.getElementById('app');
let store, backend, me = null, viewerId = null, isOwner = false;

// Личная ссылка: ...artifact/<id>#papa-k3f9q2xz — по ней сайт сразу знает, кто открыл.
const inviteCode = (location.hash.match(/^#([a-z0-9]+-[a-z0-9]{8})$/) || [])[1] || null;
if (inviteCode) { try { history.replaceState(null, '', location.pathname + location.search + '#/'); } catch { location.hash = '#/'; } }

function noAccessScreen(text) {
  screen(`${logo}<h1>Гнездо</h1><div class="noaccess"><p>${text}</p></div>`);
}
/** Кто этот зритель: связь с участником, личная ссылка или (для владельца) выбор вручную. */
function resolveIdentity() {
  const link = store.get('links', viewerId);
  if (link && store.get('users', link.member_id)) { me = store.get('users', link.member_id); return enterApp(); }
  if (inviteCode) {
    const inv = store.get('invites', inviteCode);
    const member = inv && store.get('users', inv.member_id);
    if (!member) return noAccessScreen('Эта ссылка больше не действует. Попросите администратора семьи прислать новую личную ссылку.');
    const busy = store.list('links').find(l => l.member_id === member.id && l.id !== viewerId);
    if (busy) return noAccessScreen(`По этой ссылке уже вошёл другой человек как «${esc(member.name)}». Если это ошибка, попросите администратора создать для вас новую ссылку.`);
    store.put('links', { id: viewerId, member_id: member.id, at: new Date().toISOString(), via: 'invite' });
    me = member;
    toast(`Добро пожаловать, ${member.name}!`);
    return enterApp();
  }
  if (isOwner) return pickScreen();
  noAccessScreen('Чтобы войти, нужна ваша <b>личная ссылка</b>. Попросите администратора семьи прислать её — он найдёт её в «Профиле» у вашего имени (кнопка 🔗).');
}

function screen(html) { document.body.classList.add('is-login'); root.innerHTML = `<main class="login"><div class="card login-card">${html}</div></main>`; }
const logo = `<div class="logo-big" aria-hidden="true"><img src="${window.GNEZDO_LOGO}" alt="" width="72" height="72"></div>`;

// ---------- Запись в общую базу: по одной записи на документ, не больше 4 одновременно ----------
const queue = []; let active = 0; const chains = new Map();
function setSaving() {
  let pill = document.getElementById('saving');
  if (!pill) { pill = document.createElement('div'); pill.id = 'saving'; pill.className = 'saving'; pill.setAttribute('role', 'status'); document.body.appendChild(pill); }
  const n = queue.length + active;
  pill.hidden = n === 0;
  pill.textContent = n > 20 ? `Сохраняю… (${n})` : 'Сохраняю…';
}
function pump(db) {
  while (active < 4 && queue.length) {
    const job = queue.shift(); active++;
    const run = async (attempt = 0) => {
      const ref = db.collection('g_' + job.t).doc(String(job.id));
      try { if (job.row) await ref.set(JSON.parse(JSON.stringify(job.row))); else await ref.delete(); }
      catch (e) {
        const code = e && e.code;
        if ((code === 'unavailable' || code === 'resource_exhausted') && attempt < 4) { await new Promise(r => setTimeout(r, 600 * (attempt + 1) + Math.random() * 400)); return run(attempt + 1); }
        if (code === 'quota_exceeded') toast('База семьи заполнена — удалите старые записи', 'err');
        else if (code === 'invalid_argument') toast('Нет прав на изменение данных', 'err');
        else toast('Не удалось сохранить изменение', 'err');
      }
    };
    const key = job.t + '/' + job.id;
    const p = (chains.get(key) || Promise.resolve()).then(() => run()).finally(() => { active--; if (chains.get(key) === p) chains.delete(key); setSaving(); pump(db); });
    chains.set(key, p);
  }
  setSaving();
}
function persistTo(db) { return (t, id, row) => { queue.push({ t, id, row }); pump(db); }; }
window.addEventListener('beforeunload', e => { if (queue.length + active) { e.preventDefault(); e.returnValue = ''; } });

// ---------- Перерисовка при изменениях от других членов семьи ----------
let rr = null;
function scheduleRerender() {
  clearTimeout(rr);
  rr = setTimeout(async () => {
    if (!state.me) return;
    if (document.querySelector('dialog[open]')) return scheduleRerender();
    const b = await api('/api/bootstrap').catch(() => null);
    if (b) Object.assign(state, { me: b.me, users: b.users, settings: b.settings, stores: b.stores });
    rerender(); pollNotifications();
  }, 500);
}

// ---------- Вход в приложение ----------
async function enterApp() {
  document.body.classList.remove('is-login');
  setApiImpl((m, p, b) => backend.handle(m, p, b));
  await boot();
  if (state.demo) {
    const bar = document.createElement('div');
    bar.className = 'demo-banner';
    bar.textContent = state.demoReason;
    document.body.insertBefore(bar, root);
  }
  try { if (me && me.role === 'admin' && !state.demo) backend.syncAllPayments(); backend.runNotifications(); pollNotifications(); } catch (e) { console.error(e); }
  setInterval(() => { try { backend.runNotifications(); } catch (e) { console.error(e); } }, 60000);
}

// Демо-данные сохраняются в браузере этого устройства (если браузер разрешает).
const LS_KEY = 'gnezdo_local_v1';
let saveTimer = null;
function saveLocal() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try { localStorage.setItem(LS_KEY, JSON.stringify(Object.fromEntries(TABLES.map(t => [t, store.list(t)])))); } catch { /* хранилище недоступно */ }
  }, 300);
}
function loadLocal() {
  try { const raw = localStorage.getItem(LS_KEY); return raw ? JSON.parse(raw) : null; } catch { return null; }
}
function startDemo(reason) {
  store = memoryStore(saveLocal);
  backend = createBackend(store, { getMe: () => store.get('users', 1) });
  const saved = loadLocal();
  if (saved && saved.users && saved.users.length) { for (const t of TABLES) for (const r of saved[t] || []) store.applyRemote(t, r.id, r); }
  else seedFamily(store, { demo: true, syncAllPayments: backend.syncAllPayments });
  me = store.get('users', 1);
  state.demo = true;
  state.demoReason = reason;
  enterApp();
}

function pickScreen() {
  const taken = new Map(store.list('links').map(l => [l.member_id, l.id]));
  const people = store.list('users').sort((a, b) => (a.role === 'admin' ? -1 : 0) - (b.role === 'admin' ? -1 : 0) || a.id - b.id);
  screen(`${logo}<h1>Кто вы?</h1><p class="muted">Вы владелец сайта — выберите себя. Остальным членам семьи отправьте личные ссылки из «Профиля».</p>
    <div class="pick">${people.map(u => {
      const busy = taken.has(u.id) && taken.get(u.id) !== viewerId;
      return `<button class="pick-btn" data-id="${u.id}" ${busy ? 'disabled' : ''}><span class="av" style="--c:${esc(u.color)}">${esc(u.name[0])}</span><span>${esc(u.name)}${u.role === 'admin' ? ' <small class="muted">админ</small>' : ''}${busy ? '<small class="muted">уже выбрано</small>' : ''}</span></button>`;
    }).join('')}</div>
    <p class="meta">Участник, которого уже выбрали, недоступен. Отвязать его можно в «Профиле» (кнопка ⛓).</p>`);
  root.querySelectorAll('.pick-btn').forEach(b => b.onclick = () => {
    const id = Number(b.dataset.id);
    store.put('links', { id: viewerId, member_id: id, at: new Date().toISOString() });
    me = store.get('users', id);
    enterApp();
  });
}

function setupScreen() {
  screen(`${logo}<h1>Гнездо</h1><p class="muted">Общая база семьи пока пустая. Создать участников: Мама (админ), Папа, Жасмин, Рамина, Адам?</p>
    <div class="pick"><button class="btn primary block" data-demo="1">Создать семью с примерами</button>
    <button class="btn block" data-demo="0">Создать только участников</button></div>
    <p class="meta">Примеры — меню, блюда, магазины, домашние дела, расписание и визиты. Их можно изменить или удалить.</p>`);
  root.querySelectorAll('[data-demo]').forEach(b => b.onclick = () => {
    if (store.list('users').length) return resolveIdentity();
    seedFamily(store, { demo: b.dataset.demo === '1', syncAllPayments: backend.syncAllPayments });
    toast('Семья создана');
    pickScreen();
  });
}

async function start() {
  screen(`${logo}<h1>Гнездо</h1><p class="muted">Подключаюсь к общей базе семьи…</p>`);
  const c = window.claude;
  if (!c || !c.use) return startDemo('Личная версия: данные хранятся в браузере этого устройства и не видны другим членам семьи.');
  const [db, user, assets] = await Promise.all([c.use('db'), c.use('user'), c.use('assets')]);
  viewerId = user ? await user.id() : null;
  const canWrite = user ? await user.can('data.write') : null;
  isOwner = user ? await user.isOwner() : false;
  if (!db || !viewerId) return startDemo('Демо-режим: войдите в аккаунт Claude, чтобы видеть общие данные семьи. Сейчас изменения хранятся только в этом браузере.');
  if (canWrite === false) return startDemo('Демо-режим: у вас доступ только на просмотр. Попросите владельца пригласить вас редактором. Изменения сейчас хранятся только в этом браузере.');

  store = memoryStore(persistTo(db));
  backend = createBackend(store, {
    getMe: () => (me ? store.get('users', me.id) : null),
    onLogout: () => { if (!isOwner) return; store.remove('links', viewerId); me = null; state.me = null; setTimeout(resolveIdentity, 50); },
    assets,
  });

  // Подписка на все таблицы; ждём первые ответы не дольше 10 секунд.
  const loaded = new Set();
  let ready = false, failed = false;
  await new Promise(resolve => {
    const timer = setTimeout(() => { failed = loaded.size < TABLES.length; resolve(); }, 10000);
    for (const t of TABLES) {
      db.collection('g_' + t).onSnapshot(snap => {
        for (const ch of snap.docChanges()) store.applyRemote(t, ch.doc.id, ch.type === 'removed' ? null : ch.doc.data());
        if (!loaded.has(t) && !snap.metadata.fromCache) { loaded.add(t); if (loaded.size === TABLES.length) { clearTimeout(timer); resolve(); } }
        if (ready && !snap.metadata.hasPendingWrites) {
          if (t === 'links' && me && !store.get('links', viewerId) && state.me) { me = null; state.me = null; resolveIdentity(); return; }
          scheduleRerender();
        }
      }, err => { console.error('db', t, err); if (!ready) toast('Не удалось загрузить часть данных', 'err'); });
    }
  });
  ready = true;
  if (failed && !store.list('users').length) {
    screen(`${logo}<h1>Гнездо</h1><p class="muted">Общая база семьи пока не отвечает. Проверьте интернет и откройте страницу ещё раз.</p>`);
    return;
  }
  state.canRepick = isOwner;
  if (!store.list('users').length) return isOwner ? setupScreen() : noAccessScreen('Семья в «Гнезде» ещё не создана. Попросите владельца сайта открыть его первым.');
  resolveIdentity();
}
start();
