import { createVelocity, project, rubberband, spring } from './motion.js';

const phone = window.matchMedia('(max-width: 699px)');

export function setUpSheet(dialog) {
  const grip = dialog.querySelector('.sheet-grip');
  const speed = createVelocity();
  let grab = null;
  let offset = 0;
  let motion = null;

  const place = y => {
    offset = y;
    dialog.style.transform = y ? `translate3d(0, ${y}px, 0)` : '';
  };

  dialog.addEventListener('click', event => {
    if (event.target !== dialog) return;
    const box = dialog.getBoundingClientRect();
    const inside = event.clientX >= box.left && event.clientX <= box.right && event.clientY >= box.top && event.clientY <= box.bottom;
    if (!inside) dialog.close();
  });

  dialog.addEventListener('close', () => {
    if (motion) motion.stop();
    dialog.classList.remove('is-dragging');
    place(0);
  });

  grip.addEventListener('pointerdown', event => {
    if (event.button !== 0 || !phone.matches || event.target.closest('button')) return;
    if (motion) motion.stop();
    grip.setPointerCapture(event.pointerId);
    grab = { id: event.pointerId, y: event.clientY, start: offset };
    speed.reset();
    speed.add(event.clientY, event.timeStamp);
    dialog.classList.add('is-dragging');
  });

  grip.addEventListener('pointermove', event => {
    if (!grab || event.pointerId !== grab.id) return;
    speed.add(event.clientY, event.timeStamp);
    const raw = grab.start + event.clientY - grab.y;
    place(raw < 0 ? rubberband(raw, dialog.offsetHeight) * 0.4 : raw);
  });

  const release = event => {
    if (!grab || event.pointerId !== grab.id) return;
    grab = null;
    const velocity = event.type === 'pointercancel' ? 0 : speed.read(event.timeStamp);
    if (velocity >= 0 && offset + project(velocity) > dialog.offsetHeight * 0.45) {
      dialog.classList.remove('is-dragging');
      dialog.close();
      return;
    }
    motion = spring({ from: offset, to: 0, velocity, response: 0.32, damping: 0.85, onUpdate: place, onDone: () => {
      motion = null;
      dialog.classList.remove('is-dragging');
    } });
  };
  grip.addEventListener('pointerup', release);
  grip.addEventListener('pointercancel', release);
}
