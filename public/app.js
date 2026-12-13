import { $, el, formatBytes, icon, plural } from './js/dom.js';
import { createDeck } from './js/deck.js';
import { hideIsland, showIsland } from './js/island.js';
import { lessMotion } from './js/motion.js';
import { answerText, createQuiz, LETTERS } from './js/quiz.js';
import { setUpSheet } from './js/sheet.js';
import { storage } from './js/storage.js';
import { createTabBar } from './js/tabbar.js';

const MAX_FILES = 2;
const READABLE = ['.pdf', '.docx', '.xlsx', '.pptx', '.jpg', '.jpeg', '.png', '.gif', '.webp'];
const OLD_OFFICE = { '.doc': '.docx', '.xls': '.xlsx', '.ppt': '.pptx' };
const IMAGE_MAX_SIDE = 2000;
const IMAGE_MAX_BYTES = 1.5 * 1024 * 1024;
const config = {
  hasServerKey: false,
  maxUploadBytes: 4 * 1024 * 1024,
  sharing: false,
  expiryOptions: ['1d', '7d', '30d', 'never'],
};

const state = { files: [], data: null, kind: 'own', tab: 'summary', busy: false };

const ownKey = () => storage.get('key') || '';

const currentView = () => document.body.dataset.view;

function showView(name) {
  if (currentView()) document.body.classList.add('has-moved');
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
  $('key-strip-title').textContent = saved ? 'Using your own key' : 'Use your own key';
  $('key-strip-text').textContent = saved
    ? 'Your uploads skip the shared hourly limit.'
    : config.hasServerKey
      ? 'Everyone shares one key here, with an hourly limit. Your own is free and skips it.'
      : 'You need a Groq key to start. It is free.';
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
    showIsland({ icon: 'key', text: 'Key saved', note: 'In this browser only' });
  });

  $('key-remove').addEventListener('click', () => {
    storage.remove('key');
    input.value = '';
    renderKeyState();
    $('key-dialog').close();
    showIsland({ icon: 'key', text: 'Key removed' });
  });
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
  $('analyze-btn').hidden = state.files.length === 0;
  $('analyze-btn').disabled = state.busy;
  $('analyze-btn').textContent = state.busy ? 'Still working on your last file' : 'Make my reviewer';
  $('drop-zone').classList.toggle('is-small', state.files.length > 0);
}

function initUpload() {
  const zone = $('drop-zone');
  const input = $('file-input');

  const take = () => {
    const files = [...input.files];
    input.value = '';
    addFiles(files);
  };
  input.addEventListener('change', take);
  if (input.files.length > 0) take();

  const overHome = event => currentView() === 'home' && event.dataTransfer && [...event.dataTransfer.types].includes('Files');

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
    if (currentView() !== 'home' || document.querySelector('dialog[open]')) return;
    const files = [...(event.clipboardData ? event.clipboardData.files : [])];
    if (files.length === 0) return;
    event.preventDefault();
    addFiles(files.map(file => (file.name === 'image.png' ? new File([file], 'screenshot.png', { type: file.type }) : file)));
  });

  $('analyze-btn').addEventListener('click', analyze);
}

function startLoading(text, sub, canLeave) {
  $('loading-text').textContent = text;
  $('loading-sub').textContent = sub;
  $('loading-home').hidden = !canLeave;
  showView('loading');
}

async function requestReview(files) {
  const key = ownKey();
  const form = new FormData();
  for (const file of files) form.append('file', file);
  let res;
  try {
    res = await fetch('/api/analyze', { method: 'POST', headers: key ? { 'x-api-key': key } : {}, body: form });
  } catch {
    return { error: 'Could not reach PrintScr. Check your connection and try again.' };
  }
  const json = await res.json().catch(() => ({}));
  if (res.ok && json.success) return { data: json.data, truncated: !!json.truncated };
  return { error: json.error || (res.status === 413 ? 'That file is too large to upload.' : 'Something went wrong. Please try again.') };
}

async function analyze() {
  if (state.files.length === 0 || state.busy) return;
  if (!ownKey() && !config.hasServerKey) return openKeyDialog();

  const batch = [...state.files];
  hideError();
  state.busy = true;
  renderFiles();
  startLoading('Reading your file', 'This usually takes 10 to 40 seconds. You can look around while it works.', true);
  showIsland({ icon: 'file', text: 'Making your reviewer', since: Date.now(), hold: 0 });

  const result = await requestReview(batch);
  const waiting = currentView() === 'loading';
  state.busy = false;
  if (!result.error) state.files = state.files.filter(file => !batch.includes(file));
  renderFiles();

  if (result.error) {
    const fail = () => {
      if (currentView() !== 'home') goHome();
      showError(result.error, { offerKey: /key/i.test(result.error) });
      $('error').scrollIntoView({ block: 'center', behavior: lessMotion() ? 'auto' : 'smooth' });
    };
    if (currentView() === 'study') {
      showIsland({ icon: 'alert', text: 'That upload did not work', action: { label: 'See why', run: fail }, hold: 0 });
    } else {
      hideIsland();
      fail();
    }
    return;
  }

  storage.set('last', JSON.stringify(result));
  renderLast();
  const open = () => openStudy(result.data, { kind: 'own', truncated: result.truncated });
  const made = usable(result.data);
  const ready = { icon: 'check', text: 'Your reviewer is ready' };
  if (waiting) {
    open();
    showIsland({ ...ready, note: `${plural(made.flashcards.length, 'card')}, ${plural(made.practiceQuestions.length, 'question')}` });
  } else {
    showIsland({ ...ready, action: { label: 'Open', run: open }, hold: 0 });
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
    const saved = storage.get('last');
    storage.remove('last');
    renderLast();
    showIsland({
      icon: 'close',
      text: 'Reviewer removed',
      hold: 6000,
      action: { label: 'Undo', run: () => {
        storage.set('last', saved);
        renderLast();
      } },
    });
  });
}

let studyDeck = null;
let quiz = null;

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
  $('bar-title').textContent = data.title;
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
  if (hasCards) studyDeck = createDeck($('study-deck'), data.flashcards);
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
  showView('study');
  selectTab('summary');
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

let tabBar = null;

function selectTab(name) {
  state.tab = name;
  for (const panel of document.querySelectorAll('.panel')) panel.hidden = panel.id !== 'panel-' + name;
  tabBar.select(name);
}

function initStudy() {
  tabBar = createTabBar(document.querySelector('.tabs'), {
    onSelect: name => {
      selectTab(name);
      const top = document.querySelector('.panels').getBoundingClientRect().top + window.scrollY - 150;
      if (window.scrollY > top) window.scrollTo(0, Math.max(0, top));
    },
  });

  new IntersectionObserver(([entry]) => {
    document.body.classList.toggle('title-hidden', !entry.isIntersecting && entry.boundingClientRect.top < 80);
  }, { rootMargin: '-64px 0px 0px 0px' }).observe($('study-title'));

  $('shuffle-btn').addEventListener('click', () => studyDeck && studyDeck.shuffle());
  $('all-cards-btn').addEventListener('click', () => setAllCards($('all-cards').hidden));
  $('new-btn').addEventListener('click', goHome);
  $('loading-home').addEventListener('click', goHome);
  $('download-btn').addEventListener('click', () => download(state.data));
  $('home-link').addEventListener('click', event => {
    event.preventDefault();
    goHome();
  });

  document.addEventListener('keydown', event => {
    if (currentView() !== 'study' || document.querySelector('dialog[open]')) return;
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
    else {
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
  startLoading('Opening the reviewer', '', false);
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
  createDeck($('try-deck'), sample.flashcards.slice(0, 5));
  $('sample-btn').addEventListener('click', () => openStudy(sample, { kind: 'sample' }));
}

const homeTitle = document.title;

initTheme();
for (const dialog of document.querySelectorAll('dialog')) setUpSheet(dialog);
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
