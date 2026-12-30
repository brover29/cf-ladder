/* Экраны: вход по хэндлу, лесенка ученика, сводка для ментора (#mentor). */

const MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
const TONES = [[900, 'y'], [1100, 'o'], [1300, 'p'], [1500, 'g'], [1700, 'b'], [1900, 'v'], [9999, 'r']];
const HINT_NAMES = ['Подсказка 1', 'Подсказка 2', 'Решение'];
const STUCK = 4;                        // с такого числа неудачных попыток ментор видит, что ученик застрял

const root = document.getElementById('app');
const $ = selector => root.querySelector(selector);
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const plural = (n, one, few, many) => {
  const a = n % 10, b = n % 100;
  return n + ' ' + (a === 1 && b !== 11 ? one : a > 1 && a < 5 && (b < 12 || b > 14) ? few : many);
};
const attempts = n => plural(n, 'попытка', 'попытки', 'попыток');
const minutes = n => plural(n, 'минуту', 'минуты', 'минут');
const dayMonth = seconds => { const d = new Date(seconds * 1000); return `${d.getDate()} ${MONTHS[d.getMonth()]}`; };
const clock = ms => new Date(ms).toLocaleTimeString('ru', { hour: '2-digit', minute: '2-digit' });
const two = n => String(n).padStart(2, '0');
const digits = ms => { const s = Math.floor(ms / 1000), h = Math.floor(s / 3600); return (h ? h + ':' + two(Math.floor(s / 60) % 60) : Math.floor(s / 60)) + ':' + two(s % 60); };
const rich = s => esc(s).replace(/`([^`]+)`/g, '<code>$1</code>');
const link = (url, text, cls = '') => `<a ${cls ? `class="${cls}" ` : ''}href="${url}" target="_blank" rel="noopener">${text}</a>`;
const findStudent = h => STUDENTS.find(s => [s.handle, nameOf(s)].some(x => x.toLowerCase() === h.toLowerCase()));

/* ---------- Шарики: цвет показывает сложность, заполнение показывает результат ---------- */

function balloon(rating, state, extra = '') {
  const tone = TONES.find(([to]) => rating <= to)[1];
  return `<svg class="ball ${state} tone-${tone}" ${extra} viewBox="0 0 24 36" aria-hidden="true">
    <path class="string" d="M12 27c0 3-2.500 3.500 0 8"/><path class="skin" d="M12 23.500l-2.300 3.700h4.600z"/>
    <path class="skin" d="M12 1.500c5.700 0 9.500 4.200 9.500 9.700 0 5.900-4.500 10.700-9.500 12.800-5-2.100-9.500-6.900-9.500-12.800 0-5.500 3.800-9.700 9.500-9.700z"/></svg>`;
}

const shown = new Set();
function cloud(done) {
  if (!done.length) return '<p class="cloud empty">За каждую решённую задачу здесь взлетит шарик. Чем сложнее задача, тем он больше.</p>';
  const shrink = done.length > 60 ? 0.75 : 1;
  return `<div class="cloud">${done.map((t, i) => {
    const x = (i * 0.618 + (t.contest % 17) / 90) % 1, y = (i * 0.4142 + (t.contest % 11) / 40) % 1;   // ровно по небу, всегда на том же месте
    const size = (30 + (t.rating - 800) / 28) * shrink;
    const fresh = shown.has(t.id) ? '' : ' fresh';
    shown.add(t.id);
    return balloon(t.rating, 'done' + fresh, `style="left:${(x * 90).toFixed(1)}%;top:${(y * 72).toFixed(1)}%;width:${size.toFixed(0)}px"`);
  }).join('')}</div>`;
}

/* ---------- Вход ---------- */

function renderLogin(message = '') {
  document.title = 'Лесенка';
  const demo = [[1000, 16, 14], [800, 58, 4], [1400, 78, 28], [1200, 38, 34], [1600, 56, 56], [1800, 8, 54], [2000, 80, 66]];
  root.innerHTML = `<header class="sky login"><div class="wrap">
    <div class="intro"><h1>Лесенка</h1>
      <p class="lead">120 задач Codeforces, подобранных под тебя. Темы идут вперемешку: чем решать, догадайся сам. Решённые отметятся сами, а если застрял, по таймеру откроются подсказки.</p>
      <form id="enter"><label for="handle">Хэндл на Codeforces</label>
        <div class="field"><input id="handle" autocomplete="username" autocapitalize="off" spellcheck="false" required><button>Начать</button></div>
        <p class="error" role="alert">${message}</p></form></div>
    <div class="cloud big">${demo.map(([r, x, y]) => balloon(r, 'done fresh', `style="left:${x}%;top:${y}%;width:${13 + (r - 800) / 200}%"`)).join('')}</div>
  </div></header>`;
  $('#enter').onsubmit = e => { e.preventDefault(); enter($('#handle').value.trim()); };
}

async function enter(text) {
  const address = location.hash;
  let student = findStudent(text);
  if (!student) {                                           // вдруг это новый хэндл кого-то из списка
    $('.error').textContent = 'Проверяю хэндл…';
    let answer = `Хэндла «${esc(text)}» нет в списке группы. Проверь написание или напиши ментору.`;
    try { await updateNames(); } catch (e) { if (!e.unknown) answer = `${esc(e.message)}. Попробуй ещё раз.`; }
    if (location.hash !== address || view) return;          // пока ждали ответа, открыли другой экран
    student = findStudent(text);
    if (!student) return renderLogin(answer);
  }
  store.set('ladder-me', student.handle);
  location.hash = student.handle;
}

/* ---------- Лесенка ---------- */

let view = null;                        // что открыто сейчас: { student, work, progress, task, note }
const openSteps = new Set();

const solvedAt = task => view.progress && view.progress.solved[task.id];
const triesOf = task => (view.progress && view.progress.tries[task.id]) || 0;
/* Сложность не видна заранее, чтобы не настраивала на лёгкую или трудную задачу. */
const known = task => SHOW_RATING || solvedAt(task) || (view.work.tasks[task.id] || {}).open === HINT_NAMES.length;
const label = task => task.id + (known(task) ? `, сложность ${task.rating}` : '');
function nextAfter(task) {
  const { tasks } = view.student;
  const order = [...tasks.slice(task.n), ...tasks.slice(0, task.n - 1)];
  return order.find(t => !solvedAt(t)) || null;
}

function openTask(student, id) {
  const work = readWork(student), progress = readProgress(student);
  view = { student, work, progress, note: '' };
  const last = student.tasks.find(t => t.id === work.current);
  view.task = student.tasks.find(t => t.id.toLowerCase() === id) || (last && !solvedAt(last) ? last : null)
    || student.tasks.find(t => !solvedAt(t)) || student.tasks[student.tasks.length - 1];
  if (work.current !== view.task.id) { work.current = view.task.id; saveWork(student, work); }
}

function hintState(i, spent, entry, done) {
  if (entry.open > i) return 'open';
  if (done) return 'ready';             // после решения можно сразу сравнить с разбором
  if (spent < waitsOf(view.task)[i]) return 'wait';
  return i === entry.open ? 'ready' : 'after';
}

function hintRow(i, state) {
  const { task } = view;
  let body = '';
  if (state === 'open') {
    body = `<p class="text">${rich(HINTS[task.id][i])}</p>`;
    if (i === 2) {
      const links = theoryOf(task).map(([name, url]) => link(url, 'Теория: ' + esc(name)));
      if (editorialUrl(task)) links.unshift(link(editorialUrl(task), 'Разбор на Codeforces'));
      if (links.length) body += `<p class="links">${links.join('')}</p>`;
    }
  } else if (state === 'ready') body = `<button class="small" data-open="${i}">Открыть</button>`;
  else if (state === 'after') body = `<p class="when">сначала открой подсказку ${i}</p>`;
  else body = '<p class="when"></p>';
  return `<li class="${state}"><h3>${HINT_NAMES[i]}</h3>${body}</li>`;
}

function renderCard() {
  const { task, work, student } = view;
  const entry = entryOf(work, task.id), done = solvedAt(task), tries = triesOf(task), next = nextAfter(task);
  const spent = spentOn(entry), states = HINT_NAMES.map((_, i) => hintState(i, spent, entry, done));
  const nextButton = next ? `<button class="${done ? '' : 'ghost'}" id="next">Следующая задача</button>` : '';
  view.states = states.join();
  $('#card').innerHTML = `
    <p class="place">Задача ${task.n} из ${student.tasks.length}</p>
    <h2>${link(problemUrl(task), esc(task.name))}</h2>
    <p class="meta">${label(task)}${tries && !done ? `<span class="bad">${attempts(tries)}</span>` : ''}</p>
    ${done ? `<p class="good won">Решена ${dayMonth(done)}${spent >= 60e3 ? ` за ${minutes(Math.round(spent / 60e3))}` : ''}</p>${next ? '' : '<p>Все задачи лесенки решены. Покажи ментору!</p>'}
      <div class="buttons">${nextButton}</div>`
    : `<div class="buttons">${link(problemUrl(task), 'Решать на Codeforces', 'button')}${nextButton}</div>
      <div class="timer"><output id="clock" class="${entry.since ? 'run' : ''}">${digits(spent)}</output>
        <button class="ghost small" id="toggle">${entry.since ? 'Пауза' : spent ? 'Продолжить' : 'Запустить таймер'}</button></div>
      <p class="tip">${entry.since || spent ? 'Решил? Отметка появится сама. <button class="plain" id="check">Проверить сейчас</button>' : 'Сначала думай сам: подсказки откроются по таймеру. Он запустится, когда откроешь задачу.'}</p>`}
    <div class="hints"><span class="rail"><b></b></span><ol>${states.map((s, i) => hintRow(i, s)).join('')}</ol></div>`;

  const run = on => { on ? start(work, task.id) : pause(entry); saveWork(student, work); renderCard(); renderStep(task.step); };
  if (next) $('#next').onclick = () => { if (entry.since) { pause(entry); saveWork(student, work); } go(next); };
  if (!done) {
    $('#card .button').onclick = () => { if (!entry.since) setTimeout(() => run(true), 0); };
    $('#toggle').onclick = () => run(!entry.since);
    if ($('#check')) $('#check').onclick = () => check(true);
  }
  $('#card').querySelectorAll('[data-open]').forEach(b => {
    b.onclick = () => { entry.open = Number(b.dataset.open) + 1; saveWork(student, work); renderCard(); renderStep(task.step); };
  });
  tick();
}

/* Раз в секунду меняются только часы, полоска и надписи «через…». */
function tick() {
  if (!view || !$('#card')) return;
  const { task, work } = view, entry = entryOf(work, task.id), done = solvedAt(task), spent = spentOn(entry), waits = waitsOf(task);
  if (entry.since && spent >= LONGEST) { pause(entry); saveWork(view.student, work); return renderCard(); }
  const states = HINT_NAMES.map((_, i) => hintState(i, spent, entry, done));
  if (states.join() !== view.states) return renderCard();

  const rows = [...root.querySelectorAll('.hints li')];
  rows.forEach((li, i) => {
    const when = li.querySelector('.when');
    if (states[i] === 'wait') when.textContent = entry.since ? 'через ' + digits(waits[i] - spent + 999) : `через ${minutes(Math.ceil((waits[i] - spent) / 60e3))}`;
  });
  /* Полоска тянется от часов к той подсказке, которую ждём. */
  const spots = [0, ...rows.map(li => li.offsetTop + li.querySelector('h3').offsetTop + li.querySelector('h3').offsetHeight / 2)];
  const from = [0, ...waits];
  let fill = spots[3];
  if (!done) for (let i = 2; i >= 0; i--) if (spent < waits[i]) fill = spots[i] + (spots[i + 1] - spots[i]) * Math.max(0, (spent - from[i]) / (waits[i] - from[i]));
  $('.rail').style.height = spots[3] + 'px';
  $('.rail b').style.height = fill + 'px';
  if (!done && $('#clock')) $('#clock').textContent = digits(spent);
  const fresh = !done && states.includes('ready');
  document.title = entry.since && !done ? `${fresh ? HINT_NAMES[states.indexOf('ready')] + ' готова' : digits(spent)}: ${task.name}` : `${nameOf(view.student)}: лесенка`;
}
setInterval(tick, 1000);

function rung(task) {
  const done = solvedAt(task), tries = triesOf(task), entry = view.work.tasks[task.id];
  const cls = done ? 'done' : tries ? 'tried' : 'todo';
  const text = done ? dayMonth(done) : entry && entry.since ? 'Решаешь сейчас' : tries ? attempts(tries) : '';
  return `<li><a class="task ${cls}${task === view.task ? ' here' : ''}" href="#${esc(view.student.handle)}/${task.id}" ${task === view.task ? 'aria-current="true"' : ''}>
    ${balloon(task.rating, cls)}<span class="name">${esc(task.name)}</span>
    <span class="meta">${label(task)}</span>${text ? `<span class="state">${text}</span>` : ''}</a></li>`;
}

function stepBlock(step) {
  const state = t => solvedAt(t) ? 'done' : triesOf(t) ? 'tried' : 'todo';
  return `<summary><span class="num"><span class="unseen">Ступень </span>${step.n}</span><span class="row">${step.tasks.map(t => balloon(t.rating, state(t))).join('')}</span>
      <span class="count">${step.tasks.filter(solvedAt).length} из ${step.tasks.length}</span></summary>
    <div class="body"><ol class="rungs">${step.tasks.map(rung).join('')}</ol></div>`;
}
function renderStep(n) { const box = $(`details[data-step="${n}"]`); if (box) box.innerHTML = stepBlock(view.student.steps[n - 1]); }

function renderLadder() {
  const { student, task } = view, { tasks, steps } = student;
  const done = tasks.filter(solvedAt).sort((a, b) => solvedAt(a) - solvedAt(b)), step = steps[task.step - 1];
  root.innerHTML = `<header class="sky"><div class="wrap">
      <div class="intro"><h1>${esc(nameOf(student))}</h1>
        <p class="score"><b>${done.length}</b> из ${plural(tasks.length, 'задачи', 'задач', 'задач')}</p>
        <p>Ступень ${step.n} из ${steps.length}</p>
        <button class="plain" id="leave">Другой хэндл</button></div>
      ${cloud(done)}</div></header>
    <main class="wrap two"><div class="left">${tagsNote()}<section id="card" aria-live="off"></section></div>
      <section class="ladder"><h2>Вся лесенка</h2>${steps.map(s => `<details data-step="${s.n}" ${openSteps.has(s.n) ? 'open' : ''}>${stepBlock(s)}</details>`).join('')}</section></main>
    <footer class="wrap"><p id="fresh">${freshNote()}</p><button class="plain" id="reload">Обновить</button></footer>`;
  $('#leave').onclick = () => { store.set('ladder-me', ''); location.hash = ''; };
  if ($('#tags')) $('#tags button').onclick = () => { store.set('ladder-tags', 'hidden'); $('#tags').remove(); };
  $('#reload').onclick = () => check(true);
  root.querySelectorAll('details').forEach(d => { d.ontoggle = () => openSteps[d.open ? 'add' : 'delete'](Number(d.dataset.step)); });
  renderCard();
  stick.disconnect();
  stick.observe($('.left'));
}
/* Карточка едет рядом со списком. Если она выше экрана, останавливаемся на её нижнем краю, иначе конец решения не увидеть. */
const stick = new ResizeObserver(([{ target }]) => { target.style.top = Math.min(0, innerHeight - target.offsetHeight) + 'px'; });
window.addEventListener('resize', () => { const left = $('.left'); if (left) { stick.unobserve(left); stick.observe(left); } });
/* На странице задачи Codeforces сам показывает теги. Просим отключить их один раз. */
const tagsNote = () => store.get('ladder-tags') ? '' : `<section id="tags"><h2>Спрячь теги на Codeforces</h2>
    <p>Они стоят рядом с условием и подсказывают, чем решать. Войди в свой аккаунт, открой ${link('https://codeforces.com/problemset?locale=ru', 'архив задач')} и справа под профилем сними галочку про теги нерешённых задач (Show tags for unsolved problems).</p>
    <button class="small ghost">Готово</button></section>`;
const freshNote = () => view.note || (view.progress ? `Данные Codeforces на ${clock(view.progress.updated)}.` : '');
function say(note) { view.note = note; const box = document.getElementById('fresh'); if (box) box.textContent = freshNote(); }

const go = task => { location.hash = `${view.student.handle}/${task.id}`; };

/* Спрашивает Codeforces, что решено. Время решения берётся из самой посылки. */
let checking = false;
async function check(byHand = false) {
  if (checking || !view) return;
  checking = true;
  const { student } = view, before = view.progress ? { ...view.progress.solved } : null, tries = view.progress ? triesOf(view.task) : 0;
  const button = $('#check');
  if (byHand && button) button.textContent = 'Проверяю…';
  say('Спрашиваю у Codeforces, что решено…');
  let note = '';
  try { await refreshProgress(student); } catch (e) { note = `${e.message}. Показываю последние сохранённые отметки.`; }
  checking = false;
  if (!view || view.student !== student) return;
  view.progress = readProgress(student);
  const news = student.tasks.filter(t => solvedAt(t) && !(before && before[t.id]));
  for (const t of news) {
    const entry = view.work.tasks[t.id];
    if (entry && entry.since) pause(entry, Math.max(entry.since, Math.min(Date.now(), solvedAt(t) * 1000)));
  }
  if (news.length) saveWork(student, view.work);
  const stay = view.task;
  if (!before && news.includes(stay) && stay.id === view.work.current && !view.picked) openTask(student, '');   // первая загрузка: начинаем с нерешённой
  view.note = note;
  if (before && !news.length && triesOf(view.task) === tries) {          // ничего нового: не дёргаем страницу
    if ($('#check')) $('#check').textContent = 'Проверить сейчас';
    return say(note);
  }
  if (!before) { openSteps.clear(); openSteps.add(view.task.step); }
  const y = scrollY;
  renderLadder();
  window.scrollTo(0, y);
}
setInterval(() => {
  const entry = view && view.work.tasks[view.task.id];
  if (entry && entry.since && !document.hidden) check();
}, 60e3);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && view && (!view.progress || Date.now() - view.progress.updated > 10e3)) check();
});

/* ---------- Ментор ---------- */

function ago(seconds) {
  if (!seconds) return 'нет посылок';
  const day = d => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const days = Math.round((day(new Date()) - day(new Date(seconds * 1000))) / 864e5);
  return days <= 0 ? 'сегодня' : days === 1 ? 'вчера' : plural(days, 'день', 'дня', 'дней') + ' назад';
}

const mentorErrors = {};
function mentorRow({ student, progress, done, week, stuck }) {
  const bars = student.steps.map(s => {
    const n = progress ? s.tasks.filter(t => progress.solved[t.id]).length : 0;
    return `<i title="Ступень ${s.n}: ${n} из ${s.tasks.length}"><b style="height:${Math.round(100 * n / s.tasks.length)}%"></b></i>`;
  }).join('');
  const error = mentorErrors[student.handle];
  return `<tr><th scope="row"><a href="#${esc(student.handle)}">${esc(nameOf(student))}</a></th>
    <td data-l="Решено">${error && !progress ? `<span class="bad">${esc(error)}</span>` : progress ? `${done} из ${student.tasks.length}` : 'Загружаю…'}</td>
    <td data-l="Ступени 1–12"><span class="bars">${bars}</span></td>
    <td data-l="За 7 дней">${progress ? `<span class="${week ? 'good' : 'bad'}">${week}</span>` : '–'}</td>
    <td data-l="Последняя посылка">${progress ? ago(progress.lastSeen) : '–'}</td>
    <td data-l="Застрял на">${stuck.length ? stuck.slice(0, 3).map(t => `${link(problemUrl(t), t.id)} (${progress.tries[t.id]})`).join(', ') : '–'}</td></tr>`;
}

function renderMentor(note = '') {
  document.title = 'Группа: лесенка';
  const since = Date.now() / 1000 - 7 * 86400;
  const rows = STUDENTS.map(student => {
    const progress = readProgress(student), solved = student.tasks.filter(t => progress && progress.solved[t.id]);
    return {
      student, progress, done: solved.length, week: solved.filter(t => progress.solved[t.id] > since).length,
      stuck: student.tasks.filter(t => progress && !progress.solved[t.id] && progress.tries[t.id] >= STUCK).sort((a, b) => progress.tries[b.id] - progress.tries[a.id]),
    };
  }).sort((a, b) => b.week - a.week || b.done - a.done);
  root.innerHTML = `<header class="sky slim"><div class="wrap"><div class="intro"><h1>Группа</h1>
      <p class="lead">${plural(rows.length, 'ученик', 'ученика', 'учеников')}. За 7 дней решено задач лесенки: ${rows.reduce((s, r) => s + r.week, 0)}.</p></div></div></header>
    <main class="wrap"><table class="group"><thead><tr><th>Ученик</th><th>Решено</th><th>Ступени 1–12</th><th>За 7 дней</th><th>Последняя посылка</th><th>Застрял на</th></tr></thead>
      <tbody>${rows.map(mentorRow).join('')}</tbody></table>
      <p class="hint">«Застрял» показывает нерешённые задачи, где уже ${attempts(STUCK)} и больше. Число попыток в скобках.</p></main>
    <footer class="wrap"><p id="fresh">${note}</p><button class="plain" id="reload">Обновить</button></footer>`;
  $('#reload').onclick = updateMentor;
}

let mentorRun = 0;
async function updateMentor() {
  const run = ++mentorRun;
  renderMentor('Обновляю…');
  try { await updateNames(); } catch (e) { /* останутся прежние хэндлы */ }
  for (let i = 0; i < STUDENTS.length; i++) {
    if (run !== mentorRun || currentView()[0] !== 'mentor') return;
    renderMentor(`Обновляю: ${i + 1} из ${STUDENTS.length}`);
    try { await refreshProgress(STUDENTS[i]); delete mentorErrors[STUDENTS[i].handle]; }
    catch (e) { mentorErrors[STUDENTS[i].handle] = e.message; }
  }
  if (run === mentorRun && currentView()[0] === 'mentor') renderMentor(`Данные Codeforces на ${clock(Date.now())}.`);
}

/* ---------- Переходы ---------- */

function currentView() { return decodeURIComponent(location.hash.slice(1)).toLowerCase().split('/'); }

function route() {
  const [name, id = ''] = currentView(), previous = view && view.student;
  view = null;
  if (name === 'mentor') { window.scrollTo(0, 0); return updateMentor(); }
  const student = findStudent(name || store.get('ladder-me') || '');
  if (student && !name) return location.replace('#' + student.handle);
  if (!student) {
    window.scrollTo(0, 0);
    renderLogin();
    return name && enter(name);
  }
  openTask(student, id);
  view.picked = Boolean(id);
  if (previous !== student) { openSteps.clear(); shown.clear(); }
  openSteps.add(view.task.step);
  renderLadder();
  const card = $('#card').getBoundingClientRect();
  if (previous !== student) window.scrollTo(0, 0);
  else if (card.top < 0 || card.top > innerHeight * 0.6) window.scrollTo(0, card.top + scrollY - 16);
  if (previous !== student || !view.progress) check();
}

window.addEventListener('hashchange', route);
route();
