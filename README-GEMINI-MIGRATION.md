# SpeedNet Arena — Google Gemini migration

The server-side AI integrations now use Google Gemini for:

- PDF-to-MCQ generation (`server/services/generation.js`)
- Optional free-text grading second opinion (`server/services/grading.js`)

## Configure the API key locally

1. Open a terminal in `server/`.
2. Copy `.env.example` to `.env`.
3. Set `GEMINI_API_KEY` in `server/.env` to a newly generated key from Google AI Studio.
4. Keep `.env` private; it is excluded from the project ZIP and Git.
5. Run `npm install` and `npm run dev` from `server/`.

Default model: `gemini-2.5-flash`. You can override it with `GEMINI_MODEL`, or set separate `GEMINI_GEN_MODEL` and `GEMINI_GRADE_MODEL` values.

The PDF generation route sends the PDF as Gemini inline PDF data and requests JSON-schema-constrained output. AI grading remains fail-closed: exact-match grading always wins, and Gemini can only rescue a non-empty answer that failed exact matching.

## Security

Do not put API keys in source files, frontend environment variables, screenshots, or ZIP files. The key shared in the chat should be revoked and replaced. Never commit `server/.env`.

## Tests

Run `npm test` in `server/`. The existing integration suite uses `mongodb-memory-server`, which may need to download a MongoDB binary on first run. If that download is blocked by network/DNS restrictions, the integration tests cannot complete until the binary is available locally or network access is restored.
