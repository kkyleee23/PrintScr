import { el, icon } from './dom.js';
import { lessMotion, tick } from './motion.js';
import { storage } from './storage.js';

export const LETTERS = ['A', 'B', 'C', 'D'];

export function createQuiz(root, questions, title) {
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
    tick(letter === questions[index].answer[0] ? 8 : [12, 60, 12]);
    draw();
    const next = root.querySelector('[data-next]');
    if (next) next.focus({ preventScroll: true });
    root.querySelector('.why').scrollIntoView({ block: 'nearest', behavior: lessMotion() ? 'auto' : 'smooth' });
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
      el('div', { class: 'question' },
        el('div', { class: 'question-top' },
          el('span', { text: `Question ${position + 1} of ${order.length}` }),
          Object.keys(picks).length > 0 && el('span', { text: `${correctCount()} right so far` })),
        el('h2', { class: 'question-text', text: question.question }),
        choices,
        picked && el('div', { class: 'why', role: 'status' },
          el('strong', { text: picked === right ? 'Right.' : `The answer is ${right}.` }),
          question.explanation ? ' ' + question.explanation : '')),
      el('div', { class: 'row-between quiz-bar' },
        el('button', { class: 'btn btn-quiet', type: 'button', disabled: position === 0, onclick: () => go(position - 1) }, icon('prev'), 'Back'),
        !(last && !picked && firstOpen === position && order.filter(i => !picks[i]).length === 1) && el('button', { class: 'btn ' + (picked ? 'btn-main' : 'btn-quiet'), type: 'button', 'data-next': true, onclick: () => go(nextTarget) }, nextLabel, icon('next'))));

    const current = dots.children[position];
    dots.scrollLeft = current.offsetLeft - dots.offsetLeft - (dots.clientWidth - current.offsetWidth) / 2;
  };

  draw();
  return { pick: letter => position < order.length && order[position] !== undefined && LETTERS.indexOf(letter) < questions[order[position]].choices.length && pick(letter) };
}

export function answerText(question) {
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
