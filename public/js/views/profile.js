// Профиль, настройки, управление пользователями, уведомления.
import { api, esc, act, askConfirm, avatar, empty, fmtStamp, isAdmin, openForm, state, rerender, toast } from '../core.js';

export async function render() {
  const me = state.me;
  const restr = (await api('/api/r/restrictions')).items.filter(r => r.user_id === me.id);
  const pushState = !('Notification' in window) ? 'unsupported' : Notification.permission;
  return `<div class="page-head"><h1>Профиль и настройки</h1></div>
  <div class="grid two">
  <section class="card">
    <div class="profile-head">${avatar(me, 'lg')}<div><h2>${esc(me.name)}</h2><p class="muted">${me.role === 'admin' ? 'Администратор' : 'Участник'}${state.embed ? '' : ' · логин ' + esc(me.login)}</p></div></div>
    <div class="toolbar"><button class="btn sm" data-a="me-edit">Имя и цвет</button>${state.embed ? '' : '<button class="btn sm" data-a="me-pass">Сменить пароль</button>'}
      ${state.demo ? '' : `<button class="btn sm ghost danger" data-a="logout">${state.embed ? 'Я не ' + esc(me.name) + ' — сменить' : 'Выйти'}</button>`}</div>
    <h4>Мои ограничения в питании</h4>
    <div class="tags">${restr.map(r => `<span class="tag ${r.kind === 'forbidden' ? 'red' : 'amber'}">${esc(r.product)}</span>`).join('') || '<span class="muted">нет</span>'}</div>
    <a class="link" href="#/food/products">Изменить →</a>
    <h4>Медицинская карточка</h4><a class="link" href="#/doctors/history?user=${me.id}">Мои визиты и рекомендации →</a>
    ${state.embed ? '<h4>Уведомления</h4><p class="muted">Приходят в колокольчик 🔔, пока сайт открыт.</p>' : `<h4>Уведомления в браузере</h4>
    ${pushState === 'granted' ? '<p class="muted">✓ Включены на этом устройстве (пока сайт открыт или установлен как приложение).</p>'
      : pushState === 'unsupported' ? '<p class="muted">Браузер не поддерживает уведомления.</p>'
      : '<button class="btn sm" data-a="push-on">Включить уведомления</button>'}`}
  </section>
  ${isAdmin() ? await adminBlock() : ''}
  </div>`;
}

async function adminBlock() {
  const s = state.settings;
  return `<section class="card">
    <div class="card-head"><h2>Участники (${state.users.length} из 5)</h2>${state.users.length < 5 ? '<button class="btn sm" data-a="user-edit">+ Пригласить</button>' : ''}</div>
    ${state.users.map(u => `<div class="row">${avatar(u)}<div class="row-main"><div class="title">${esc(u.name)} ${u.role === 'admin' ? '<span class="badge accent">админ</span>' : ''}</div>
      <div class="meta">${state.embed ? '' : 'логин ' + esc(u.login)}${u.is_student ? ' · учится' : ''}${u.can_edit_menu ? ' · может менять меню' : ''}${u.hide_medical ? ' · 🔒 мед. карта скрыта' : ''}</div></div>
      <div class="row-side">${state.embed ? (state.demo ? '' : `<button class="btn ghost sm" data-a="user-unlink" data-id="${u.id}" title="Отвязать аккаунт Claude от участника">⛓</button>`) : `<button class="btn ghost sm" data-a="user-pass" data-id="${u.id}" title="Сбросить пароль">🔑</button>`}<button class="btn ghost icon sm" data-a="user-edit" data-id="${u.id}" aria-label="Изменить">✎</button></div></div>`).join('')}
  </section>
  <section class="card"><div class="card-head"><h2>Настройки семьи</h2><button class="btn sm" data-a="settings-edit">Изменить</button></div>
    <dl class="kv"><dt>Порций по умолчанию</dt><dd>${esc(s.portions)}</dd><dt>Утреннее напоминание</dt><dd>${esc(s.notify_morning)}</dd>
    <dt>Проверка просрочек</dt><dd>${esc(s.notify_evening)}</dd><dt>Валюта</dt><dd>${esc(s.currency)}</dd><dt>Часовой пояс</dt><dd>Asia/Qyzylorda (UTC+5)</dd></dl>
    <p class="meta">Лимиты бюджета задаются в разделах «Питание → Бюджет» и «Учёба → Бюджет». Резервная копия базы создаётся автоматически раз в сутки (папка data/backups).</p>
  </section>`;
}

act({
  'me-edit'() {
    openForm({ title: 'Профиль', fields: [{ name: 'name', label: 'Имя', required: true, value: state.me.name }, { name: 'color', label: 'Цвет', type: 'color', value: state.me.color }],
      onSubmit: async d => { await api(`/api/users/${state.me.id}`, { method: 'PUT', body: d }); Object.assign(state.me, d); const u = state.users.find(x => x.id === state.me.id); Object.assign(u, d); } });
  },
  'me-pass'() {
    openForm({ title: 'Смена пароля', fields: [{ name: 'old', label: 'Текущий пароль', type: 'password', required: true }, { name: 'password', label: 'Новый пароль (от 6 символов)', type: 'password', required: true }],
      onSubmit: d => api(`/api/users/${state.me.id}/password`, { method: 'POST', body: d }) });
  },
  async logout() { await api('/api/logout', { method: 'POST' }); location.hash = '#/'; if (!state.embed) location.reload(); },
  async 'push-on'() {
    const p = await Notification.requestPermission();
    toast(p === 'granted' ? 'Уведомления включены' : 'Уведомления не разрешены', p === 'granted' ? 'ok' : 'err');
    rerender();
  },
  'user-edit'(el) {
    const u = state.users.find(x => x.id === Number(el.dataset.id)) || { role: 'member', color: '#3a7bc2' };
    openForm({
      title: u.id ? u.name : 'Новый участник',
      fields: [
        { name: 'name', label: 'Имя', required: true, value: u.name },
        ...(state.embed ? [] : [{ name: 'login', label: 'Логин', required: true, value: u.login }]),
        ...(!u.id && !state.embed ? [{ name: 'password', label: 'Начальный пароль (от 6 символов)', type: 'password', required: true }] : []),
        { name: 'color', label: 'Цвет', type: 'color', value: u.color },
        { name: 'role', label: 'Роль', type: 'select', options: [['member', 'Участник'], ['admin', 'Администратор']], value: u.role },
        { name: 'is_student', label: 'Учится (есть расписание уроков)', type: 'checkbox', value: !!u.is_student },
        { name: 'can_edit_menu', label: 'Может редактировать меню и список покупок', type: 'checkbox', value: !!u.can_edit_menu },
        { name: 'hide_medical', label: 'Скрыть медицинскую карточку от других участников', type: 'checkbox', value: !!u.hide_medical },
      ],
      onSubmit: async d => {
        if (u.id) await api(`/api/users/${u.id}`, { method: 'PUT', body: d });
        else await api('/api/users', { method: 'POST', body: d });
        state.users = (await api('/api/bootstrap')).users;
      },
      onDelete: u.id && u.id !== state.me.id ? async () => { await api(`/api/users/${u.id}`, { method: 'DELETE' }); state.users = state.users.filter(x => x.id !== u.id); } : null,
    });
  },
  async 'user-unlink'(el) {
    const u = state.users.find(x => x.id === Number(el.dataset.id));
    if (!await askConfirm(`Отвязать аккаунт Claude от участника «${u.name}»? При следующем входе он выберет себя заново.`, 'Отвязать')) return;
    await api(`/api/users/${u.id}/unlink`, { method: 'POST' }); toast('Аккаунт отвязан');
  },
  'user-pass'(el) {
    const u = state.users.find(x => x.id === Number(el.dataset.id));
    openForm({ title: `Сброс пароля: ${u.name}`, submitLabel: 'Сбросить', fields: [{ name: 'password', label: 'Новый пароль (от 6 символов)', type: 'password', required: true }],
      onSubmit: d => api(`/api/users/${u.id}/password`, { method: 'POST', body: d }) });
  },
  'settings-edit'() {
    const s = state.settings;
    openForm({
      title: 'Настройки семьи',
      fields: [
        { name: 'portions', label: 'Порций в рецептах (членов семьи)', type: 'number', min: 1, value: s.portions },
        { name: 'notify_morning', label: 'Время утреннего напоминания о задачах', type: 'time', value: s.notify_morning },
        { name: 'notify_evening', label: 'Время проверки просроченных задач', type: 'time', value: s.notify_evening },
        { name: 'currency', label: 'Валюта', value: s.currency },
      ],
      onSubmit: async d => { state.settings = await api('/api/settings', { method: 'PUT', body: d }); },
    });
  },
});

export async function renderNotifications() {
  const n = await api('/api/notifications');
  return `<div class="page-head"><h1>Уведомления</h1>${n.unread ? '<button class="btn sm" data-a="notif-all">Прочитать все</button>' : ''}</div>
  <section class="card">${n.items.length ? n.items.map(x => `<a class="row link-row ${x.read ? '' : 'unread'}" href="${esc(x.link || '#/')}" data-a="notif-open" data-id="${x.id}" data-link="${esc(x.link || '#/')}">
    <span class="ev-ico">${{ task: '✅', overdue: '⏰', payment: '💳', visit: '🩺', budget: '💰', event: '🎉' }[x.type] || '🔔'}</span>
    <div class="row-main"><div class="title">${esc(x.text)}</div><div class="meta">${esc(fmtStamp(x.created_at.replace(' ', 'T') + 'Z'))}</div></div></a>`).join('') : empty('Уведомлений нет')}</section>`;
}
act({
  async 'notif-all'() { await api('/api/notifications/read', { method: 'POST', body: {} }); window.dispatchEvent(new Event('gnezdo:notif')); rerender(); },
  async 'notif-open'(el) { await api('/api/notifications/read', { method: 'POST', body: { id: el.dataset.id } }); window.dispatchEvent(new Event('gnezdo:notif')); location.hash = el.dataset.link; },
});
