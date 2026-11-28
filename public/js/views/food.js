// Раздел «Питание дома».
import { api, esc, act, askConfirm, fileUrl, avatar, bar, canMenu, checkBtn, cover, checkedBy, chip, empty, fmtDate, isAdmin, money, openForm, state, tabsBar, today, userById, userName, userOptions, weekNav, weekStart, addDays, WD, rerender, toast } from '../core.js';

export const SUBS = [['menu', 'Меню на неделю'], ['products', 'Продукты'], ['events', 'Праздники и гости'], ['shopping', 'Список покупок'], ['stores', 'Магазины'], ['budget', 'Бюджет'], ['dishes', 'Блюда и рецепты']];
const MEALS = [['breakfast', 'Завтрак'], ['dinner', 'Ужин']];
const CATEGORIES = ['Овощи', 'Фрукты', 'Мясо', 'Молочное', 'Крупы', 'Хлеб', 'Бакалея', 'Напитки', 'Бытовая химия', 'Прочее'];
const SOURCE = { menu: ['меню', ''], event: ['праздник', 'accent'], manual: ['вручную', 'muted'] };

export async function render(sub, params) {
  sub = sub || 'menu';
  const body = await ({ menu, products, events, shopping, stores, budget, dishes }[sub] || menu)(params);
  return `<div class="page-head"><h1>Питание дома</h1></div>${tabsBar(SUBS, sub, 'food')}${body}`;
}

// ---------- 1.1 Меню на неделю ----------
let menuData = null;
async function menu(params) {
  const week = weekStart(params.week || today());
  const d = menuData = await api(`/api/menu?week=${week}`);
  const tpls = canMenu() ? (await api('/api/r/templates')).items : [];
  const dishById = id => d.dishes.find(x => x.id === id);
  const t0 = today();
  const cell = (date, meal) => {
    const m = d.items.find(x => x.date === date && x.meal === meal);
    const label = MEALS.find(x => x[0] === meal)[1];
    if (!m) return `<div class="meal empty-meal">${canMenu() ? `<button class="btn ghost sm" data-a="menu-edit" data-date="${date}" data-meal="${meal}">+ ${label.toLowerCase()}</button>` : '<span class="muted">—</span>'}</div>`;
    const dish = dishById(m.dish_id);
    const warn = m.warnings.filter(w => !w.resolved);
    return `<div class="meal ${m.check ? 'done' : ''} ${warn.some(w => w.kind === 'forbidden') ? 'has-warn' : ''}">
      <div class="meal-top">${checkBtn({ kind: 'meal', ref: m.id, check: m.check, label: `${label} приготовлен` })}
        <div class="grow"><div class="meta">${label}${m.people !== d.portions ? ` · на ${m.people} чел.` : ''}</div>
        <button class="dish-name" data-a="${canMenu() ? 'menu-edit' : 'dish-view'}" data-date="${date}" data-meal="${meal}" data-id="${m.dish_id}">${esc(dish ? dish.name : '?')}</button></div>
        ${m.cook_id ? avatar(m.cook_id, 'sm') : ''}</div>
      ${warn.map(w => `<div class="warn ${w.kind}">⚠ ${esc(w.user_name)}: ${w.kind === 'forbidden' ? 'нельзя' : 'не любит'} «${esc(w.product)}»</div>`).join('')}
      ${(m.subs || []).map(s => `<div class="meta">↪ ${esc(userName(s.user_id))}: ${esc(s.dish)}</div>`).join('')}
      ${checkedBy(m.check)}
    </div>`;
  };
  const days = [...Array(7)].map((_, i) => addDays(week, i));
  const evWarn = d.eventWarnings.flatMap(x => x.warnings.map(w => ({ ...w, event: d.events.find(e => e.id === x.event_id) })));
  return `${weekNav(week, '#/food/menu?')}
  <div class="toolbar">
    <button class="btn sm primary" data-a="restr-bulk">🚫 Запрещённые продукты</button>
  ${canMenu() ? `
    <button class="btn sm" data-a="menu-copy" data-week="${week}">Скопировать прошлую неделю</button>
    <button class="btn sm" data-a="menu-save-tpl" data-week="${week}">Сохранить как шаблон</button>
    ${tpls.length ? `<button class="btn sm" data-a="menu-apply-tpl" data-week="${week}">Применить шаблон</button>` : ''}
    <a class="btn sm ghost" href="#/food/shopping?week=${week}">🛒 Список покупок</a>` : ''}</div>
  ${evWarn.length ? `<div class="card warn-card">${evWarn.map(w => `<div class="warn forbidden">⚠ Праздник «${esc(w.event.title)}»: ${esc(w.user_name)} — нельзя «${esc(w.product)}»</div>`).join('')}</div>` : ''}
  <div class="menu-grid">
    ${days.map(date => { const ev = d.events.filter(e => e.date === date); return `<div class="menu-day ${date === t0 ? 'today' : ''}">
      <div class="day-head"><strong>${WD[(new Date(date + 'T00:00:00Z').getUTCDay() || 7)]}</strong> <span class="muted">${fmtDate(date, { full: true, noWd: true })}</span>
      ${ev.map(e => `<span class="badge accent">🎉 ${esc(e.title)}${e.guests ? ` +${e.guests}` : ''}</span>`).join('')}</div>
      ${cell(date, 'breakfast')}${cell(date, 'dinner')}</div>`; }).join('')}
  </div>
  <p class="meta">Количество ингредиентов в блюдах — на ${d.portions} порций; в дни праздников автоматически пересчитывается на ${d.portions} + гости.</p>`;
}
const splitProducts = text => [...new Set(String(text || '').split(/[,;\n]/).map(s => s.trim()).filter(Boolean))];
const parseSubs = text => text.split('\n').map(l => l.trim()).filter(Boolean).map(l => {
  const [name, ...rest] = l.split(':');
  const u = state.users.find(x => x.name.toLowerCase() === name.trim().toLowerCase());
  return u && rest.join(':').trim() ? { user_id: u.id, dish: rest.join(':').trim() } : null;
}).filter(Boolean);
function dishDetails(dish, people) {
  const f = people / (menuData ? menuData.portions : 5);
  return `<div class="ingr">${(dish.ingredients || []).map(i => `<div class="between"><span>${esc(i.name)}</span><span class="muted">${+(i.qty * f).toFixed(2)} ${esc(i.unit)}</span></div>`).join('')}</div>
    ${dish.recipe ? `<p>${esc(dish.recipe)}</p>` : ''}${dish.link ? `<p><a href="${esc(dish.link)}" target="_blank" rel="noopener">Ссылка на рецепт</a></p>` : ''}`;
}
act({
  'menu-edit'(el) {
    const { date, meal } = el.dataset;
    const m = menuData.items.find(x => x.date === date && x.meal === meal) || {};
    const dish = menuData.dishes.find(x => x.id === m.dish_id);
    openForm({
      title: `${MEALS.find(x => x[0] === meal)[1]} — ${fmtDate(date, { full: true })}`,
      fields: [
        { name: 'dish_id', label: 'Блюдо', type: 'select', options: [['', '— не планировать —'], ...menuData.dishes.map(x => [x.id, x.name])], value: m.dish_id || '' },
        { name: 'cook_id', label: 'Кто готовит', type: 'select', options: [['', '—'], ...userOptions(false)], value: m.cook_id || '' },
        { name: 'subs', label: 'Замена для участников (строка: «Имя: блюдо»)', type: 'textarea', rows: 2, value: (m.subs || []).map(s => `${userName(s.user_id)}: ${s.dish}`).join('\n'), placeholder: 'Жасмин: каша на воде' },
        ...(dish ? [{ type: 'info', name: 'i', html: `<h4>Ингредиенты на ${m.people} чел.</h4>${dishDetails(dish, m.people)}` }] : []),
        { type: 'info', name: 'j', html: '<a href="#/food/dishes" class="link">Добавить новое блюдо в библиотеку →</a>' },
        { name: 'forbid_user', label: '🚫 Добавить запрещённый продукт — кому', type: 'select', options: [['', '— не добавлять —'], ...userOptions(false, u => isAdmin() || u.id === state.me.id)], value: '' },
        { name: 'forbid_products', label: 'Запрещённые продукты (через запятую)', placeholder: 'орехи, молоко', hint: 'Меню сразу проверится: блюда с этими продуктами получат предупреждение' },
      ],
      onSubmit: async data => {
        const products = splitProducts(data.forbid_products);
        if (products.length && !data.forbid_user) throw new Error('Выберите, кому запрещены продукты');
        if (data.forbid_user) {
          const have = (await api('/api/r/restrictions')).items.filter(r => r.user_id === Number(data.forbid_user) && r.kind === 'forbidden').map(r => r.product.toLowerCase());
          for (const p of products.filter(p => !have.includes(p.toLowerCase())))
            await api('/api/r/restrictions', { method: 'POST', body: { user_id: Number(data.forbid_user), product: p, kind: 'forbidden', note: null } });
        }
        if (canMenu()) await api('/api/menu', { method: 'PUT', body: { date, meal, dish_id: data.dish_id ? Number(data.dish_id) : null, cook_id: data.cook_id ? Number(data.cook_id) : null, subs: parseSubs(data.subs) } });
      },
    });
  },
  /** Все запрещённые продукты семьи в одной форме: строка на участника. */
  async 'restr-bulk'() {
    const all = (await api('/api/r/restrictions')).items;
    const editable = state.users.filter(u => isAdmin() || u.id === state.me.id);
    const manual = uid => all.filter(r => r.user_id === uid && r.kind === 'forbidden' && !(r.source || '').startsWith('rec:'));
    const doctor = uid => all.filter(r => r.user_id === uid && r.kind === 'forbidden' && (r.source || '').startsWith('rec:'));
    openForm({
      title: 'Запрещённые продукты',
      fields: [
        { type: 'info', name: 'i', html: '<p class="meta">Перечислите через запятую. Блюда в меню с этими продуктами будут помечены предупреждением с именем человека.</p>' },
        ...editable.map(u => ({ name: `u${u.id}`, label: u.name, value: manual(u.id).map(r => r.product).join(', '), placeholder: 'например: орехи, молоко',
          hint: doctor(u.id).length ? `По рекомендации врача (меняется в разделе «Врачи»): ${doctor(u.id).map(r => r.product).join(', ')}` : '' })),
      ],
      onSubmit: async d => {
        for (const u of editable) {
          const want = splitProducts(d[`u${u.id}`]);
          const wantL = want.map(p => p.toLowerCase());
          const cur = manual(u.id);
          for (const r of cur) if (!wantL.includes(r.product.toLowerCase())) await api(`/api/r/restrictions/${r.id}`, { method: 'DELETE' });
          const curL = cur.map(r => r.product.toLowerCase());
          for (const p of want) if (!curL.includes(p.toLowerCase())) await api('/api/r/restrictions', { method: 'POST', body: { user_id: u.id, product: p, kind: 'forbidden', note: null } });
        }
      },
    });
  },
  'dish-view'(el) {
    const { date, meal } = el.dataset;
    const m = menuData.items.find(x => x.date === date && x.meal === meal);
    const dish = menuData.dishes.find(x => x.id === Number(el.dataset.id));
    if (!dish) return;
    openForm({ title: dish.name, fields: [{ type: 'info', name: 'i', html: `<h4>Ингредиенты на ${m ? m.people : 5} чел.</h4>${dishDetails(dish, m ? m.people : 5)}` }], submitLabel: 'Закрыть', onSubmit: async () => {} });
  },
  async 'menu-copy'(el) { if (await askConfirm('Заменить меню этой недели меню прошлой недели?', 'Заменить')) { await api('/api/menu/copy', { method: 'POST', body: { week: el.dataset.week } }); toast('Меню скопировано'); rerender(); } },
  'menu-save-tpl'(el) {
    openForm({ title: 'Сохранить меню как шаблон', fields: [{ name: 'name', label: 'Название шаблона', required: true, value: 'Обычная неделя' }],
      onSubmit: d => api('/api/menu/save-template', { method: 'POST', body: { week: el.dataset.week, name: d.name } }) });
  },
  async 'menu-apply-tpl'(el) {
    const tpls = (await api('/api/r/templates')).items;
    openForm({ title: 'Применить шаблон меню', submitLabel: 'Применить', fields: [{ name: 'template_id', label: 'Шаблон', type: 'select', options: tpls.map(t => [t.id, t.name]) }],
      onSubmit: d => api('/api/menu/apply-template', { method: 'POST', body: { week: el.dataset.week, template_id: Number(d.template_id) } }) });
  },
});

// ---------- 1.2 Разрешённые и запрещённые продукты ----------
async function products() {
  const r = (await api('/api/r/restrictions')).items;
  const list = (uid, kind) => r.filter(x => (uid == null ? x.user_id == null : x.user_id === uid) && x.kind === kind);
  const can = uid => isAdmin() || uid === state.me.id || (uid == null && canMenu());
  const chips = (items, cls) => items.length ? items.map(x => `<span class="tag ${cls}" title="${esc(x.note || '')}">${esc(x.product)}${x.source && x.source.startsWith('rec:') ? ' 🩺' : ''}
      ${can(x.user_id) && !(x.source || '').startsWith('rec:') ? `<button data-a="restr-del" data-id="${x.id}" aria-label="Удалить">×</button>` : ''}</span>`).join('') : '<span class="muted">нет</span>';
  return `<p class="muted">Эти списки используются для автоматической проверки меню. 🩺 — добавлено по рекомендации врача.</p>
  <section class="card"><div class="card-head"><h2>Семейные любимые / разрешённые продукты</h2>${can(null) ? '<button class="btn sm" data-a="restr-add" data-kind="favorite" data-user="">+ Добавить</button>' : ''}</div>
    <div class="tags">${chips(list(null, 'favorite'), 'green')}</div></section>
  <div class="grid two">${state.users.map(u => `<section class="card">
    <div class="card-head"><h2>${avatar(u)} ${esc(u.name)}</h2>${can(u.id) ? `<button class="btn sm" data-a="restr-add" data-user="${u.id}">+ Добавить</button>` : ''}</div>
    <h4>Запрещено (аллергии, медицинские ограничения)</h4><div class="tags">${chips(list(u.id, 'forbidden'), 'red')}</div>
    <h4>Нежелательно</h4><div class="tags">${chips(list(u.id, 'unwanted'), 'amber')}</div>
  </section>`).join('')}</div>`;
}
act({
  'restr-add'(el) {
    const uid = el.dataset.user ? Number(el.dataset.user) : null;
    openForm({
      title: uid ? `Ограничение: ${userName(uid)}` : 'Любимый продукт семьи',
      fields: [
        { name: 'product', label: 'Продукт', required: true, placeholder: 'например, орехи' },
        ...(uid ? [{ name: 'kind', label: 'Тип', type: 'select', options: [['forbidden', 'Запрещено'], ['unwanted', 'Нежелательно']], value: 'forbidden' }] : []),
        { name: 'note', label: 'Пометка', placeholder: 'аллергия, не любит…' },
      ],
      onSubmit: d => api('/api/r/restrictions', { method: 'POST', body: { ...d, user_id: uid, kind: uid ? d.kind : 'favorite' } }),
    });
  },
  async 'restr-del'(el) { await api(`/api/r/restrictions/${el.dataset.id}`, { method: 'DELETE' }); rerender(); },
});

// ---------- 1.3 Праздники и гости ----------
async function events() {
  const [ev, dishes, shop] = await Promise.all([api('/api/r/events'), api('/api/r/dishes'), api('/api/r/shopping')]);
  const t0 = today();
  const upcoming = ev.items.filter(e => e.date >= t0), past = ev.items.filter(e => e.date < t0).reverse();
  const cost = id => shop.items.filter(s => s.event_id === id).reduce((a, s) => a + (s.price || 0), 0);
  const card = e => `<div class="row">
    <span class="ev-ico">${e.kind === 'guests' ? '👥' : '🎉'}</span>
    <div class="row-main"><div class="title">${esc(e.title)}</div>
      <div class="meta">${fmtDate(e.date, { full: true })} · гостей: ${e.guests || 0} · всего ${(Number(state.settings.portions) || 5) + (Number(e.guests) || 0)} чел.${e.responsible_id ? ' · закуп: ' + esc(userName(e.responsible_id)) : ''}</div>
      ${(e.dishes || []).length ? `<div class="meta">Меню: ${e.dishes.map(id => esc((dishes.items.find(d => d.id === id) || {}).name || '?')).join(', ')}</div>` : ''}
      ${e.notes ? `<div class="meta">${esc(e.notes)}</div>` : ''}
      ${cost(e.id) ? `<div class="meta">Прогноз стоимости продуктов: <strong>${money(cost(e.id))}</strong></div>` : ''}
    </div>${isAdmin() ? `<button class="btn ghost icon sm" data-a="event-edit" data-id="${e.id}" aria-label="Изменить">✎</button>` : ''}</div>`;
  evCache = { events: ev.items, dishes: dishes.items };
  return `${isAdmin() ? '<div class="toolbar"><button class="btn primary sm" data-a="event-edit">+ Событие</button></div>' : ''}
  <p class="muted">Продукты для праздника попадают в список покупок недели с пометкой «праздник» после кнопки «Сформировать из меню», а их стоимость идёт отдельной строкой в бюджете.</p>
  <section class="card"><h2>Предстоящие</h2>${upcoming.length ? upcoming.map(card).join('') : empty('Праздников пока нет')}</section>
  ${past.length ? `<section class="card"><details><summary>Прошедшие (${past.length})</summary>${past.map(card).join('')}</details></section>` : ''}`;
}
let evCache = { events: [], dishes: [] };
act({
  'event-edit'(el) {
    const e = evCache.events.find(x => x.id === Number(el.dataset.id)) || {};
    openForm({
      title: e.id ? 'Событие' : 'Новый праздник / гости',
      fields: [
        { name: 'title', label: 'Повод', required: true, value: e.title },
        { name: 'date', label: 'Дата', type: 'date', required: true, value: e.date || today() },
        { name: 'kind', label: 'Тип', type: 'select', options: [['holiday', 'Праздник'], ['guests', 'Гости']], value: e.kind || 'holiday' },
        { name: 'guests', label: 'Число гостей', type: 'number', min: 0, value: e.guests ?? 0 },
        { name: 'dishes', label: 'Праздничное меню', type: 'multi', options: evCache.dishes.map(d => [d.id, d.name]), value: e.dishes || [] },
        { name: 'responsible_id', label: 'Ответственный за закуп', type: 'select', options: [['', '—'], ...userOptions(false)], value: e.responsible_id || '' },
        { name: 'notes', label: 'Заметки', type: 'textarea', value: e.notes },
      ],
      onSubmit: d => { d.responsible_id = d.responsible_id ? Number(d.responsible_id) : null; return e.id ? api(`/api/r/events/${e.id}`, { method: 'PUT', body: d }) : api('/api/r/events', { method: 'POST', body: d }); },
      onDelete: e.id ? () => api(`/api/r/events/${e.id}`, { method: 'DELETE' }) : null,
    });
  },
});

// ---------- 1.4 Список покупок ----------
let shopCache = [];
async function shopping(params) {
  const week = weekStart(params.week || today());
  const group = params.group || 'category';
  const d = await api(`/api/shopping?week=${week}`);
  shopCache = d.items;
  const storeName = id => (state.stores.find(s => s.id === id) || {}).name || 'Магазин не указан';
  const groups = new Map();
  for (const it of d.items) {
    const k = group === 'store' ? storeName(it.store_id) : (it.category || 'Прочее');
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(it);
  }
  const left = d.items.filter(i => !i.check);
  const row = it => `<div class="row ${it.check ? 'done' : ''}">
    ${checkBtn({ kind: 'shop', ref: it.id, check: it.check, label: `${it.name} куплено` })}
    <div class="row-main"><div class="title">${esc(it.name)} <span class="muted">${it.qty ? +Number(it.qty).toFixed(2) : ''} ${esc(it.unit || '')}</span></div>
      <div class="meta"><span class="badge ${SOURCE[it.source]?.[1] || ''}">${it.source === 'event' && it.event_title ? '🎉 ' + esc(it.event_title) : SOURCE[it.source]?.[0] || ''}</span>
      ${group === 'store' ? esc(it.category || '') : esc(storeName(it.store_id))}${it.note ? ' · ' + esc(it.note) : ''}</div>${checkedBy(it.check)}</div>
    <div class="row-side"><span class="price">${it.price ? money(it.price) : ''}</span>${canMenu() ? `<button class="btn ghost icon sm" data-a="shop-edit" data-id="${it.id}" aria-label="Изменить">✎</button>` : ''}</div>
  </div>`;
  const base = `#/food/shopping?week=${week}&group=`;
  return `${weekNav(week, `#/food/shopping?group=${group}&`)}
  <div class="toolbar">
    ${canMenu() ? `<button class="btn primary sm" data-a="shop-gen" data-week="${week}">⟳ Сформировать из меню</button><button class="btn sm" data-a="shop-edit" data-week="${week}">+ Добавить вручную</button>` : ''}
    <span class="grow"></span>
    <div class="seg"><a href="${base}category" class="${group === 'category' ? 'on' : ''}">По категориям</a><a href="${base}store" class="${group === 'store' ? 'on' : ''}">По магазинам</a></div>
  </div>
  <div class="summary"><div><span class="meta">Позиций</span><strong>${d.items.length}</strong></div><div><span class="meta">Осталось купить</span><strong>${left.length}</strong></div>
    <div><span class="meta">Примерная сумма</span><strong>${money(d.total)}</strong></div><div><span class="meta">Осталось на</span><strong>${money(left.reduce((a, i) => a + (i.price || 0), 0))}</strong></div></div>
  ${d.items.length ? `<div class="grid three">${[...groups].map(([k, items]) => `<section class="card"><div class="card-head"><h3>${esc(k)}</h3><span class="meta">${money(items.reduce((a, i) => a + (i.price || 0), 0))}</span></div>${items.map(row).join('')}</section>`).join('')}</div>`
    : empty('Список пуст.', canMenu() ? ' Нажмите «Сформировать из меню» — ингредиенты недели суммируются автоматически.' : '')}`;
}
act({
  async 'shop-gen'(el) {
    const r = await api('/api/shopping/generate', { method: 'POST', body: { week: el.dataset.week } });
    toast(`Список обновлён: ${r.added} позиций из меню и праздников`); rerender();
  },
  async 'shop-edit'(el) {
    const it = shopCache.find(x => x.id === Number(el.dataset.id)) || { week: el.dataset.week, source: 'manual' };
    const prods = (await api('/api/r/products')).items;
    openForm({
      title: it.id ? 'Позиция списка' : 'Добавить в список покупок',
      fields: [
        { name: 'name', label: 'Название', required: true, value: it.name, placeholder: 'хлеб, бытовая химия…', hint: prods.length ? 'Цена и магазин подставятся из каталога, если продукт там есть' : '' },
        { name: 'qty', label: 'Количество', type: 'number', step: 'any', value: it.qty ?? 1 },
        { name: 'unit', label: 'Единица', value: it.unit || 'шт', placeholder: 'кг, л, шт' },
        { name: 'category', label: 'Категория', type: 'select', options: CATEGORIES.map(c => [c, c]), value: it.category || 'Прочее' },
        { name: 'price', label: 'Примерная цена (итого)', type: 'number', step: 'any', value: it.price ?? '' },
        { name: 'store_id', label: 'Магазин', type: 'select', options: [['', '—'], ...state.stores.map(s => [s.id, s.name])], value: it.store_id || '' },
        { name: 'note', label: 'Заметка', value: it.note },
      ],
      onSubmit: d => {
        const p = prods.find(x => x.name.toLowerCase() === String(d.name).toLowerCase());
        if (p) { if (d.price == null && p.price) d.price = Math.round(p.price * (d.qty || 1)); if (!d.store_id) d.store_id = p.store_id; }
        d.store_id = d.store_id ? Number(d.store_id) : null;
        return it.id ? api(`/api/r/shopping/${it.id}`, { method: 'PUT', body: d }) : api('/api/r/shopping', { method: 'POST', body: { ...d, week: it.week, source: 'manual' } });
      },
      onDelete: it.id ? () => api(`/api/r/shopping/${it.id}`, { method: 'DELETE' }) : null,
    });
  },
});

// ---------- 1.5 Магазины и каталог продуктов ----------
let prodCache = [];
async function stores() {
  const [s, p] = await Promise.all([api('/api/r/stores'), api('/api/r/products')]);
  state.stores = s.items; prodCache = p.items;
  const storeName = id => (s.items.find(x => x.id === id) || {}).name || '—';
  return `<div class="grid two">
  <section class="card"><div class="card-head"><h2>Магазины и рынки</h2>${canMenu() ? '<button class="btn sm" data-a="store-edit">+ Магазин</button>' : ''}</div>
    ${s.items.length ? s.items.map(x => `<div class="row"><span class="ev-ico">🏪</span><div class="row-main"><div class="title">${esc(x.name)}</div>
      <div class="meta">${esc(x.address || '')}</div>${x.notes ? `<div class="meta">💡 ${esc(x.notes)}</div>` : ''}
      <div class="meta">Предпочтительный для: ${p.items.filter(pr => pr.store_id === x.id).length} продуктов</div></div>
      ${canMenu() ? `<button class="btn ghost icon sm" data-a="store-edit" data-id="${x.id}" aria-label="Изменить">✎</button>` : ''}</div>`).join('') : empty('Магазинов пока нет')}
  </section>
  <section class="card"><div class="card-head"><h2>Каталог продуктов</h2>${canMenu() ? '<button class="btn sm" data-a="prod-edit">+ Продукт</button>' : ''}</div>
    <p class="meta">Цена за единицу и предпочтительный магазин — используются при автоматическом формировании списка покупок.</p>
    <div class="table-wrap"><table><thead><tr><th>Продукт</th><th>Категория</th><th>Цена</th><th>Магазин</th></tr></thead><tbody>
    ${p.items.map(x => `<tr ${canMenu() ? `data-a="prod-edit" data-id="${x.id}" class="clickable"` : ''}><td>${esc(x.name)}</td><td>${esc(x.category || '')}</td><td class="num">${x.price ? money(x.price) + '/' + esc(x.unit || '') : ''}</td><td>${esc(storeName(x.store_id))}</td></tr>`).join('')}
    </tbody></table></div>
  </section></div>`;
}
act({
  'store-edit'(el) {
    const x = state.stores.find(s => s.id === Number(el.dataset.id)) || {};
    openForm({
      title: x.id ? 'Магазин' : 'Новый магазин',
      fields: [{ name: 'name', label: 'Название', required: true, value: x.name }, { name: 'address', label: 'Адрес', value: x.address }, { name: 'notes', label: 'Что там выгоднее брать', type: 'textarea', value: x.notes }],
      onSubmit: d => x.id ? api(`/api/r/stores/${x.id}`, { method: 'PUT', body: d }) : api('/api/r/stores', { method: 'POST', body: d }),
      onDelete: x.id ? () => api(`/api/r/stores/${x.id}`, { method: 'DELETE' }) : null,
    });
  },
  'prod-edit'(el) {
    const x = prodCache.find(s => s.id === Number(el.dataset.id)) || {};
    openForm({
      title: x.id ? 'Продукт' : 'Новый продукт',
      fields: [
        { name: 'name', label: 'Название', required: true, value: x.name },
        { name: 'category', label: 'Категория', type: 'select', options: CATEGORIES.map(c => [c, c]), value: x.category || 'Прочее' },
        { name: 'unit', label: 'Единица', value: x.unit || 'кг' },
        { name: 'price', label: 'Цена за единицу', type: 'number', step: 'any', value: x.price ?? '' },
        { name: 'store_id', label: 'Предпочтительный магазин', type: 'select', options: [['', '—'], ...state.stores.map(s => [s.id, s.name])], value: x.store_id || '' },
      ],
      onSubmit: d => { d.store_id = d.store_id ? Number(d.store_id) : null; return x.id ? api(`/api/r/products/${x.id}`, { method: 'PUT', body: d }) : api('/api/r/products', { method: 'POST', body: d }); },
      onDelete: x.id ? () => api(`/api/r/products/${x.id}`, { method: 'DELETE' }) : null,
    });
  },
});

// ---------- 1.6 Бюджет питания ----------
let expCache = [];
async function budget(params) {
  const date = params.date || today();
  const b = await api(`/api/budget/food?date=${date}`);
  const ex = await api(`/api/r/expenses?from=${b.month.from}&to=${b.month.to}&category=food`);
  expCache = ex.items;
  const period = p => `<section class="card">
    <div class="card-head"><h2>${p.label}: ${fmtDate(p.from, { full: true, noWd: true })} — ${fmtDate(p.to, { full: true, noWd: true })}</h2>
      ${p.overFact ? '<span class="badge red">факт выше лимита</span>' : p.overForecast ? '<span class="badge amber">прогноз выше лимита</span>' : '<span class="badge green">в рамках</span>'}</div>
    <div class="summary"><div><span class="meta">План (лимит)</span><strong>${money(p.limit)}</strong></div><div><span class="meta">Прогноз (список)</span><strong class="${p.overForecast ? 'neg' : ''}">${money(p.forecast)}</strong></div>
      <div><span class="meta">Факт</span><strong class="${p.overFact ? 'neg' : ''}">${money(p.fact)}</strong></div><div><span class="meta">Остаток</span><strong class="${p.rest < 0 ? 'neg' : ''}">${money(p.rest)}</strong></div></div>
    <div class="bars"><div class="meta">Прогноз</div>${bar(p.forecast, p.limit, p.overForecast ? 'amber' : 'muted')}<div class="meta">Факт</div>${bar(p.fact, p.limit, p.overFact ? 'red' : '')}</div>
    ${p.rows.length ? `<div class="table-wrap"><table><thead><tr><th>Категория</th><th class="num">Прогноз</th><th class="num">Факт</th></tr></thead><tbody>
      ${p.rows.map(r => `<tr><td>${esc(r.name)}</td><td class="num">${money(r.forecast)}</td><td class="num">${money(r.fact)}</td></tr>`).join('')}</tbody></table></div>` : ''}
  </section>`;
  const prevM = addDays(b.month.from, -1), nextM = addDays(b.month.to, 1);
  return `<div class="weeknav"><a class="btn ghost sm" href="#/food/budget?date=${prevM}">‹</a><span>${esc(new Date(b.month.from + 'T00:00:00Z').toLocaleDateString('ru-RU', { month: 'long', year: 'numeric', timeZone: 'UTC' }))}</span><a class="btn ghost sm" href="#/food/budget?date=${nextM}">›</a></div>
  <div class="toolbar"><button class="btn primary sm" data-a="exp-edit" data-cat="food">+ Внести трату (чек)</button>${isAdmin() ? '<button class="btn sm" data-a="limits-edit">Лимиты бюджета</button>' : ''}</div>
  <div class="grid two">${period(b.week)}${period(b.month)}</div>
  <section class="card"><h2>Траты за месяц</h2>${expenseList(ex.items)}</section>`;
}
export function expenseList(items) {
  if (!items.length) return empty('Трат пока нет');
  return items.map(e => `<div class="row">${avatar(e.paid_by)}<div class="row-main"><div class="title">${money(e.amount)} <span class="muted">${esc(e.tag || '')}</span></div>
    <div class="meta">${fmtDate(e.date)}${e.store_id ? ' · ' + esc((state.stores.find(s => s.id === e.store_id) || {}).name || '') : ''}${e.for_user_id ? ' · для ' + esc(userName(e.for_user_id)) : ''}${e.note ? ' · ' + esc(e.note) : ''}</div>
    <div class="meta" data-receipt="${e.id}"></div></div>
    <div class="row-side"><button class="btn ghost sm" data-a="exp-files" data-id="${e.id}" title="Фото чека">🧾</button>${isAdmin() || e.created_by === state.me.id ? `<button class="btn ghost icon sm" data-a="exp-edit" data-id="${e.id}" data-cat="${e.category}" aria-label="Изменить">✎</button>` : ''}</div></div>`).join('');
}
export function setExpenseCache(list) { expCache = list; }
act({
  'exp-edit'(el) {
    const e = expCache.find(x => x.id === Number(el.dataset.id)) || {};
    const cat = el.dataset.cat || e.category || 'food';
    openForm({
      title: e.id ? 'Трата' : cat === 'study' ? 'Расход на учёбу' : 'Новая трата на питание',
      fields: [
        { name: 'amount', label: 'Сумма, ₸', type: 'number', required: true, step: 'any', value: e.amount ?? '' },
        { name: 'date', label: 'Дата', type: 'date', value: e.date || today() },
        { name: 'tag', label: cat === 'study' ? 'Статья (учебники, форма, канцелярия…)' : 'Категория (овощи, мясо, праздник…)', value: e.tag || '' },
        ...(cat === 'food' ? [{ name: 'store_id', label: 'Магазин', type: 'select', options: [['', '—'], ...state.stores.map(s => [s.id, s.name])], value: e.store_id || '' }] : []),
        ...(cat === 'study' ? [{ name: 'for_user_id', label: 'Для кого', type: 'select', options: [['', '—'], ...userOptions(false)], value: e.for_user_id || '' }] : []),
        { name: 'paid_by', label: 'Кто платил', type: 'select', options: userOptions(false), value: e.paid_by || state.me.id },
        { name: 'note', label: 'Комментарий', value: e.note },
        ...(!e.id ? [{ name: 'file', label: 'Фото чека (необязательно)', type: 'file', accept: 'image/*,application/pdf' }] : []),
      ],
      onSubmit: async d => {
        const file = d.file; delete d.file;
        d.category = cat; d.paid_by = Number(d.paid_by);
        d.store_id = d.store_id ? Number(d.store_id) : null; d.for_user_id = d.for_user_id ? Number(d.for_user_id) : null;
        const r = e.id ? await api(`/api/r/expenses/${e.id}`, { method: 'PUT', body: d }) : await api('/api/r/expenses', { method: 'POST', body: d });
        if (file) await api('/api/files', { method: 'POST', body: { owner_kind: 'expense', owner_id: r.id, ...file } });
      },
      onDelete: e.id ? () => api(`/api/r/expenses/${e.id}`, { method: 'DELETE' }) : null,
    });
  },
  async 'exp-files'(el) {
    const id = el.dataset.id;
    const f = (await api(`/api/files?owner_kind=expense&owner_id=${id}`)).items;
    openForm({
      title: 'Чеки', submitLabel: 'Загрузить',
      fields: [
        { type: 'info', name: 'i', html: f.length ? f.map(x => `<div class="between"><a href="${esc(fileUrl(x))}" target="_blank" rel="noopener">${esc(x.name)}</a><span class="meta">${Math.round(x.size / 1024)} КБ</span></div>`).join('') : '<p class="muted">Чеков нет</p>' },
        { name: 'file', label: 'Добавить фото чека', type: 'file', accept: 'image/*,application/pdf' },
      ],
      onSubmit: async d => { if (d.file) await api('/api/files', { method: 'POST', body: { owner_kind: 'expense', owner_id: Number(id), ...d.file } }); },
    });
  },
  'limits-edit'() {
    const s = state.settings;
    openForm({
      title: 'Лимиты бюджета',
      fields: [
        { name: 'budget_food_week', label: 'Питание: лимит на неделю, ₸', type: 'number', value: s.budget_food_week },
        { name: 'budget_food_month', label: 'Питание: лимит на месяц, ₸', type: 'number', value: s.budget_food_month },
        { name: 'budget_study_month', label: 'Учёба: лимит на месяц, ₸', type: 'number', value: s.budget_study_month },
        { name: 'budget_study_year', label: 'Учёба: лимит на год, ₸', type: 'number', value: s.budget_study_year },
      ],
      onSubmit: async d => { state.settings = await api('/api/settings', { method: 'PUT', body: d }); },
    });
  },
});

// ---------- Блюда и рецепты ----------
let dishCache = [];
async function dishes() {
  const d = (await api('/api/r/dishes')).items;
  dishCache = d;
  return `${canMenu() ? '<div class="toolbar"><button class="btn primary sm" data-a="dish-edit">+ Блюдо</button></div>' : ''}
  <div class="grid three">${d.map(x => `<section class="card dish-card">
    ${cover(x.name)}
    <div class="card-head"><h3>${esc(x.name)}</h3>${canMenu() ? `<button class="btn ghost icon sm" data-a="dish-edit" data-id="${x.id}" aria-label="Изменить">✎</button>` : ''}</div>
    <div class="ingr">${(x.ingredients || []).map(i => `<div class="between"><span>${esc(i.name)}</span><span class="muted">${esc(i.qty)} ${esc(i.unit)}</span></div>`).join('')}</div>
    ${x.recipe ? `<p class="meta">${esc(x.recipe)}</p>` : ''}${x.link ? `<a href="${esc(x.link)}" target="_blank" rel="noopener" class="link">Рецепт →</a>` : ''}
  </section>`).join('') || empty('Блюд пока нет')}</div>`;
}
act({
  'dish-edit'(el) {
    const x = dishCache.find(s => s.id === Number(el.dataset.id)) || {};
    openForm({
      title: x.id ? x.name : 'Новое блюдо', wide: true,
      fields: [
        { name: 'name', label: 'Название', required: true, value: x.name },
        { name: 'ingredients', label: 'Ингредиенты на 5 порций (каждый с новой строки: «название; количество; единица»)', type: 'ingredients', rows: 7, value: x.ingredients || [], placeholder: 'Рис; 1; кг\nМорковь; 0.5; кг' },
        { name: 'recipe', label: 'Рецепт', type: 'textarea', rows: 4, value: x.recipe },
        { name: 'link', label: 'Ссылка', type: 'url', value: x.link },
      ],
      onSubmit: d => x.id ? api(`/api/r/dishes/${x.id}`, { method: 'PUT', body: d }) : api('/api/r/dishes', { method: 'POST', body: d }),
      onDelete: x.id ? () => api(`/api/r/dishes/${x.id}`, { method: 'DELETE' }) : null,
    });
  },
});
void chip; void userById;
