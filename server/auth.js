'use strict';
const crypto = require('node:crypto');
const { get, run } = require('./db');

function hashPassword(pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(pw), salt, 64).toString('hex');
  return `scrypt$${salt}$${hash}`;
}
function verifyPassword(pw, stored) {
  const [, salt, hash] = String(stored).split('$');
  if (!salt || !hash) return false;
  const test = crypto.scryptSync(String(pw), salt, 64);
  const ref = Buffer.from(hash, 'hex');
  return ref.length === test.length && crypto.timingSafeEqual(ref, test);
}

const SESSION_DAYS = 60;
function createSession(userId) {
  const token = crypto.randomBytes(32).toString('hex');
  run('INSERT INTO sessions(token,user_id,expires_at) VALUES(?,?,?)', token, userId, Date.now() + SESSION_DAYS * 86400000);
  return token;
}
function userFromToken(token) {
  if (!token) return null;
  const s = get('SELECT * FROM sessions WHERE token=?', token);
  if (!s || s.expires_at < Date.now()) { if (s) run('DELETE FROM sessions WHERE token=?', token); return null; }
  return get('SELECT id,name,login,role,color,is_student,can_edit_menu,hide_medical FROM users WHERE id=?', s.user_id) || null;
}
function destroySession(token) { run('DELETE FROM sessions WHERE token=?', token); }

// Простая защита от перебора паролей: 10 попыток за 15 минут с одного IP.
const attempts = new Map();
function loginAllowed(ip) {
  const now = Date.now();
  const list = (attempts.get(ip) || []).filter(t => now - t < 15 * 60000);
  attempts.set(ip, list);
  return list.length < 10;
}
function loginFailed(ip) { (attempts.get(ip) || attempts.set(ip, []).get(ip)).push(Date.now()); }

module.exports = { hashPassword, verifyPassword, createSession, userFromToken, destroySession, loginAllowed, loginFailed, SESSION_DAYS };
