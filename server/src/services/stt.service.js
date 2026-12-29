import { z } from 'zod';
import { env } from '../config/env.js';
import { AppError } from '../middleware/error.middleware.js';

let customSttProvider = null;

/**
 * Override the Speech-to-Text provider (primarily for Vitest mocks or custom ASR engines).
 */
export function setSttProvider(providerFn) {
  customSttProvider = typeof providerFn === 'function' ? providerFn : null;
}

const sttResponseSchema = z.object({
  transcript: z.string().trim().min(1),
  detectedLanguage: z.enum(['gu', 'hi', 'en']).optional(),
});

/**
 * Infer language code ('gu' | 'hi' | 'en') from Unicode script ranges or fallback preference.
 */
export function detectLanguageFromText(text = '', fallbackLang = 'gu') {
  if (typeof text !== 'string' || !text.trim()) {
    return ['gu', 'hi', 'en'].includes(fallbackLang) ? fallbackLang : 'gu';
  }
  if (/[\u0A80-\u0AFF]/.test(text)) return 'gu';
  if (/[\u0900-\u097F]/.test(text)) return 'hi';

  // Common Romanized Gujarati / Hindi factory cues vs pure English
  if (/\b(thayu|chalu|puru|vadhare|aavi|khatam|khali|ketlu)\b/i.test(text)) {
    return ['gu', 'hi', 'en'].includes(fallbackLang) ? fallbackLang : 'gu';
  }
  if (/^[a-zA-Z0-9\s.,!?'"/#\-():+]+$/.test(text.trim())) {
    return 'en';
  }
  return ['gu', 'hi', 'en'].includes(fallbackLang) ? fallbackLang : 'gu';
}

function buildSttPrompt({ languageHint, vocabularyHints = [] }) {
  const vocab = vocabularyHints.filter(Boolean).slice(0, 60).join(', ');
  return [
    'You are a factory shop-floor Speech-to-Text engine for Shiv Furniture Works (India).',
    'Transcribe the audio accurately, preserving Gujarati, Hindi, or English words and order codes like SO-105, MO-00012, PO-00004.',
    languageHint ? `Expected primary language hint: ${languageHint}.` : '',
    vocab ? `Known catalog/operation terms: ${vocab}.` : '',
    'Return strict JSON with keys: {"transcript": string, "detectedLanguage": "gu"|"hi"|"en"}.',
  ]
    .filter(Boolean)
    .join('\n');
}

async function transcribeWithGemini({
  audioBase64,
  mimeType = 'audio/ogg',
  languageHint = 'gu',
  vocabularyHints = [],
}) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    env.GEMINI_MODEL
  )}:generateContent?key=${encodeURIComponent(env.GEMINI_API_KEY)}`;

  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [
        {
          role: 'user',
          parts: [
            { text: buildSttPrompt({ languageHint, vocabularyHints }) },
            {
              inlineData: {
                mimeType: mimeType || 'audio/ogg',
                data: audioBase64,
              },
            },
          ],
        },
      ],
      generationConfig: {
        temperature: 0.1,
        responseMimeType: 'application/json',
      },
    }),
  });

  if (!response.ok) {
    const bodyText = await response.text().catch(() => '');
    throw new AppError(
      `Gemini STT request failed (${response.status}): ${bodyText.slice(0, 180)}`,
      502
    );
  }

  const data = await response.json();
  const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
  let parsedJson;
  try {
    parsedJson = JSON.parse(rawText);
  } catch {
    throw new AppError('STT provider returned invalid JSON response', 502);
  }

  const validated = sttResponseSchema.safeParse(parsedJson);
  if (!validated.success) {
    throw new AppError('STT provider response missing transcript', 502);
  }

  return {
    transcript: validated.data.transcript,
    detectedLanguage:
      validated.data.detectedLanguage ||
      detectLanguageFromText(validated.data.transcript, languageHint),
    transcriptSource: `gemini:${env.GEMINI_MODEL}`,
  };
}

/**
 * Resolve text transcript from either direct text input or base64 audio payload.
 */
export async function transcribeVoiceOrText({
  text = '',
  audioBase64 = '',
  mimeType = 'audio/ogg',
  languageHint = 'gu',
  vocabularyHints = [],
  sttProvider = null,
}) {
  if (typeof text === 'string' && text.trim()) {
    const clean = text.trim();
    return {
      transcript: clean,
      detectedLanguage: detectLanguageFromText(clean, languageHint),
      transcriptSource: 'text',
    };
  }

  if (!audioBase64 || typeof audioBase64 !== 'string') {
    throw new AppError('Provide either a text message or audioBase64 voice note', 400);
  }

  const cleanBase64 = audioBase64.replace(/^data:[^;]+;base64,/i, '').trim();
  const activeProvider = sttProvider || customSttProvider;

  if (activeProvider) {
    const result = await activeProvider({
      audioBase64: cleanBase64,
      mimeType,
      languageHint,
      vocabularyHints,
    });
    const validated = sttResponseSchema.parse(result);
    return {
      transcript: validated.transcript,
      detectedLanguage:
        validated.detectedLanguage ||
        detectLanguageFromText(validated.transcript, languageHint),
      transcriptSource: 'custom_provider',
    };
  }

  if (!env.GEMINI_API_KEY) {
    throw new AppError(
      'Audio transcription is not configured on the server (set GEMINI_API_KEY or send text transcript)',
      503
    );
  }

  return transcribeWithGemini({
    audioBase64: cleanBase64,
    mimeType,
    languageHint,
    vocabularyHints,
  });
}
