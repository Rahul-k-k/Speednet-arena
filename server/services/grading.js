// Free-text grading: exact match is authoritative; Gemini can only rescue an exact-match miss.
const GEMINI_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta/models';
const DEFAULT_MODEL = 'gemini-2.5-flash';
const TIMEOUT_MS = 8000;

function normalize(value) { return String(value == null ? '' : value).trim().toLowerCase(); }
function isExactMatch(userAnswer, correctAnswer) {
  const a = normalize(userAnswer); const b = normalize(correctAnswer);
  return b.length > 0 && a === b;
}

async function gradeWithAI({ questionText, correctAnswer, userAnswer }) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  const model = process.env.GEMINI_GRADE_MODEL || process.env.GEMINI_MODEL || DEFAULT_MODEL;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const url = `${GEMINI_BASE_URL}/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const res = await fetch(url, {
      method: 'POST', signal: controller.signal,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text:
          'You grade a student short free-text answer to a computer-networking question. Decide whether it is substantively equivalent to the expected answer. Accept correct synonyms, abbreviations and formatting differences; reject factually wrong answers. Return only JSON with isCorrect (boolean) and reason (at most 12 words).' }] },
        contents: [{ role: 'user', parts: [{ text:
          `Question: ${questionText}\nExpected answer: ${correctAnswer}\nStudent answer: ${userAnswer}` }] }],
        generationConfig: { temperature: 0, responseMimeType: 'application/json',
          responseSchema: { type: 'OBJECT', properties: {
            isCorrect: { type: 'BOOLEAN' }, reason: { type: 'STRING' },
          }, required: ['isCorrect', 'reason'], propertyOrdering: ['isCorrect', 'reason'] }, maxOutputTokens: 128 },
      }),
    });
    if (!res.ok) return null;
    const data = await res.json();
    const text = (data?.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('');
    if (!text) return null;
    const parsed = JSON.parse(text);
    if (typeof parsed.isCorrect !== 'boolean') return null;
    return { isCorrect: parsed.isCorrect, reason: String(parsed.reason || '').slice(0, 200) };
  } catch { return null; }
  finally { clearTimeout(timer); }
}

async function gradeFreeText({ questionText, correctAnswer, userAnswer }) {
  if (isExactMatch(userAnswer, correctAnswer)) return { isCorrect: true, gradedBy: 'exact', aiReason: '' };
  if (!normalize(userAnswer)) return { isCorrect: false, gradedBy: 'exact', aiReason: '' };
  const ai = await gradeWithAI({ questionText, correctAnswer, userAnswer });
  if (ai?.isCorrect === true) return { isCorrect: true, gradedBy: 'ai', aiReason: ai.reason };
  return { isCorrect: false, gradedBy: 'exact', aiReason: '' };
}
module.exports = { gradeFreeText, isExactMatch, normalize };
