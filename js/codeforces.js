/* Задачи и лесенки из папки data, связь с Codeforces и сохранённые отметки. */

const PROBLEMS = new Map(PROBLEM_LIST.trim().split('\n').map(line => {
  const [, id, contest, index, rating, name] = line.match(/^((\d+)([A-Z]\d?)) (\d+) (.+)$/);
  return [id, { id, contest: Number(contest), index, rating: Number(rating), name }];
}));

const STUDENTS = Object.entries(LADDERS).map(([handle, list]) => {
  const tasks = [];
  const steps = list.map((ids, i) => {
    const chosen = ids.split(' ').map(id => PROBLEMS.get(id));
    const level = chosen.reduce((sum, t) => sum + t.rating, 0) / chosen.length;     // средняя сложность ступени
    const own = chosen.map((t, k) => ({ ...t, step: i + 1, n: tasks.length + k + 1, level }));
    tasks.push(...own);
    return { n: i + 1, tasks: own };
  });
  return { handle, steps, tasks };
});

const theoryOf = task => THEORY.filter(([, , ids]) => ids.split(' ').includes(task.id));

const problemUrl = t => `https://codeforces.com/problemset/problem/${t.contest}/${t.index}?locale=ru`;
const editorialUrl = t => EDITORIALS[t.contest] ? `https://codeforces.com/blog/entry/${EDITORIALS[t.contest]}?locale=ru` : '';

/* ---------- Память браузера ---------- */

const spare = {};       // если память недоступна, страница работает до закрытия вкладки
const store = {
  get(key) { try { return JSON.parse(localStorage.getItem(key)); } catch (e) { return spare[key] || null; } },
  set(key, value) { spare[key] = value; try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* хватит spare */ } },
};

/* ---------- Запросы к Codeforces ---------- */

const API = 'https://codeforces.com/api/';
const GAP = 2100;                       // Codeforces разрешает один запрос в две секунды
const sleep = ms => new Promise(done => setTimeout(done, ms));
let queue = Promise.resolve(), lastCall = 0;

async function getJson(url) {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), 40000);
  try { return await (await fetch(url, { signal: stop.signal })).json(); }
  finally { clearTimeout(timer); }
}

/* Запросы идут строго по одному. Лимит и обрывы связи повторяются, ошибка в хэндле нет. */
function cf(method, params) {
  const url = API + method + '?' + new URLSearchParams({ ...params, lang: 'ru' });
  const job = async () => {
    for (let attempt = 1; ; attempt++) {
      await sleep(Math.max(0, lastCall + GAP - Date.now()));
      lastCall = Date.now();
      let data = null;
      try { data = await getJson(url); } catch (e) { /* повторим ниже */ }
      if (data && data.status === 'OK') return data.result;
      const comment = data ? data.comment || '' : '';
      const temporary = !data || /limit|unavailable|temporar/i.test(comment);
      if (!temporary) {
        const unknown = /not found/i.test(comment);
        throw Object.assign(new Error(unknown ? 'Codeforces не знает такого хэндла' : 'Codeforces ответил: ' + comment), { unknown });
      }
      if (attempt >= 4) throw new Error('Codeforces сейчас не отвечает');
      await sleep(1000 * attempt + Math.random() * 1500);
    }
  };
  const run = queue.then(job);
  queue = run.catch(() => {});
  return run;
}

/* ---------- Смена хэндла ---------- */

/* Ученик записан под хэндлом, с которым собрана лесенка. Если он сменил хэндл,
   user.info по старому возвращает нынешний, поэтому таблицу лесенок править не нужно. */
const names = store.get('ladder-names') || {};              // { записанный хэндл: нынешний }
const nameOf = student => names[student.handle] || student.handle;

async function updateNames() {
  const users = await cf('user.info', { handles: STUDENTS.map(s => s.handle).join(';'), checkHistoricHandles: true });
  STUDENTS.forEach((s, i) => { names[s.handle] = users[i].handle; });
  store.set('ladder-names', names);
}

async function submissionsOf(student, count) {
  const ask = () => cf('user.status', { handle: nameOf(student), from: 1, count });
  try { return await ask(); }
  catch (e) {
    const before = nameOf(student);
    if (e.unknown) await updateNames();
    if (nameOf(student) === before) throw e;
    return ask();
  }
}

/* ---------- Что решено ---------- */

/* Одна задача бывает в соседних раундах Div. 1 и Div. 2 под разными номерами: узнаём её по названию. */
const plain = name => name.toLowerCase().replace(/ё/g, 'е').replace(/[^a-zа-я0-9]+/g, '');
const BY_NAME = new Map();
for (const p of PROBLEMS.values()) BY_NAME.set(plain(p.name), [...(BY_NAME.get(plain(p.name)) || []), p]);
function findProblem(p) {
  const id = p.contestId + p.index;
  const twins = (BY_NAME.get(plain(p.name)) || []).filter(t => Math.abs(t.contest - p.contestId) <= 3).map(t => t.id);
  return [...new Set(PROBLEMS.has(id) ? [id, ...twins] : twins)];
}

const progressKey = student => 'ladder-solved:' + student.handle.toLowerCase();
function readProgress(student) {
  const saved = store.get(progressKey(student));
  return saved && saved.size === PROBLEMS.size ? saved : null;
}

function addSubmissions(progress, submissions) {
  for (const s of [...submissions].sort((a, b) => a.id - b.id)) {
    if (s.id <= progress.lastId) continue;
    /* Свежая посылка ещё проверяется: прочитаем в следующий раз. Старые без вердикта так и останутся, их пропускаем. */
    const pending = !s.verdict || s.verdict === 'TESTING';
    if (pending && Date.now() / 1000 - s.creationTimeSeconds < 3600) break;
    progress.lastId = s.id;
    progress.lastSeen = s.creationTimeSeconds;
    if (pending) continue;
    for (const id of findProblem(s.problem)) {
      if (progress.solved[id]) continue;
      if (s.verdict === 'OK') progress.solved[id] = s.creationTimeSeconds;
      else if (!['COMPILATION_ERROR', 'SKIPPED'].includes(s.verdict)) progress.tries[id] = (progress.tries[id] || 0) + 1;
    }
  }
  return progress;
}

async function refreshProgress(student) {
  const progress = readProgress(student) || { size: PROBLEMS.size, lastId: 0, lastSeen: 0, solved: {}, tries: {} };
  let list = await submissionsOf(student, progress.lastId ? 100 : 10000);
  if (progress.lastId && list.length === 100 && list[99].id > progress.lastId) list = await submissionsOf(student, 10000);
  addSubmissions(progress, list);
  progress.updated = Date.now();
  store.set(progressKey(student), progress);
  return progress;
}

/* ---------- Таймер и открытые подсказки ---------- */

const LONGEST = 3 * 3600e3;             // забытый таймер останавливается сам
const workKey = student => 'ladder-work:' + student.handle.toLowerCase();
const readWork = student => store.get(workKey(student)) || { current: '', tasks: {} };
const saveWork = (student, work) => store.set(workKey(student), work);
const waitsOf = task => WAITS.find(([to]) => task.level <= to).slice(1).map(m => m * 60e3);
const entryOf = (work, id) => (work.tasks[id] = work.tasks[id] || { ms: 0, since: 0, open: 0 });
const spentOn = (entry, now = Date.now()) => Math.min(LONGEST, entry.ms + (entry.since ? Math.max(0, now - entry.since) : 0));

function pause(entry, now = Date.now()) {
  entry.ms = spentOn(entry, now);
  entry.since = 0;
}
function start(work, id) {
  Object.values(work.tasks).forEach(e => e.since && pause(e));     // одновременно идёт только один таймер
  entryOf(work, id).since = Date.now();
}
