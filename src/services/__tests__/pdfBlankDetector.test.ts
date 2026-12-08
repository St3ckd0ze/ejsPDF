import { describe, expect, it } from 'vitest';
import { isImageDataMostlyWhite } from '../pdfBlankDetector';

describe('pdfBlankDetector', () => {
  it('erkennt rein weiße RGBA-Puffer als Leerseite und beschriftete Seiten nicht', () => {
    // 100 weiße Pixel (RGBA = 255,255,255,255)
    const white = new Uint8ClampedArray(100 * 4).fill(255);
    expect(isImageDataMostlyWhite(white)).toBe(true);

    // 10 % dunkler Textinhalt -> keine Leerseite
    const withContent = new Uint8ClampedArray(100 * 4).fill(255);
    for (let i = 0; i < 10 * 4; i += 4) {
      withContent[i] = 20;
      withContent[i + 1] = 20;
      withContent[i + 2] = 20;
    }
    expect(isImageDataMostlyWhite(withContent)).toBe(false);
  });
});
