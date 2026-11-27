import 'dotenv/config';
import express, { Request, Response } from 'express';
import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const DATA_DIR = path.resolve(__dirname, '.data');
const STATE_FILE = path.resolve(DATA_DIR, 'farm-state.json');

const ALLOWED_IMAGE_MIME = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
]);

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function getLanguageInstruction(lang: unknown): string {
  if (lang === 'hi') {
    return 'Respond in simple, respectful Hindi (हिन्दी) suitable for Indian farmers. Keep terms clear and practical.';
  }
  if (lang === 'mr') {
    return 'Respond in simple, respectful Marathi (मराठी) suitable for Indian farmers. Keep terms clear and practical.';
  }
  return 'Respond in clear, simple English suitable for ordinary Indian farmers. Avoid technical jargon.';
}

async function ensureSafeDataFile(): Promise<void> {
  if (!STATE_FILE.startsWith(DATA_DIR + path.sep)) {
    throw new Error('Invalid state file path');
  }
  await fs.mkdir(DATA_DIR, { recursive: true });
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '10mb' }));

  // Health & API readiness (never exposes secrets)
  app.get('/api/health', (_req: Request, res: Response) => {
    const hasKey = Boolean(
      process.env.GEMINI_API_KEY &&
        process.env.GEMINI_API_KEY.trim() !== '' &&
        process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'
    );
    res.json({ ok: true, aiConfigured: hasKey });
  });

  // Persistent farm state endpoints (paired with browser localStorage)
  app.get('/api/farm-state', async (_req: Request, res: Response) => {
    try {
      await ensureSafeDataFile();
      const raw = await fs.readFile(STATE_FILE, 'utf-8');
      const parsed = JSON.parse(raw);
      res.json({ found: true, data: parsed });
    } catch {
      res.json({ found: false, data: null });
    }
  });

  app.put('/api/farm-state', async (req: Request, res: Response) => {
    try {
      const payload = req.body;
      if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
        res.status(400).json({ error: 'Invalid farm state payload.' });
        return;
      }
      await ensureSafeDataFile();
      await fs.writeFile(STATE_FILE, JSON.stringify(payload, null, 2), 'utf-8');
      res.json({ ok: true });
    } catch (err) {
      console.error('Failed saving farm state:', err);
      res.status(500).json({ error: 'Could not save farm data on server.' });
    }
  });

  // Crop Health — Gemini Vision Disease & Pest Analysis
  app.post('/api/crop-health/analyze', async (req: Request, res: Response) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error:
          'Gemini AI key is not configured on the server. Add GEMINI_API_KEY in Settings > Secrets to enable photo disease detection.',
      });
      return;
    }

    const {
      imageBase64,
      mimeType,
      cropName,
      varietyName,
      soilLabel,
      locationName,
      weatherSummary,
      farmerNotes,
      language,
    } = req.body ?? {};

    if (typeof imageBase64 !== 'string' || imageBase64.length < 32) {
      res.status(400).json({ error: 'Please upload or capture a crop photo first.' });
      return;
    }
    if (imageBase64.length > 8_500_000) {
      res.status(400).json({ error: 'Image is too large. Please upload a photo under 6 MB.' });
      return;
    }

    const normalizedMime =
      typeof mimeType === 'string' && ALLOWED_IMAGE_MIME.has(mimeType.toLowerCase())
        ? mimeType.toLowerCase() === 'image/jpg'
          ? 'image/jpeg'
          : mimeType.toLowerCase()
        : 'image/jpeg';

    const safeCrop = typeof varietyName === 'string' && varietyName ? varietyName : typeof cropName === 'string' && cropName ? cropName : 'Farm Crop';
    const langRule = getLanguageInstruction(language);

    const promptText = `You are a careful, honest agricultural extension specialist inspecting a farmer's crop photograph.
${langRule}

Farm context:
- Selected Crop / Variety: ${safeCrop}
- Soil Type: ${typeof soilLabel === 'string' ? soilLabel : 'Unknown'}
- Location: ${typeof locationName === 'string' ? locationName : 'India'}
- Weather context: ${typeof weatherSummary === 'string' ? weatherSummary : 'Not specified'}
- Farmer's notes: ${typeof farmerNotes === 'string' && farmerNotes.trim() ? farmerNotes.trim() : 'None'}

Strict clinical & safety rules:
1. If the image is blurry, too dark, not a plant/crop, or too far away to inspect symptoms, set imageClear to false, conditionCategory to "Unclear Image", confidenceLevel to "Uncertain", and politely ask for a clearer close-up photo in daylight.
2. NEVER invent a guaranteed diagnosis, chemical dose (e.g., ml/liter or kg/acre), or unsafe pesticide mixture. Only suggest safe, general treatment categories (such as neem-based botanical spray, copper-based fungicide category, pheromone traps, removing infected leaves, improving drainage) and advise verifying local label instructions with a Krishi Vigyan Kendra (KVK) or agronomist.
3. Keep visibleSymptoms, possibleCauses, preventiveMeasures, and treatmentCategories practical, short, and easy for a farmer to understand.
4. Clearly note uncertainty when multiple conditions look similar.`;

    try {
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: normalizedMime,
                data: imageBase64,
              },
            },
            { text: promptText },
          ],
        },
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              imageClear: {
                type: Type.BOOLEAN,
                description: 'True if leaf/stem/fruit symptoms are clearly visible; false if blurry, dark, or non-plant.',
              },
              clarityNote: {
                type: Type.STRING,
                description: 'Short feedback about photo clarity or what to retake if unclear.',
              },
              possibleCondition: {
                type: Type.STRING,
                description: 'Most likely disease, pest, nutrient deficiency, or Healthy status.',
              },
              conditionCategory: {
                type: Type.STRING,
                description: 'One of: Disease, Pest, Nutrient / Stress, Healthy, Unclear Image.',
              },
              confidenceLevel: {
                type: Type.STRING,
                description: 'One of: High, Moderate, Low, Uncertain.',
              },
              visibleSymptoms: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: '2-4 specific visible observations from the image.',
              },
              possibleCauses: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: '2-3 likely contributing causes (humidity, fungus, sucking pest, deficiency, etc.).',
              },
              preventiveMeasures: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: '2-4 practical preventive farm hygiene & cultural steps.',
              },
              treatmentCategories: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: 'Safe treatment categories without specific chemical dosage numbers.',
              },
              whenToConsultExpert: {
                type: Type.STRING,
                description: 'Clear trigger signs when the farmer should visit KVK or an agriculture officer.',
              },
            },
            required: [
              'imageClear',
              'clarityNote',
              'possibleCondition',
              'conditionCategory',
              'confidenceLevel',
              'visibleSymptoms',
              'possibleCauses',
              'preventiveMeasures',
              'treatmentCategories',
              'whenToConsultExpert',
            ],
          },
        },
      });

      const rawText = (response.text ?? '').trim();
      const parsed = JSON.parse(rawText);
      res.json({
        analysis: {
          ...parsed,
          analyzedCrop: safeCrop,
          analyzedAt: new Date().toISOString(),
          disclaimer:
            'AI image analysis is a preliminary visual screening tool — not a laboratory-confirmed diagnosis.',
        },
      });
    } catch (err) {
      console.error('Gemini crop-health error:', err);
      const message =
        err instanceof Error ? err.message : 'Unable to analyze crop image right now.';
      res.status(502).json({ error: message });
    }
  });

  // Farming Assistant — Grounded Gemini Text Assistant using saved farm context
  app.post('/api/assistant/chat', async (req: Request, res: Response) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error:
          'Gemini AI key is not configured on the server. Add GEMINI_API_KEY in Settings > Secrets to chat with the Farming Assistant.',
      });
      return;
    }

    const { messages, language, farmContext } = req.body ?? {};
    if (!Array.isArray(messages) || messages.length === 0) {
      res.status(400).json({ error: 'Message history is required.' });
      return;
    }

    const safeMessages = messages
      .filter(
        (m) =>
          m &&
          typeof m.text === 'string' &&
          m.text.trim() !== '' &&
          (m.role === 'user' || m.role === 'assistant')
      )
      .slice(-12);

    if (safeMessages.length === 0) {
      res.status(400).json({ error: 'Please enter a valid question.' });
      return;
    }

    const langRule = getLanguageInstruction(language);
    const contextJson = JSON.stringify(farmContext ?? {}, null, 2);

    const systemInstruction = `You are AgriVision's practical Farming Assistant helping an Indian farmer.
${langRule}

Always ground every recommendation in the farmer's ACTUAL saved farm context below. Explain the reason ("why") behind every piece of advice in plain, respectful language.

Rules for honesty & safety:
- Clearly distinguish between: (a) farmer-entered data, (b) live Open-Meteo weather vs. estimated seasonal baseline vs. unavailable weather, (c) uploaded soil lab measurements vs. unmeasured estimates, and (d) simulation model estimates.
- NEVER invent missing soil lab values (pH, N, P, K) or claim an exact chemical fertilizer dose (kg/ha or ml/L) if no soil test report is provided—instead explain which nutrients matter and advise testing soil or checking local KVK rates.
- If a recent Crop Health photo result is included in the context, reference it carefully while reminding that photo screening is not a lab confirmation.
- Keep answers well-structured with short bullet points and clear immediate next steps.

CURRENT FARM CONTEXT:
${contextJson}`;

    try {
      const conversationLines = safeMessages.map((m) =>
        m.role === 'user' ? `Farmer: ${m.text.trim()}` : `Assistant: ${m.text.trim()}`
      );
      const latestPrompt = conversationLines.join('\n\n');

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: latestPrompt,
        config: {
          systemInstruction,
        },
      });

      const reply = (response.text ?? '').trim();
      if (!reply) {
        res.status(502).json({ error: 'Assistant returned an empty response. Please try again.' });
        return;
      }

      res.json({ reply });
    } catch (err) {
      console.error('Gemini assistant error:', err);
      const message =
        err instanceof Error ? err.message : 'Unable to reach the Farming Assistant right now.';
      res.status(502).json({ error: message });
    }
  });

  // Mount Vite dev middleware in development, or serve built dist/ in production
  const isProd = process.env.NODE_ENV === 'production' || process.env.RENDER === 'true';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`AgriVision server running at http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start AgriVision server:', err);
  process.exit(1);
});
