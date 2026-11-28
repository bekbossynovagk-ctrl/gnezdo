'use strict';
// Первичное заполнение: 5 пользователей и (по умолчанию) демо-данные.
// Начальный пароль у всех — gnezdo2026 (смените в профиле!). Отключить демо: SEED_DEMO=0.
const { run, tx } = require('./db');
const { hashPassword } = require('./auth');
const L = require('./logic');

const INITIAL_PASSWORD = 'gnezdo2026';

function seed() {
  const demo = process.env.SEED_DEMO !== '0';
  tx(() => {
    const pw = hashPassword(INITIAL_PASSWORD);
    const U = {};
    // [имя, логин, роль, цвет, учится, ключ для демо-данных]
    const users = [
      ['Мама', 'mama', 'admin', '#c2185b', 0, 'erlan'],
      ['Папа', 'papa', 'member', '#b5651d', 0, 'aigerim'],
      ['Жасмин', 'zhasmin', 'member', '#2e7d32', 0, 'daniyar'],
      ['Рамина', 'ramina', 'member', '#8e24aa', 1, 'aliya'],
      ['Адам', 'adam', 'member', '#1e88e5', 1, 'arman'],
    ];
    for (const [name, login, role, color, st, key] of users)
      U[key] = Number(run('INSERT INTO users(name,login,pass_hash,role,color,is_student,can_edit_menu) VALUES(?,?,?,?,?,?,?)',
        name, login, pw, role, color, st, login === 'papa' ? 1 : 0).lastInsertRowid);
    if (!demo) return;

    const t0 = L.today(), w = L.weekStart(t0);
    const id = r => Number(r.lastInsertRowid);

    // Ограничения в питании
    run('INSERT INTO restrictions(user_id,product,kind,note) VALUES(?,?,?,?)', U.aliya, 'орехи', 'forbidden', 'Аллергия');
    run('INSERT INTO restrictions(user_id,product,kind,note) VALUES(?,?,?,?)', U.daniyar, 'молоко', 'forbidden', 'Непереносимость лактозы');
    run('INSERT INTO restrictions(user_id,product,kind,note) VALUES(?,?,?,?)', U.arman, 'лук', 'unwanted', 'Не любит');
    for (const p of ['курица', 'яблоки', 'гречка', 'баурсаки']) run('INSERT INTO restrictions(user_id,product,kind) VALUES(NULL,?,?)', p, 'favorite');

    // Магазины и продукты
    const S = {
      magnum: id(run('INSERT INTO stores(name,address,notes) VALUES(?,?,?)', 'Magnum', 'ул. Абая, 12', 'Молочное, крупы, бытовая химия — акции по средам')),
      bazar: id(run('INSERT INTO stores(name,address,notes) VALUES(?,?,?)', 'Центральный рынок', 'ул. Желтоксан, 5', 'Мясо, овощи и фрукты дешевле и свежее')),
      bakery: id(run('INSERT INTO stores(name,address,notes) VALUES(?,?,?)', 'Пекарня у дома', 'ул. Ауэзова, 3', 'Хлеб, лепёшки')),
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
    for (const [n, c, u, p, s] of products) run('INSERT INTO products(name,category,unit,price,store_id) VALUES(?,?,?,?,?)', n, c, u, p, S[s]);

    // Блюда (количество — на 5 порций)
    const ing = (...a) => a.map(([name, qty, unit]) => ({ name, qty, unit }));
    const D = {};
    const dishes = [
      ['Овсяная каша с яблоком', ing(['Овсянка', 0.4, 'кг'], ['Молоко', 1, 'л'], ['Яблоки', 0.5, 'кг'], ['Сахар', 0.05, 'кг']), 'Довести молоко до кипения, всыпать овсянку, варить 7 минут, добавить тёртое яблоко.'],
      ['Сырники', ing(['Творог', 1, 'кг'], ['Яйца', 3, 'шт'], ['Мука', 0.2, 'кг'], ['Сахар', 0.1, 'кг'], ['Сметана', 0.3, 'кг']), 'Смешать, сформировать, обжарить с двух сторон.'],
      ['Омлет с помидорами', ing(['Яйца', 10, 'шт'], ['Молоко', 0.3, 'л'], ['Помидоры', 0.4, 'кг'], ['Хлеб', 1, 'шт']), ''],
      ['Гречка с маслом', ing(['Гречка', 0.5, 'кг'], ['Масло сливочное', 0.05, 'кг']), ''],
      ['Плов', ing(['Рис', 1, 'кг'], ['Баранина', 1, 'кг'], ['Морковь', 1, 'кг'], ['Лук', 0.3, 'кг'], ['Растительное масло', 0.2, 'л']), 'Обжарить мясо, лук и морковь, засыпать рис, залить водой, томить 40 минут.'],
      ['Борщ', ing(['Говядина', 0.7, 'кг'], ['Свёкла', 0.5, 'кг'], ['Капуста', 0.5, 'кг'], ['Картофель', 0.6, 'кг'], ['Морковь', 0.2, 'кг'], ['Лук', 0.2, 'кг'], ['Сметана', 0.2, 'кг'])],
      ['Курица с рисом', ing(['Курица', 1.5, 'кг'], ['Рис', 0.6, 'кг'], ['Морковь', 0.2, 'кг'])],
      ['Лагман', ing(['Говядина', 0.8, 'кг'], ['Мука', 0.6, 'кг'], ['Помидоры', 0.4, 'кг'], ['Лук', 0.2, 'кг'], ['Морковь', 0.2, 'кг'])],
      ['Макароны с сыром', ing(['Макароны', 0.6, 'кг'], ['Сыр', 0.2, 'кг'], ['Масло сливочное', 0.05, 'кг'])],
      ['Манты', ing(['Баранина', 1, 'кг'], ['Мука', 0.8, 'кг'], ['Лук', 0.8, 'кг'], ['Яйца', 1, 'шт'])],
      ['Медовый торт с орехами', ing(['Мука', 0.5, 'кг'], ['Сметана', 0.6, 'кг'], ['Яйца', 3, 'шт'], ['Сахар', 0.3, 'кг'], ['Грецкие орехи', 0.2, 'кг']), 'Праздничный торт.'],
    ];
    for (const [n, i, r] of dishes) D[n] = id(run('INSERT INTO dishes(name,ingredients,recipe) VALUES(?,?,?)', n, i, r || null));

    // Меню на эту неделю
    const breakfasts = ['Овсяная каша с яблоком', 'Сырники', 'Омлет с помидорами', 'Гречка с маслом', 'Овсяная каша с яблоком', 'Сырники', 'Омлет с помидорами'];
    const dinners = ['Плов', 'Борщ', 'Курица с рисом', 'Лагман', 'Макароны с сыром', 'Манты', 'Курица с рисом'];
    const cooks = [U.aigerim, U.erlan, U.aigerim, U.daniyar, U.aigerim, U.erlan, U.aigerim];
    for (let i = 0; i < 7; i++) {
      const d = L.addDays(w, i);
      run('INSERT INTO menu(date,meal,dish_id,cook_id,subs) VALUES(?,?,?,?,?)', d, 'breakfast', D[breakfasts[i]], U.aigerim,
        breakfasts[i].includes('каша') ? [{ user_id: U.daniyar, dish: 'Каша на воде' }] : []);
      run('INSERT INTO menu(date,meal,dish_id,cook_id,subs) VALUES(?,?,?,?,?)', d, 'dinner', D[dinners[i]], cooks[i], []);
    }

    // Праздник
    run('INSERT INTO events(date,title,kind,guests,dishes,notes,responsible_id) VALUES(?,?,?,?,?,?,?)',
      L.addDays(t0, 4), 'День рождения Папы', 'holiday', 6, [D['Медовый торт с орехами'], D['Плов']], 'Позвать бабушку и дедушку', U.erlan);

    // Домашние обязанности
    const task = (o) => run(`INSERT INTO tasks(section,subsection,zone,title,assignee_id,rotation,due_date,due_time,repeat,repeat_days,status,created_by)
      VALUES('home',?,?,?,?,?,?,?,?,?,'active',?)`, o.sub, o.zone || null, o.title, o.who || null, o.rot || null, o.date || w, o.time || null, o.repeat || 'none', o.days || null, U.erlan);
    task({ sub: 'cleaning', zone: 'Кухня', title: 'Помыть посуду и протереть столы', repeat: 'daily', time: '21:00', rot: [U.arman, U.aliya, U.daniyar] });
    task({ sub: 'cleaning', zone: 'Ванная', title: 'Уборка ванной и туалета', repeat: 'weekly', date: L.addDays(w, 5), who: U.daniyar });
    task({ sub: 'cleaning', zone: 'Комнаты', title: 'Пропылесосить комнаты', repeat: 'days', days: '3,6', who: U.arman });
    task({ sub: 'cleaning', zone: 'Коридор', title: 'Помыть пол в коридоре', repeat: 'weekly', date: L.addDays(w, 6), who: U.aliya });
    task({ sub: 'cleaning', zone: 'Комнаты', title: 'Вынести мусор', repeat: 'daily', time: '20:00', who: U.arman });
    task({ sub: 'laundry', title: 'Стирка', repeat: 'days', days: '2,5', who: U.aigerim });
    task({ sub: 'ironing', title: 'Погладить школьную форму', repeat: 'weekly', date: L.addDays(w, 6), who: U.aliya });
    task({ sub: 'shopping', title: 'Закупка продуктов по списку', repeat: 'weekly', date: L.addDays(w, 5), time: '12:00', who: U.erlan });
    task({ sub: 'cleaning', zone: 'Кухня', title: 'Разморозить холодильник', date: t0, who: U.aigerim });

    // Учёба: расписание уроков
    const lessons = [
      [U.arman, [['08:00', 'Математика', '204'], ['08:55', 'Русский язык', '301'], ['09:50', 'Физика', '112'], ['10:50', 'Казахский язык', '305']]],
      [U.aliya, [['08:00', 'Чтение', '105'], ['08:55', 'Математика', '105'], ['09:50', 'Английский', '210']]],
    ];
    for (const [uid, list] of lessons)
      for (let wd = 1; wd <= 5; wd++)
        list.forEach(([t, subj, room], i) => {
          const subj2 = (wd + i) % 4 === 0 ? 'Физкультура' : subj;
          const [h, m] = t.split(':').map(Number); const end = `${String(h + (m + 45 >= 60 ? 1 : 0)).padStart(2, '0')}:${String((m + 45) % 60).padStart(2, '0')}`;
          run('INSERT INTO lessons(user_id,weekday,time_start,time_end,subject,room,parity) VALUES(?,?,?,?,?,?,?)', uid, wd, t, end, subj2, subj2 === 'Физкультура' ? 'Спортзал' : room, 'all');
        });

    // Курсы и кружки
    const payDay = Number(L.addDays(t0, 2).slice(8));
    const c1 = id(run(`INSERT INTO courses(user_id,title,schedule,address,teacher,price,pay_period,pay_day,start_date,remind_days,responsible_id)
      VALUES(?,?,?,?,?,?,?,?,?,?,?)`, U.aliya, 'Английский язык', [{ weekday: 2, time: '16:00' }, { weekday: 4, time: '16:00' }], 'Language School, ул. Абая 40', 'Мадина Сериковна', 25000, 'monthly', Math.min(payDay, 28), L.addMonths(L.monthStart(t0), -2), 3, U.aigerim));
    const c2 = id(run(`INSERT INTO courses(user_id,title,schedule,address,teacher,price,pay_period,pay_day,start_date,remind_days,responsible_id)
      VALUES(?,?,?,?,?,?,?,?,?,?,?)`, U.arman, 'Футбол', [{ weekday: 1, time: '17:30' }, { weekday: 3, time: '17:30' }, { weekday: 5, time: '17:30' }], 'Стадион «Кайрат»', 'Тренер Асхат', 15000, 'monthly', 5, L.addMonths(L.monthStart(t0), -3), 3, U.erlan));
    const c3 = id(run(`INSERT INTO courses(user_id,title,schedule,address,teacher,price,pay_period,pay_day,start_date,remind_days,responsible_id)
      VALUES(?,?,?,?,?,?,?,?,?,?,?)`, U.daniyar, 'Курсы вождения', [{ weekday: 6, time: '10:00' }], 'Автошкола «Драйв»', '', 120000, 'course', 1, L.addDays(t0, 10), 3, U.daniyar));
    void c1; void c2; void c3;
    run("INSERT INTO expenses(amount,category,tag,date,paid_by,for_user_id,note,created_by) VALUES(?,?,?,?,?,?,?,?)", 18500, 'study', 'Учебники', L.addDays(t0, -3), U.erlan, U.arman, 'Учебники за 9 класс', U.erlan);

    // Траты на питание
    run("INSERT INTO expenses(amount,category,tag,date,store_id,paid_by,created_by) VALUES(?,?,?,?,?,?,?)", 14800, 'food', 'Мясо', w, S.bazar, U.erlan, U.erlan);
    run("INSERT INTO expenses(amount,category,tag,date,store_id,paid_by,created_by) VALUES(?,?,?,?,?,?,?)", 9200, 'food', 'Молочное', L.addDays(w, 1), S.magnum, U.aigerim, U.aigerim);

    // Врачи
    run(`INSERT INTO visits(user_id,doctor,specialty,clinic,address,datetime,purpose,repeat_months) VALUES(?,?,?,?,?,?,?,?)`,
      U.arman, 'Ахметов Б. К.', 'Стоматолог', 'Дентал Плюс', 'ул. Сейфуллина, 18', `${L.addDays(t0, 2)} 10:30`, 'Плановый осмотр', 6);
    const v2 = id(run(`INSERT INTO visits(user_id,doctor,specialty,clinic,address,datetime,purpose,conclusion) VALUES(?,?,?,?,?,?,?,?)`,
      U.aliya, 'Иванова Е. П.', 'Педиатр', 'Детская поликлиника №2', 'ул. Толе би, 7', `${L.addDays(t0, -10)} 09:00`, 'Кашель, слабость', 'ОРВИ, выздоровление. Нехватка витамина D.'));
    run("INSERT INTO checks(kind,ref_id,period,user_id,at) VALUES('visit',?,'once',?,?)", v2, U.aigerim, new Date(Date.now() - 10 * 86400000).toISOString());
    run('INSERT INTO recommendations(visit_id,type,text,days) VALUES(?,?,?,?)', v2, 'medicine', 'Пить витамин D 1000 МЕ утром', 30);
    run('INSERT INTO recommendations(visit_id,type,text,products) VALUES(?,?,?,?)', v2, 'diet', 'Исключить сладкое и газировку на 2 недели', 'газировка');
    run("INSERT INTO restrictions(user_id,product,kind,note,source) VALUES(?,?,?,?,?)", U.aliya, 'газировка', 'forbidden', 'Рекомендация врача: Педиатр', 'rec:2');
    run(`INSERT INTO visits(user_id,doctor,specialty,clinic,address,datetime,purpose) VALUES(?,?,?,?,?,?,?)`,
      U.erlan, '', 'Терапевт', 'Городская поликлиника №1', 'пр. Республики, 20', `${L.addDays(t0, 6)} 18:00`, 'Ежегодный медосмотр');
  });
  L.syncAllPayments();
  if (demo) { // прошлые оплаты демо-курсов считаем внесёнными
    const admin = require('./db').get("SELECT id FROM users WHERE role='admin'").id;
    for (const p of require('./db').all('SELECT id, due_date FROM payments WHERE due_date < ?', L.today()))
      run("INSERT OR IGNORE INTO checks(kind,ref_id,period,user_id,at) VALUES('payment',?,'once',?,?)", p.id, admin, p.due_date + 'T05:00:00.000Z');
  }
  console.log(`[seed] Созданы 5 пользователей (пароль: ${INITIAL_PASSWORD})${process.env.SEED_DEMO === '0' ? '' : ' и демо-данные'}`);
}

module.exports = { seed, INITIAL_PASSWORD };
