'use strict';
// База данных «Гнездо»: встроенный SQLite из Node.js (node:sqlite), без внешних зависимостей.
const path = require('node:path');
const fs = require('node:fs');
const { DatabaseSync } = require('node:sqlite');

const DATA_DIR = process.env.GNEZDO_DATA || path.join(__dirname, '..', 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });
const DB_PATH = path.join(DATA_DIR, 'gnezdo.db');

const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

db.exec(`
CREATE TABLE IF NOT EXISTS users(
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, login TEXT UNIQUE NOT NULL, pass_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'member', color TEXT DEFAULT '#c27c3a',
  is_student INTEGER DEFAULT 0, can_edit_menu INTEGER DEFAULT 0, hide_medical INTEGER DEFAULT 0,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS tasks(
  id INTEGER PRIMARY KEY, section TEXT NOT NULL, subsection TEXT, zone TEXT,
  title TEXT NOT NULL, description TEXT,
  assignee_id INTEGER, rotation TEXT,
  due_date TEXT, due_time TEXT, end_date TEXT,
  repeat TEXT NOT NULL DEFAULT 'none', repeat_days TEXT,
  status TEXT NOT NULL DEFAULT 'active', created_by INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP, source TEXT);
CREATE TABLE IF NOT EXISTS checks(
  kind TEXT NOT NULL, ref_id INTEGER NOT NULL, period TEXT NOT NULL,
  user_id INTEGER NOT NULL, at TEXT NOT NULL, PRIMARY KEY(kind, ref_id, period));
CREATE TABLE IF NOT EXISTS restrictions(
  id INTEGER PRIMARY KEY, user_id INTEGER, product TEXT NOT NULL, kind TEXT NOT NULL, note TEXT, source TEXT DEFAULT 'manual');
CREATE TABLE IF NOT EXISTS stores(id INTEGER PRIMARY KEY, name TEXT NOT NULL, address TEXT, notes TEXT);
CREATE TABLE IF NOT EXISTS products(id INTEGER PRIMARY KEY, name TEXT NOT NULL, category TEXT, unit TEXT, price REAL, store_id INTEGER);
CREATE TABLE IF NOT EXISTS dishes(id INTEGER PRIMARY KEY, name TEXT NOT NULL, ingredients TEXT DEFAULT '[]', recipe TEXT, link TEXT);
CREATE TABLE IF NOT EXISTS menu(
  id INTEGER PRIMARY KEY, date TEXT NOT NULL, meal TEXT NOT NULL, dish_id INTEGER, cook_id INTEGER, subs TEXT DEFAULT '[]',
  UNIQUE(date, meal));
CREATE TABLE IF NOT EXISTS menu_templates(id INTEGER PRIMARY KEY, name TEXT NOT NULL, data TEXT DEFAULT '[]');
CREATE TABLE IF NOT EXISTS events(
  id INTEGER PRIMARY KEY, date TEXT NOT NULL, title TEXT NOT NULL, kind TEXT DEFAULT 'holiday',
  guests INTEGER DEFAULT 0, dishes TEXT DEFAULT '[]', notes TEXT, responsible_id INTEGER);
CREATE TABLE IF NOT EXISTS shopping(
  id INTEGER PRIMARY KEY, week TEXT NOT NULL, name TEXT NOT NULL, qty REAL, unit TEXT, category TEXT,
  price REAL, store_id INTEGER, source TEXT DEFAULT 'manual', event_id INTEGER, note TEXT);
CREATE TABLE IF NOT EXISTS expenses(
  id INTEGER PRIMARY KEY, amount REAL NOT NULL, category TEXT NOT NULL DEFAULT 'food', tag TEXT,
  date TEXT NOT NULL, store_id INTEGER, paid_by INTEGER, for_user_id INTEGER, note TEXT, created_by INTEGER);
CREATE TABLE IF NOT EXISTS lessons(
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, weekday INTEGER NOT NULL, time_start TEXT, time_end TEXT,
  subject TEXT NOT NULL, room TEXT, parity TEXT DEFAULT 'all');
CREATE TABLE IF NOT EXISTS courses(
  id INTEGER PRIMARY KEY, user_id INTEGER, title TEXT NOT NULL, schedule TEXT DEFAULT '[]', address TEXT, teacher TEXT,
  price REAL DEFAULT 0, pay_period TEXT DEFAULT 'monthly', pay_day INTEGER DEFAULT 1, start_date TEXT, end_date TEXT,
  remind_days INTEGER DEFAULT 3, responsible_id INTEGER);
CREATE TABLE IF NOT EXISTS payments(
  id INTEGER PRIMARY KEY, course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  due_date TEXT NOT NULL, amount REAL NOT NULL, note TEXT, UNIQUE(course_id, due_date));
CREATE TABLE IF NOT EXISTS visits(
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, doctor TEXT, specialty TEXT, clinic TEXT, address TEXT,
  datetime TEXT NOT NULL, purpose TEXT, conclusion TEXT, repeat_months INTEGER, remind_before TEXT DEFAULT '24,2',
  suggested INTEGER DEFAULT 0, prev_visit_id INTEGER);
CREATE TABLE IF NOT EXISTS recommendations(
  id INTEGER PRIMARY KEY, visit_id INTEGER NOT NULL REFERENCES visits(id) ON DELETE CASCADE,
  type TEXT NOT NULL DEFAULT 'medicine', text TEXT NOT NULL, days INTEGER, products TEXT, task_id INTEGER);
CREATE TABLE IF NOT EXISTS files(
  id INTEGER PRIMARY KEY, owner_kind TEXT NOT NULL, owner_id INTEGER NOT NULL, name TEXT, mime TEXT, size INTEGER,
  data BLOB, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS notifications(
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, key TEXT NOT NULL, type TEXT, text TEXT NOT NULL, link TEXT,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP, read INTEGER DEFAULT 0, UNIQUE(user_id, key));
CREATE INDEX IF NOT EXISTS idx_checks_user ON checks(user_id, at);
CREATE INDEX IF NOT EXISTS idx_notif_user ON notifications(user_id, read);
`);

// SQLite в Node не принимает undefined и boolean — приводим значения.
function clean(v) {
  if (v === undefined) return null;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (v !== null && typeof v === 'object' && !(v instanceof Uint8Array)) return JSON.stringify(v);
  return v;
}
const cache = new Map();
function stmt(sql) {
  let s = cache.get(sql);
  if (!s) { s = db.prepare(sql); cache.set(sql, s); }
  return s;
}
const all = (sql, ...p) => stmt(sql).all(...p.map(clean));
const get = (sql, ...p) => stmt(sql).get(...p.map(clean));
const run = (sql, ...p) => stmt(sql).run(...p.map(clean));

function tx(fn) {
  db.exec('BEGIN');
  try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
}

const DEFAULT_SETTINGS = {
  portions: '5',
  budget_food_week: '60000',
  budget_food_month: '250000',
  budget_study_month: '120000',
  budget_study_year: '1300000',
  notify_morning: '08:00',
  notify_evening: '21:00',
  currency: '₸',
};
for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) run('INSERT OR IGNORE INTO settings(key,value) VALUES(?,?)', k, v);

function settings() {
  const o = {};
  for (const r of all('SELECT key, value FROM settings')) o[r.key] = r.value;
  return o;
}

// Ежедневная резервная копия (VACUUM INTO), храним последние 14.
function backup() {
  const dir = path.join(DATA_DIR, 'backups');
  fs.mkdirSync(dir, { recursive: true });
  const name = `gnezdo-${new Date().toISOString().slice(0, 10)}.db`;
  const target = path.join(dir, name);
  if (fs.existsSync(target)) return;
  db.exec(`VACUUM INTO '${target.replace(/'/g, "''")}'`);
  const files = fs.readdirSync(dir).filter(f => f.endsWith('.db')).sort();
  while (files.length > 14) fs.unlinkSync(path.join(dir, files.shift()));
  console.log('[backup]', target);
}

module.exports = { db, all, get, run, tx, settings, backup, DB_PATH, DATA_DIR };
