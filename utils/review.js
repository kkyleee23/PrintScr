const LETTERS = ['A', 'B', 'C', 'D'];

function asObject(item) {
  if (item && typeof item === 'object' && !Array.isArray(item)) return item;
  if (typeof item !== 'string') return null;
  try {
    const parsed = JSON.parse(item);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function asText(value) {
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number') return String(value);
  if (Array.isArray(value)) return value.map(asText).filter(Boolean).join('\n\n');
  return '';
}

function asList(value) {
  return Array.isArray(value) ? value.map(asObject).filter(Boolean) : [];
}

function withoutLetter(choice) {
  return asText(choice).replace(/^[A-D][.):]\s+/i, '');
}

function answerLetter(answer, choices) {
  const text = asText(answer);
  const letter = text.match(/^([A-D])(?:[.):\s]|$)/i);
  if (letter) return letter[1].toUpperCase();
  const index = choices.findIndex(choice => choice.toLowerCase() === text.toLowerCase());
  return index === -1 ? '' : LETTERS[index];
}

function normalizeReview(raw) {
  const data = asObject(raw) || {};

  const keyTerms = asList(data.keyTerms)
    .map(item => ({ term: asText(item.term), definition: asText(item.definition) }))
    .filter(item => item.term && item.definition);

  const flashcards = asList(data.flashcards)
    .map(item => ({ front: asText(item.front), back: asText(item.back), detail: asText(item.detail) }))
    .filter(item => item.front && item.back);

  const practiceQuestions = asList(data.practiceQuestions)
    .map(item => {
      const choices = Array.isArray(item.choices) ? item.choices.slice(0, 4).map(withoutLetter) : [];
      const answer = answerLetter(item.answer, choices);
      return {
        question: asText(item.question),
        type: 'multiple_choice',
        choices: choices.map((choice, i) => `${LETTERS[i]}. ${choice}`),
        answer,
        explanation: asText(item.explanation),
        usable: choices.length >= 2 && choices.every(Boolean) && LETTERS.indexOf(answer) !== -1 && LETTERS.indexOf(answer) < choices.length,
      };
    })
    .filter(item => item.question && item.usable)
    .map(({ usable, ...item }) => item);

  const review = {
    title: asText(data.title).slice(0, 300) || 'Study review',
    summary: asText(data.summary),
    keyTerms,
    flashcards,
    practiceQuestions,
  };

  if (!review.summary || (flashcards.length === 0 && practiceQuestions.length === 0)) {
    throw new Error('The answer came back incomplete. Please try again.');
  }
  return review;
}

module.exports = { normalizeReview };
