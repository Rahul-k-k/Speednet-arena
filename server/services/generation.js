// AI question generation from an uploaded PDF using Google Gemini REST API.
const GEMINI_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta/models';
const DEFAULT_GEN_MODEL = 'gemini-2.5-flash';
const TIMEOUT_MS = 90000;
const DIFFICULTIES = ['low', 'medium', 'high'];

const responseSchema = {
  type: 'OBJECT',
  properties: {
    questions: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          text: { type: 'STRING' },
          options: { type: 'ARRAY', items: { type: 'STRING' } },
          correctAnswer: { type: 'STRING' },
          explanation: { type: 'STRING' },
          difficulty: { type: 'STRING', enum: DIFFICULTIES },
        },
        required: ['text', 'options', 'correctAnswer', 'explanation', 'difficulty'],
        propertyOrdering: ['text', 'options', 'correctAnswer', 'explanation', 'difficulty'],
      },
    },
  },
  required: ['questions'],
  propertyOrdering: ['questions'],
};

function buildInstruction({ categoryName, count, spread }) {
  const spreadLine = spread === 'balanced'
    ? 'Distribute difficulty as evenly as possible across low, medium and high.'
    : `Every question must have difficulty ${spread}.`;
  return `Read the attached PDF and create exactly ${count} multiple-choice questions for the quiz category "${categoryName}".\n` +
    'Rules:\n- Each question must have exactly 4 distinct options and exactly one correct answer.\n' +
    '- correctAnswer must exactly match one option.\n- Questions must be self-contained; students will not see the PDF.\n' +
    '- Give a concise one-sentence explanation.\n' + `- ${spreadLine}\n` +
    '- Use only information supported by the PDF. Do not invent facts. Return only JSON matching the supplied schema.';
}

function rebalance(questions) {
  return questions.map((q, i) => ({ ...q, difficulty: DIFFICULTIES[i % DIFFICULTIES.length] }));
}

function sanitizeGenerated(raw, spread) {
  if (!Array.isArray(raw)) return [];
  const clean = [];
  for (const item of raw) {
    if (!item || typeof item.text !== 'string' || !item.text.trim()) continue;
    let options = Array.isArray(item.options)
      ? [...new Set(item.options.map((o) => String(o == null ? '' : o).trim()).filter(Boolean))]
      : [];
    if (options.length !== 4) continue;
    const correctAnswer = String(item.correctAnswer == null ? '' : item.correctAnswer).trim();
    if (!options.includes(correctAnswer)) continue;
    clean.push({
      text: item.text.trim(), options, correctAnswer,
      explanation: String(item.explanation || '').trim(),
      difficulty: DIFFICULTIES.includes(item.difficulty) ? item.difficulty : 'medium',
    });
  }
  if (spread && spread !== 'balanced') return clean.map((q) => ({ ...q, difficulty: spread }));
  const levels = new Set(clean.map((q) => q.difficulty));
  return clean.length >= 3 && levels.size < 2 ? rebalance(clean) : clean;
}

async function generateQuestionsFromPdf({ pdfBase64, categoryName, count = 15, spread = 'balanced' }) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    const err = new Error('AI generation is not configured (no GEMINI_API_KEY).');
    err.code = 'NO_API_KEY';
    throw err;
  }
  const model = process.env.GEMINI_GEN_MODEL || process.env.GEMINI_MODEL || DEFAULT_GEN_MODEL;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const url = `${GEMINI_BASE_URL}/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const res = await fetch(url, {
      method: 'POST', signal: controller.signal,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [
          { inlineData: { mimeType: 'application/pdf', data: pdfBase64 } },
          { text: buildInstruction({ categoryName, count, spread }) },
        ] }],
        generationConfig: {
          temperature: 0.4, responseMimeType: 'application/json', responseSchema,
          maxOutputTokens: 8192,
        },
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const detail = data?.error?.message || `Gemini request failed (${res.status}).`;
      const err = new Error(detail); err.code = 'AI_ERROR'; err.status = res.status; throw err;
    }
    const text = (data?.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('');
    if (!text) {
      const reason = data?.promptFeedback?.blockReason || data?.candidates?.[0]?.finishReason || 'empty response';
      const err = new Error(`Gemini returned no question data (${reason}).`); err.code = 'AI_ERROR'; throw err;
    }
    let parsed;
    try { parsed = JSON.parse(text); }
    catch {
      const start = text.indexOf('{'); const end = text.lastIndexOf('}');
      if (start < 0 || end <= start) throw new Error('Gemini returned invalid JSON.');
      parsed = JSON.parse(text.slice(start, end + 1));
    }
    return sanitizeGenerated(parsed.questions, spread);
  } catch (e) {
    if (e.name === 'AbortError') { const err = new Error('Gemini request timed out.'); err.code = 'AI_ERROR'; throw err; }
    throw e;
  } finally { clearTimeout(timer); }
}

module.exports = { generateQuestionsFromPdf, DIFFICULTIES, sanitizeGenerated };
