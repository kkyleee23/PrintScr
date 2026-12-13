import test from 'node:test';
import assert from 'node:assert/strict';
import { createVelocity, project, rubberband, springAt } from '../public/js/motion.js';

test('a spring starts where it is and ends at its target', () => {
  for (const damping of [1, 0.8]) {
    const options = { from: 40, to: 200, velocity: 300, damping };
    assert.equal(springAt(options, 0).value, 40);
    assert.ok(Math.abs(springAt(options, 0).velocity - 300) < 1e-6);
    assert.ok(Math.abs(springAt(options, 2).value - 200) < 0.1);
  }
});

test('the reported velocity matches the change in value', () => {
  for (const damping of [1, 0.75]) {
    const options = { from: 0, to: 100, velocity: -50, damping };
    const step = 1e-5;
    const slope = (springAt(options, 0.1 + step).value - springAt(options, 0.1 - step).value) / (2 * step);
    assert.ok(Math.abs(slope - springAt(options, 0.1).velocity) < 0.01);
  }
});

test('only an underdamped spring overshoots', () => {
  const peak = damping => Math.max(...Array.from({ length: 200 }, (_, i) => springAt({ from: 0, to: 100, damping }, i / 100).value));
  assert.ok(peak(1) <= 100);
  assert.ok(peak(0.7) > 101);
});

test('a flick lands further than a slow drag, in the same direction', () => {
  assert.ok(project(900) > project(200));
  assert.ok(project(-900) < 0);
});

test('a rubber band always moves less than the finger', () => {
  assert.ok(rubberband(100, 300) < 100);
  assert.ok(rubberband(200, 300) > rubberband(100, 300));
  assert.equal(rubberband(-100, 300), -rubberband(100, 300));
});

test('velocity ignores movement that stopped before release', () => {
  const velocity = createVelocity();
  velocity.add(0, 0);
  velocity.add(50, 50);
  assert.equal(velocity.read(50), 1000);
  assert.equal(velocity.read(400), 0);
});
