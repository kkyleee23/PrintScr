# PrintScr

Upload a PDF, PPTX, DOCX, XLSX or image and get back a structured reviewer: a summary, key terms, flashcards and a practice quiz, built only from what is actually in the file.

**Live:** https://printscr.vercel.app

> Runs as a single Vercel Function. Uploads are capped at 4 MB there, since Vercel rejects request bodies over 4.5 MB before your code sees them. Oversized files get pointed at a compressor rather than failing silently.

## How it works

1. **Upload**: large photos are shrunk in the browser first, then `multer` handles the incoming file, writing to a temp directory.
2. **Extract**: `utils/fileParser.js` pulls plain text out of each format:

   | Format | Library |
   |---|---|
   | PDF | `pdf-parse` |
   | DOCX | `mammoth` |
   | XLSX | `exceljs` |
   | PPTX | `jszip` + `xml2js`: unzip the archive, then read the slide XML directly |
   | Images | sent to a vision model as a base64 data URL |

   Scanned, text-free PDFs are rejected with a clear message. No Groq model accepts a PDF as an image.

3. **Generate**: the extracted text goes to Groq via `groq-sdk`. Text uses `openai/gpt-oss-120b`, images use `qwen/qwen3.8-27b`. Both model IDs live in env vars, because Groq retires them on a rolling basis. If a configured model is gone, the app falls back to its default.
4. **Check**: `utils/review.js` repairs or drops anything malformed in the answer before it reaches the page.
5. **Study**: flip cards, a quiz that explains each answer, a searchable term list and a text download. The last reviewer stays in the browser. You can leave the waiting screen while it works, and a status island at the top tells you when it is ready.

## Stack

Node.js · Express · Groq · Multer · no build step, no frontend framework

## Running locally

```bash
git clone https://github.com/kkyleee23/PrintScr.git
cd PrintScr
npm install
cp .env.example .env    # then add your own API key
npm run dev             # nodemon on server.js
```

`npm start` runs it without the watcher and `npm test` runs the tests. Locally the upload cap is 25 MB and uploads land in `uploads/`; both switch to serverless-safe values when `VERCEL` is set.

## Environment

| Variable | Purpose |
|---|---|
| `GROQ_API_KEYS` | shared Groq keys, separated by commas. `GROQ_API_KEY` works for a single one |
| `GROQ_TEXT_MODEL` | text model, default `openai/gpt-oss-120b` |
| `GROQ_VISION_MODEL` | vision model, default `qwen/qwen3.8-27b` |
| `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` | optional; makes share links and the public library durable |

Visitors can also save their own Groq key, which skips the shared limits. It stays in their browser and is never stored on the server.

Without Redis, shares live in memory. If Redis is set but unreachable, the Share and Library buttons hide themselves and everything else keeps working.

## Layout

```
server.js              Express app, routes, rate limiting, security headers
utils/fileParser.js    per-format text extraction
utils/geminiClient.js  Groq client (name is historical)
utils/review.js        checks and repairs the model's answer
utils/store.js         share records and rate-limit counters
public/                frontend (index.html, app.js, style.css, fonts)
public/js/             springs, card stack, island, tab bar and sheets
test/                  unit tests
```

## Why I built it

Reviewing for exams meant re-reading slide decks and handouts one at a time. This turns any of them into something you can actually drill against in one step.

## License

© 2026 Juniz Kyle Sarmiento. All rights reserved.

Published for portfolio and review only, not for reuse, redistribution, modification, or deployment without written permission. See [LICENSE](LICENSE).
