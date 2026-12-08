import type { AiConnectionTestResult, AiProvider } from '../types';

export interface ListAiModelsResult {
  ok: boolean;
  models: string[];
  message?: string;
}

const EXCLUDED_GEMINI_KEYWORDS = [
  'embedding',
  'imagen',
  'veo',
  'aqa',
  'tts',
  'audio',
  'live',
  'robotics',
  'omni',
  'computer-use',
  'learnlm',
  'gemma',
  'deep-research',
  'nano',
  '-image',
  'image-preview',
];

export function rankGeminiModel(modelName: string): number {
  const lower = modelName.toLowerCase();
  const isUnstable = lower.includes('preview') || lower.includes('exp');
  const isDeprecated2x = lower.startsWith('gemini-2.5-') || lower.startsWith('gemini-2.0-');

  if (lower === 'gemini-3.5-flash-lite' || (/^gemini-3\.\d+-flash-lite$/.test(lower) && !isUnstable)) {
    return 0;
  }
  if (lower.includes('flash-lite') && !isUnstable && !isDeprecated2x && !lower.endsWith('-latest')) {
    return 1;
  }
  if (/^gemini-3\.\d+-flash$/.test(lower) && !isUnstable) {
    return 2;
  }
  if (
    lower === 'gemini-flash-lite-latest' ||
    lower === 'gemini-flash-latest' ||
    (lower.includes('flash') && !isUnstable && !isDeprecated2x)
  ) {
    return 3;
  }
  if (isDeprecated2x && !isUnstable) {
    return 4;
  }
  if (lower.includes('pro') && !isUnstable) {
    return 5;
  }
  if (lower.includes('flash')) {
    return 6;
  }
  return 7;
}

export function pickBestGeminiFlashModel(models: string[]): string | null {
  if (models.length === 0) return null;
  const sorted = [...models].sort((a, b) => {
    const rankDiff = rankGeminiModel(a) - rankGeminiModel(b);
    if (rankDiff !== 0) return rankDiff;
    return b.localeCompare(a, 'en', { numeric: true });
  });
  return sorted[0] ?? null;
}

export async function listAvailableAiModels(
  provider: AiProvider,
  apiKey: string,
  fetchFn: typeof fetch = fetch,
): Promise<ListAiModelsResult> {
  if (provider === 'disabled') {
    return { ok: true, models: [], message: 'KI-Anbieter ist deaktiviert.' };
  }

  const trimmedKey = apiKey.trim();
  if (!trimmedKey) {
    return { ok: false, models: [], message: 'Bitte zuerst einen API-Key eingeben.' };
  }

  try {
    if (provider === 'gemini') {
      const url = `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(trimmedKey)}`;
      const res = await fetchFn(url, {
        method: 'GET',
        signal: AbortSignal.timeout(10000),
      });

      if (!res.ok) {
        const errText = await res.text();
        return {
          ok: false,
          models: [],
          message: `Gemini-Fehler (${res.status}): ${errText.slice(0, 220)}`,
        };
      }

      const data = (await res.json()) as {
        models?: Array<{
          name?: string;
          supportedGenerationMethods?: string[];
        }>;
      };

      const filtered = (data.models ?? [])
        .filter((m) => m.supportedGenerationMethods?.includes('generateContent'))
        .map((m) => (m.name ?? '').replace(/^models\//, ''))
        .filter((name) => {
          if (!name) return false;
          const lower = name.toLowerCase();
          return !EXCLUDED_GEMINI_KEYWORDS.some((kw) => lower.includes(kw));
        });

      // Stabile, schnelle Flash-Lite-/Flash-Modelle nach oben sortieren (keine Omni-/Preview-Quotenfallen)
      filtered.sort((a, b) => {
        const rankDiff = rankGeminiModel(a) - rankGeminiModel(b);
        if (rankDiff !== 0) return rankDiff;
        return b.localeCompare(a, 'en', { numeric: true });
      });

      return {
        ok: true,
        models: filtered,
        message: `${filtered.length} nutzbare Gemini-Modelle geladen.`,
      };
    }

    const res = await fetchFn('https://api.openai.com/v1/models', {
      method: 'GET',
      headers: { Authorization: `Bearer ${trimmedKey}` },
      signal: AbortSignal.timeout(10000),
    });

    if (!res.ok) {
      const errText = await res.text();
      return {
        ok: false,
        models: [],
        message: `OpenAI-Fehler (${res.status}): ${errText.slice(0, 220)}`,
      };
    }

    const data = (await res.json()) as { data?: Array<{ id?: string }> };
    const filtered = (data.data ?? [])
      .map((m) => m.id ?? '')
      .filter((id) => /^(gpt-4o|gpt-4\.1|gpt-5|o3|o4)/i.test(id))
      .sort((a, b) => b.localeCompare(a, 'en', { numeric: true }));

    return {
      ok: true,
      models: filtered,
      message: `${filtered.length} OpenAI-Modelle geladen.`,
    };
  } catch (err) {
    return {
      ok: false,
      models: [],
      message: err instanceof Error ? err.message : 'Modelle konnten nicht geladen werden.',
    };
  }
}

export async function testAiConnection(
  provider: AiProvider,
  model: string,
  apiKey: string,
  fetchFn: typeof fetch = fetch,
): Promise<AiConnectionTestResult> {
  if (provider === 'disabled') {
    return {
      ok: true,
      message: 'KI-Auslesung ist deaktiviert. Felder werden im Review-Screen manuell ausgefüllt.',
    };
  }

  const trimmedKey = apiKey.trim();
  if (!trimmedKey) {
    return {
      ok: false,
      message: 'Bitte zuerst einen API-Key eingeben oder speichern.',
    };
  }

  const cleanModel = model.trim() || (provider === 'gemini' ? 'gemini-flash-latest' : 'gpt-4o-mini');

  try {
    if (provider === 'gemini') {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(cleanModel)}?key=${encodeURIComponent(trimmedKey)}`;
      const res = await fetchFn(url, {
        method: 'GET',
        signal: AbortSignal.timeout(10000),
      });
      if (res.ok) {
        return {
          ok: true,
          message: `Verbindung zu Google Gemini (${cleanModel}) erfolgreich bestätigt.`,
        };
      }
      const errBody = await res.text();
      if (res.status === 404) {
        const available = await listAvailableAiModels('gemini', trimmedKey, fetchFn);
        const top = available.models.slice(0, 4).join(', ');
        return {
          ok: false,
          message: top
            ? `Modell "${cleanModel}" nicht verfügbar (404). Verfügbare Modelle für deinen Key z. B.: ${top}`
            : `Gemini-Fehler (404): ${errBody.slice(0, 260)}`,
        };
      }
      return {
        ok: false,
        message: `Gemini-Fehler (${res.status}): ${errBody.slice(0, 260)}`,
      };
    }

    const url = `https://api.openai.com/v1/models/${encodeURIComponent(cleanModel)}`;
    const res = await fetchFn(url, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${trimmedKey}`,
      },
      signal: AbortSignal.timeout(10000),
    });
    if (res.ok) {
      return {
        ok: true,
        message: `Verbindung zu OpenAI (${cleanModel}) erfolgreich bestätigt.`,
      };
    }
    const errBody = await res.text();
    return {
      ok: false,
      message: `OpenAI-Fehler (${res.status}): ${errBody.slice(0, 260)}`,
    };
  } catch (err) {
    return {
      ok: false,
      message:
        err instanceof Error
          ? `Netzwerkfehler beim Testen: ${err.message}`
          : 'Unbekannter Fehler beim Verbindungstest.',
    };
  }
}
