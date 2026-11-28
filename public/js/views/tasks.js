// Общие компоненты задач: строка с галочкой и форма создания/редактирования.
import { api, esc, act, askConfirm, avatar, checkBtn, checkedBy, fmtDate, isAdmin, openForm, REPEAT, repeatLabel, state, userOptions, userName, rerender, toast } from '../core.js';

export const HOME_SUBS = [['cleaning', 'Уборка'], ['laundry', 'Стирка'], ['ironing', 'Глажка'], ['cooking', 'Готовка'], ['shopping', 'Закуп продуктов']];
export const ZONES = ['Кухня', 'Ванная', 'Комнаты', 'Коридор', 'Балкон', 'Двор'];
const subLabel = s => (HOME_SUBS.find(x => x[0] === s) || [, s === 'recs' ? 'Рекомендация врача' : ''])[1];

export function taskRow(o, { showDate = false, showSub = false } = {}) {
  const meta = [
    showSub && o.subsection ? subLabel(o.subsection) : '',
    o.zone, showDate || o.overdue ? fmtDate(o.date) : '', o.due_time ? `до ${o.due_time}` : '',
    o.repeat !== 'none' ? repeatLabel(o) : '', (o.rotation || []).length ? '🔄 ротация' : '',
  ].filter(Boolean).map(esc).join(' · ');
  const canEdit = isAdmin() || (o.section === 'doctors' && o.assignee_id === state.me.id);
  return `<div class="row task ${o.overdue ? 'overdue' : ''} ${o.check ? 'done' : ''}">
    ${checkBtn({ kind: 'task', ref: o.id, period: o.period, check: o.check, label: o.title })}
    <div class="row-main">
      <div class="title">${esc(o.title)}${o.overdue ? ' <span class="badge red">просрочено</span>' : ''}</div>
      ${meta ? `<div class="meta">${meta}</div>` : ''}
      ${o.description ? `<div class="meta">${esc(o.description)}</div>` : ''}
      ${o.check ? checkedBy(o.check) : ''}
    </div>
    <div class="row-side">${avatar(o.assignee_id)}${canEdit ? `<button class="btn ghost icon sm" data-a="task-edit" data-id="${o.id}" aria-label="Изменить">✎</button>` : ''}</div>
  </div>`;
}

export function taskForm(t = {}, defaults = {}) {
  const v = { section: 'home', repeat: 'none', ...defaults, ...t };
  const isNew = !t.id;
  const fields = [
    { name: 'title', label: 'Название', required: true, value: v.title },
    ...(v.section === 'home' ? [
      { name: 'subsection', label: 'Тип работы', type: 'select', options: HOME_SUBS, value: v.subsection || 'cleaning' },
      { name: 'zone', label: 'Зона (для уборки)', type: 'select', options: [['', '—'], ...ZONES.map(z => [z, z])], value: v.zone || '' },
    ] : []),
    { name: 'description', label: 'Описание', type: 'textarea', rows: 2, value: v.description },
    { name: 'assignee_id', label: 'Исполнитель', type: 'select', options: userOptions(true), value: v.assignee_id || '' },
    ...(isAdmin() ? [{ name: 'rotation', label: 'Ротация по неделям (если выбрано — исполнитель меняется каждую неделю)', type: 'multi', options: userOptions(false), value: v.rotation || [] }] : []),
    { name: 'due_date', label: 'Дата / начало повтора', type: 'date', value: v.due_date || state.today },
    { name: 'due_time', label: 'Срок (время)', type: 'time', value: v.due_time || '' },
    { name: 'repeat', label: 'Повтор', type: 'select', options: REPEAT, value: v.repeat },
    { name: 'repeat_days', label: 'Дни недели (для «По дням недели»)', type: 'weekdays', value: v.repeat_days || '' },
    { name: 'end_date', label: 'Повторять до (необязательно)', type: 'date', value: v.end_date || '' },
  ];
  openForm({
    title: isNew ? (isAdmin() ? 'Новая задача' : 'Предложить задачу') : 'Задача',
    submitLabel: isNew && !isAdmin() ? 'Предложить' : 'Сохранить',
    fields,
    onSubmit: async d => {
      d.section = v.section;
      d.assignee_id = d.assignee_id ? Number(d.assignee_id) : null;
      if (d.repeat === 'days' && !d.repeat_days) throw new Error('Выберите дни недели');
      if (isNew) {
        const r = await api('/api/tasks', { method: 'POST', body: d });
        if (r.status === 'proposed') toast('Предложение отправлено администратору');
      } else await api(`/api/tasks/${t.id}`, { method: 'PUT', body: d });
    },
    onDelete: isNew ? null : () => api(`/api/tasks/${t.id}`, { method: 'DELETE' }),
  });
}

let taskCache = new Map();
export function rememberTasks(list) { for (const t of list) taskCache.set(t.id, t); }
act({
  async 'task-edit'(el) {
    const id = Number(el.dataset.id);
    const r = await api('/api/tasks/all'); rememberTasks(r.items);
    const t = taskCache.get(id);
    if (t) taskForm(t);
  },
  'task-new'(el) { taskForm({}, { section: el.dataset.section || 'home', subsection: el.dataset.sub || undefined, zone: el.dataset.zone || undefined }); },
  async 'task-approve'(el) { await api(`/api/tasks/${el.dataset.id}/approve`, { method: 'POST' }); toast('Задача утверждена'); rerender(); },
  async 'task-reject'(el) { if (await askConfirm('Отклонить предложение?', 'Отклонить')) { await api(`/api/tasks/${el.dataset.id}`, { method: 'DELETE' }); rerender(); } },
});

export async function proposedBlock() {
  const r = await api('/api/tasks/all');
  const list = r.items.filter(t => t.status === 'proposed' && (isAdmin() || t.created_by === state.me.id));
  rememberTasks(r.items);
  if (!list.length) return '';
  return `<section class="card warn-card"><h3>Предложенные задачи</h3>${list.map(t => `<div class="row">
    <div class="row-main"><div class="title">${esc(t.title)}</div><div class="meta">предложил(а) ${esc(userName(t.created_by))} · ${esc(userName(t.assignee_id))}</div></div>
    ${isAdmin() ? `<div class="row-side"><button class="btn sm primary" data-a="task-approve" data-id="${t.id}">Утвердить</button><button class="btn sm ghost" data-a="task-edit" data-id="${t.id}">✎</button><button class="btn sm ghost danger" data-a="task-reject" data-id="${t.id}">✕</button></div>` : '<span class="badge">на рассмотрении</span>'}
  </div>`).join('')}</section>`;
}
export { rerender };
