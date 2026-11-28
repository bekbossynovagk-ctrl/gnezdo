// Каркас приложения: вход, навигация, маршрутизация, колокольчик.
import { api, esc, avatar, state, setRenderer, today, toast } from './core.js';
import * as dashboard from './views/dashboard.js';
import * as food from './views/food.js';
import * as home from './views/home.js';
import * as study from './views/study.js';
import * as doctors from './views/doctors.js';
import * as profile from './views/profile.js';

const NAV = [
  ['', 'Главная', '🏠'], ['food', 'Питание', '🍲'], ['home', 'Дом', '🧹'], ['study', 'Учёба', '📚'], ['doctors', 'Врачи', '🩺'],
];
const VIEWS = {
  '': () => dashboard.render(),
  food: (s, p) => food.render(s, p), home: (s, p) => home.render(s, p), study: (s, p) => study.render(s, p), doctors: (s, p) => doctors.render(s, p),
  profile: () => profile.render(), notifications: () => profile.renderNotifications(),
};
const app = document.getElementById('app');
const LOGO = window.GNEZDO_LOGO || '/icon.svg';

function parseHash() {
  const h = location.hash.replace(/^#\/?/, '');
  const [path, qs] = h.split('?');
  const [section = '', sub = ''] = path.split('/');
  return { section: VIEWS[section] ? section : '', sub, params: Object.fromEntries(new URLSearchParams(qs || '')) };
}

// ---------- Вход ----------
function loginScreen(msg = '') {
  document.body.classList.add('is-login');
  app.innerHTML = `<main class="login">
    <form class="card login-card" id="loginForm">
      <div class="logo-big" aria-hidden="true"><img src="${LOGO}" alt="" width="72" height="72"></div>
      <h1>Гнездо</h1><p class="muted">Семейный сайт. Вход только для приглашённых.</p>
      <div class="field"><label for="lg">Логин</label><input id="lg" name="login" autocomplete="username" required autocapitalize="none"></div>
      <div class="field"><label for="pw">Пароль</label><input id="pw" name="password" type="password" autocomplete="current-password" required></div>
      <p class="form-err" role="alert">${esc(msg)}</p>
      <button class="btn primary block" type="submit">Войти</button>
    </form></main>`;
  const f = document.getElementById('loginForm');
  f.onsubmit = async e => {
    e.preventDefault();
    try { await api('/api/login', { method: 'POST', body: { login: f.login.value, password: f.password.value } }); await boot(); }
    catch (err) { f.querySelector('.form-err').textContent = err.message; }
  };
  f.login.focus();
}
window.addEventListener('gnezdo:logout', () => { if (state.me && !state.embed) { state.me = null; loginScreen('Сессия закончилась, войдите снова'); } });

// ---------- Каркас ----------
function shell() {
  document.body.classList.remove('is-login');
  app.innerHTML = `
  <header class="topbar">
    <a href="#/" class="brand"><img src="${LOGO}" alt="" width="28" height="28"><span>Гнездо</span></a>
    <nav class="side-nav" aria-label="Разделы">${NAV.map(([k, l, i]) => `<a href="#/${k}" data-nav="${k}"><span aria-hidden="true">${i}</span>${l}</a>`).join('')}</nav>
    <span class="grow"></span>
    <a href="#/notifications" class="bell" aria-label="Уведомления">🔔<span class="bell-count" hidden></span></a>
    <a href="#/profile" class="me-link" aria-label="Профиль">${avatar(state.me)}</a>
  </header>
  <main id="view" class="view" tabindex="-1"></main>
  <nav class="bottom-nav" aria-label="Разделы">${NAV.map(([k, l, i]) => `<a href="#/${k}" data-nav="${k}"><span aria-hidden="true">${i}</span>${l}</a>`).join('')}</nav>`;
}

let renderSeq = 0;
async function renderRoute() {
  if (!state.me) return;
  const r = state.route = parseHash();
  document.querySelectorAll('[data-nav]').forEach(a => a.classList.toggle('on', a.dataset.nav === r.section));
  const view = document.getElementById('view');
  const seq = ++renderSeq;
  const scroll = window.scrollY;
  const same = view.dataset.route === location.hash;
  if (!same) view.classList.add('loading');
  try {
    state.today = today();
    const html = await VIEWS[r.section](r.sub, r.params);
    if (seq !== renderSeq) return;
    view.innerHTML = html;
    view.dataset.route = location.hash;
    if (same) window.scrollTo(0, scroll); else window.scrollTo(0, 0);
  } catch (e) {
    if (seq === renderSeq) view.innerHTML = `<div class="empty">Не удалось загрузить: ${esc(e.message)}</div>`;
  } finally { view.classList.remove('loading'); }
  document.title = `${(NAV.find(n => n[0] === r.section) || ['', r.section === 'profile' ? 'Профиль' : r.section === 'notifications' ? 'Уведомления' : 'Главная'])[1]} · Гнездо`;
}
setRenderer(renderRoute);
window.addEventListener('hashchange', renderRoute);

// ---------- Колокольчик и уведомления браузера ----------
let lastSeenId = Number(localStorageGet('gnezdo_last_notif') || 0);
function localStorageGet(k) { try { return localStorage.getItem(k); } catch { return null; } }
function localStorageSet(k, v) { try { localStorage.setItem(k, v); } catch { /* приватный режим */ } }
async function pollNotifications() {
  if (!state.me) return;
  try {
    const n = await api('/api/notifications');
    const badge = document.querySelector('.bell-count');
    if (badge) { badge.hidden = !n.unread; badge.textContent = n.unread > 9 ? '9+' : n.unread; }
    const seq = x => Number(x.n ?? x.id);
    const fresh = n.items.filter(x => !x.read && seq(x) > lastSeenId);
    if (fresh.length && !state.embed && 'Notification' in window && Notification.permission === 'granted') {
      const reg = navigator.serviceWorker && await navigator.serviceWorker.getRegistration();
      for (const x of fresh.slice(0, 3)) {
        const opts = { body: x.text, icon: '/icon.svg', badge: '/icon.svg', tag: `gnezdo-${x.id}`, data: { link: x.link } };
        if (reg) reg.showNotification('Гнездо', opts); else new Notification('Гнездо', opts);
      }
    }
    if (n.items.length) { lastSeenId = Math.max(lastSeenId, seq(n.items[0])); localStorageSet('gnezdo_last_notif', lastSeenId); }
  } catch { /* офлайн */ }
}
window.addEventListener('gnezdo:notif', pollNotifications);

export async function boot() {
  try {
    const b = await api('/api/bootstrap');
    Object.assign(state, { me: b.me, users: b.users, settings: b.settings, stores: b.stores, today: b.today });
  } catch { if (state.embed) return; return loginScreen(); }
  shell();
  await renderRoute();
  pollNotifications();
}
export { pollNotifications, renderRoute };
setInterval(pollNotifications, 60000);
document.addEventListener('visibilitychange', () => { if (!document.hidden && state.me) { pollNotifications(); if (state.today !== today()) renderRoute(); } });

window.addEventListener('offline', () => toast('Нет соединения с интернетом', 'err'));
// В артефакте запуск делает artifact/main.js (после подключения общей базы).
if (!window.GNEZDO_EMBED) {
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
  boot();
}
