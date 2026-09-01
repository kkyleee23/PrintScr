# PrintScreen

Upload a PDF, PPTX, DOCX, XLSX or image and get back a structured reviewer: a summary, key terms, flashcards and a practice quiz — built only from what is actually in the file.

**Live:** https://printscr.vercel.app

> Runs as a single Vercel Function. Uploads are capped at 4 MB there, since Vercel rejects request bodies over 4.5 MB before your code sees them. Oversized files get pointed at a compressor rather than failing silently.

## How it works

1. **Upload** — `multer` handles the incoming file, writing to a temp directory.
2. **Extract** — `utils/fileParser.js` pulls plain text out of each format:

   | Format | Library |
   |---|---|
   | PDF | `pdf-parse` |
   | DOCX | `mammoth` |
   | XLSX | `exceljs` |
   | PPTX | `jszip` + `xml2js` — unzip the archive, then read the slide XML directly |
   | Images | sent to a vision model as a base64 data URL |

   Scanned, text-free PDFs are rejected with a clear message. No Groq model accepts a PDF as an image.

3. **Generate** — the extracted text goes to Groq via `groq-sdk`. Text uses `openai/gpt-oss-120b`, images use `qwen/qwen3.6-27b`. Both model IDs live in env vars, because Groq retires them on a rolling basis.
4. **Render** — the response is split into summary, key terms, flashcards and quiz, and displayed by the static frontend in `public/`.

## Stack

Node.js · Express · Groq · Multer · no build step, no frontend framework

## Running locally

```bash
git clone https://github.com/kkyleee23/PrintScreen.git
cd PrintScreen
npm install
cp .env.example .env    # then add your own API key
npm run dev             # nodemon on server.js
```

`npm start` runs it without the watcher. Locally the upload cap is 25 MB and uploads land in `uploads/`; both switch to serverless-safe values when `VERCEL` is set.

## Environment

| Variable | Purpose |
|---|---|
| `GROQ_API_KEY` | shared key so visitors can use the app without their own |
| `GROQ_TEXT_MODEL` | text model, default `openai/gpt-oss-120b` |
| `GROQ_VISION_MODEL` | vision model, default `qwen/qwen3.6-27b` |
| `KV_REST_API_URL` / `KV_REST_API_TOKEN` | optional; makes share links and the public library durable |

Without a KV store the share store falls back to memory, and `/api/config` reports `durableShares: false`.

## Layout

```
server.js              Express app, routes, rate limiting, security headers
utils/fileParser.js    per-format text extraction
utils/geminiClient.js  Groq client (name is historical)
utils/store.js         share records and rate-limit counters
public/                frontend (index.html, app.js, style.css)
```

## Why I built it

Reviewing for exams meant re-reading slide decks and handouts one at a time. This turns any of them into something you can actually drill against in one step.

## License

© 2026 Juniz Kyle Sarmiento. All rights reserved.

Published for portfolio and review only — not for reuse, redistribution, modification, or deployment without written permission. See [LICENSE](LICENSE).
