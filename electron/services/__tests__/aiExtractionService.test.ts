import { describe, expect, it, vi } from 'vitest';
import {
  extractReceiptsBatchWithAi,
  extractReceiptWithAi,
  parseAiBatchExtractionJson,
  parseAiExtractionJson,
} from '../aiExtractionService';
import { listAvailableAiModels, rankGeminiModel } from '../aiTestService';

describe('aiExtractionService', () => {
  it('parst und normalisiert JSON mit Markdown-Fences, ISO-Datum und deutschem Betrag', () => {
    const raw = `\`\`\`json
    {
      "receiptDate": "2026-10-15",
      "purpose": "Einkauf Lebensmittel (METRO)",
      "amount": "668,79 €"
    }
    \`\`\``;

    expect(parseAiExtractionJson(raw)).toEqual({
      receiptDate: '15.10.2026',
      purpose: 'Einkauf Lebensmittel (METRO)',
      amount: 668.79,
    });
  });

  it('liefert einen sauberen Fallback ohne Absturz wenn kein API-Key oder deaktiviert', async () => {
    const disabledRes = await extractReceiptWithAi({
      input: { filePath: '/tmp/test.pdf' },
      provider: 'disabled',
      model: '',
      apiKey: '',
    });
    expect(disabledRes.ok).toBe(false);
    expect(disabledRes.fallbackReason).toContain('deaktiviert');

    const noKeyRes = await extractReceiptWithAi({
      input: { filePath: '/tmp/test.pdf' },
      provider: 'gemini',
      model: 'gemini-2.5-flash',
      apiKey: '   ',
    });
    expect(noKeyRes.ok).toBe(false);
    expect(noKeyRes.fallbackReason).toContain('Kein KI-API-Key');
  });

  it('sendet PDF-Bytes nativ an Gemini und parst die strukturierte Antwort', async () => {
    const mockFetch = vi.fn(async () => ({
      ok: true,
      json: async () => ({
        candidates: [
          {
            content: {
              parts: [
                {
                  text: JSON.stringify({
                    receiptDate: '16.10.2026',
                    purpose: 'Kostüme (Deiters)',
                    amount: 20.97,
                  }),
                },
              ],
            },
          },
        ],
      }),
    })) as unknown as typeof fetch;

    const result = await extractReceiptWithAi({
      input: {
        filePath: '/tmp/deiters.pdf',
        projectDisplayName: 'Herbstfreizeit',
        year: '2026',
      },
      provider: 'gemini',
      model: 'gemini-flash-latest',
      apiKey: 'fake-gemini-key',
      fetchFn: mockFetch,
      mediaLoader: async () => ({
        filePath: '/tmp/deiters.pdf',
        mimeType: 'application/pdf',
        bytes: Uint8Array.from([37, 80, 68, 70]),
        convertedFromHeic: false,
      }),
    });

    expect(result).toEqual({
      ok: true,
      receiptDate: '16.10.2026',
      purpose: 'Kostüme (Deiters)',
      amount: 20.97,
      usedModel: 'gemini-flash-latest',
    });
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it('sendet mehrseitige PDF-Seitenbilder an OpenAI Vision und behandelt Netzwerkfehler sauber', async () => {
    const mockFetch = vi.fn(async () => ({
      ok: true,
      json: async () => ({
        choices: [
          {
            message: {
              content: JSON.stringify({
                receiptDate: '15.10.2026',
                purpose: 'METRO Großeinkauf',
                amount: 668.79,
              }),
            },
          },
        ],
      }),
    })) as unknown as typeof fetch;

    const okRes = await extractReceiptWithAi({
      input: {
        filePath: '/tmp/metro.pdf',
        pageImagesBase64: ['data:image/png;base64,AAA', 'data:image/png;base64,BBB'],
      },
      provider: 'openai',
      model: 'gpt-4o-mini',
      apiKey: 'fake-openai-key',
      fetchFn: mockFetch,
      mediaLoader: async () => ({
        filePath: '/tmp/metro.pdf',
        mimeType: 'application/pdf',
        bytes: Uint8Array.from([37, 80, 68, 70]),
        convertedFromHeic: false,
      }),
    });

    expect(okRes.ok).toBe(true);
    expect(okRes.amount).toBe(668.79);

    const failingFetch = vi.fn(async () => {
      throw new Error('ECONNREFUSED');
    }) as unknown as typeof fetch;

    const failRes = await extractReceiptWithAi({
      input: { filePath: '/tmp/bon.jpg' },
      provider: 'openai',
      model: 'gpt-4o-mini',
      apiKey: 'fake-openai-key',
      fetchFn: failingFetch,
      mediaLoader: async () => ({
        filePath: '/tmp/bon.jpg',
        mimeType: 'image/jpeg',
        bytes: Uint8Array.from([1, 2, 3]),
        convertedFromHeic: false,
      }),
    });

    expect(failRes.ok).toBe(false);
    expect(failRes.fallbackReason).toContain('ECONNREFUSED');
  });

  it('wechselt bei Gemini 404 automatisch auf ein verfügbares Flash-Modell', async () => {
    const mockFetch = vi.fn(async (url: string | URL | Request) => {
      const urlStr = String(url);
      if (urlStr.includes('gemini-2.5-flash:generateContent')) {
        return {
          ok: false,
          status: 404,
          text: async () => 'models/gemini-2.5-flash is no longer available',
        } as Response;
      }
      if (urlStr.includes('/v1beta/models?key=')) {
        return {
          ok: true,
          json: async () => ({
            models: [
              {
                name: 'models/gemini-flash-latest',
                supportedGenerationMethods: ['generateContent'],
              },
            ],
          }),
        } as Response;
      }
      if (urlStr.includes('gemini-flash-latest:generateContent')) {
        return {
          ok: true,
          json: async () => ({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        receiptDate: '20.10.2026',
                        purpose: 'Brot (HIT)',
                        amount: 68.39,
                      }),
                    },
                  ],
                },
              },
            ],
          }),
        } as Response;
      }
      throw new Error(`Unexpected URL: ${urlStr}`);
    }) as unknown as typeof fetch;

    const res = await extractReceiptWithAi({
      input: { filePath: '/tmp/hit.pdf' },
      provider: 'gemini',
      model: 'gemini-2.5-flash',
      apiKey: 'fake-key',
      fetchFn: mockFetch,
      mediaLoader: async () => ({
        filePath: '/tmp/hit.pdf',
        mimeType: 'application/pdf',
        bytes: Uint8Array.from([37, 80, 68, 70]),
        convertedFromHeic: false,
      }),
    });

    expect(res.ok).toBe(true);
    expect(res.amount).toBe(68.39);
    expect(res.usedModel).toBe('gemini-flash-latest');
    expect(res.modelMigrated).toBe(true);
  });

  it('wiederholt bei temporärem 503 automatisch mit Backoff und nutzt bei Bedarf ein alternatives Flash-Modell', async () => {
    let calls = 0;
    const retryFetch = vi.fn(async () => {
      calls += 1;
      if (calls === 1) {
        return {
          ok: false,
          status: 503,
          text: async () => 'high demand',
        } as Response;
      }
      return {
        ok: true,
        json: async () => ({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      receiptDate: '21.10.2026',
                      purpose: 'Tankstelle',
                      amount: 51.49,
                    }),
                  },
                ],
              },
            },
          ],
        }),
      } as Response;
    }) as unknown as typeof fetch;

    const sleepMock = vi.fn(async () => {});
    const retryRes = await extractReceiptWithAi({
      input: { filePath: '/tmp/tank.pdf' },
      provider: 'gemini',
      model: 'gemini-flash-latest',
      apiKey: 'fake-key',
      fetchFn: retryFetch,
      sleepFn: sleepMock,
      mediaLoader: async () => ({
        filePath: '/tmp/tank.pdf',
        mimeType: 'application/pdf',
        bytes: Uint8Array.from([37, 80, 68, 70]),
        convertedFromHeic: false,
      }),
    });

    expect(retryRes.ok).toBe(true);
    expect(retryRes.amount).toBe(51.49);
    expect(sleepMock).toHaveBeenCalledTimes(1);

    // Anhaltende 503 auf Hauptmodell -> Fallback auf alternatives Flash-Modell
    const fallbackFetch = vi.fn(async (url: string | URL | Request) => {
      const urlStr = String(url);
      if (urlStr.includes('gemini-flash-latest:generateContent')) {
        return {
          ok: false,
          status: 503,
          text: async () => 'high demand',
        } as Response;
      }
      if (urlStr.includes('/v1beta/models?key=')) {
        return {
          ok: true,
          json: async () => ({
            models: [
              {
                name: 'models/gemini-flash-latest',
                supportedGenerationMethods: ['generateContent'],
              },
              {
                name: 'models/gemini-flash-lite-latest',
                supportedGenerationMethods: ['generateContent'],
              },
            ],
          }),
        } as Response;
      }
      if (urlStr.includes('gemini-flash-lite-latest:generateContent')) {
        return {
          ok: true,
          json: async () => ({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        receiptDate: '22.10.2026',
                        purpose: 'ALDI',
                        amount: 255.44,
                      }),
                    },
                  ],
                },
              },
            ],
          }),
        } as Response;
      }
      throw new Error(`Unexpected URL: ${urlStr}`);
    }) as unknown as typeof fetch;

    const altRes = await extractReceiptWithAi({
      input: { filePath: '/tmp/aldi.pdf' },
      provider: 'gemini',
      model: 'gemini-flash-latest',
      apiKey: 'fake-key',
      fetchFn: fallbackFetch,
      sleepFn: async () => {},
      mediaLoader: async () => ({
        filePath: '/tmp/aldi.pdf',
        mimeType: 'application/pdf',
        bytes: Uint8Array.from([37, 80, 68, 70]),
        convertedFromHeic: false,
      }),
    });

    expect(altRes.ok).toBe(true);
    expect(altRes.amount).toBe(255.44);
    expect(altRes.usedModel).toBe('gemini-flash-lite-latest');
    expect(altRes.modelMigrated).toBeUndefined();
  });

  it('weicht bei Timeout (AbortError/TimeoutError) sofort auf ein alternatives Flash-Modell aus und nutzt JPEG-Seitenbilder', async () => {
    const capturedBodies: string[] = [];

    const timeoutThenOkFetch = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const urlStr = String(url);
      if (urlStr.includes('gemini-flash-latest:generateContent')) {
        const err = new Error('The operation was aborted due to timeout');
        err.name = 'TimeoutError';
        throw err;
      }
      if (urlStr.includes('/v1beta/models?key=')) {
        return {
          ok: true,
          json: async () => ({
            models: [
              {
                name: 'models/gemini-flash-latest',
                supportedGenerationMethods: ['generateContent'],
              },
              {
                name: 'models/gemini-flash-lite-latest',
                supportedGenerationMethods: ['generateContent'],
              },
            ],
          }),
        } as Response;
      }
      if (urlStr.includes('gemini-flash-lite-latest:generateContent')) {
        capturedBodies.push(String(init?.body ?? ''));
        return {
          ok: true,
          json: async () => ({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        receiptDate: '15.10.2026',
                        purpose: 'Großes gescanntes PDF',
                        amount: 142.19,
                      }),
                    },
                  ],
                },
              },
            ],
          }),
        } as Response;
      }
      throw new Error(`Unexpected URL: ${urlStr}`);
    }) as unknown as typeof fetch;

    const sleepSpy = vi.fn(async () => {});
    const res = await extractReceiptWithAi({
      input: {
        filePath: '/tmp/gross.pdf',
        pageImagesBase64: ['data:image/jpeg;base64,QUJD', 'data:image/jpeg;base64,REVG'],
      },
      provider: 'gemini',
      model: 'gemini-flash-latest',
      apiKey: 'fake-key',
      fetchFn: timeoutThenOkFetch,
      sleepFn: sleepSpy,
      mediaLoader: async () => ({
        filePath: '/tmp/gross.pdf',
        mimeType: 'application/pdf',
        bytes: Uint8Array.from([37, 80, 68, 70]),
        convertedFromHeic: false,
      }),
    });

    expect(res.ok).toBe(true);
    expect(res.amount).toBe(142.19);
    expect(res.usedModel).toBe('gemini-flash-lite-latest');
    // Kein sinnloses Sleep-Retry auf demselben hängenden Modell bei Timeout
    expect(sleepSpy).not.toHaveBeenCalled();
    // Übermittelt kompakte JPEG-Seitenbilder statt Roh-PDF
    expect(capturedBodies[0]).toContain('"mime_type":"image/jpeg"');
    expect(capturedBodies[0]).not.toContain('application/pdf');
  });

  it('sendet thinkingBudget: 0 und responseSchema an Gemini und stuft bei HTTP 400 sauber herab', async () => {
    const sentBodies: string[] = [];
    let callCount = 0;

    const retryFetch = vi.fn(async (_url: unknown, init?: RequestInit) => {
      sentBodies.push(String(init?.body ?? ''));
      callCount += 1;
      if (callCount <= 2) {
        return {
          ok: false,
          status: 400,
          text: async () => JSON.stringify({ error: { message: 'Unknown field: thinkingConfig' } }),
        } as Response;
      }
      return {
        ok: true,
        json: async () => ({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      receiptDate: '18.10.2026',
                      purpose: 'Kiosk',
                      amount: 5.5,
                    }),
                  },
                ],
              },
            },
          ],
        }),
      } as Response;
    }) as unknown as typeof fetch;

    const res = await extractReceiptWithAi({
      input: {
        filePath: '/tmp/bon.jpg',
        extractedText: 'Kiosk\nGesamtbetrag 5,50 EUR',
        preferTextOnly: true,
      },
      provider: 'gemini',
      model: 'gemini-2.5-flash',
      apiKey: 'fake-key',
      fetchFn: retryFetch,
      mediaLoader: async () => ({
        filePath: '/tmp/bon.jpg',
        mimeType: 'image/jpeg',
        bytes: Uint8Array.from([255, 216, 255]),
        convertedFromHeic: false,
      }),
    });

    expect(res.ok).toBe(true);
    expect(res.amount).toBe(5.5);
    expect(sentBodies).toHaveLength(3);
    expect(sentBodies[0]).toContain('"thinkingBudget":0');
    expect(sentBodies[0]).toContain('"maxOutputTokens":2048');
    expect(sentBodies[0]).toContain('"responseSchema"');
    expect(sentBodies[0]).not.toContain('inline_data');
    expect(sentBodies[1]).toContain('"thinkingLevel":"minimal"');
    expect(sentBodies[2]).not.toContain('thinkingConfig');
  });

  it('bündelt mehrere Belege in einen einzigen Gemini-Sammelprompt und parst per receiptIndex', async () => {
    const capturedBodies: string[] = [];
    const batchFetch = vi.fn(async (_url: unknown, init?: RequestInit) => {
      capturedBodies.push(String(init?.body ?? ''));
      return {
        ok: true,
        json: async () => ({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      receipts: [
                        { receiptIndex: 2, receiptDate: '19.10.2026', purpose: 'Bäckerei', amount: 12.4 },
                        { receiptIndex: 0, receiptDate: '15.10.2026', purpose: 'METRO', amount: 668.79 },
                        { receiptIndex: 1, receiptDate: '16.10.2026', purpose: 'Deiters', amount: 20.97 },
                      ],
                    }),
                  },
                ],
              },
            },
          ],
        }),
      } as Response;
    }) as unknown as typeof fetch;

    const batchRes = await extractReceiptsBatchWithAi({
      inputs: [
        { filePath: '/tmp/metro.pdf', fileName: 'metro.pdf', extractedText: 'METRO Gesamtbetrag 668,79', preferTextOnly: true },
        { filePath: '/tmp/deiters.pdf', fileName: 'deiters.pdf', extractedText: 'Deiters Summe 20,97', preferTextOnly: true },
        { filePath: '/tmp/baeckerei.jpg', fileName: 'baeckerei.jpg' },
      ],
      provider: 'gemini',
      model: 'gemini-flash-latest',
      apiKey: 'fake-key',
      fetchFn: batchFetch,
      mediaLoader: async () => ({
        filePath: '/tmp/baeckerei.jpg',
        mimeType: 'image/jpeg',
        bytes: Uint8Array.from([255, 216, 255]),
        convertedFromHeic: false,
      }),
    });

    expect(batchFetch).toHaveBeenCalledTimes(1);
    expect(capturedBodies[0]).toContain('BELEG #0');
    expect(capturedBodies[0]).toContain('BELEG #1');
    expect(capturedBodies[0]).toContain('BELEG #2');
    expect(batchRes.results).toHaveLength(3);
    expect(batchRes.results[0]).toMatchObject({ ok: true, purpose: 'METRO', amount: 668.79 });
    expect(batchRes.results[1]).toMatchObject({ ok: true, purpose: 'Deiters', amount: 20.97 });
    expect(batchRes.results[2]).toMatchObject({ ok: true, purpose: 'Bäckerei', amount: 12.4 });
  });

  it('parst Batch-JSON sowohl als { receipts: [...] } als auch als Top-Level-Array', () => {
    const parsed = parseAiBatchExtractionJson(
      JSON.stringify([
        { receiptIndex: 1, receiptDate: '2026-10-16', purpose: 'Zweiter', amount: '19,99 €' },
        { receiptIndex: 0, receiptDate: '15.10.26', purpose: 'Erster', amount: 42.5 },
      ]),
      2,
    );
    expect(parsed[0]).toEqual({ receiptDate: '15.10.2026', purpose: 'Erster', amount: 42.5 });
    expect(parsed[1]).toEqual({ receiptDate: '16.10.2026', purpose: 'Zweiter', amount: 19.99 });
  });

  it('filtert gemini-omni- und image-Modelle aus und rankt gemini-3.5-flash-lite auf Platz 1', async () => {
    const mockFetch = vi.fn(async () => ({
      ok: true,
      json: async () => ({
        models: [
          { name: 'models/gemini-omni-flash-preview', supportedGenerationMethods: ['generateContent'] },
          { name: 'models/gemini-3.1-flash-lite-image', supportedGenerationMethods: ['generateContent'] },
          { name: 'models/gemini-2.5-flash-preview-09', supportedGenerationMethods: ['generateContent'] },
          { name: 'models/gemini-2.5-flash-lite', supportedGenerationMethods: ['generateContent'] },
          { name: 'models/gemini-flash-latest', supportedGenerationMethods: ['generateContent'] },
          { name: 'models/gemini-3.5-flash-lite', supportedGenerationMethods: ['generateContent'] },
        ],
      }),
    })) as unknown as typeof fetch;

    const listed = await listAvailableAiModels('gemini', 'fake-key', mockFetch);
    expect(listed.ok).toBe(true);
    expect(listed.models.some((m) => m.includes('omni') || m.includes('-image'))).toBe(false);
    expect(listed.models[0]).toBe('gemini-3.5-flash-lite');
    expect(rankGeminiModel('gemini-3.5-flash-lite')).toBeLessThan(
      rankGeminiModel('gemini-flash-latest'),
    );
    expect(rankGeminiModel('gemini-3.5-flash-lite')).toBeLessThan(
      rankGeminiModel('gemini-2.5-flash-lite'),
    );
  });

  it('stuft bei generischem HTTP 400 (Request contains an invalid argument) thinkingConfig sauber ab', async () => {
    const sentBodies: string[] = [];
    let callCount = 0;

    const generic400Fetch = vi.fn(async (_url: unknown, init?: RequestInit) => {
      sentBodies.push(String(init?.body ?? ''));
      callCount += 1;
      if (callCount === 1) {
        return {
          ok: false,
          status: 400,
          text: async () => JSON.stringify({ error: { code: 400, message: 'Request contains an invalid argument.' } }),
        } as Response;
      }
      return {
        ok: true,
        json: async () => ({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      receiptDate: '04.12.2026',
                      purpose: 'dm Drogerie',
                      amount: 19.45,
                    }),
                  },
                ],
              },
            },
          ],
        }),
      } as Response;
    }) as unknown as typeof fetch;

    const res = await extractReceiptWithAi({
      input: {
        filePath: '/tmp/dm.jpg',
        fileName: 'dm.jpg',
      },
      provider: 'gemini',
      model: 'gemini-3.5-flash-lite',
      apiKey: 'fake-key',
      fetchFn: generic400Fetch,
      mediaLoader: async () => ({
        filePath: '/tmp/dm.jpg',
        mimeType: 'image/jpeg',
        bytes: Uint8Array.from([255, 216, 255]),
        convertedFromHeic: false,
      }),
    });

    expect(res.ok).toBe(true);
    expect(res.amount).toBe(19.45);
    expect(sentBodies).toHaveLength(2);
    expect(sentBodies[0]).toContain('"thinkingLevel":"minimal"');
    expect(sentBodies[1]).not.toContain('thinkingConfig');
  });

  it('nutzt den lokalen Text-Parser als Fallback wenn Gemini 503/429 liefert und PDF-Text vorhanden ist', async () => {
    const overloadedFetch = vi.fn(async (url: unknown) => {
      const u = String(url);
      if (u.includes('/v1beta/models?key=')) {
        return {
          ok: true,
          json: async () => ({
            models: [{ name: 'models/gemini-2.5-flash-lite', supportedGenerationMethods: ['generateContent'] }],
          }),
        } as Response;
      }
      return {
        ok: false,
        status: 503,
        text: async () => 'model overloaded',
      } as Response;
    }) as unknown as typeof fetch;

    const res = await extractReceiptWithAi({
      input: {
        filePath: '/tmp/rewe_bon.pdf',
        fileName: 'rewe_bon.pdf',
        extractedText: 'REWE Markt\nDatum: 04.12.2026\nGesamtbetrag EUR 37,85',
        preferTextOnly: true,
      },
      provider: 'gemini',
      model: 'gemini-flash-latest',
      apiKey: 'fake-key',
      fetchFn: overloadedFetch,
      sleepFn: async () => {},
    });

    expect(res.ok).toBe(true);
    expect(res.amount).toBe(37.85);
    expect(res.receiptDate).toBe('04.12.2026');
    expect(res.usedModel).toBe('local-text-parser');
  });
});
