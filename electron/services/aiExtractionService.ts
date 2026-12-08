import * as path from 'node:path';
import type {
  AiBatchExtractReceiptsResult,
  AiExtractReceiptInput,
  AiExtractReceiptResult,
  AiProvider,
  LoadedMediaResult,
} from '../types';
import { listAvailableAiModels, pickBestGeminiFlashModel } from './aiTestService';
import { parseGermanReceiptTextLocally } from './localReceiptParser';
import { loadMediaFile } from './mediaService';

export interface ParsedReceiptFields {
  receiptDate: string;
  purpose: string;
  amount: number | null;
}

const TRANSIENT_RETRY_STATUSES = new Set([429, 500, 502, 503]);
const ALTERNATE_FALLBACK_STATUSES = new Set([429, 503, 504]);
const DEFAULT_RETRY_DELAYS_MS = [1200, 2500];
const SINGLE_REQUEST_TIMEOUT_MS = 25000;
const BATCH_REQUEST_TIMEOUT_MS = 35000;

type ThinkingMode = 'budget0' | 'minimal' | 'none';

const SINGLE_RECEIPT_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    receiptDate: {
      type: 'string',
      description: 'Rechnungs- oder Kassenbondatum im Format TT.MM.JJJJ (oder leerer String).',
    },
    purpose: {
      type: 'string',
      description:
        'Kurzer Verwendungszweck inkl. Händler/Laden (z. B. Lebensmittel (ALDI) oder Bastelmaterial (Deiters), max. 65 Zeichen).',
    },
    amount: {
      type: 'number',
      nullable: true,
      description:
        'Finaler Brutto-Gesamtbetrag / Endbetrag (bei Gesamt, Gesamtbetrag, Summe, Betrag, Endbetrag, Zu zahlen) als Dezimalzahl mit Punkt oder null.',
    },
  },
  required: ['receiptDate', 'purpose', 'amount'],
};

const BATCH_RECEIPT_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    receipts: {
      type: 'array',
      description: 'Liste aller erkannten Belege exakt entsprechend ihrem BELEG #Index.',
      items: {
        type: 'object',
        properties: {
          receiptIndex: {
            type: 'integer',
            description: '0-basierter Index aus der Überschrift === BELEG #<Index> ===.',
          },
          receiptDate: {
            type: 'string',
            description: 'Rechnungs-/Belegdatum im Format TT.MM.JJJJ (oder leerer String).',
          },
          purpose: {
            type: 'string',
            description: 'Kurzer Verwendungszweck inkl. Händler (max. 65 Zeichen).',
          },
          amount: {
            type: 'number',
            nullable: true,
            description:
              'Finaler Gesamtbetrag / Endbetrag (Brutto) als Dezimalzahl mit Punkt oder null.',
          },
        },
        required: ['receiptIndex', 'receiptDate', 'purpose', 'amount'],
      },
    },
  },
  required: ['receipts'],
};

const defaultSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

function normalizeDate(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';

  const isoMatch = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(trimmed);
  if (isoMatch) {
    return `${isoMatch[3].padStart(2, '0')}.${isoMatch[2].padStart(2, '0')}.${isoMatch[1]}`;
  }

  const shortDeMatch = /^(\d{1,2})\.(\d{1,2})\.(\d{2})$/.exec(trimmed);
  if (shortDeMatch) {
    const yy = Number(shortDeMatch[3]);
    const fullYear = yy <= 50 ? 2000 + yy : 1900 + yy;
    return `${shortDeMatch[1].padStart(2, '0')}.${shortDeMatch[2].padStart(2, '0')}.${fullYear}`;
  }

  const deMatch = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(trimmed);
  if (deMatch) {
    return `${deMatch[1].padStart(2, '0')}.${deMatch[2].padStart(2, '0')}.${deMatch[3]}`;
  }

  return trimmed;
}

function normalizeAmount(raw: unknown): number | null {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? Math.round(raw * 100) / 100 : null;
  }
  if (typeof raw !== 'string') return null;
  const cleaned = raw.replace(/[€EUR\s]/gi, '').trim();
  if (!cleaned) return null;

  let normalized = cleaned;
  if (cleaned.includes(',') && cleaned.includes('.')) {
    normalized = cleaned.replace(/\./g, '').replace(',', '.');
  } else if (cleaned.includes(',')) {
    normalized = cleaned.replace(',', '.');
  }

  const num = Number(normalized);
  return Number.isFinite(num) ? Math.round(num * 100) / 100 : null;
}

function stripMarkdownFences(rawText: string): string {
  return rawText
    .replace(/```json\s*/gi, '')
    .replace(/```\s*/g, '')
    .trim();
}

export function parseAiExtractionJson(rawText: string): ParsedReceiptFields | null {
  if (!rawText || typeof rawText !== 'string') return null;
  const stripped = stripMarkdownFences(rawText);
  const start = stripped.indexOf('{');
  const end = stripped.lastIndexOf('}');
  if (start < 0 || end <= start) return null;

  try {
    const parsed = JSON.parse(stripped.slice(start, end + 1)) as Record<string, unknown>;
    return {
      receiptDate: normalizeDate(parsed.receiptDate),
      purpose: typeof parsed.purpose === 'string' ? parsed.purpose.trim() : '',
      amount: normalizeAmount(parsed.amount),
    };
  } catch {
    return null;
  }
}

export function parseAiBatchExtractionJson(
  rawText: string,
  expectedCount: number,
): Array<ParsedReceiptFields | null> {
  const result: Array<ParsedReceiptFields | null> = Array.from(
    { length: expectedCount },
    () => null,
  );
  if (!rawText || typeof rawText !== 'string') return result;

  const stripped = stripMarkdownFences(rawText);
  let items: unknown[] | null = null;

  const objStart = stripped.indexOf('{');
  const objEnd = stripped.lastIndexOf('}');
  const arrStart = stripped.indexOf('[');
  const arrEnd = stripped.lastIndexOf(']');

  if (objStart >= 0 && objEnd > objStart && (arrStart < 0 || objStart < arrStart)) {
    try {
      const parsed = JSON.parse(stripped.slice(objStart, objEnd + 1)) as { receipts?: unknown };
      if (Array.isArray(parsed.receipts)) {
        items = parsed.receipts;
      }
    } catch {
      // unten Array-Fallback versuchen
    }
  }

  if (!items && arrStart >= 0 && arrEnd > arrStart) {
    try {
      const parsedArr = JSON.parse(stripped.slice(arrStart, arrEnd + 1)) as unknown;
      if (Array.isArray(parsedArr)) {
        items = parsedArr;
      }
    } catch {
      return result;
    }
  }

  if (!items) return result;

  items.forEach((rawItem, arrayPos) => {
    if (!rawItem || typeof rawItem !== 'object') return;
    const obj = rawItem as Record<string, unknown>;
    const rawIdx = typeof obj.receiptIndex === 'number' ? obj.receiptIndex : arrayPos;
    const targetIdx = Math.trunc(rawIdx);
    if (targetIdx < 0 || targetIdx >= expectedCount) return;

    result[targetIdx] = {
      receiptDate: normalizeDate(obj.receiptDate),
      purpose: typeof obj.purpose === 'string' ? obj.purpose.trim() : '',
      amount: normalizeAmount(obj.amount),
    };
  });

  return result;
}

const SHARED_GERMAN_EXTRACTION_RULES = [
  'REGELN FÜR DEUTSCHE BELEGE & RECHNUNGEN:',
  '1. GESAMTBETRAG (Feld "amount"): Suche gezielt nach dem finalen Brutto-Endbetrag neben Schlüsselwörtern wie "Gesamt", "Gesamtbetrag", "Endbetrag", "Summe", "Summe EUR", "Betrag", "Rechnungsbetrag", "Zu zahlen", "Zahlbetrag", "Brutto", "TOTAL", "EC-Cash", "Kartenzahlung" oder "Bar".',
  '2. NICHT als Gesamtbetrag nehmen: Zwischensumme, Übertrag, reinen Nettobetrag (wenn Brutto vorhanden ist), einzelne MwSt./USt.-Steuerbeträge, Einzelpreise pro Artikel oder "Gegeben / Rückgeld".',
  '3. MEHRSEITIGE RECHNUNGEN (z. B. METRO): Das Datum steht oft auf Seite 1, der finale Gesamtbetrag meist erst auf der letzten oder vorletzten Seite!',
  '4. DATUM (Feld "receiptDate"): Rechnungs-/Kassenbondatum exakt als TT.MM.JJJJ (ggf. aus TT.MM.JJ oder JJJJ-MM-TT normalisieren).',
  '5. VERWENDUNGSZWECK (Feld "purpose"): Kurz und aussagekräftig inkl. Händler/Laden, z. B. "Lebensmittel (ALDI)" oder "Bastelmaterial (Deiters)", max. 65 Zeichen.',
  '6. Falls "Extrahierter PDF-Text" übergeben wird, lies Zahlen und Schlüsselwörter besonders exakt daraus ab (und gleiche sie ggf. mit angehängten Seitenbildern ab).',
];

function buildExtractionPrompt(input: AiExtractReceiptInput): string {
  const contextHint = input.projectDisplayName
    ? `Kontext: Beleg für "${input.projectDisplayName}"${input.year ? ` (${input.year})` : ''}.`
    : '';
  const fileHint = input.fileName ? `Dateiname: ${input.fileName}` : '';

  return [
    'Du bist ein präziser Buchhaltungs-Assistent für deutsche Jugendfreizeiten und Projekte.',
    contextHint,
    fileHint,
    ...SHARED_GERMAN_EXTRACTION_RULES,
    'Antworte ausschließlich als valides JSON-Objekt mit diesen Feldern:',
    '{',
    '  "receiptDate": "TT.MM.JJJJ oder leerer String",',
    '  "purpose": "Kurzer Verwendungszweck inkl. Händler (max. 65 Zeichen)",',
    '  "amount": 123.45',
    '}',
  ]
    .filter(Boolean)
    .join('\n');
}

function buildBatchExtractionPrompt(count: number): string {
  return [
    `Du bist ein präziser Buchhaltungs-Assistent. Analysiere ALLE ${count} nachfolgenden Belege (BELEG #0 bis BELEG #${count - 1}) in einem Durchgang.`,
    ...SHARED_GERMAN_EXTRACTION_RULES,
    `Ordne jedes Ergebnis über "receiptIndex" (0 bis ${count - 1}) exakt seinem BELEG #Index zu und lasse keinen Beleg aus.`,
    'Antworte ausschließlich als valides JSON-Objekt mit genau einem Feld "receipts" (Array).',
  ].join('\n');
}

type GeminiTextPart = { text: string };
type GeminiInlinePart = { inline_data: { mime_type: string; data: string } };
type GeminiPart = GeminiTextPart | GeminiInlinePart;

type GeminiRawAttemptResult =
  | { ok: true; rawText: string }
  | { ok: false; status: number; errText: string; elapsedMs?: number };

function initialThinkingModeForModel(model: string): ThinkingMode {
  return /gemini-3|latest/i.test(model) ? 'minimal' : 'budget0';
}

function buildMediaPartsFromLoaded(
  media: LoadedMediaResult | null,
  pageImagesBase64?: string[],
): GeminiInlinePart[] {
  if (pageImagesBase64 && pageImagesBase64.length > 0) {
    const parsedParts: GeminiInlinePart[] = [];
    for (const dataUrl of pageImagesBase64) {
      const match = /^data:(image\/[a-zA-Z+.-]+);base64,(.+)$/.exec(dataUrl);
      if (match) {
        parsedParts.push({
          inline_data: {
            mime_type: match[1],
            data: match[2],
          },
        });
      }
    }
    if (parsedParts.length > 0) {
      return parsedParts;
    }
  }

  if (!media) return [];
  return [
    {
      inline_data: {
        mime_type: media.mimeType,
        data: Buffer.from(media.bytes).toString('base64'),
      },
    },
  ];
}

async function callGeminiRawGenerateContent(params: {
  model: string;
  apiKey: string;
  parts: GeminiPart[];
  responseSchema: Record<string, unknown>;
  maxOutputTokens: number;
  timeoutMs: number;
  fetchFn: typeof fetch;
  thinkingMode?: ThinkingMode;
  useResponseSchema?: boolean;
}): Promise<GeminiRawAttemptResult> {
  const thinkingMode = params.thinkingMode ?? initialThinkingModeForModel(params.model);
  const useResponseSchema = params.useResponseSchema ?? true;
  const startedAt = Date.now();
  const payloadBytesApprox = params.parts.reduce((sum, part) => {
    if ('inline_data' in part) return sum + part.inline_data.data.length;
    return sum + part.text.length;
  }, 0);

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(params.model)}:generateContent?key=${encodeURIComponent(params.apiKey)}`;

  const generationConfig: Record<string, unknown> = {
    responseMimeType: 'application/json',
    temperature: 0.1,
    maxOutputTokens: params.maxOutputTokens,
  };
  if (useResponseSchema) {
    generationConfig.responseSchema = params.responseSchema;
  }
  if (thinkingMode === 'budget0') {
    generationConfig.thinkingConfig = { thinkingBudget: 0 };
  } else if (thinkingMode === 'minimal') {
    generationConfig.thinkingConfig = { thinkingLevel: 'minimal' };
  }

  let res: Response;
  try {
    res = await params.fetchFn(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: params.parts }],
        generationConfig,
      }),
      signal: AbortSignal.timeout(params.timeoutMs),
    });
  } catch (err) {
    const elapsedMs = Date.now() - startedAt;
    console.warn(
      `[ejsPDF AI] ${params.model} (${Math.round(payloadBytesApprox / 1024)} KB) Fehler nach ${elapsedMs} ms:`,
      err instanceof Error ? err.message : err,
    );
    if (
      err instanceof Error &&
      (err.name === 'TimeoutError' ||
        err.name === 'AbortError' ||
        err.message.toLowerCase().includes('timeout') ||
        err.message.toLowerCase().includes('aborted'))
    ) {
      return {
        ok: false,
        status: 504,
        elapsedMs,
        errText: `Zeitüberschreitung beim KI-Server (${err.message})`,
      };
    }
    throw err;
  }

  if (!res.ok) {
    const errText = await res.text();
    const elapsedMs = Date.now() - startedAt;
    const compactErr = errText.replace(/\s+/g, ' ').trim().slice(0, 180);
    console.warn(
      `[ejsPDF AI] ${params.model} HTTP ${res.status} nach ${elapsedMs} ms: ${compactErr}`,
    );

    // Bei generischen HTTP-400-Fehlern (z. B. "Request contains an invalid argument.") zuerst thinkingConfig abstufen, dann Schema abschalten
    if (res.status === 400 && thinkingMode !== 'none') {
      const nextMode: ThinkingMode = thinkingMode === 'budget0' ? 'minimal' : 'none';
      return callGeminiRawGenerateContent({
        ...params,
        thinkingMode: nextMode,
      });
    }

    if (res.status === 400 && useResponseSchema) {
      return callGeminiRawGenerateContent({
        ...params,
        useResponseSchema: false,
      });
    }

    return { ok: false, status: res.status, errText, elapsedMs };
  }

  console.info(
    `[ejsPDF AI] ${params.model} OK (${Math.round(payloadBytesApprox / 1024)} KB) in ${Date.now() - startedAt} ms`,
  );

  const data = (await res.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  const rawText = (data.candidates?.[0]?.content?.parts ?? [])
    .map((p) => p.text ?? '')
    .join('')
    .trim();

  return { ok: true, rawText };
}

async function runGeminiWithModelFallbacks(params: {
  initialModel: string;
  apiKey: string;
  parts: GeminiPart[];
  responseSchema: Record<string, unknown>;
  maxOutputTokens: number;
  timeoutMs: number;
  fetchFn: typeof fetch;
  sleepFn: (ms: number) => Promise<void>;
}): Promise<{
  attempt: GeminiRawAttemptResult;
  usedModel: string;
  modelMigrated: boolean;
}> {
  const { initialModel, apiKey, fetchFn, sleepFn, ...callBase } = params;
  let usedModel = initialModel;
  let modelMigrated = false;

  const callWithRetry = async (targetModel: string): Promise<GeminiRawAttemptResult> => {
    let attempt = await callGeminiRawGenerateContent({
      ...callBase,
      model: targetModel,
      apiKey,
      fetchFn,
    });

    for (const delayMs of DEFAULT_RETRY_DELAYS_MS) {
      if (attempt.ok || !TRANSIENT_RETRY_STATUSES.has(attempt.status)) {
        break;
      }
      // Wenn ein 503 bereits >10s gehangen hat, sofort zum Alternativmodell statt erneut 30s zu warten
      if (attempt.status === 503 && (attempt.elapsedMs ?? 0) > 10000) {
        break;
      }
      await sleepFn(delayMs);
      attempt = await callGeminiRawGenerateContent({
        ...callBase,
        model: targetModel,
        apiKey,
        fetchFn,
      });
    }
    return attempt;
  };

  let attempt = await callWithRetry(usedModel);

  // Bei 404 (abgekündigtes Modell) automatisch ein verfügbares Flash-Modell ermitteln und migrieren
  if (!attempt.ok && attempt.status === 404) {
    const available = await listAvailableAiModels('gemini', apiKey, fetchFn);
    const fallbackModel = pickBestGeminiFlashModel(
      available.models.filter((m) => m !== usedModel),
    );
    if (fallbackModel) {
      usedModel = fallbackModel;
      modelMigrated = true;
      attempt = await callWithRetry(usedModel);
    }
  }

  // Bei 503/429/504 vorübergehend auf bis zu 4 gerankte stabile Flash/Pro-Modelle ausweichen (ohne omni)
  if (!attempt.ok && ALTERNATE_FALLBACK_STATUSES.has(attempt.status)) {
    const available = await listAvailableAiModels('gemini', apiKey, fetchFn);
    const alternates = available.models
      .filter((m) => {
        if (m === usedModel) return false;
        const lower = m.toLowerCase();
        return lower.includes('flash') || lower.includes('pro');
      })
      .slice(0, 4);

    for (const altModel of alternates) {
      const altAttempt = await callGeminiRawGenerateContent({
        ...callBase,
        model: altModel,
        apiKey,
        fetchFn,
      });
      if (altAttempt.ok) {
        attempt = altAttempt;
        usedModel = altModel;
        modelMigrated = false;
        break;
      }
    }
  }

  return { attempt, usedModel, modelMigrated };
}

async function resolveInputPartsForGemini(
  input: AiExtractReceiptInput,
  mediaLoader: (filePath: string) => Promise<LoadedMediaResult>,
): Promise<GeminiInlinePart[]> {
  if (input.preferTextOnly && input.extractedText?.trim()) {
    return [];
  }
  if (input.pageImagesBase64 && input.pageImagesBase64.length > 0) {
    return buildMediaPartsFromLoaded(null, input.pageImagesBase64);
  }
  const media = await mediaLoader(input.filePath);
  return buildMediaPartsFromLoaded(media, input.pageImagesBase64);
}

export async function extractReceiptWithAi(params: {
  input: AiExtractReceiptInput;
  provider: AiProvider;
  model: string;
  apiKey: string;
  fetchFn?: typeof fetch;
  mediaLoader?: (filePath: string) => Promise<LoadedMediaResult>;
  sleepFn?: (ms: number) => Promise<void>;
}): Promise<AiExtractReceiptResult> {
  const {
    input,
    provider,
    model,
    apiKey,
    fetchFn = fetch,
    mediaLoader = loadMediaFile,
    sleepFn = defaultSleep,
  } = params;

  if (provider === 'disabled') {
    return {
      ok: false,
      fallbackReason: 'KI-Auslesung ist in den Einstellungen deaktiviert (manueller Modus aktiv).',
    };
  }

  const cleanKey = apiKey.trim();
  if (!cleanKey) {
    return {
      ok: false,
      fallbackReason:
        'Kein KI-API-Key in den Einstellungen hinterlegt. Du kannst alle Felder manuell ausfüllen.',
    };
  }

  const cleanModel =
    model.trim() || (provider === 'gemini' ? 'gemini-3.5-flash-lite' : 'gpt-4o-mini');
  const prompt = buildExtractionPrompt(input);
  const hasTextLayer = Boolean(input.extractedText?.trim());
  const useTextOnly = Boolean(input.preferTextOnly && hasTextLayer);

  try {
    if (provider === 'gemini') {
      let mediaParts: GeminiInlinePart[] = [];
      if (!useTextOnly) {
        try {
          mediaParts = await resolveInputPartsForGemini(input, mediaLoader);
        } catch (err) {
          if (!hasTextLayer) {
            return {
              ok: false,
              fallbackReason:
                err instanceof Error
                  ? `Belegdatei konnte nicht geladen werden: ${err.message}`
                  : 'Belegdatei konnte nicht geladen werden.',
            };
          }
        }
      }

      const parts: GeminiPart[] = [{ text: prompt }];
      if (hasTextLayer) {
        parts.push({ text: `Extrahierter PDF-Text:\n${input.extractedText}` });
      }
      parts.push(...mediaParts);

      const { attempt, usedModel, modelMigrated } = await runGeminiWithModelFallbacks({
        initialModel: cleanModel,
        apiKey: cleanKey,
        parts,
        responseSchema: SINGLE_RECEIPT_RESPONSE_SCHEMA,
        maxOutputTokens: 2048,
        timeoutMs: SINGLE_REQUEST_TIMEOUT_MS,
        fetchFn,
        sleepFn,
      });

      if (!attempt.ok) {
        if (hasTextLayer && input.extractedText) {
          const local = parseGermanReceiptTextLocally(
            input.extractedText,
            input.fileName || path.basename(input.filePath),
          );
          if (local.amount !== null) {
            return {
              ok: true,
              receiptDate: local.receiptDate,
              purpose: local.purpose,
              amount: local.amount,
              usedModel: 'local-text-parser',
            };
          }
        }
        return {
          ok: false,
          fallbackReason: `Gemini-API Fehler (${attempt.status}): ${attempt.errText.slice(0, 400)}`,
        };
      }

      const parsed = parseAiExtractionJson(attempt.rawText);
      if (!parsed) {
        if (hasTextLayer && input.extractedText) {
          const local = parseGermanReceiptTextLocally(
            input.extractedText,
            input.fileName || path.basename(input.filePath),
          );
          if (local.amount !== null) {
            return {
              ok: true,
              receiptDate: local.receiptDate,
              purpose: local.purpose,
              amount: local.amount,
              usedModel: 'local-text-parser',
            };
          }
        }
        return {
          ok: false,
          fallbackReason: 'Gemini-Antwort konnte nicht als JSON interpretiert werden.',
        };
      }

      if (parsed.amount === null && hasTextLayer && input.extractedText) {
        const local = parseGermanReceiptTextLocally(
          input.extractedText,
          input.fileName || path.basename(input.filePath),
        );
        if (local.amount !== null) {
          parsed.amount = local.amount;
        }
        if (!parsed.receiptDate && local.receiptDate) {
          parsed.receiptDate = local.receiptDate;
        }
        if (!parsed.purpose && local.purpose) {
          parsed.purpose = local.purpose;
        }
      }

      return {
        ok: true,
        ...parsed,
        usedModel,
        ...(modelMigrated ? { modelMigrated: true } : {}),
      };
    }

    // OpenAI Vision / Text
    const contentParts: Array<
      | { type: 'text'; text: string }
      | { type: 'image_url'; image_url: { url: string; detail: 'high' } }
    > = [{ type: 'text', text: prompt }];

    if (hasTextLayer) {
      contentParts.push({
        type: 'text',
        text: `Extrahierter PDF-Text:\n${input.extractedText}`,
      });
    }

    if (!useTextOnly) {
      let imageUrls: string[] = [];
      if (input.pageImagesBase64 && input.pageImagesBase64.length > 0) {
        imageUrls = input.pageImagesBase64;
      } else {
        let media: LoadedMediaResult;
        try {
          media = await mediaLoader(input.filePath);
        } catch (err) {
          return {
            ok: false,
            fallbackReason:
              err instanceof Error
                ? `Belegdatei konnte nicht geladen werden: ${err.message}`
                : 'Belegdatei konnte nicht geladen werden.',
          };
        }
        if (media.mimeType === 'application/pdf') {
          if (!hasTextLayer) {
            return {
              ok: false,
              fallbackReason: 'Für OpenAI wurden keine PDF-Seitenbilder übergeben.',
            };
          }
        } else {
          imageUrls = [`data:${media.mimeType};base64,${Buffer.from(media.bytes).toString('base64')}`];
        }
      }

      for (const imgUrl of imageUrls) {
        contentParts.push({
          type: 'image_url',
          image_url: { url: imgUrl, detail: 'high' },
        });
      }
    }

    const executeOpenAi = () =>
      fetchFn('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${cleanKey}`,
        },
        body: JSON.stringify({
          model: cleanModel,
          response_format: { type: 'json_object' },
          temperature: 0.1,
          messages: [{ role: 'user', content: contentParts }],
        }),
        signal: AbortSignal.timeout(SINGLE_REQUEST_TIMEOUT_MS),
      });

    let res = await executeOpenAi();
    if (!res.ok && TRANSIENT_RETRY_STATUSES.has(res.status)) {
      await sleepFn(DEFAULT_RETRY_DELAYS_MS[0]);
      res = await executeOpenAi();
    }

    if (!res.ok) {
      const errText = await res.text();
      return {
        ok: false,
        fallbackReason: `OpenAI-API Fehler (${res.status}): ${errText.slice(0, 400)}`,
      };
    }

    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const rawText = data.choices?.[0]?.message?.content ?? '';
    const parsed = parseAiExtractionJson(rawText);
    if (!parsed) {
      return {
        ok: false,
        fallbackReason: 'OpenAI-Antwort konnte nicht als JSON interpretiert werden.',
      };
    }

    return {
      ok: true,
      ...parsed,
      usedModel: cleanModel,
    };
  } catch (err) {
    return {
      ok: false,
      fallbackReason:
        err instanceof Error
          ? `KI-Auslesung fehlgeschlagen (Offline/Timeout?): ${err.message}`
          : 'KI-Auslesung fehlgeschlagen.',
    };
  }
}

async function runWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T, idx: number) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let cursor = 0;

  const runners = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (cursor < items.length) {
      const idx = cursor;
      cursor += 1;
      results[idx] = await worker(items[idx], idx);
    }
  });

  await Promise.all(runners);
  return results;
}

export async function extractReceiptsBatchWithAi(params: {
  inputs: AiExtractReceiptInput[];
  provider: AiProvider;
  model: string;
  apiKey: string;
  fetchFn?: typeof fetch;
  mediaLoader?: (filePath: string) => Promise<LoadedMediaResult>;
  sleepFn?: (ms: number) => Promise<void>;
}): Promise<AiBatchExtractReceiptsResult> {
  const {
    inputs,
    provider,
    model,
    apiKey,
    fetchFn = fetch,
    mediaLoader = loadMediaFile,
    sleepFn = defaultSleep,
  } = params;

  if (inputs.length === 0) {
    return { results: [] };
  }

  if (provider === 'disabled') {
    return {
      results: inputs.map(() => ({
        ok: false,
        fallbackReason: 'KI-Auslesung ist in den Einstellungen deaktiviert (manueller Modus aktiv).',
      })),
    };
  }

  const cleanKey = apiKey.trim();
  if (!cleanKey) {
    return {
      results: inputs.map(() => ({
        ok: false,
        fallbackReason:
          'Kein KI-API-Key in den Einstellungen hinterlegt. Du kannst alle Felder manuell ausfüllen.',
      })),
    };
  }

  // Bei 1 Beleg direkt die fokussierte Einzelabfrage nutzen
  if (inputs.length === 1) {
    const single = await extractReceiptWithAi({
      input: inputs[0],
      provider,
      model,
      apiKey,
      fetchFn,
      mediaLoader,
      sleepFn,
    });
    return {
      results: [single],
      usedModel: single.usedModel,
      modelMigrated: single.modelMigrated,
    };
  }

  const cleanModel =
    model.trim() || (provider === 'gemini' ? 'gemini-3.5-flash-lite' : 'gpt-4o-mini');

  // Gemini: Alle Belege des Chunks in EINEM kombinierten Multi-Modal-Prompt analysieren
  if (provider === 'gemini') {
    try {
      const perItemMediaParts = await runWithConcurrency(inputs, 4, async (item) => {
        try {
          return {
            ok: true as const,
            mediaParts: await resolveInputPartsForGemini(item, mediaLoader),
          };
        } catch (err) {
          return {
            ok: false as const,
            error: err instanceof Error ? err.message : 'Datei nicht lesbar',
            mediaParts: [] as GeminiInlinePart[],
          };
        }
      });

      const parts: GeminiPart[] = [{ text: buildBatchExtractionPrompt(inputs.length) }];
      inputs.forEach((item, idx) => {
        const displayName = item.fileName || path.basename(item.filePath);
        const proj = item.projectDisplayName ? ` | Projekt: ${item.projectDisplayName}` : '';
        const yr = item.year ? ` (${item.year})` : '';
        parts.push({
          text: `\n=== BELEG #${idx} | Datei: ${displayName}${proj}${yr} ===`,
        });
        if (item.extractedText?.trim()) {
          parts.push({
            text: `Extrahierter PDF-Text für BELEG #${idx}:\n${item.extractedText}`,
          });
        }
        const mediaEntry = perItemMediaParts[idx];
        if (mediaEntry?.ok && mediaEntry.mediaParts.length > 0) {
          parts.push(...mediaEntry.mediaParts);
        }
      });

      const { attempt, usedModel, modelMigrated } = await runGeminiWithModelFallbacks({
        initialModel: cleanModel,
        apiKey: cleanKey,
        parts,
        responseSchema: BATCH_RECEIPT_RESPONSE_SCHEMA,
        maxOutputTokens: 4096,
        timeoutMs: BATCH_REQUEST_TIMEOUT_MS,
        fetchFn,
        sleepFn,
      });

      if (attempt.ok) {
        const parsedBatch = parseAiBatchExtractionJson(attempt.rawText, inputs.length);
        const results: AiExtractReceiptResult[] = parsedBatch.map((entry) =>
          entry
            ? {
                ok: true,
                ...entry,
                usedModel,
                ...(modelMigrated ? { modelMigrated: true } : {}),
              }
            : {
                ok: false,
                fallbackReason: 'Beleg wurde in der Sammelantwort nicht zurückgegeben.',
              },
        );

        // Falls die KI einen Index im Sammel-Prompt übersprungen hat, gezielt einzeln nachziehen
        const missingIndices = results
          .map((r, i) => (r.ok ? -1 : i))
          .filter((i) => i >= 0);

        if (missingIndices.length > 0 && missingIndices.length < inputs.length) {
          await runWithConcurrency(missingIndices, 3, async (missingIdx) => {
            results[missingIdx] = await extractReceiptWithAi({
              input: inputs[missingIdx],
              provider,
              model: usedModel,
              apiKey: cleanKey,
              fetchFn,
              mediaLoader,
              sleepFn,
            });
          });
        }

        if (results.some((r) => r.ok)) {
          return { results, usedModel, modelMigrated };
        }
      }
    } catch {
      // Fallback unten auf parallele Einzelaufrufe
    }
  }

  // Fallback (oder OpenAI): sequentiell bei Gemini inkl. Sticky-Working-Model (schont RPM/429 & vermeidet erneute Timeouts)
  let stickyModel = cleanModel;
  const fallbackResults: AiExtractReceiptResult[] =
    provider === 'gemini'
      ? await (async () => {
          const seq: AiExtractReceiptResult[] = [];
          for (let i = 0; i < inputs.length; i += 1) {
            if (i > 0) await sleepFn(350);
            const singleRes = await extractReceiptWithAi({
              input: inputs[i],
              provider,
              model: stickyModel,
              apiKey: cleanKey,
              fetchFn,
              mediaLoader,
              sleepFn,
            });
            if (singleRes.ok && singleRes.usedModel && singleRes.usedModel !== 'local-text-parser') {
              stickyModel = singleRes.usedModel;
            }
            seq.push(singleRes);
          }
          return seq;
        })()
      : await runWithConcurrency(inputs, 3, (item) =>
          extractReceiptWithAi({
            input: item,
            provider,
            model: cleanModel,
            apiKey: cleanKey,
            fetchFn,
            mediaLoader,
            sleepFn,
          }),
        );

  const migrated = fallbackResults.find((r) => r.modelMigrated && r.usedModel);
  return {
    results: fallbackResults,
    usedModel: migrated?.usedModel ?? fallbackResults.find((r) => r.usedModel)?.usedModel,
    modelMigrated: Boolean(migrated),
  };
}
