'use strict';

const API_KEY_STORAGE = 'sf_gemini_key';
const THEME_STORAGE = 'ps_theme';
const PROGRESS_STORAGE = 'ps_progress';
const OWNED_STORAGE = 'ps_owned';

const COMPRESS_TIP = 'Too big? Shrink it with <a href="https://www.ilovepdf.com/compress_pdf" target="_blank" rel="noopener noreferrer">iLovePDF’s free compressor</a>, then upload the smaller file.';

function getApiKey() {
  return localStorage.getItem(API_KEY_STORAGE) || '';
}

function saveApiKey(key) {
  localStorage.setItem(API_KEY_STORAGE, key.trim());
}

let serverHasKey = false;
let maxUploadBytes = 25 * 1024 * 1024;
let durableShares = false;
let expiryOptions = ['1d', '7d', '30d', 'never'];

async function loadConfig() {
  try {
    const res = await fetch('/api/config');
    const json = await res.json();
    serverHasKey = !!json.hasServerKey;
    if (json.maxUploadBytes) maxUploadBytes = json.maxUploadBytes;
    durableShares = !!json.durableShares;
    if (Array.isArray(json.expiryOptions) && json.expiryOptions.length > 0) expiryOptions = json.expiryOptions;
  } catch {
    serverHasKey = false;
  }
}

function applyKeyMode() {
  $('setup-title').textContent = serverHasKey ? 'Use Your Own Groq API Key' : 'Get Your Free Groq API Key';
  $('setup-shared-note').classList.toggle('hidden', !serverHasKey);
  $('setup-own-key-note').classList.toggle('hidden', serverHasKey);
  if (serverHasKey) $('setup-close').classList.remove('hidden');
}

function applyLimits() {
  const hint = $('drop-zone-sub');
  if (hint) {
    hint.textContent = `Up to 2 files, ${formatBytes(maxUploadBytes)} total`;
  }
  const note = $('share-note');
  if (note) {
    note.textContent = durableShares
      ? 'Links stay live until they expire. You can remove your own sets from the library at any time.'
      : 'No shared storage is configured, so links only last while this server instance is warm.';
  }
  const expirySelect = $('share-expiry');
  if (expirySelect) {
    for (const option of [...expirySelect.options]) {
      option.hidden = !expiryOptions.includes(option.value);
    }
  }
}

function initSetupModal() {
  const modal       = $('setup-modal');
  const closeBtn    = $('setup-close');
  const saveBtn     = $('save-key-btn');
  const input       = $('api-key-input');
  const toggleBtn   = $('toggle-key-visibility');
  const setupError  = $('setup-error');
  const settingsBtn = $('settings-btn');

  toggleBtn.addEventListener('click', () => {
    const isPassword = input.type === 'password';
    input.type = isPassword ? 'text' : 'password';
    toggleBtn.textContent = isPassword ? 'Hide' : 'Show';
  });

  saveBtn.addEventListener('click', () => {
    const key = input.value.trim();
    if (!key && serverHasKey) {
      localStorage.removeItem(API_KEY_STORAGE);
      hideModal();
      updateSettingsBtn();
      return;
    }
    if (!key || !key.startsWith('gsk_')) {
      setupError.textContent = 'Please enter a valid Groq API key (starts with gsk_).';
      setupError.classList.remove('hidden');
      input.classList.add('input-error');
      return;
    }
    setupError.classList.add('hidden');
    input.classList.remove('input-error');
    saveApiKey(key);
    hideModal();
    updateSettingsBtn();
  });

  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') saveBtn.click();
  });

  closeBtn.addEventListener('click', hideModal);
  modal.addEventListener('click', (e) => {
    if (e.target === modal && getApiKey()) hideModal();
  });

  settingsBtn.addEventListener('click', () => {
    input.value = getApiKey();
    setupError.classList.add('hidden');
    input.classList.remove('input-error');
    closeBtn.classList.remove('hidden');
    showModal();
  });
}

function showModal() {
  $('setup-modal').classList.remove('hidden');
}

function hideModal() {
  $('setup-modal').classList.add('hidden');
}

function updateSettingsBtn() {
  const indicator = $('settings-btn').querySelector('.key-set-check');
  if (indicator) indicator.style.display = getApiKey() ? 'inline' : 'none';
}

const state = {
  files: [],
  data: null,
  card: 0,
  cardFlipped: false,
  gridVisible: false,
  quizIndex: 0,
  quizAnswers: {},
  quizRevealed: {},
  activeTab: 'summary',
};

const $ = (id) => document.getElementById(id);
const dropZone        = $('drop-zone');
const fileInput       = $('file-input');
const fileInfo        = $('file-info');
const fileChips       = $('file-chips');
const analyzeBtn      = $('analyze-btn');
const errorBanner     = $('error-banner');
const errorText       = $('error-text');
const loadingMsg      = $('loading-message');
const uploadSection   = $('upload-section');
const loadingSection  = $('loading-section');
const resultsSection  = $('results-section');
const resultsTitle    = $('results-title');
const newFileBtn      = $('new-file-btn');
const downloadBtn     = $('download-btn');
const summaryContent  = $('summary-content');
const cardFrontText   = $('card-front-text');
const cardBackText    = $('card-back-text');
const cardCounter     = $('card-counter');
const prevCardBtn     = $('prev-card');
const nextCardBtn     = $('next-card');
const flashcard       = $('flashcard');
const cardProgressFill  = $('card-progress-fill');
const toggleGridBtn   = $('toggle-grid');
const flashcardGrid   = $('flashcard-grid');
const quizContainer   = $('quiz-container');
const quizCounter     = $('quiz-counter');
const quizScore       = $('quiz-score');
const scoreDisplay    = $('score-display');
const prevQuestionBtn = $('prev-question');
const nextQuestionBtn = $('next-question');
const quizSummary     = $('quiz-summary');
const finalCorrect    = $('final-correct');
const finalTotal      = $('final-total');
const retakeQuizBtn   = $('retake-quiz');
const keytermsContent = $('keyterms-content');
const termsSearch     = $('terms-search');
const termsCount      = $('terms-count');

function initUpload() {
  dropZone.addEventListener('click', () => fileInput.click());
  dropZone.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') fileInput.click();
  });
  dropZone.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropZone.classList.add('drag-over');
  });
  dropZone.addEventListener('dragleave', () => dropZone.classList.remove('drag-over'));
  dropZone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropZone.classList.remove('drag-over');
    const dropped = Array.from(e.dataTransfer.files);
    if (dropped.length > 0) handleFileSelect(dropped);
  });
  fileInput.addEventListener('change', () => {
    if (fileInput.files.length > 0) handleFileSelect(Array.from(fileInput.files));
  });
  analyzeBtn.addEventListener('click', handleAnalyze);
}

function handleFileSelect(newFiles) {
  const ALLOWED_EXT = ['.pdf', '.docx', '.xlsx', '.xls', '.pptx', '.ppt', '.jpg', '.jpeg', '.png', '.gif', '.webp'];

  for (const file of newFiles) {
    if (state.files.length >= 2) {
      showError('Maximum 2 files allowed. Remove a file to add another.');
      break;
    }
    const ext = file.name.slice(file.name.lastIndexOf('.')).toLowerCase();
    if (!ALLOWED_EXT.includes(ext)) {
      showError(`"${file.name}": file type not supported. Please upload PDF, DOCX, PPTX, XLSX, or an image.`);
      continue;
    }
    if (file.size > maxUploadBytes) {
      showError(`"${file.name}" is ${formatBytes(file.size)}, over the ${formatBytes(maxUploadBytes)} limit.`, COMPRESS_TIP);
      continue;
    }
    const combined = state.files.reduce((sum, f) => sum + f.size, 0) + file.size;
    if (combined > maxUploadBytes) {
      showError(`Those files come to ${formatBytes(combined)}, over the ${formatBytes(maxUploadBytes)} limit.`, COMPRESS_TIP);
      continue;
    }
    state.files.push(file);
  }

  fileInput.value = '';
  renderFileChips();
  if (state.files.length > 0) hideError();
  analyzeBtn.disabled = state.files.length === 0;
}

function renderFileChips() {
  if (state.files.length === 0) {
    fileInfo.classList.add('hidden');
    fileChips.innerHTML = '';
    return;
  }
  fileInfo.classList.remove('hidden');
  fileChips.innerHTML = state.files.map((f, i) => `
    <div class="file-chip">
      <span class="file-chip-icon"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M4 2h5.5L12 4.5V14H4V2z" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/><path d="M9.5 2v3H12" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/><line x1="6" y1="7.5" x2="10" y2="7.5" stroke="currentColor" stroke-width="1"/><line x1="6" y1="9.5" x2="10" y2="9.5" stroke="currentColor" stroke-width="1"/><line x1="6" y1="11.5" x2="8.5" y2="11.5" stroke="currentColor" stroke-width="1"/></svg></span>
      <span class="file-chip-name">${escHtml(f.name)}</span>
      <span class="file-chip-size">${formatBytes(f.size)}</span>
      <button class="file-chip-remove" data-index="${i}" aria-label="Remove file">&times;</button>
    </div>
  `).join('');
  fileChips.querySelectorAll('.file-chip-remove').forEach(btn => {
    btn.addEventListener('click', () => {
      state.files.splice(parseInt(btn.dataset.index), 1);
      renderFileChips();
      analyzeBtn.disabled = state.files.length === 0;
    });
  });
}

function resetFile() {
  state.files = [];
  fileInput.value = '';
  renderFileChips();
  analyzeBtn.disabled = true;
  hideError();
}

async function handleAnalyze() {
  if (state.files.length === 0) return;

  const apiKey = getApiKey();
  if (!apiKey && !serverHasKey) {
    showModal();
    return;
  }

  hideError();
  showSection('loading');
  setLoadingMessage('Reading your file\u2026');

  const formData = new FormData();
  state.files.forEach(f => formData.append('file', f));

  const msgTimer = setTimeout(() => setLoadingMessage('Generating your study review\u2026'), 4000);

  try {
    const res = await fetch('/api/analyze', {
      method: 'POST',
      headers: apiKey ? { 'x-api-key': apiKey } : {},
      body: formData,
    });

    clearTimeout(msgTimer);
    const json = await res.json();

    if (!res.ok || !json.success) {
      showSection('upload');
      showError(json.error || 'Something went wrong. Please try again.');
      return;
    }

    state.data = json.data;
    state.files = [];
    renderFileChips();
    state.card = 0;
    state.cardFlipped = false;
    state.gridVisible = false;
    state.quizIndex = 0;
    state.quizAnswers = {};
    state.quizRevealed = {};

    renderResults(json.data);
    const notice = $('truncation-notice');
    if (notice) {
      notice.textContent = json.truncated
        ? 'Only the first part of this document fitted in one request, so the reviewer covers that section.'
        : '';
      notice.classList.toggle('hidden', !json.truncated);
    }
    showSection('results');
  } catch {
    clearTimeout(msgTimer);
    showSection('upload');
    showError('Could not connect to the server. Make sure it is running.');
  }
}

function showSection(name) {
  [uploadSection, loadingSection, resultsSection].forEach(s => {
    s.classList.remove('active');
    s.classList.add('hidden');
  });

  if (name === 'upload')  { uploadSection.classList.add('active');  uploadSection.classList.remove('hidden'); }
  if (name === 'loading') { loadingSection.classList.add('active'); loadingSection.classList.remove('hidden'); }
  if (name === 'results') { resultsSection.classList.add('active'); resultsSection.classList.remove('hidden'); }
}

function setLoadingMessage(msg) {
  loadingMsg.textContent = msg;
}

function showError(msg, tip) {
  errorText.textContent = msg;
  const tipEl = $('error-tip');
  if (tipEl) {
    tipEl.innerHTML = tip || '';
    tipEl.classList.toggle('hidden', !tip);
  }
  errorBanner.classList.remove('hidden');
}

function hideError() {
  errorBanner.classList.add('hidden');
  const tipEl = $('error-tip');
  if (tipEl) tipEl.classList.add('hidden');
}

function bind(el, event, handler) {
  if (!el) return;
  const slot = '__bound_' + event;
  if (el[slot]) el.removeEventListener(event, el[slot]);
  el[slot] = handler;
  el.addEventListener(event, handler);
}

function ownedSets() {
  try { return JSON.parse(localStorage.getItem(OWNED_STORAGE) || '{}'); } catch { return {}; }
}

function rememberOwnership(id, token) {
  const owned = ownedSets();
  owned[id] = token;
  localStorage.setItem(OWNED_STORAGE, JSON.stringify(owned));
}

function forgetOwnership(id) {
  const owned = ownedSets();
  delete owned[id];
  localStorage.setItem(OWNED_STORAGE, JSON.stringify(owned));
}

function expiryLabel(set) {
  if (!set.expiresAt) return 'Never expires';
  const ms = Date.parse(set.expiresAt) - Date.now();
  if (ms <= 0) return 'Expired';
  const days = Math.floor(ms / 86400000);
  if (days >= 1) return 'Expires in ' + days + ' day' + (days === 1 ? '' : 's');
  const hours = Math.max(1, Math.floor(ms / 3600000));
  return 'Expires in ' + hours + ' hour' + (hours === 1 ? '' : 's');
}

function renderResults(data) {
  resultsTitle.textContent = data.title || 'Study Review';
  renderSummary(data.summary);
  renderFlashcards(data.flashcards);
  renderQuiz(data.practiceQuestions);
  renderKeyTerms(data.keyTerms);
  switchTab('summary');

  downloadBtn.onclick = () => downloadReview(data);
}

function downloadReview(data) {
  const lines = [];
  lines.push(`STUDY REVIEW: ${data.title || 'Untitled'}`);
  lines.push('='.repeat(60));
  lines.push('');

  lines.push('SUMMARY');
  lines.push('-'.repeat(40));
  lines.push(data.summary || '');
  lines.push('');

  if (data.keyTerms && data.keyTerms.length > 0) {
    lines.push('KEY TERMS');
    lines.push('-'.repeat(40));
    data.keyTerms.forEach(t => {
      lines.push(`${t.term}`);
      lines.push(`  ${t.definition}`);
      lines.push('');
    });
  }

  if (data.flashcards && data.flashcards.length > 0) {
    lines.push('FLASHCARDS');
    lines.push('-'.repeat(40));
    data.flashcards.forEach((c, i) => {
      lines.push(`Q${i + 1}: ${c.front}`);
      lines.push(`A: ${c.back}`);
      if (c.detail) lines.push(`   ${c.detail}`);
      lines.push('');
    });
  }

  if (data.practiceQuestions && data.practiceQuestions.length > 0) {
    lines.push('PRACTICE QUIZ (15 Items)');
    lines.push('-'.repeat(40));
    data.practiceQuestions.forEach((q, i) => {
      lines.push(`${i + 1}. ${q.question}`);
      if (q.choices) q.choices.forEach(ch => lines.push(`   ${ch}`));
      lines.push(`   Answer: ${q.answer}`);
      if (q.explanation) lines.push(`   ${q.explanation}`);
      lines.push('');
    });
  }

  const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${(data.title || 'study-review').replace(/[^a-z0-9]/gi, '_').toLowerCase()}.txt`;
  a.click();
  URL.revokeObjectURL(url);
}

function renderSummary(text) {
  if (!text) { summaryContent.innerHTML = '<p>No summary available.</p>'; return; }
  const paragraphs = text.split(/\n+/).filter(p => p.trim());
  summaryContent.innerHTML = paragraphs.map(p => `<p>${escHtml(p)}</p>`).join('');
}

function renderFlashcards(cards) {
  if (!cards || cards.length === 0) return;

  const cardDetailText = $('card-detail-text');

  function update() {
    const c = cards[state.card];
    cardFrontText.textContent = c.front;
    cardBackText.textContent = c.back;
    if (cardDetailText) {
      cardDetailText.textContent = c.detail || '';
      cardDetailText.style.display = c.detail ? '' : 'none';
    }
    cardCounter.textContent = `Card ${state.card + 1} of ${cards.length}`;
    cardProgressFill.style.width = `${((state.card + 1) / cards.length) * 100}%`;
    prevCardBtn.disabled = state.card === 0;
    nextCardBtn.disabled = state.card === cards.length - 1;
    flashcard.classList.remove('flipped');
    state.cardFlipped = false;
  }

  update();

  bind(flashcard, 'click', () => {
    state.cardFlipped = !state.cardFlipped;
    flashcard.classList.toggle('flipped', state.cardFlipped);
  });

  bind(flashcard, 'keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      state.cardFlipped = !state.cardFlipped;
      flashcard.classList.toggle('flipped', state.cardFlipped);
    }
  });

  bind(prevCardBtn, 'click', () => {
    if (state.card > 0) { state.card--; update(); }
  });

  bind(nextCardBtn, 'click', () => {
    if (state.card < cards.length - 1) { state.card++; update(); }
  });

  bind(toggleGridBtn, 'click', () => {
    state.gridVisible = !state.gridVisible;
    if (state.gridVisible) {
      flashcardGrid.innerHTML = cards.map((c, i) => `
        <div class="grid-card" data-index="${i}">
          <div class="grid-card-q">${escHtml(c.front)}</div>
          <div class="grid-card-a">${escHtml(c.back)}</div>
          ${c.detail ? `<div class="grid-card-detail">${escHtml(c.detail)}</div>` : ''}
        </div>
      `).join('');
      flashcardGrid.classList.remove('hidden');
      toggleGridBtn.textContent = 'Hide Grid View';
    } else {
      flashcardGrid.classList.add('hidden');
      toggleGridBtn.textContent = 'View All Cards';
    }
  });
}

function renderQuiz(questions) {
  if (!questions || questions.length === 0) {
    quizContainer.innerHTML = '<p style="color:var(--text-muted)">No practice questions available.</p>';
    return;
  }

  function renderQuestion(idx) {
    const q = questions[idx];
    quizCounter.textContent = `Question ${idx + 1} of ${questions.length}`;
    prevQuestionBtn.disabled = idx === 0;
    nextQuestionBtn.disabled = idx === questions.length - 1;

    const answered = state.quizAnswers[idx];
    const revealed = state.quizRevealed[idx];

    let choicesHtml = '';
    if (q.type === 'multiple_choice' && q.choices) {
      const letters = ['A', 'B', 'C', 'D'];
      choicesHtml = `<ul class="choices-list">` +
        q.choices.map((choice, ci) => {
          const letter = letters[ci];
          let labelClass = '';
          if (answered) {
            if (letter === q.answer) labelClass = 'correct';
            else if (answered.selected === letter && letter !== q.answer) labelClass = 'incorrect';
          }
          return `
            <li class="choice-item">
              <label class="${labelClass}">
                <input type="radio" name="q${idx}" value="${letter}" ${answered ? 'disabled' : ''} ${answered && answered.selected === letter ? 'checked' : ''} />
                ${escHtml(choice)}
              </label>
            </li>
          `;
        }).join('') +
        `</ul>`;

      if (!answered) {
        choicesHtml += `<button class="btn btn-secondary reveal-btn" data-type="mc" data-idx="${idx}">Check Answer</button>`;
      }
    } else {
      choicesHtml = `
        <textarea class="short-answer-input" placeholder="Write your answer here…" ${revealed ? 'disabled' : ''}></textarea>
        ${!revealed ? `<button class="btn btn-secondary reveal-btn" data-type="sa" data-idx="${idx}">Reveal Answer</button>` : ''}
      `;
    }

    const explanationHtml = (answered || revealed) ? `
      <div class="answer-reveal visible">
        <div class="answer-reveal-label">Answer</div>
        <div class="answer-reveal-text">${escHtml(q.answer)}</div>
        ${q.explanation ? `<div class="explanation-text">${escHtml(q.explanation)}</div>` : ''}
      </div>
    ` : `<div class="answer-reveal"></div>`;

    quizContainer.innerHTML = `
      <div class="question-num">Question ${idx + 1}</div>
      <p class="question-text">${escHtml(q.question)}</p>
      ${choicesHtml}
      ${explanationHtml}
    `;

    const checkBtn = quizContainer.querySelector('.reveal-btn[data-type="mc"]');
    if (checkBtn) {
      checkBtn.addEventListener('click', () => {
        const selected = quizContainer.querySelector(`input[name="q${idx}"]:checked`);
        if (!selected) return;
        const correct = selected.value === q.answer;
        state.quizAnswers[idx] = { selected: selected.value, correct };
        updateScore(questions);
        renderQuestion(idx);
      });
    }

    const revealBtn = quizContainer.querySelector('.reveal-btn[data-type="sa"]');
    if (revealBtn) {
      revealBtn.addEventListener('click', () => {
        state.quizRevealed[idx] = true;
        renderQuestion(idx);
      });
    }

    const doneCount = Object.keys(state.quizAnswers).length + Object.keys(state.quizRevealed).length;
    if (doneCount >= questions.length) {
      quizSummary.classList.remove('hidden');
      const correct = Object.values(state.quizAnswers).filter(a => a.correct).length;
      finalCorrect.textContent = correct;
      finalTotal.textContent = questions.length;
      if (state.data && state.data.title) {
        saveProgress(state.data.title, correct, questions.length);
        renderProgressHistory(state.data.title);
      }
    }
  }

  function updateScore(questions) {
    const correct = Object.values(state.quizAnswers).filter(a => a.correct).length;
    quizScore.classList.remove('hidden');
    scoreDisplay.textContent = `${correct}/${questions.length}`;
  }

  renderQuestion(0);

  bind(prevQuestionBtn, 'click', () => {
    if (state.quizIndex > 0) { state.quizIndex--; renderQuestion(state.quizIndex); }
  });

  bind(nextQuestionBtn, 'click', () => {
    if (state.quizIndex < questions.length - 1) { state.quizIndex++; renderQuestion(state.quizIndex); }
  });

  bind(retakeQuizBtn, 'click', () => {
    state.quizAnswers = {};
    state.quizRevealed = {};
    state.quizIndex = 0;
    quizScore.classList.add('hidden');
    quizSummary.classList.add('hidden');
    renderQuestion(0);
  });
}

function renderKeyTerms(terms) {
  if (!terms || terms.length === 0) {
    keytermsContent.innerHTML = '<p style="color:var(--text-muted)">No key terms available.</p>';
    return;
  }

  termsCount.textContent = `${terms.length} terms`;

  keytermsContent.innerHTML = terms.map((t, i) => `
    <div class="term-card" data-index="${i}">
      <div class="term-name">${escHtml(t.term)}</div>
      <div class="term-definition">${escHtml(t.definition)}</div>
    </div>
  `).join('');

  bind(termsSearch, 'input', () => {
    const query = termsSearch.value.toLowerCase().trim();
    const cards = keytermsContent.querySelectorAll('.term-card');
    let visible = 0;
    cards.forEach(card => {
      const idx = parseInt(card.dataset.index);
      const t = terms[idx];
      const match = !query || t.term.toLowerCase().includes(query) || t.definition.toLowerCase().includes(query);
      card.classList.toggle('hidden-term', !match);
      if (match) visible++;
    });
    termsCount.textContent = query ? `${visible} of ${terms.length} terms` : `${terms.length} terms`;
  });
}

function initTabs() {
  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  newFileBtn.addEventListener('click', () => {
    resetFile();
    showSection('upload');
  });
}

function switchTab(name) {
  state.activeTab = name;
  document.querySelectorAll('.tab-btn').forEach(b => {
    b.classList.toggle('active', b.dataset.tab === name);
    b.setAttribute('aria-selected', b.dataset.tab === name ? 'true' : 'false');
  });
  document.querySelectorAll('.tab-panel').forEach(p => {
    p.classList.toggle('active', p.id === `tab-${name}`);
    p.classList.toggle('hidden', p.id !== `tab-${name}`);
  });
}

function escHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

// ── Dark mode ────────────────────────────────────────────

function initTheme() {
  if (localStorage.getItem(THEME_STORAGE) === 'dark') {
    document.body.classList.add('dark');
  }
  updateThemeBtn();
  $('theme-toggle').addEventListener('click', () => {
    document.body.classList.toggle('dark');
    localStorage.setItem(THEME_STORAGE, document.body.classList.contains('dark') ? 'dark' : 'light');
    updateThemeBtn();
  });
}

function updateThemeBtn() {
  const label = $('theme-label');
  if (label) label.textContent = document.body.classList.contains('dark') ? 'Light' : 'Dark';
}

// ── Progress tracking ─────────────────────────────────────

function saveProgress(title, score, total) {
  const history = JSON.parse(localStorage.getItem(PROGRESS_STORAGE) || '[]');
  history.unshift({ title, score, total, date: new Date().toISOString() });
  localStorage.setItem(PROGRESS_STORAGE, JSON.stringify(history.slice(0, 100)));
}

function renderProgressHistory(title) {
  const el = $('progress-history');
  if (!el) return;
  const history = JSON.parse(localStorage.getItem(PROGRESS_STORAGE) || '[]')
    .filter(h => h.title === title)
    .slice(0, 5);
  if (history.length === 0) { el.classList.add('hidden'); return; }
  el.classList.remove('hidden');
  el.innerHTML = '<p class="progress-history-heading">Your history for this set</p>' +
    history.map(h => {
      const pct = Math.round((h.score / h.total) * 100);
      const label = new Date(h.date).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
      return `<div class="progress-bar-row">
        <span class="progress-bar-label">${escHtml(label)}</span>
        <div class="progress-bar-fill-wrap"><div class="progress-bar-fill-inner" style="width:${pct}%"></div></div>
        <span class="progress-bar-score">${h.score}/${h.total}</span>
      </div>`;
    }).join('');
}

// ── Share ─────────────────────────────────────────────────

async function doShare(isPublic) {
  if (!state.data) return;
  try {
    const select = $('share-expiry');
    const expiry = select ? select.value : '7d';
    const res = await fetch('/api/share', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ data: state.data, isPublic, expiry }),
    });
    const json = await res.json();
    if (!json.id) throw new Error('No id');
    if (json.ownerToken) rememberOwnership(json.id, json.ownerToken);
    $('share-link-input').value = `${location.origin}/?study=${json.id}`;
  } catch {
    $('share-link-input').value = 'Failed to generate link.';
  }
}

function initShare() {
  const shareBtn = $('share-btn');
  const shareModal = $('share-modal');
  const shareClose = $('share-modal-close');
  const copyBtn = $('copy-link-btn');
  const publicCheck = $('share-public-check');

  shareBtn.addEventListener('click', async () => {
    $('share-link-input').value = 'Generating\u2026';
    shareModal.classList.remove('hidden');
    await doShare(false);
  });

  shareClose.addEventListener('click', () => shareModal.classList.add('hidden'));
  shareModal.addEventListener('click', e => { if (e.target === shareModal) shareModal.classList.add('hidden'); });

  copyBtn.addEventListener('click', () => {
    const val = $('share-link-input').value;
    if (!val || val.startsWith('Generating') || val.startsWith('Failed')) return;
    navigator.clipboard.writeText(val).then(() => {
      copyBtn.textContent = 'Copied!';
      setTimeout(() => { copyBtn.textContent = 'Copy'; }, 2000);
    });
  });

  publicCheck.addEventListener('change', () => {
    $('share-link-input').value = 'Updating\u2026';
    doShare(publicCheck.checked);
  });

  const expirySelect = $('share-expiry');
  if (expirySelect) {
    expirySelect.addEventListener('change', () => {
      doShare(publicCheck.checked);
    });
  }
}

// ── Library ───────────────────────────────────────────────

function initLibrary() {
  const libraryBtn = $('library-btn');
  const libraryModal = $('library-modal');
  const libraryClose = $('library-modal-close');
  const libraryList = $('library-list');

  libraryBtn.addEventListener('click', async () => {
    libraryModal.classList.remove('hidden');
    libraryList.innerHTML = '<p style="font-size:14px;color:var(--text-muted)">Loading\u2026</p>';
    try {
      const res = await fetch('/api/library');
      const sets = await res.json();
      if (sets.length === 0) {
        libraryList.innerHTML = '<p style="font-size:14px;color:var(--text-muted)">No public study sets yet.</p>';
        return;
      }
      const owned = ownedSets();
      libraryList.innerHTML = sets.map(s => `
        <div class="library-item">
          <div class="library-item-main">
            <span class="library-item-title">${escHtml(s.title || 'Untitled set')}</span>
            <span class="library-item-date">${escHtml(expiryLabel(s))}</span>
          </div>
          <button class="btn btn-secondary btn-sm" data-open="${escHtml(s.id)}">Open</button>
          ${owned[s.id] ? `<button class="btn btn-ghost btn-sm library-remove" data-remove="${escHtml(s.id)}">Remove</button>` : ''}
        </div>
      `).join('');
      libraryList.querySelectorAll('[data-open]').forEach(btn => {
        btn.addEventListener('click', () => openStudyById(btn.dataset.open, libraryModal));
      });
      libraryList.querySelectorAll('[data-remove]').forEach(btn => {
        btn.addEventListener('click', async () => {
          btn.disabled = true;
          const removed = await removeSet(btn.dataset.remove);
          if (removed) libraryBtn.click();
          else btn.disabled = false;
        });
      });
    } catch {
      libraryList.innerHTML = '<p style="font-size:14px;color:var(--text-muted)">Failed to load library.</p>';
    }
  });

  libraryClose.addEventListener('click', () => libraryModal.classList.add('hidden'));
  libraryModal.addEventListener('click', e => { if (e.target === libraryModal) libraryModal.classList.add('hidden'); });
}

async function removeSet(id) {
  const token = ownedSets()[id];
  if (!token) return false;
  try {
    const res = await fetch(`/api/study/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: { 'x-owner-token': token },
    });
    if (!res.ok) return false;
    forgetOwnership(id);
    return true;
  } catch {
    return false;
  }
}

async function openStudyById(id, closeModal) {
  if (closeModal) closeModal.classList.add('hidden');
  showSection('loading');
  setLoadingMessage('Loading study set\u2026');
  try {
    const res = await fetch(`/api/study/${id}`);
    const json = await res.json();
    if (!res.ok || !json.success) { showSection('upload'); showError(json.error || 'Study set not found.'); return; }
    state.data = json.data;
    state.card = 0; state.cardFlipped = false; state.gridVisible = false;
    state.quizIndex = 0; state.quizAnswers = {}; state.quizRevealed = {};
    renderResults(json.data);
    showSection('results');
  } catch {
    showSection('upload');
    showError('Could not load study set.');
  }
}

async function loadSharedStudy() {
  const id = new URLSearchParams(location.search).get('study');
  if (!id) return false;
  await openStudyById(id, null);
  return true;
}

// ── Init ──────────────────────────────────────────────────

initSetupModal();
initUpload();
initTabs();
initTheme();
initShare();
initLibrary();
showSection('upload');
updateSettingsBtn();

loadConfig().then(() => {
  applyKeyMode();
  applyLimits();
  const sharedId = new URLSearchParams(location.search).get('study');
  if (sharedId) {
    loadSharedStudy();
  } else if (!getApiKey() && !serverHasKey) {
    $('setup-close').classList.add('hidden');
    showModal();
  }
});
