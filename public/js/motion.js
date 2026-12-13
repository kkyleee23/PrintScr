export const lessMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export function project(velocity, rate = 0.998) {
  return ((velocity / 1000) * rate) / (1 - rate);
}

export function rubberband(distance, size, constant = 0.55) {
  return (distance * size * constant) / (size + constant * Math.abs(distance));
}

export function springAt({ from, to, velocity = 0, response = 0.4, damping = 1 }, t) {
  const omega = (2 * Math.PI) / response;
  const start = from - to;
  if (damping >= 1) {
    const b = velocity + omega * start;
    const decay = Math.exp(-omega * t);
    return { value: to + (start + b * t) * decay, velocity: (b - omega * (start + b * t)) * decay };
  }
  const real = damping * omega;
  const wave = omega * Math.sqrt(1 - damping * damping);
  const b = (velocity + real * start) / wave;
  const decay = Math.exp(-real * t);
  const cos = Math.cos(wave * t);
  const sin = Math.sin(wave * t);
  return {
    value: to + decay * (start * cos + b * sin),
    velocity: decay * ((b * wave - real * start) * cos - (start * wave + real * b) * sin),
  };
}

export function spring({ onUpdate, onDone = () => {}, until = null, ...options }) {
  if (lessMotion()) {
    onUpdate(options.to);
    onDone();
    return { stop() {} };
  }
  const began = performance.now();
  let frame = 0;
  const tick = now => {
    const { value, velocity } = springAt(options, Math.max(0, now - began) / 1000);
    const settled = Math.abs(value - options.to) < 0.4 && Math.abs(velocity) < 8;
    if (settled || (until && until(value))) {
      onUpdate(settled ? options.to : value);
      onDone();
      return;
    }
    onUpdate(value);
    frame = requestAnimationFrame(tick);
  };
  frame = requestAnimationFrame(tick);
  return { stop: () => cancelAnimationFrame(frame) };
}

export function createVelocity() {
  let points = [];
  return {
    add(value, time) {
      points.push({ value, time });
      points = points.filter(point => time - point.time <= 90);
    },
    read(time) {
      const recent = points.filter(point => time - point.time <= 90);
      if (recent.length < 2) return 0;
      const first = recent[0];
      const last = recent[recent.length - 1];
      return last.time === first.time ? 0 : ((last.value - first.value) / (last.time - first.time)) * 1000;
    },
    reset() {
      points = [];
    },
  };
}

export function tick(pattern = 8) {
  if (navigator.vibrate) navigator.vibrate(pattern);
}
