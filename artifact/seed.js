// Начальное заполнение «Гнезда» в артефакте: семья из 5 человек и (по желанию) примеры.
import { today, addDays, addMonths, weekStart } from './backend.js';

export function seedFamily(S, { demo = true, syncAllPayments } = {}) {
  const U = {};
  const people = [
    ['Мама', 'mama', 'admin', '#c2185b', 0, 'erlan'],
    ['Папа', 'papa', 'member', '#b5651d', 0, 'aigerim'],
    ['Жасмин', 'zhasmin', 'member', '#2e7d32', 0, 'daniyar'],
    ['Рамина', 'ramina', 'member', '#8e24aa', 1, 'aliya'],
    ['Адам', 'adam', 'member', '#1e88e5', 1, 'arman'],
  ];
  people.forEach(([name, login, role, color, st, key], i) => {
    U[key] = S.insert('users', { id: i + 1, name, login, role, color, is_student: st, can_edit_menu: login === 'papa' ? 1 : 0, hide_medical: 0 }).id;
  });
  if (!demo) return U;

  const t0 = today(), w = weekStart(t0);
  const ins = (t, row) => S.insert(t, row).id;

  ins('restrictions', { user_id: U.aliya, product: 'орехи', kind: 'forbidden', note: 'Аллергия', source: 'manual' });
  ins('restrictions', { user_id: U.daniyar, product: 'молоко', kind: 'forbidden', note: 'Непереносимость лактозы', source: 'manual' });
  ins('restrictions', { user_id: U.arman, product: 'лук', kind: 'unwanted', note: 'Не любит', source: 'manual' });
  for (const p of ['курица', 'яблоки', 'гречка', 'баурсаки']) ins('restrictions', { user_id: null, product: p, kind: 'favorite', note: null, source: 'manual' });

  const St = {
    magnum: ins('stores', { name: 'Magnum', address: 'ул. Абая, 12', notes: 'Молочное, крупы, бытовая химия — акции по средам' }),
    bazar: ins('stores', { name: 'Центральный рынок', address: 'ул. Желтоксан, 5', notes: 'Мясо, овощи и фрукты дешевле и свежее' }),
    bakery: ins('stores', { name: 'Пекарня у дома', address: 'ул. Ауэзова, 3', notes: 'Хлеб, лепёшки' }),
  };
  const products = [
    ['Рис', 'Крупы', 'кг', 900, 'magnum'], ['Овсянка', 'Крупы', 'кг', 700, 'magnum'], ['Гречка', 'Крупы', 'кг', 800, 'magnum'],
    ['Мука', 'Крупы', 'кг', 450, 'magnum'], ['Макароны', 'Крупы', 'кг', 750, 'magnum'],
    ['Говядина', 'Мясо', 'кг', 4200, 'bazar'], ['Баранина', 'Мясо', 'кг', 4800, 'bazar'], ['Курица', 'Мясо', 'кг', 1900, 'bazar'],
    ['Морковь', 'Овощи', 'кг', 250, 'bazar'], ['Лук', 'Овощи', 'кг', 200, 'bazar'], ['Картофель', 'Овощи', 'кг', 220, 'bazar'],
    ['Свёкла', 'Овощи', 'кг', 230, 'bazar'], ['Капуста', 'Овощи', 'кг', 180, 'bazar'], ['Помидоры', 'Овощи', 'кг', 900, 'bazar'],
    ['Яблоки', 'Фрукты', 'кг', 600, 'bazar'],
    ['Молоко', 'Молочное', 'л', 520, 'magnum'], ['Творог', 'Молочное', 'кг', 2400, 'magnum'], ['Сметана', 'Молочное', 'кг', 1800, 'magnum'],
    ['Масло сливочное', 'Молочное', 'кг', 4500, 'magnum'], ['Яйца', 'Молочное', 'шт', 60, 'magnum'], ['Сыр', 'Молочное', 'кг', 4200, 'magnum'],
    ['Растительное масло', 'Бакалея', 'л', 900, 'magnum'], ['Сахар', 'Бакалея', 'кг', 500, 'magnum'], ['Грецкие орехи', 'Бакалея', 'кг', 3500, 'bazar'],
    ['Хлеб', 'Хлеб', 'шт', 250, 'bakery'], ['Лепёшка', 'Хлеб', 'шт', 200, 'bakery'],
  ];
  for (const [name, category, unit, price, s] of products) ins('products', { name, category, unit, price, store_id: St[s] });

  const ing = (...a) => a.map(([name, qty, unit]) => ({ name, qty, unit }));
  const D = {};
  const dishes = [
    ['Овсяная каша с яблоком', ing(['Овсянка', 0.4, 'кг'], ['Молоко', 1, 'л'], ['Яблоки', 0.5, 'кг'], ['Сахар', 0.05, 'кг']), 'Довести молоко до кипения, всыпать овсянку, варить 7 минут, добавить тёртое яблоко.'],
    ['Сырники', ing(['Творог', 1, 'кг'], ['Яйца', 3, 'шт'], ['Мука', 0.2, 'кг'], ['Сахар', 0.1, 'кг'], ['Сметана', 0.3, 'кг']), 'Смешать, сформировать, обжарить с двух сторон.'],
    ['Омлет с помидорами', ing(['Яйца', 10, 'шт'], ['Молоко', 0.3, 'л'], ['Помидоры', 0.4, 'кг'], ['Хлеб', 1, 'шт'])],
    ['Гречка с маслом', ing(['Гречка', 0.5, 'кг'], ['Масло сливочное', 0.05, 'кг'])],
    ['Плов', ing(['Рис', 1, 'кг'], ['Баранина', 1, 'кг'], ['Морковь', 1, 'кг'], ['Лук', 0.3, 'кг'], ['Растительное масло', 0.2, 'л']), 'Обжарить мясо, лук и морковь, засыпать рис, залить водой, томить 40 минут.'],
    ['Борщ', ing(['Говядина', 0.7, 'кг'], ['Свёкла', 0.5, 'кг'], ['Капуста', 0.5, 'кг'], ['Картофель', 0.6, 'кг'], ['Морковь', 0.2, 'кг'], ['Лук', 0.2, 'кг'], ['Сметана', 0.2, 'кг'])],
    ['Курица с рисом', ing(['Курица', 1.5, 'кг'], ['Рис', 0.6, 'кг'], ['Морковь', 0.2, 'кг'])],
    ['Лагман', ing(['Говядина', 0.8, 'кг'], ['Мука', 0.6, 'кг'], ['Помидоры', 0.4, 'кг'], ['Лук', 0.2, 'кг'], ['Морковь', 0.2, 'кг'])],
    ['Макароны с сыром', ing(['Макароны', 0.6, 'кг'], ['Сыр', 0.2, 'кг'], ['Масло сливочное', 0.05, 'кг'])],
    ['Манты', ing(['Баранина', 1, 'кг'], ['Мука', 0.8, 'кг'], ['Лук', 0.8, 'кг'], ['Яйца', 1, 'шт'])],
    ['Медовый торт с орехами', ing(['Мука', 0.5, 'кг'], ['Сметана', 0.6, 'кг'], ['Яйца', 3, 'шт'], ['Сахар', 0.3, 'кг'], ['Грецкие орехи', 0.2, 'кг']), 'Праздничный торт.'],
  ];
  for (const [name, ingredients, recipe] of dishes) D[name] = ins('dishes', { name, ingredients, recipe: recipe || null, link: null });

  const breakfasts = ['Овсяная каша с яблоком', 'Сырники', 'Омлет с помидорами', 'Гречка с маслом', 'Овсяная каша с яблоком', 'Сырники', 'Омлет с помидорами'];
  const dinners = ['Плов', 'Борщ', 'Курица с рисом', 'Лагман', 'Макароны с сыром', 'Манты', 'Курица с рисом'];
  const cooks = [U.aigerim, U.erlan, U.aigerim, U.daniyar, U.aigerim, U.erlan, U.aigerim];
  for (let i = 0; i < 7; i++) {
    const d = addDays(w, i);
    ins('menu', { date: d, meal: 'breakfast', dish_id: D[breakfasts[i]], cook_id: U.aigerim, subs: breakfasts[i].includes('каша') ? [{ user_id: U.daniyar, dish: 'Каша на воде' }] : [] });
    ins('menu', { date: d, meal: 'dinner', dish_id: D[dinners[i]], cook_id: cooks[i], subs: [] });
  }
  ins('events', { date: addDays(t0, 4), title: 'День рождения Папы', kind: 'holiday', guests: 6, dishes: [D['Медовый торт с орехами'], D['Плов']], notes: 'Позвать бабушку и дедушку', responsible_id: U.erlan });

  const task = o => ins('tasks', { section: 'home', subsection: o.sub, zone: o.zone || null, title: o.title, description: null, assignee_id: o.who || null, rotation: o.rot || null,
    due_date: o.date || w, due_time: o.time || null, end_date: null, repeat: o.repeat || 'none', repeat_days: o.days || null, status: 'active', created_by: U.erlan, created_at: new Date().toISOString() });
  task({ sub: 'cleaning', zone: 'Кухня', title: 'Помыть посуду и протереть столы', repeat: 'daily', time: '21:00', rot: [U.arman, U.aliya, U.daniyar] });
  task({ sub: 'cleaning', zone: 'Ванная', title: 'Уборка ванной и туалета', repeat: 'weekly', date: addDays(w, 5), who: U.daniyar });
  task({ sub: 'cleaning', zone: 'Комнаты', title: 'Пропылесосить комнаты', repeat: 'days', days: '3,6', who: U.arman });
  task({ sub: 'cleaning', zone: 'Коридор', title: 'Помыть пол в коридоре', repeat: 'weekly', date: addDays(w, 6), who: U.aliya });
  task({ sub: 'cleaning', zone: 'Комнаты', title: 'Вынести мусор', repeat: 'daily', time: '20:00', who: U.arman });
  task({ sub: 'laundry', title: 'Стирка', repeat: 'days', days: '2,5', who: U.aigerim });
  task({ sub: 'ironing', title: 'Погладить школьную форму', repeat: 'weekly', date: addDays(w, 6), who: U.aliya });
  task({ sub: 'shopping', title: 'Закупка продуктов по списку', repeat: 'weekly', date: addDays(w, 5), time: '12:00', who: U.erlan });
  task({ sub: 'cleaning', zone: 'Кухня', title: 'Разморозить холодильник', date: t0, who: U.aigerim });

  const lessons = [
    [U.arman, [['08:00', 'Математика', '204'], ['08:55', 'Русский язык', '301'], ['09:50', 'Физика', '112'], ['10:50', 'Казахский язык', '305']]],
    [U.aliya, [['08:00', 'Чтение', '105'], ['08:55', 'Математика', '105'], ['09:50', 'Английский', '210']]],
  ];
  for (const [uid, list] of lessons)
    for (let wd = 1; wd <= 5; wd++)
      list.forEach(([t, subj, room], i) => {
        const s2 = (wd + i) % 4 === 0 ? 'Физкультура' : subj;
        const [h, m] = t.split(':').map(Number);
        const end = `${String(h + (m + 45 >= 60 ? 1 : 0)).padStart(2, '0')}:${String((m + 45) % 60).padStart(2, '0')}`;
        ins('lessons', { user_id: uid, weekday: wd, time_start: t, time_end: end, subject: s2, room: s2 === 'Физкультура' ? 'Спортзал' : room, parity: 'all' });
      });

  const payDay = Math.min(Number(addDays(t0, 2).slice(8)), 28);
  ins('courses', { user_id: U.aliya, title: 'Английский язык', schedule: [{ weekday: 2, time: '16:00' }, { weekday: 4, time: '16:00' }], address: 'Language School, ул. Абая 40', teacher: 'Мадина Сериковна', price: 25000, pay_period: 'monthly', pay_day: payDay, start_date: addMonths(t0.slice(0, 7) + '-01', -2), end_date: null, remind_days: 3, responsible_id: U.aigerim });
  ins('courses', { user_id: U.arman, title: 'Футбол', schedule: [{ weekday: 1, time: '17:30' }, { weekday: 3, time: '17:30' }, { weekday: 5, time: '17:30' }], address: 'Стадион «Кайрат»', teacher: 'Тренер Асхат', price: 15000, pay_period: 'monthly', pay_day: 5, start_date: addMonths(t0.slice(0, 7) + '-01', -3), end_date: null, remind_days: 3, responsible_id: U.erlan });
  ins('courses', { user_id: U.daniyar, title: 'Курсы вождения', schedule: [{ weekday: 6, time: '10:00' }], address: 'Автошкола «Драйв»', teacher: '', price: 120000, pay_period: 'course', pay_day: 1, start_date: addDays(t0, 10), end_date: null, remind_days: 3, responsible_id: U.daniyar });
  ins('expenses', { amount: 18500, category: 'study', tag: 'Учебники', date: addDays(t0, -3), store_id: null, paid_by: U.erlan, for_user_id: U.arman, note: 'Учебники за 9 класс', created_by: U.erlan });
  ins('expenses', { amount: 14800, category: 'food', tag: 'Мясо', date: w, store_id: St.bazar, paid_by: U.erlan, for_user_id: null, note: null, created_by: U.erlan });
  ins('expenses', { amount: 9200, category: 'food', tag: 'Молочное', date: addDays(w, 1), store_id: St.magnum, paid_by: U.aigerim, for_user_id: null, note: null, created_by: U.aigerim });

  ins('visits', { user_id: U.arman, doctor: 'Ахметов Б. К.', specialty: 'Стоматолог', clinic: 'Дентал Плюс', address: 'ул. Сейфуллина, 18', datetime: `${addDays(t0, 2)} 10:30`, purpose: 'Плановый осмотр', conclusion: null, repeat_months: 6, remind_before: '24,2', suggested: 0, prev_visit_id: null });
  const v2 = ins('visits', { user_id: U.aliya, doctor: 'Иванова Е. П.', specialty: 'Педиатр', clinic: 'Детская поликлиника №2', address: 'ул. Толе би, 7', datetime: `${addDays(t0, -10)} 09:00`, purpose: 'Кашель, слабость', conclusion: 'ОРВИ, выздоровление. Нехватка витамина D.', repeat_months: null, remind_before: '24,2', suggested: 0, prev_visit_id: null });
  S.put('checks', { id: `visit~${v2}~once`, kind: 'visit', ref_id: v2, period: 'once', user_id: U.aigerim, at: new Date(Date.now() - 10 * 86400000).toISOString() });
  ins('recommendations', { visit_id: v2, type: 'medicine', text: 'Пить витамин D 1000 МЕ утром', days: 30, products: null, task_id: null });
  const r2 = ins('recommendations', { visit_id: v2, type: 'diet', text: 'Исключить сладкое и газировку на 2 недели', days: null, products: 'газировка', task_id: null });
  ins('restrictions', { user_id: U.aliya, product: 'газировка', kind: 'forbidden', note: 'Рекомендация врача: Педиатр', source: `rec:${r2}` });
  ins('visits', { user_id: U.erlan, doctor: '', specialty: 'Терапевт', clinic: 'Городская поликлиника №1', address: 'пр. Республики, 20', datetime: `${addDays(t0, 6)} 18:00`, purpose: 'Ежегодный медосмотр', conclusion: null, repeat_months: null, remind_before: '24,2', suggested: 0, prev_visit_id: null });

  if (syncAllPayments) {
    syncAllPayments();
    for (const p of S.list('payments').filter(p => p.due_date < t0))
      S.put('checks', { id: `payment~${p.id}~once`, kind: 'payment', ref_id: p.id, period: 'once', user_id: U.erlan, at: p.due_date + 'T05:00:00.000Z' });
  }
  return U;
}
