import { describe, expect, it } from 'vitest';
import { buildTransparentSplashHtml } from '../splashHtml';

describe('splashHtml', () => {
  it('erzeugt die transparente Riot-Style Split-Animation mit exakt zentrierten Effekten', () => {
    const html = buildTransparentSplashHtml({
      style: 'riot-split',
      logoDataUrl: 'data:image/png;base64,AAA=',
      version: '0.2.7',
    });
    expect(html).toContain('background: transparent !important');
    expect(html).toContain('is-exiting');
    expect(html).toContain('prefers-reduced-motion: no-preference');
    expect(html).toContain('Evangelische Jugend Schlebusch');
    expect(html).not.toContain('class="ver"');
    expect(html).toContain('emblem-anchor');
    expect(html).toContain('aura-glow');
    expect(html).toContain('shockwave-1');
    expect(html).toContain('shockwave-2');
    expect(html).toContain('pill-bg');
    expect(html).toContain('emblemGlide');
  });

  it('fällt bei älterem gespeichertem Stil (kinetic-ring) sauber auf den Riot-Style-Splash zurück', () => {
    const html = buildTransparentSplashHtml({
      style: 'kinetic-ring',
      logoDataUrl: 'data:image/png;base64,BBB=',
      version: '0.2.7',
    });
    expect(html).toContain('background: transparent !important');
    expect(html).toContain('emblem-anchor');
    expect(html).toContain('emblemGlide');
    expect(html).not.toContain('class="ver"');
    expect(html).not.toContain('ring-main');
  });
});
