const test = require('node:test');
const assert = require('node:assert');
const { normalizeReview } = require('../utils/review');

const base = {
  title: 'Cells',
  summary: 'A summary.',
  keyTerms: [{ term: 'Mitosis', definition: 'Two cells.' }],
  flashcards: [{ front: 'Q', back: 'A', detail: '' }],
  practiceQuestions: [{ question: 'Pick', choices: ['A. One', 'B. Two', 'C. Three', 'D. Four'], answer: 'B' }],
};

test('a well formed review keeps its content', () => {
  const review = normalizeReview(base);
  assert.equal(review.practiceQuestions[0].answer, 'B');
  assert.deepEqual(review.practiceQuestions[0].choices, ['A. One', 'B. Two', 'C. Three', 'D. Four']);
});

test('key terms returned as JSON strings are read', () => {
  const review = normalizeReview({ ...base, keyTerms: ['{"term":"G1","definition":"The cell grows."}', 'broken'] });
  assert.deepEqual(review.keyTerms, [{ term: 'G1', definition: 'The cell grows.' }]);
});

test('an answer written out in full becomes its letter', () => {
  const pick = answer => normalizeReview({ ...base, practiceQuestions: [{ ...base.practiceQuestions[0], answer }] }).practiceQuestions[0].answer;
  assert.equal(pick('C. Three'), 'C');
  assert.equal(pick('four'), 'D');
  assert.equal(pick('a'), 'A');
});

test('choices without letters get them', () => {
  const review = normalizeReview({ ...base, practiceQuestions: [{ question: 'Pick', choices: ['One', 'Two'], answer: 'Two' }] });
  assert.deepEqual(review.practiceQuestions[0].choices, ['A. One', 'B. Two']);
  assert.equal(review.practiceQuestions[0].answer, 'B');
});

test('a question whose answer is not among the choices is dropped', () => {
  const review = normalizeReview({ ...base, practiceQuestions: [{ question: 'Pick', choices: ['One', 'Two'], answer: 'D' }] });
  assert.equal(review.practiceQuestions.length, 0);
});

test('an empty review is refused', () => {
  assert.throws(() => normalizeReview({ title: 'x', summary: 's' }), /incomplete/);
  assert.throws(() => normalizeReview(null), /incomplete/);
});
