import { tick } from './motion.js';

const SLOP = 8;

export function createTabBar(bar, { onSelect }) {
  const tabs = [...bar.querySelectorAll('.tab')];
  const pill = bar.querySelector('.tab-pill');
  let current = tabs[0];
  let grab = null;
  let slid = false;

  const rest = () => {
    if (!current.offsetWidth) return;
    pill.style.width = current.offsetWidth + 'px';
    pill.style.height = current.offsetHeight + 'px';
    pill.style.transform = `translate3d(${current.offsetLeft}px, ${current.offsetTop}px, 0)`;
  };

  const select = name => {
    current = tabs.find(tab => tab.dataset.tab === name);
    for (const tab of tabs) {
      tab.setAttribute('aria-selected', String(tab === current));
      tab.tabIndex = tab === current ? 0 : -1;
    }
    rest();
  };

  const nearest = x => tabs.reduce((best, tab) => {
    const distance = item => Math.abs(item.offsetLeft + item.offsetWidth / 2 - x);
    return distance(tab) < distance(best) ? tab : best;
  });

  bar.addEventListener('pointerdown', event => {
    slid = false;
    if (event.button !== 0 || getComputedStyle(bar).flexDirection !== 'row') return;
    grab = { id: event.pointerId, x: event.clientX, active: false, over: current };
  });

  bar.addEventListener('pointermove', event => {
    if (!grab || event.pointerId !== grab.id) return;
    if (!grab.active) {
      if (Math.abs(event.clientX - grab.x) < SLOP) return;
      grab.active = true;
      slid = true;
      bar.setPointerCapture(grab.id);
      bar.classList.add('is-sliding');
    }
    const x = event.clientX - bar.getBoundingClientRect().left - bar.clientLeft;
    const over = nearest(x);
    const first = tabs[0];
    const last = tabs[tabs.length - 1];
    const left = Math.min(last.offsetLeft + last.offsetWidth - over.offsetWidth, Math.max(first.offsetLeft, x - over.offsetWidth / 2));
    pill.style.width = over.offsetWidth + 'px';
    pill.style.transform = `translate3d(${left}px, ${over.offsetTop}px, 0) scale(1.06)`;
    if (over !== grab.over) {
      grab.over = over;
      tick();
    }
  });

  const release = event => {
    if (!grab || event.pointerId !== grab.id) return;
    const { active, over } = grab;
    grab = null;
    bar.classList.remove('is-sliding');
    if (!active) return;
    if (event.type === 'pointerup' && over !== current) onSelect(over.dataset.tab);
    else rest();
  };
  bar.addEventListener('pointerup', release);
  bar.addEventListener('pointercancel', release);

  bar.addEventListener('click', event => {
    const tab = event.target.closest('.tab');
    if (slid || !tab) {
      slid = false;
      return;
    }
    onSelect(tab.dataset.tab);
  });

  bar.addEventListener('keydown', event => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    event.stopPropagation();
    const target = tabs[(tabs.indexOf(current) + step + tabs.length) % tabs.length];
    onSelect(target.dataset.tab);
    target.focus();
  });

  new ResizeObserver(rest).observe(bar);
  return { select };
}
