import { describe, expect, it } from 'vitest';
import { buildTransparentSplashHtml } from '../splashHtml';

describe('splashHtml', () => {
  it('erzeugt die transparente Riot-Style Split-Animation mit Exit-Klasse und reduced-motion', () => {
    const html = buildTransparentSplashHtml({
      style: 'riot-split',
      logoDataUrl: 'data:image/png;base64,AAA=',
      version: '0.2.7',
    });
    expect(html).toContain('background: transparent !important');
    expect(html).toContain('is-exiting');
    expect(html).toContain('prefers-reduced-motion: no-preference');
    expect(html).toContain('Evangelische Jugend');
    expect(html).toContain('v0.2.7');
    expect(html).toContain('emblemSplit');
  });

  it('erzeugt die transparente Kinetic-Ring-Animation mit SVG-Ring und Buchstaben-Reveal', () => {
    const html = buildTransparentSplashHtml({
      style: 'kinetic-ring',
      logoDataUrl: 'data:image/png;base64,BBB=',
      version: '0.2.7',
    });
    expect(html).toContain('background: transparent !important');
    expect(html).toContain('is-exiting');
    expect(html).toContain('prefers-reduced-motion: no-preference');
    expect(html).toContain('ring-main');
    expect(html).toContain('arcDraw');
    expect(html).toContain('v0.2.7');
  });
});
