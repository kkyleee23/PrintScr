import { $, icon } from './dom.js';

const node = $('island');
const body = node.querySelector('.island-body');
const mark = node.querySelector('.island-mark');
const title = node.querySelector('.island-title');
const detail = node.querySelector('.island-detail');
const clock = node.querySelector('.island-clock');
const button = node.querySelector('.island-btn');

let timer = 0;
let ticker = 0;
let run = null;

function fit() {
  node.style.width = body.offsetWidth + 'px';
  node.style.height = body.offsetHeight + 'px';
}

function clear() {
  clearTimeout(timer);
  clearInterval(ticker);
  clock.textContent = '';
}

export function hideIsland() {
  clear();
  node.classList.remove('is-open');
  button.tabIndex = -1;
}

export function showIsland({ icon: name, text, note = '', action = null, since = null, hold = 2600 }) {
  clear();
  mark.replaceChildren(icon(name));
  title.textContent = text;
  detail.textContent = note;
  detail.hidden = !note;
  button.hidden = !action;
  button.tabIndex = 0;
  button.textContent = action ? action.label : '';
  run = action ? action.run : null;
  if (since) {
    const write = () => {
      const seconds = Math.floor((Date.now() - since) / 1000);
      clock.textContent = Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
    };
    write();
    ticker = setInterval(write, 1000);
  }
  clock.hidden = !since;
  fit();
  node.classList.add('is-open');
  if (hold) timer = setTimeout(hideIsland, hold);
}

button.addEventListener('click', () => {
  const action = run;
  hideIsland();
  if (action) action();
});

window.addEventListener('resize', fit);
