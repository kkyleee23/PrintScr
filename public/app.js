'use strict';

const STORE = {
  key: 'sf_gemini_key',
  theme: 'ps_theme',
  progress: 'ps_progress',
  owned: 'ps_owned',
  last: 'ps_last',
};

const MAX_FILES = 2;
const READABLE = ['.pdf', '.docx', '.xlsx', '.pptx', '.jpg', '.jpeg', '.png', '.gif', '.webp'];
const OLD_OFFICE = { '.doc': '.docx', '.xls': '.xlsx', '.ppt': '.pptx' };
const IMAGE_MAX_SIDE = 2000;
const IMAGE_MAX_BYTES = 1.5 * 1024 * 1024;
const LETTERS = ['A', 'B', 'C', 'D'];

const $ = id => document.getElementById(id);

const config = {
  hasServerKey: false,
  maxUploadBytes: 4 * 1024 * 1024,
  sharing: false,
  expiryOptions: ['1d', '7d', '30d', 'never'],
};

const state = { files: [], data: null, kind: 'own', tab: 'summary', busy: false };

const storage = {
  get(name) {
    try { return localStorage.getItem(STORE[name]); } catch { return null; }
  },
  set(name, value) {
    try { localStorage.setItem(STORE[name], value); } catch {}
  },
  remove(name) {
    try { localStorage.removeItem(STORE[name]); } catch {}
  },
  json(name, empty) {
    try { return JSON.parse(this.get(name)) || empty; } catch { return empty; }
  },
};

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(props)) {
    if (value === null || value === undefined || value === false) continue;
    if (name === 'text') node.textContent = value;
    else if (name.startsWith('on')) node.addEventListener(name.slice(2), value);
    else if (value === true) node.setAttribute(name, '');
    else node.setAttribute(name, value);
  }
  node.append(...children.filter(Boolean));
  return node;
}

function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'icon');
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  use.setAttribute('href', '#i-' + name);
  svg.append(use);
  return svg;
}

function formatBytes(bytes) {
  if (bytes < 1024 * 1024) return Math.max(1, Math.round(bytes / 1024)) + ' KB';
  return (bytes / (1024 * 1024)).toFixed(1).replace(/\.0$/, '') + ' MB';
}

function plural(count, word) {
  return count + ' ' + word + (count === 1 ? '' : 's');
}

const ownKey = () => storage.get('key') || '';

function showView(name) {
  for (const view of ['home', 'loading', 'study']) $('view-' + view).hidden = view !== name;
  document.body.dataset.view = name;
  window.scrollTo(0, 0);
}

function goHome() {
  showView('home');
  renderLast();
  if (history.state && history.state.view === 'study') history.back();
  else if (location.search) history.replaceState(null, '', '/');
}

function initTheme() {
  const button = $('theme-btn');
  const label = () => {
    const dark = document.documentElement.dataset.theme === 'dark';
    button.setAttribute('aria-label', dark ? 'Switch to light mode' : 'Switch to dark mode');
  };
  button.addEventListener('click', () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    window.setTheme(next);
    storage.set('theme', next);
    label();
  });
  label();
}

async function loadConfig() {
  try {
    const res = await fetch('/api/config');
    if (res.ok) Object.assign(config, await res.json());
  } catch {}
  $('limit-text').textContent = `Up to ${MAX_FILES} files, ${formatBytes(config.maxUploadBytes)} total`;
  $('library-btn').hidden = !config.sharing;
  for (const option of $('share-expiry').options) option.hidden = !config.expiryOptions.includes(option.value);
  renderKeyState();
}

function renderKeyState() {
  const saved = !!ownKey();
  $('key-btn-label').textContent = saved ? 'Key saved' : 'API key';
  $('key-strip-btn').textContent = saved ? 'Change' : 'Add my key';
  $('key-strip-text').textContent = saved
    ? 'Using your own Groq key.'
    : config.hasServerKey
      ? 'Everyone shares one key here, and it has an hourly limit. Your own is free and skips the wait.'
      : 'You need your own Groq key to start. It is free.';
  $('key-intro').textContent = config.hasServerKey
    ? 'You can upload without one. The shared key has an hourly limit for everyone, so your own key is the surer way to study the night before an exam.'
    : 'The shared key is off right now, so you need your own to make a reviewer. It is free and takes about two minutes.';
  $('key-remove').hidden = !saved;
}

function openKeyDialog() {
  $('key-input').value = ownKey();
  $('key-error').hidden = true;
  renderKeyState();
  $('key-dialog').showModal();
}

function initKey() {
  const input = $('key-input');
  const show = $('key-show');

  for (const id of ['key-btn', 'key-strip-btn', 'error-key']) $(id).addEventListener('click', openKeyDialog);

  show.addEventListener('click', () => {
    const reveal = input.type === 'password';
    input.type = reveal ? 'text' : 'password';
    show.textContent = reveal ? 'Hide' : 'Show';
    show.setAttribute('aria-pressed', String(reveal));
  });

  $('key-form').addEventListener('submit', event => {
    event.preventDefault();
    const key = input.value.trim();
    const valid = /^gsk_\S{8,}$/.test(key);
    $('key-error').hidden = valid;
    input.toggleAttribute('aria-invalid', !valid);
    if (!valid) return input.focus();
    storage.set('key', key);
    hideError();
    renderKeyState();
    $('key-dialog').close();
  });

  $('key-remove').addEventListener('click', () => {
    storage.remove('key');
    input.value = '';
    renderKeyState();
    $('key-dialog').close();
  });
}

function initDialogs() {
  for (const dialog of document.querySelectorAll('dialog')) {
    dialog.addEventListener('click', event => {
      if (event.target === dialog) dialog.close();
    });
  }
}

function showError(message, { tip = null, offerKey = false } = {}) {
  $('error-text').textContent = message;
  $('error-tip').replaceChildren(...(tip ? [tip] : []));
  $('error-tip').hidden = !tip;
  $('error-key').hidden = !offerKey;
  $('error').hidden = false;
}

function hideError() {
  $('error').hidden = true;
}

function compressTip() {
  return el('span', {},
    'For a PDF, ',
    el('a', { href: 'https://www.ilovepdf.com/compress_pdf', target: '_blank', rel: 'noopener noreferrer', text: 'iLovePDF can shrink it for free' }),
    '. Then upload the smaller file.');
}

const extensionOf = name => (name.includes('.') ? name.slice(name.lastIndexOf('.')).toLowerCase() : '');

async function prepareImage(file) {
  const ext = extensionOf(file.name);
  const readable = READABLE.includes(ext);
  if (ext === '.gif') return file;
  let bitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    if (readable) return file;
    throw new Error(`This browser cannot open "${file.name}". Save it as a JPG or PNG and try again.`);
  }
  const scale = Math.min(1, IMAGE_MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  if (readable && scale === 1 && file.size <= IMAGE_MAX_BYTES) {
    bitmap.close();
    return file;
  }
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const context = canvas.getContext('2d');
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.85));
  if (!blob) return file;
  const base = file.name.replace(/\.[^.]*$/, '') || 'photo';
  return new File([blob], base + '.jpg', { type: 'image/jpeg' });
}

async function addFiles(list) {
  hideError();
  for (const original of list) {
    if (state.files.length >= MAX_FILES) {
      showError(`You can upload ${MAX_FILES} files at a time. Remove one to add another.`);
      break;
    }
    const ext = extensionOf(original.name);
    if (OLD_OFFICE[ext]) {
      showError(`"${original.name}" is in an older Office format. Open it, save it as ${OLD_OFFICE[ext]}, and upload that.`);
      continue;
    }
    const isImage = original.type.startsWith('image/');
    if (!READABLE.includes(ext) && !isImage) {
      showError(`"${original.name}" is not a file PrintScr can read. Use a PDF, DOCX, PPTX, XLSX or a photo.`);
      continue;
    }
    let file = original;
    if (isImage) {
      try {
        file = await prepareImage(original);
      } catch (err) {
        showError(err.message);
        continue;
      }
    }
    const total = state.files.reduce((sum, item) => sum + item.size, 0) + file.size;
    if (total > config.maxUploadBytes) {
      const what = state.files.length > 0 ? `Together those files are ${formatBytes(total)}` : `"${file.name}" is ${formatBytes(file.size)}`;
      showError(`${what}. The limit is ${formatBytes(config.maxUploadBytes)}.`, { tip: compressTip() });
      continue;
    }
    if (state.files.length < MAX_FILES) state.files.push(file);
  }
  renderFiles();
}

function renderFiles() {
  $('file-list').replaceChildren(...state.files.map((file, index) =>
    el('li', {},
      icon('file'),
      el('span', { class: 'file-name', text: file.name }),
      el('span', { class: 'file-size', text: formatBytes(file.size) }),
      el('button', {
        class: 'icon-btn',
        type: 'button',
        'aria-label': 'Remove ' + file.name,
        onclick: () => {
          state.files.splice(index, 1);
          renderFiles();
        },
      }, icon('close')))));
  $('analyze-btn').disabled = state.files.length === 0;
}

function initUpload() {
  const zone = $('drop-zone');
  const input = $('file-input');

  input.addEventListener('change', async () => {
    const files = [...input.files];
    input.value = '';
    await addFiles(files);
  });

  const overHome = event => document.body.dataset.view === 'home' && event.dataTransfer && [...event.dataTransfer.types].includes('Files');

  document.addEventListener('dragover', event => {
    if (!overHome(event)) return;
    event.preventDefault();
    zone.classList.add('is-over');
  });
  document.addEventListener('dragleave', event => {
    if (!event.relatedTarget) zone.classList.remove('is-over');
  });
  document.addEventListener('drop', event => {
    if (!overHome(event)) return;
    event.preventDefault();
    zone.classList.remove('is-over');
    addFiles([...event.dataTransfer.files]);
  });

  document.addEventListener('paste', event => {
    if (document.body.dataset.view !== 'home' || document.querySelector('dialog[open]')) return;
    const files = [...(event.clipboardData ? event.clipboardData.files : [])];
    if (files.length === 0) return;
    event.preventDefault();
    addFiles(files.map(file => (file.name === 'image.png' ? new File([file], 'screenshot.png', { type: file.type }) : file)));
  });

  $('analyze-btn').addEventListener('click', analyze);
}

function startLoading(text, sub, later) {
  $('loading-text').textContent = text;
  $('loading-sub').textContent = sub;
  showView('loading');
  return later ? setTimeout(() => { $('loading-text').textContent = later; }, 2500) : null;
}

async function analyze() {
  if (state.files.length === 0 || state.busy) return;
  const key = ownKey();
  if (!key && !config.hasServerKey) return openKeyDialog();

  hideError();
  state.busy = true;
  const timer = startLoading('Reading your file', 'This usually takes 10 to 40 seconds.', 'Writing your reviewer');
  const form = new FormData();
  for (const file of state.files) form.append('file', file);

  let failure = null;
  try {
    const res = await fetch('/api/analyze', { method: 'POST', headers: key ? { 'x-api-key': key } : {}, body: form });
    const json = await res.json().catch(() => ({}));
    if (res.ok && json.success) {
      state.files = [];
      renderFiles();
      storage.set('last', JSON.stringify({ data: json.data, truncated: !!json.truncated }));
      openStudy(json.data, { kind: 'own', truncated: json.truncated });
    } else {
      const message = json.error || (res.status === 413 ? 'That file is too large to upload.' : 'Something went wrong. Please try again.');
      failure = [message, { offerKey: /key/i.test(message) }];
    }
  } catch {
    failure = ['Could not reach PrintScr. Check your connection and try again.'];
  }
  clearTimeout(timer);
  state.busy = false;
  if (failure) {
    showView('home');
    showError(...failure);
    $('error').scrollIntoView({ block: 'center' });
  }
}

function renderLast() {
  const last = storage.json('last', null);
  const usable = !!(last && last.data && last.data.title);
  $('last-set').hidden = !usable;
  if (usable) $('last-title').textContent = last.data.title;
}

function initLast() {
  $('last-open').addEventListener('click', () => {
    const last = storage.json('last', null);
    if (last) openStudy(last.data, { kind: 'own', truncated: last.truncated });
  });
  $('last-remove').addEventListener('click', () => {
    storage.remove('last');
    renderLast();
    $('file-input').focus();
  });
}

function createDeck(root, cards, { onScreen }) {
  let order = cards.map((_, i) => i);
  let position = 0;
  let flipped = false;

  const frontText = el('p', { class: 'card-text' });
  const backText = el('p', { class: 'card-text' });
  const detail = el('p', { class: 'card-detail' });
  const number = el('span', { class: 'card-number' });
  const front = el('div', { class: 'face face-front' }, el('span', { class: 'card-top' }, el('span', { text: 'Question' }), number), frontText, el('span', { class: 'card-hint', text: 'Flip to see the answer' }));
  const back = el('div', { class: 'face face-back' }, el('span', { class: 'card-top' }, el('span', { text: 'Answer' })), backText, detail);
  const card = el('div', { class: 'card', role: 'button', tabindex: '0' }, el('div', { class: 'card-inner' }, front, back));
  const prev = el('button', { class: 'btn btn-quiet', type: 'button', 'aria-label': 'Previous card' }, icon('prev'));
  const next = el('button', { class: 'btn btn-quiet', type: 'button', 'aria-label': 'Next card' }, icon('next'));
  const counter = el('span', { class: 'deck-counter', 'aria-live': 'polite' });
  const fill = el('i');

  const setFlipped = value => {
    flipped = value;
    card.classList.toggle('is-flipped', flipped);
    front.setAttribute('aria-hidden', String(flipped));
    back.setAttribute('aria-hidden', String(!flipped));
  };

  const draw = () => {
    const item = cards[order[position]];
    card.classList.add('no-motion');
    setFlipped(false);
    frontText.textContent = item.front;
    backText.textContent = item.back;
    detail.textContent = item.detail || '';
    detail.hidden = !item.detail;
    number.textContent = String(position + 1);
    counter.textContent = `${position + 1} of ${cards.length}`;
    fill.style.width = ((position + 1) / cards.length) * 100 + '%';
    prev.disabled = position === 0;
    next.disabled = position === cards.length - 1;
    void card.offsetWidth;
    card.classList.remove('no-motion');
  };

  const move = step => {
    const target = position + step;
    if (target < 0 || target >= cards.length) return;
    position = target;
    draw();
  };

  let touch = null;
  let swiped = false;
  card.addEventListener('touchstart', event => {
    touch = event.touches.length === 1 ? { x: event.touches[0].clientX, y: event.touches[0].clientY } : null;
    swiped = false;
  }, { passive: true });
  card.addEventListener('touchend', event => {
    if (!touch) return;
    const dx = event.changedTouches[0].clientX - touch.x;
    const dy = event.changedTouches[0].clientY - touch.y;
    if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.5) {
      swiped = true;
      move(dx < 0 ? 1 : -1);
    }
    touch = null;
  });
  card.addEventListener('click', () => {
    if (swiped) {
      swiped = false;
      return;
    }
    setFlipped(!flipped);
  });
  card.addEventListener('keydown', event => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      setFlipped(!flipped);
    }
  });
  prev.addEventListener('click', () => move(-1));
  next.addEventListener('click', () => move(1));

  root.replaceChildren(card, el('div', { class: 'deck-bar' }, prev, el('div', { class: 'deck-progress' }, counter, el('span', { class: 'meter' }, fill)), next));
  draw();

  return {
    move,
    flip: () => setFlipped(!flipped),
    isOnScreen: onScreen,
    shuffle() {
      for (let i = order.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [order[i], order[j]] = [order[j], order[i]];
      }
      position = 0;
      draw();
    },
  };
}

let studyDeck = null;
let quiz = null;

function createQuiz(root, questions, title) {
  let order = questions.map((_, i) => i);
  let position = 0;
  let picks = {};
  let saved = false;

  const correctCount = () => order.filter(i => picks[i] === questions[i].answer[0]).length;
  const isDone = () => order.every(i => picks[i]);

  const restart = indexes => {
    order = indexes;
    picks = {};
    position = 0;
    saved = false;
    draw();
  };

  const pick = letter => {
    const index = order[position];
    if (picks[index] || !letter) return;
    picks[index] = letter;
    draw();
    const next = root.querySelector('[data-next]');
    if (next) next.focus({ preventScroll: true });
  };

  const go = target => {
    position = target;
    draw();
  };

  const drawResult = () => {
    const correct = correctCount();
    const missed = order.filter(i => picks[i] !== questions[i].answer[0]);
    if (!saved && order.length === questions.length) {
      saveProgress(title, correct, questions.length);
      saved = true;
    }
    const heading = el('h2', { tabindex: '-1', text: `${correct} of ${order.length} right` });
    root.replaceChildren(el('div', { class: 'sheet result' },
      heading,
      el('p', { text: missed.length === 0 ? 'You got every one. Come back tomorrow and see if it sticks.' : `Go over ${missed.length === 1 ? 'the one' : 'the ' + missed.length} you missed, then try again.` }),
      el('div', { class: 'result-actions' },
        missed.length > 0 && el('button', { class: 'btn btn-main btn-small', type: 'button', text: 'Retry what I missed', onclick: () => restart(missed) }),
        el('button', { class: 'btn btn-quiet btn-small', type: 'button', text: 'Retake the whole quiz', onclick: () => restart(questions.map((_, i) => i)) })),
      missed.length > 0 && el('ol', { class: 'missed' }, ...missed.map(i => el('li', {},
        el('strong', { text: questions[i].question }),
        el('span', { text: answerText(questions[i]) }),
        questions[i].explanation && el('span', { class: 'fine', text: questions[i].explanation })))),
      historyList(title)));
    heading.focus({ preventScroll: true });
  };

  const draw = () => {
    if (position >= order.length) return drawResult();
    const index = order[position];
    const question = questions[index];
    const picked = picks[index];
    const right = question.answer[0];

    const dots = el('ol', { class: 'dots', 'aria-label': 'Questions' }, ...order.map((item, i) => {
      const status = !picks[item] ? '' : picks[item] === questions[item].answer[0] ? 'right' : 'wrong';
      return el('li', {}, el('button', {
        type: 'button',
        class: status && 'is-' + status,
        'aria-current': i === position ? 'true' : null,
        'aria-label': `Question ${i + 1}${status ? ', ' + status : ''}`,
        text: String(i + 1),
        onclick: () => go(i),
      }));
    }));

    const choices = el('ul', { class: 'choices' }, ...question.choices.map((choice, i) => {
      const letter = LETTERS[i];
      const mark = picked && (letter === right ? 'right' : letter === picked ? 'wrong' : '');
      return el('li', {}, el('button', {
        type: 'button',
        class: 'choice' + (mark ? ' is-' + mark : ''),
        disabled: !!picked,
        onclick: () => pick(letter),
      },
      el('b', { text: letter }),
      el('span', { text: choice.replace(/^[A-D][.):]\s+/i, '') }),
      mark && el('em', { text: mark === 'right' ? 'Correct' : 'Your pick' })));
    }));

    const last = position === order.length - 1;
    const firstOpen = order.findIndex(i => !picks[i]);
    const nextTarget = !last ? position + 1 : isDone() ? order.length : firstOpen;
    const nextLabel = isDone() && last ? 'See my score' : last ? 'Go to a skipped one' : picked ? 'Next question' : 'Skip';

    root.replaceChildren(
      dots,
      el('div', { class: 'sheet question' },
        el('div', { class: 'question-top' },
          el('span', { text: `Question ${position + 1} of ${order.length}` }),
          Object.keys(picks).length > 0 && el('span', { text: `${correctCount()} right so far` })),
        el('h2', { class: 'question-text', text: question.question }),
        choices,
        picked && el('div', { class: 'why', role: 'status' },
          el('strong', { text: picked === right ? 'Right.' : `The answer is ${right}.` }),
          question.explanation ? ' ' + question.explanation : '')),
      el('div', { class: 'row-between' },
        el('button', { class: 'btn btn-quiet', type: 'button', disabled: position === 0, onclick: () => go(position - 1) }, icon('prev'), 'Back'),
        !(last && !picked && firstOpen === position && order.filter(i => !picks[i]).length === 1) && el('button', { class: 'btn ' + (picked ? 'btn-main' : 'btn-quiet'), type: 'button', 'data-next': true, onclick: () => go(nextTarget) }, nextLabel, icon('next'))));

    const current = dots.children[position];
    dots.scrollLeft = current.offsetLeft - dots.offsetLeft - (dots.clientWidth - current.offsetWidth) / 2;
  };

  draw();
  return { pick: letter => position < order.length && order[position] !== undefined && LETTERS.indexOf(letter) < questions[order[position]].choices.length && pick(letter) };
}

function answerText(question) {
  return question.choices[LETTERS.indexOf(question.answer[0])] || question.answer;
}

function saveProgress(title, score, total) {
  const history = storage.json('progress', []);
  history.unshift({ title, score, total, date: new Date().toISOString() });
  storage.set('progress', JSON.stringify(history.slice(0, 100)));
}

function historyList(title) {
  const rows = storage.json('progress', []).filter(item => item.title === title).slice(0, 5);
  if (rows.length < 2) return null;
  return el('div', { class: 'history' },
    el('h3', { text: 'Your last tries' }),
    el('ul', {}, ...rows.map(item => {
      const bar = el('i');
      bar.style.width = Math.round((item.score / item.total) * 100) + '%';
      return el('li', {},
        el('span', { text: new Date(item.date).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) }),
        el('span', { class: 'meter' }, bar),
        el('b', { text: `${item.score}/${item.total}` }));
    })));
}

function emptyNote(text) {
  return el('p', { class: 'sheet empty', text });
}

function usable(data) {
  const list = value => (Array.isArray(value) ? value.filter(item => item && typeof item === 'object') : []);
  return {
    title: String((data && data.title) || 'Study review'),
    summary: String((data && data.summary) || ''),
    keyTerms: list(data && data.keyTerms).filter(item => item.term && item.definition),
    flashcards: list(data && data.flashcards).filter(item => item.front && item.back),
    practiceQuestions: list(data && data.practiceQuestions).filter(item => item.question && Array.isArray(item.choices) && /^[A-D]/.test(item.answer || '')),
  };
}

function openStudy(raw, { kind, truncated = false, replace = false }) {
  const data = usable(raw);
  state.data = data;
  state.kind = kind;

  $('study-label').textContent = { own: 'Your reviewer', sample: 'Sample reviewer', shared: 'Shared reviewer' }[kind];
  $('study-title').textContent = data.title;
  document.title = data.title + ' | PrintScr';
  $('study-notice').hidden = !truncated;
  $('study-notice').textContent = truncated ? 'This file was long, so the reviewer covers only the first part. Upload the next chapter as its own file.' : '';
  $('share-btn').hidden = !config.sharing || kind !== 'own';
  $('count-cards').textContent = data.flashcards.length || '';
  $('count-quiz').textContent = data.practiceQuestions.length || '';
  $('count-terms').textContent = data.keyTerms.length || '';

  $('summary').replaceChildren(...data.summary.split(/\n+/).filter(line => line.trim()).map(line => el('p', { text: line })));

  const hasCards = data.flashcards.length > 0;
  $('shuffle-btn').parentElement.hidden = !hasCards;
  if (hasCards) studyDeck = createDeck($('study-deck'), data.flashcards, { onScreen: () => state.tab === 'cards' });
  else {
    studyDeck = null;
    $('study-deck').replaceChildren(emptyNote('No flashcards came out of this file.'));
  }
  $('all-cards').replaceChildren(...data.flashcards.map(item => el('li', {}, el('strong', { text: item.front }), el('span', { text: item.back }))));
  setAllCards(false);

  if (data.practiceQuestions.length > 0) quiz = createQuiz($('quiz'), data.practiceQuestions, data.title);
  else {
    quiz = null;
    $('quiz').replaceChildren(emptyNote('No questions came out of this file.'));
  }

  renderTerms(data.keyTerms);
  selectTab('summary');
  showView('study');
  $('study-title').focus({ preventScroll: true });

  const entry = { view: 'study' };
  if (replace || (history.state && history.state.view === 'study')) history.replaceState(entry, '');
  else history.pushState(entry, '');
}

function renderTerms(terms) {
  const search = $('terms-search');
  const rows = terms.map(item => ({
    text: (item.term + ' ' + item.definition).toLowerCase(),
    node: el('div', {}, el('dt', { text: item.term }), el('dd', { text: item.definition })),
  }));
  $('terms').replaceChildren(...rows.map(row => row.node));
  search.value = '';
  search.oninput = () => {
    const query = search.value.trim().toLowerCase();
    let shown = 0;
    for (const row of rows) {
      const match = row.text.includes(query);
      row.node.hidden = !match;
      if (match) shown++;
    }
    $('terms-count').textContent = query ? (shown === 0 ? 'No matches' : `${shown} of ${terms.length}`) : plural(terms.length, 'term');
  };
  search.oninput();
}

function setAllCards(open) {
  $('all-cards').hidden = !open;
  $('all-cards-btn').setAttribute('aria-expanded', String(open));
  $('all-cards-btn').textContent = open ? 'Hide all cards' : 'Show all cards';
}

function selectTab(name) {
  state.tab = name;
  for (const tab of document.querySelectorAll('.tab')) {
    const active = tab.dataset.tab === name;
    tab.setAttribute('aria-selected', String(active));
    tab.tabIndex = active ? 0 : -1;
    $('panel-' + tab.dataset.tab).hidden = !active;
  }
}

function initStudy() {
  const tabs = [...document.querySelectorAll('.tab')];
  for (const tab of tabs) {
    tab.addEventListener('click', () => {
      selectTab(tab.dataset.tab);
      const top = document.querySelector('.panels').getBoundingClientRect().top + window.scrollY - 140;
      if (window.scrollY > top) window.scrollTo(0, Math.max(0, top));
    });
    tab.addEventListener('keydown', event => {
      const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
      if (!step) return;
      event.preventDefault();
      event.stopPropagation();
      const target = tabs[(tabs.indexOf(tab) + step + tabs.length) % tabs.length];
      selectTab(target.dataset.tab);
      target.focus();
    });
  }

  $('shuffle-btn').addEventListener('click', () => studyDeck && studyDeck.shuffle());
  $('all-cards-btn').addEventListener('click', () => setAllCards($('all-cards').hidden));
  $('new-btn').addEventListener('click', goHome);
  $('download-btn').addEventListener('click', () => download(state.data));
  $('home-link').addEventListener('click', event => {
    event.preventDefault();
    if (!state.busy) goHome();
  });

  document.addEventListener('keydown', event => {
    if (document.body.dataset.view !== 'study' || document.querySelector('dialog[open]')) return;
    if (event.ctrlKey || event.metaKey || event.altKey || /^(INPUT|SELECT|TEXTAREA)$/.test(event.target.tagName)) return;
    if (state.tab === 'cards' && studyDeck) {
      if (event.key === 'ArrowRight') studyDeck.move(1);
      if (event.key === 'ArrowLeft') studyDeck.move(-1);
      if (event.key === ' ' && event.target === document.body) {
        event.preventDefault();
        studyDeck.flip();
      }
    }
    if (state.tab === 'quiz' && quiz && LETTERS.includes(event.key.toUpperCase())) quiz.pick(event.key.toUpperCase());
  });

  window.addEventListener('popstate', event => {
    document.title = homeTitle;
    if (event.state && event.state.view === 'study' && state.data) showView('study');
    else if (!state.busy) {
      showView('home');
      renderLast();
    }
  });
}

function download(data) {
  const line = (char, count) => char.repeat(count);
  const out = [data.title, line('=', 50), '', 'SUMMARY', line('-', 50), data.summary, ''];
  if (data.keyTerms.length > 0) {
    out.push('KEY TERMS', line('-', 50));
    for (const item of data.keyTerms) out.push(item.term, '  ' + item.definition, '');
  }
  if (data.flashcards.length > 0) {
    out.push('FLASHCARDS', line('-', 50));
    data.flashcards.forEach((item, i) => out.push(`${i + 1}. ${item.front}`, '   ' + item.back, ''));
  }
  if (data.practiceQuestions.length > 0) {
    out.push('PRACTICE QUIZ', line('-', 50));
    data.practiceQuestions.forEach((item, i) => out.push(`${i + 1}. ${item.question}`, ...item.choices.map(choice => '   ' + choice), ''));
    out.push('ANSWER KEY', line('-', 50));
    data.practiceQuestions.forEach((item, i) => out.push(`${i + 1}. ${answerText(item)}`));
  }
  const url = URL.createObjectURL(new Blob([out.join('\r\n')], { type: 'text/plain;charset=utf-8' }));
  const name = data.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'reviewer';
  const link = el('a', { href: url, download: name + '.txt' });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function initShare() {
  const result = $('share-result');
  const status = $('share-status');
  const reset = () => {
    result.hidden = true;
    status.textContent = '';
  };

  $('share-btn').addEventListener('click', () => {
    reset();
    $('share-public').checked = false;
    $('share-dialog').showModal();
  });
  $('share-expiry').addEventListener('change', reset);
  $('share-public').addEventListener('change', reset);

  $('share-make').addEventListener('click', async () => {
    const button = $('share-make');
    button.disabled = true;
    reset();
    try {
      const res = await fetch('/api/share', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ data: state.data, isPublic: $('share-public').checked, expiry: $('share-expiry').value }),
      });
      const json = await res.json();
      if (!res.ok || !json.id) throw new Error(json.error || 'Could not make a link. Please try again.');
      const owned = storage.json('owned', {});
      owned[json.id] = json.ownerToken;
      storage.set('owned', JSON.stringify(owned));
      $('share-link').value = `${location.origin}/?study=${encodeURIComponent(json.id)}`;
      result.hidden = false;
      status.textContent = 'Your link is ready.';
    } catch (err) {
      status.textContent = err instanceof TypeError ? 'Could not reach PrintScr. Check your connection.' : err.message;
    }
    button.disabled = false;
  });

  $('share-copy').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText($('share-link').value);
      status.textContent = 'Copied.';
    } catch {
      $('share-link').select();
      status.textContent = 'Press Ctrl+C to copy.';
    }
  });
}

function expiryLabel(expiresAt) {
  if (!expiresAt) return 'No end date';
  const hours = Math.max(1, Math.floor((Date.parse(expiresAt) - Date.now()) / 3600000));
  return 'Ends in ' + (hours >= 24 ? plural(Math.floor(hours / 24), 'day') : plural(hours, 'hour'));
}

async function renderLibrary() {
  const list = $('library-list');
  list.replaceChildren(el('p', { class: 'fine', text: 'Loading' }));
  try {
    const res = await fetch('/api/library');
    const sets = await res.json();
    if (!res.ok) throw new Error(sets.error);
    if (sets.length === 0) {
      list.replaceChildren(el('p', { class: 'fine', text: 'Nothing here yet. When you share a reviewer, you can choose to list it.' }));
      return;
    }
    const owned = storage.json('owned', {});
    list.replaceChildren(...sets.map(set => el('div', { class: 'library-row' },
      el('p', {}, el('strong', { text: set.title || 'Untitled' }), el('span', { class: 'fine', text: expiryLabel(set.expiresAt) })),
      el('button', {
        class: 'btn btn-quiet btn-small',
        type: 'button',
        text: 'Open',
        onclick: () => {
          $('library-dialog').close();
          openShared(set.id);
        },
      }),
      owned[set.id] && el('button', {
        class: 'btn btn-quiet btn-small danger',
        type: 'button',
        text: 'Remove',
        onclick: event => removeShared(set.id, event.currentTarget),
      }))));
  } catch {
    list.replaceChildren(el('p', { class: 'fine', text: 'The library could not be loaded. Please try again later.' }));
  }
}

async function removeShared(id, button) {
  button.disabled = true;
  const owned = storage.json('owned', {});
  try {
    const res = await fetch('/api/study/' + encodeURIComponent(id), { method: 'DELETE', headers: { 'x-owner-token': owned[id] } });
    if (!res.ok && res.status !== 404) throw new Error();
    delete owned[id];
    storage.set('owned', JSON.stringify(owned));
    renderLibrary();
  } catch {
    button.disabled = false;
  }
}

async function openShared(id, replace = false) {
  startLoading('Opening the reviewer', '');
  try {
    const res = await fetch('/api/study/' + encodeURIComponent(id));
    const json = await res.json();
    if (!res.ok || !json.success) throw new Error(json.error);
    openStudy(json.data, { kind: 'shared', replace });
  } catch (err) {
    showView('home');
    showError(err.message && !(err instanceof TypeError) ? err.message : 'Could not open that reviewer.');
  }
}

async function initSample() {
  let sample;
  try {
    const res = await fetch('/sample.json');
    sample = await res.json();
  } catch {
    document.querySelector('.try').hidden = true;
    return;
  }
  createDeck($('try-deck'), sample.flashcards.slice(0, 5), { onScreen: () => false });
  $('sample-btn').addEventListener('click', () => openStudy(sample, { kind: 'sample' }));
}

const homeTitle = document.title;

initTheme();
initDialogs();
initKey();
initUpload();
initLast();
initStudy();
initShare();
$('library-btn').addEventListener('click', () => {
  $('library-dialog').showModal();
  renderLibrary();
});
initSample();
renderKeyState();
renderLast();

const sharedId = new URLSearchParams(location.search).get('study');
if (history.state) history.replaceState(null, '');
if (sharedId) openShared(sharedId, true);
else showView('home');
loadConfig();
