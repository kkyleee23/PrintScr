import { el, icon } from './dom.js';
import { createVelocity, project, rubberband, spring, tick } from './motion.js';

const SLOP = 8;

function frontFace() {
  const text = el('p', { class: 'card-text' });
  const number = el('span', { class: 'card-number' });
  const face = el('div', { class: 'face face-front' },
    el('span', { class: 'card-top' }, el('span', { text: 'Question' }), number),
    text,
    el('span', { class: 'card-hint' }, el('span', { class: 'only-mouse', text: 'Click to flip, or drag for the next card' }), el('span', { class: 'only-touch', text: 'Tap to flip, or swipe for the next card' })));
  return { face, fill(item, index) {
    text.textContent = item.front;
    number.textContent = String(index + 1);
  } };
}

export function createDeck(root, cards) {
  const order = cards.map((_, i) => i);
  let position = 0;
  let flipped = false;
  let offset = 0;
  let motion = null;
  let landing = 0;

  const front = frontFace();
  const below = frontFace();
  const answer = el('p', { class: 'card-text' });
  const detail = el('p', { class: 'card-detail' });
  const back = el('div', { class: 'face face-back' }, el('span', { class: 'card-top' }, el('span', { text: 'Answer' })), answer, detail);
  const card = el('div', { class: 'card', role: 'button', tabindex: '0', 'aria-label': 'Flashcard, press to flip' }, el('div', { class: 'card-inner' }, front.face, back));
  const under = el('div', { class: 'card-under', 'aria-hidden': 'true' }, below.face);
  const stage = el('div', { class: 'deck-stage' }, under, card);
  const prev = el('button', { class: 'round-btn', type: 'button', 'aria-label': 'Previous card' }, icon('prev'));
  const next = el('button', { class: 'round-btn', type: 'button', 'aria-label': 'Next card' }, icon('next'));
  const counter = el('span', { class: 'deck-counter', 'aria-live': 'polite' });
  const fill = el('i');

  const exists = index => index >= 0 && index < cards.length;
  const width = () => stage.clientWidth || 320;

  const setFlipped = value => {
    flipped = value;
    card.classList.toggle('is-flipped', flipped);
    front.face.setAttribute('aria-hidden', String(flipped));
    back.setAttribute('aria-hidden', String(!flipped));
  };

  const setUnder = index => {
    under.hidden = !exists(index);
    if (exists(index)) below.fill(cards[order[index]], index);
  };

  const place = x => {
    offset = x;
    const reach = Math.min(1, Math.abs(x) / width());
    card.style.transform = x ? `translate3d(${x}px, 0, 0) rotate(${(x / width()) * 5}deg)` : '';
    card.style.opacity = reach > 0.6 ? String(1 - (reach - 0.6) / 0.4) : '';
    stage.style.setProperty('--reach', reach.toFixed(3));
    if (!landing) setUnder(x > 0 ? position - 1 : position + 1);
  };

  const count = index => {
    counter.textContent = `${index + 1} of ${cards.length}`;
    fill.style.width = ((index + 1) / cards.length) * 100 + '%';
    prev.disabled = index === 0;
    next.disabled = index === cards.length - 1;
  };

  const draw = () => {
    const item = cards[order[position]];
    card.classList.add('no-motion');
    setFlipped(false);
    front.fill(item, position);
    answer.textContent = item.back;
    detail.textContent = item.detail || '';
    detail.hidden = !item.detail;
    stage.dataset.left = String(Math.min(2, cards.length - 1 - position));
    count(position);
    place(0);
    void card.offsetWidth;
    card.classList.remove('no-motion');
  };

  const land = () => {
    motion = null;
    position += landing;
    landing = 0;
    draw();
  };

  const settle = () => {
    if (motion) motion.stop();
    motion = null;
    if (landing) land();
  };

  const move = (step, velocity = 0) => {
    if (landing) settle();
    if (motion) motion.stop();
    if (!exists(position + step)) {
      motion = spring({ from: offset, to: 0, velocity, response: 0.35, damping: 0.8, onUpdate: place, onDone: () => { motion = null; } });
      return;
    }
    landing = step;
    setUnder(position + step);
    count(position + step);
    const edge = width();
    motion = spring({
      from: offset,
      to: -step * edge * 1.25,
      velocity,
      response: 0.42,
      damping: 1,
      until: value => Math.abs(value) >= edge,
      onUpdate: place,
      onDone: land,
    });
  };

  const speed = createVelocity();
  let grab = null;

  card.addEventListener('pointerdown', event => {
    if (event.button !== 0) return;
    if (landing) settle();
    grab = { id: event.pointerId, x: event.clientX, y: event.clientY, start: offset, active: false };
    speed.reset();
    speed.add(event.clientX, event.timeStamp);
  });

  card.addEventListener('pointermove', event => {
    if (!grab || event.pointerId !== grab.id) return;
    const dx = event.clientX - grab.x;
    if (!grab.active) {
      if (Math.abs(dx) < SLOP || Math.abs(dx) < Math.abs(event.clientY - grab.y)) return;
      if (motion) motion.stop();
      motion = null;
      grab.active = true;
      grab.x = event.clientX;
      grab.start = offset;
      card.setPointerCapture(grab.id);
      card.classList.add('is-dragging');
    }
    speed.add(event.clientX, event.timeStamp);
    const raw = grab.start + event.clientX - grab.x;
    const free = exists(position + (raw > 0 ? -1 : 1));
    place(free ? raw : rubberband(raw, width()));
  });

  const release = event => {
    if (!grab || event.pointerId !== grab.id) return;
    const { active, x, y } = grab;
    grab = null;
    card.classList.remove('is-dragging');
    if (!active) {
      const still = Math.hypot(event.clientX - x, event.clientY - y) < SLOP;
      if (event.type === 'pointerup' && still) setFlipped(!flipped);
      return;
    }
    const velocity = event.type === 'pointercancel' ? 0 : speed.read(event.timeStamp);
    const landed = offset + project(velocity, 0.996);
    const far = Math.abs(landed) > width() * 0.4 && Math.sign(landed) === Math.sign(offset);
    if (far && event.type !== 'pointercancel' && exists(position + (offset > 0 ? -1 : 1))) {
      tick();
      move(offset > 0 ? -1 : 1, velocity);
      return;
    }
    motion = spring({ from: offset, to: 0, velocity, response: 0.35, damping: 0.8, onUpdate: place, onDone: () => { motion = null; } });
  };
  card.addEventListener('pointerup', release);
  card.addEventListener('pointercancel', release);

  card.addEventListener('click', event => {
    if (event.detail === 0) setFlipped(!flipped);
  });
  card.addEventListener('keydown', event => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    setFlipped(!flipped);
  });
  prev.addEventListener('click', () => move(-1));
  next.addEventListener('click', () => move(1));

  root.replaceChildren(stage, el('div', { class: 'deck-bar' }, prev, el('div', { class: 'deck-progress' }, counter, el('span', { class: 'meter' }, fill)), next));
  draw();

  return {
    move,
    flip: () => setFlipped(!flipped),
    shuffle() {
      if (motion) motion.stop();
      motion = null;
      landing = 0;
      for (let i = order.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [order[i], order[j]] = [order[j], order[i]];
      }
      position = 0;
      draw();
    },
  };
}
