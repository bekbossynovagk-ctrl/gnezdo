// Собирает «Гнездо» в одну HTML-страницу для артефакта claude.ai: стили и все модули — внутрь страницы.
// Запуск: node artifact/build.mjs  →  artifact/dist/gnezdo.html
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const P = (...a) => path.join(ROOT, ...a);
const MODULES = [ // порядок важен: модуль идёт после тех, что он импортирует
  ['core', 'public/js/core.js'], ['tasks', 'public/js/views/tasks.js'], ['food', 'public/js/views/food.js'],
  ['dashboard', 'public/js/views/dashboard.js'], ['home', 'public/js/views/home.js'], ['study', 'public/js/views/study.js'],
  ['doctors', 'public/js/views/doctors.js'], ['profile', 'public/js/views/profile.js'], ['app', 'public/js/app.js'],
  ['backend', 'artifact/backend.js'], ['seed', 'artifact/seed.js'], ['main', 'artifact/main.js'],
];
const modName = spec => path.basename(spec, '.js');

function transform(name, src) {
  const exported = new Set();
  let out = src.replace(/^import\s+\*\s+as\s+(\w+)\s+from\s+'([^']+)';?$/gm, (_, id, spec) => `const ${id} = __m.${modName(spec)};`);
  out = out.replace(/^import\s+\{([^}]+)\}\s+from\s+'([^']+)';?$/gm, (_, names, spec) =>
    `const { ${names.split(',').map(s => s.trim()).filter(Boolean).map(s => s.replace(/\s+as\s+/, ': ')).join(', ')} } = __m.${modName(spec)};`);
  out = out.replace(/^export\s+\{([^}]+)\};?$/gm, (_, names) => { names.split(',').map(s => s.trim()).filter(Boolean).forEach(n => exported.add(n)); return ''; });
  out = out.replace(/^export\s+(async\s+function|function|const|let|class)\s+(\w+)/gm, (_, kw, id) => { exported.add(id); return `${kw} ${id}`; });
  if (/^\s*(import|export)\s/m.test(out)) throw new Error(`Не удалось преобразовать import/export в ${name}`);
  return `__m.${name} = (() => {\n${out}\nreturn { ${[...exported].join(', ')} };\n})();\n`;
}

const js = 'const __m = {};\n' + MODULES.map(([n, f]) => transform(n, fs.readFileSync(P(f), 'utf8'))).join('\n');
const css = fs.readFileSync(P('public/styles.css'), 'utf8') + '\n' + fs.readFileSync(P('artifact/artifact.css'), 'utf8');
const logo = 'data:image/svg+xml;base64,' + Buffer.from(fs.readFileSync(P('public/icon.svg'), 'utf8')).toString('base64');

const html = `<title>Гнездо</title>
<meta name="claude:viewport-fit-sides" content="cover">
<meta name="description" content="Семейный сайт: меню и покупки, домашние дела, учёба и врачи">
<style>
${css}
</style>
<div id="app"><div class="boot">Загрузка…</div></div>
<script>window.GNEZDO_EMBED = true; window.GNEZDO_URL = "https://claude.ai/artifact/X36vZEE9e7UTM4oKgzDqcp"; window.GNEZDO_LOGO = ${JSON.stringify(logo)};</script>
<script>
(() => {
${js.replace(/<\/script/gi, '<\\/script')}
})();
</script>
`;
fs.mkdirSync(P('artifact/dist'), { recursive: true });
fs.writeFileSync(P('artifact/dist/gnezdo.html'), html);
console.log('artifact/dist/gnezdo.html', Math.round(html.length / 1024), 'KB');

// Та же страница для GitHub Pages: полноценный документ в docs/index.html.
const page = `<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#e2402c">
<link rel="icon" href="icon.svg" type="image/svg+xml">
</head>
<body>
${html}</body>
</html>
`;
fs.mkdirSync(P('docs'), { recursive: true });
fs.writeFileSync(P('docs/index.html'), page);
fs.copyFileSync(P('public/icon.svg'), P('docs/icon.svg'));
fs.writeFileSync(P('docs/.nojekyll'), '');
console.log('docs/index.html', Math.round(page.length / 1024), 'KB');
