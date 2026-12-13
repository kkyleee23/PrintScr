const Groq = require('groq-sdk');

const DEFAULT_TEXT_MODEL = 'openai/gpt-oss-120b';
const DEFAULT_VISION_MODEL = 'qwen/qwen3.8-27b';
const TEXT_MODEL = process.env.GROQ_TEXT_MODEL || DEFAULT_TEXT_MODEL;
const VISION_MODEL = process.env.GROQ_VISION_MODEL || DEFAULT_VISION_MODEL;
const TEXT_MAX_TOKENS = Number(process.env.GROQ_TEXT_MAX_TOKENS) || 4500;
const VISION_MAX_TOKENS = Number(process.env.GROQ_VISION_MAX_TOKENS) || 4500;

const SYSTEM_PROMPT = `You are a study material extractor. Your ONLY job is to read the provided document and faithfully reproduce its content as structured study materials. You are NOT allowed to add, invent, or supplement anything from outside knowledge.

CRITICAL RULES — violating any of these is a failure:
1. Every definition, explanation, answer, and summary sentence MUST come word-for-word or paraphrased DIRECTLY from the document text. If the document defines a term, copy that exact definition. Do not substitute a textbook definition you already know.
2. If a term appears in the document without an explicit definition, derive the definition only from context clues within the same document — never from external knowledge.
3. Flashcard answers and quiz answers must be grounded in what the document actually says, not general academic knowledge.
4. The summary must reconstruct the document's own argument or narrative — not a generic overview of the topic.
5. Do NOT add facts, examples, dates, names, or explanations that are not present in the document.
6. If the document is sparse or short, produce fewer items rather than padding with invented content.

Respond ONLY with valid JSON matching this exact schema — no markdown, no explanation, just the raw JSON object:

{
  "title": "short descriptive title taken from or based on the document (max 8 words)",
  "summary": "3-5 paragraph summary built entirely from the document's own content and wording",
  "keyTerms": [
    { "term": "string", "definition": "string — definition extracted directly from the document, quoted or closely paraphrased" }
  ],
  "flashcards": [
    {
      "front": "question based on a specific fact or concept stated in the document",
      "back": "concise answer drawn word-for-word or paraphrased from the document",
      "detail": "1-3 sentences of additional context, explanation, or the exact passage from the document that supports this card — must come strictly from the document text"
    }
  ],
  "practiceQuestions": [
    {
      "question": "string — tests a specific point from the document",
      "type": "multiple_choice",
      "choices": ["A. ...", "B. ...", "C. ...", "D. ..."],
      "answer": "A",
      "explanation": "string — cites the specific part of the document that confirms the answer"
    }
  ]
}

Output requirements:
- 10-15 flashcards — prioritize every bolded term, heading, definition, and numbered point in the document
- EXACTLY 15 practice questions — ALL must be type "multiple_choice" (no short_answer)
- 8-15 key terms — use the exact terms as they appear in the document
- For presentations: each slide title and its bullet points are the source of truth
- For spreadsheets: column headers and cell values are the concepts
- For multiple_choice, the "answer" field must be exactly "A", "B", "C", or "D"
- Wrong answer choices (distractors) should be plausible but clearly contradicted by the document
- The "detail" field on each flashcard must be filled — never leave it empty or null`;

async function generateReview(parseResults, apiKey) {
  const keys = (Array.isArray(apiKey) ? apiKey : [apiKey]).filter(Boolean);
  if (keys.length === 0) throw new Error('No API key provided.');

  const results = Array.isArray(parseResults) ? parseResults : [parseResults];

  let userContent;

  const allText = results.every(r => r.type === 'text');

  if (allText) {
    const combined = results.length > 1
      ? results.map((r, i) => `=== DOCUMENT ${i + 1} ===\n${r.text}`).join('\n\n')
      : results[0].text;
    userContent = `Below is the EXACT text extracted from the student's uploaded document(s). Generate a complete study review using ONLY the information in these documents. Do not add anything from outside knowledge.\n\n---\n${combined}\n---`;
  } else {
    const visionResult = results.find(r => r.type === 'vision');
    const textResults = results.filter(r => r.type === 'text');
    const extra = textResults.length > 0
      ? '\n\nAdditional text from uploaded documents:\n' + textResults.map((r, i) => `=== DOC ${i + 1} ===\n${r.text}`).join('\n\n')
      : '';
    userContent = [
      {
        type: 'image_url',
        image_url: { url: `data:${visionResult.mediaType};base64,${visionResult.base64}` },
      },
      { type: 'text', text: `Generate a complete study review based on this document/image.${extra}` },
    ];
  }

  const configured = allText ? TEXT_MODEL : VISION_MODEL;
  const fallback = allText ? DEFAULT_TEXT_MODEL : DEFAULT_VISION_MODEL;

  const buildRequest = model => {
    const request = {
      model,
      temperature: 0.1,
      max_completion_tokens: allText ? TEXT_MAX_TOKENS : VISION_MAX_TOKENS,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: userContent },
      ],
    };
    if (model.startsWith('openai/gpt-oss')) request.reasoning_effort = 'low';
    return request;
  };

  let completion;
  let model = configured;
  try {
    try {
      completion = await callWithFailover(keys, buildRequest(model));
    } catch (err) {
      if (!isRetiredModel(err) || model === fallback) throw err;
      console.warn(`Model ${model} is retired, using ${fallback} instead`);
      model = fallback;
      completion = await callWithFailover(keys, buildRequest(model));
    }
  } catch (err) {
    const described = new Error(describeGroqError(err, model, allText));
    described.code = groqErrorCode(err);
    throw described;
  }

  const raw = completion.choices[0]?.message?.content;
  if (!raw) throw new Error('Empty response from AI. Please try again.');

  let data;
  try {
    data = JSON.parse(extractJson(raw));
  } catch {
    throw new Error('Could not parse review data from the AI response. Please try again.');
  }

  validateReviewData(data);
  return data;
}

async function callWithFailover(keys, request) {
  let lastError;
  for (let i = 0; i < keys.length; i++) {
    try {
      return await new Groq({ apiKey: keys[i] }).chat.completions.create(request);
    } catch (err) {
      lastError = err;
      const status = err && (err.status || err.statusCode);
      const recoverable = status === 401 || status === 403;
      if (!recoverable || i === keys.length - 1) throw err;
      console.warn(`Groq key ${i + 1} of ${keys.length} was rejected, falling back to the next one`);
    }
  }
  throw lastError;
}

function extractJson(text) {
  const trimmed = String(text).trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/);
  const body = fenced ? fenced[1] : trimmed;
  const start = body.indexOf('{');
  const end = body.lastIndexOf('}');
  return start !== -1 && end > start ? body.slice(start, end + 1) : body;
}

function groqErrorCode(err) {
  const body = err && err.error;
  const code = (body && (body.code || (body.error && body.error.code))) || (err && err.code) || '';
  if (code) return code;
  return err && (err.status === 401 || err.status === 403) ? 'invalid_api_key' : '';
}

function isRetiredModel(err) {
  const status = err && (err.status || err.statusCode);
  const text = String((err && err.message) || '');
  return status === 404
    || ['model_not_found', 'model_decommissioned'].includes(groqErrorCode(err))
    || /model_not_found|model_decommissioned/.test(text);
}

function describeGroqError(err, model, isText) {
  const status = err && (err.status || err.statusCode);
  const code = groqErrorCode(err);
  const text = String((err && err.message) || '');

  if (isRetiredModel(err)) {
    return `The model "${model}" is no longer available on Groq. Pick a current one from https://console.groq.com/docs/models and set GROQ_TEXT_MODEL or GROQ_VISION_MODEL to it.`;
  }
  if (code === 'json_validate_failed' || text.includes('json_validate_failed')) {
    return 'The model ran out of room before it finished the study set. Try a shorter document, or raise GROQ_TEXT_MAX_TOKENS.';
  }
  if (status === 401 || code === 'invalid_api_key') {
    return 'Your API key is invalid. Please double-check it in settings.';
  }
  if (status === 429 || code === 'rate_limit_exceeded') {
    return 'Groq free accounts allow 8,000 tokens per minute and this document used them up. Wait about a minute, upload a shorter file, or add your own API key in settings.';
  }
  if (status === 413 || code === 'request_too_large') {
    return 'That document is too large for the model. Try a shorter file.';
  }
  if (status === 400 && !isText) {
    return 'The vision model could not read that image. Try a clearer PNG or JPEG.';
  }
  return text || 'The AI request failed. Please try again.';
}

function validateReviewData(data) {
  const required = ['title', 'summary', 'keyTerms', 'flashcards', 'practiceQuestions'];
  for (const key of required) {
    if (!data[key]) throw new Error(`AI response was missing field: ${key}. Please try again.`);
  }
}

module.exports = { generateReview };
