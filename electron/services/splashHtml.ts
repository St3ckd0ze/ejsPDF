import type { SplashStyle } from '../types';

export interface TransparentSplashOptions {
  style: SplashStyle;
  logoDataUrl: string;
  version: string;
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildRiotSplitHtml(logoSrc: string, safeVersion: string): string {
  return `<!doctype html>
<html lang="de">
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body {
    width: 100%;
    height: 100%;
    background: transparent !important;
    overflow: hidden;
    user-select: none;
    -webkit-user-select: none;
    font-family: -apple-system, BlinkMacSystemFont, "SF Pro Display", "Segoe UI", Roboto, sans-serif;
  }
  body {
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .stage {
    position: relative;
    display: flex;
    align-items: center;
    justify-content: center;
    width: 500px;
    height: 220px;
    transition: opacity 240ms cubic-bezier(0.22, 1, 0.36, 1), transform 240ms cubic-bezier(0.22, 1, 0.36, 1);
  }
  body.is-exiting .stage {
    opacity: 0;
    transform: scale(1.06);
  }
  .shockwave {
    position: absolute;
    width: 96px;
    height: 96px;
    border-radius: 30px;
    border: 2px solid rgba(56, 189, 248, 0.75);
    box-shadow: 0 0 28px rgba(19, 92, 245, 0.45);
    opacity: 0;
    transform: scale(0.75);
    pointer-events: none;
  }
  .pill {
    position: relative;
    display: flex;
    align-items: center;
    padding: 18px 34px 18px 18px;
    border-radius: 30px;
    background: rgba(11, 18, 34, 0.88);
    border: 1px solid rgba(148, 163, 184, 0.24);
    box-shadow: 0 28px 64px -18px rgba(2, 6, 23, 0.78), 0 0 0 1px rgba(56, 189, 248, 0.12) inset;
    backdrop-filter: blur(22px);
    -webkit-backdrop-filter: blur(22px);
    overflow: hidden;
  }
  .emblem {
    position: relative;
    z-index: 2;
    width: 78px;
    height: 78px;
    border-radius: 22px;
    background: linear-gradient(145deg, #ffffff 0%, #eff6ff 100%);
    padding: 10px;
    display: flex;
    align-items: center;
    justify-content: center;
    box-shadow: 0 12px 30px -8px rgba(19, 92, 245, 0.55), 0 0 0 1px rgba(255, 255, 255, 0.65) inset;
    flex-shrink: 0;
    overflow: hidden;
  }
  .emblem img {
    width: 100%;
    height: 100%;
    object-fit: contain;
    display: block;
  }
  .sheen {
    position: absolute;
    inset: 0;
    background: linear-gradient(115deg, transparent 25%, rgba(255, 255, 255, 0.75) 50%, transparent 75%);
    transform: translateX(-140%);
    pointer-events: none;
  }
  .wordmark-wrap {
    position: relative;
    overflow: hidden;
    display: flex;
    flex-direction: column;
    justify-content: center;
    margin-left: 22px;
    padding-right: 4px;
  }
  .wordmark-row {
    display: flex;
    align-items: baseline;
    gap: 10px;
  }
  .brand {
    font-size: 40px;
    font-weight: 800;
    letter-spacing: -0.04em;
    line-height: 1;
    color: #f8fafc;
  }
  .brand span {
    background: linear-gradient(135deg, #60a5fa 0%, #38bdf8 100%);
    -webkit-background-clip: text;
    background-clip: text;
    color: transparent;
  }
  .ver {
    font-size: 11px;
    font-weight: 700;
    color: rgba(148, 163, 184, 0.9);
    background: rgba(148, 163, 184, 0.14);
    border: 1px solid rgba(148, 163, 184, 0.2);
    border-radius: 999px;
    padding: 2px 8px;
    letter-spacing: 0.02em;
  }
  .sub {
    margin-top: 6px;
    font-size: 10px;
    font-weight: 600;
    letter-spacing: 0.26em;
    text-transform: uppercase;
    color: rgba(186, 230, 253, 0.72);
  }
  .accent-track {
    position: relative;
    margin-top: 10px;
    width: 196px;
    height: 2.5px;
    border-radius: 999px;
    background: rgba(148, 163, 184, 0.2);
    overflow: hidden;
  }
  .accent-bar {
    position: absolute;
    inset: 0;
    border-radius: 999px;
    background: linear-gradient(90deg, #135cf5 0%, #38bdf8 60%, #e0f2fe 100%);
    transform-origin: left center;
    box-shadow: 0 0 12px rgba(56, 189, 248, 0.7);
  }

  @keyframes popInPill {
    0% { opacity: 0; transform: scale(0.84) translateY(8px); }
    100% { opacity: 1; transform: scale(1) translateY(0); }
  }
  @keyframes emblemSplit {
    0% { transform: scale(0.6) translateX(70px); opacity: 0; }
    34% { transform: scale(1.06) translateX(70px); opacity: 1; }
    52% { transform: scale(1) translateX(70px); opacity: 1; }
    100% { transform: scale(1) translateX(0); opacity: 1; }
  }
  @keyframes shockwavePulse {
    0% { opacity: 0; transform: scale(0.7); }
    24% { opacity: 0.9; transform: scale(1.05); }
    60% { opacity: 0; transform: scale(1.85); }
    100% { opacity: 0; transform: scale(1.85); }
  }
  @keyframes wordReveal {
    0%, 38% { opacity: 0; transform: translateX(-28px); clip-path: inset(0 100% 0 0); }
    100% { opacity: 1; transform: translateX(0); clip-path: inset(0 0 0 0); }
  }
  @keyframes sheenSweep {
    0%, 28% { transform: translateX(-140%); }
    68%, 100% { transform: translateX(160%); }
  }
  @keyframes barFill {
    0%, 32% { transform: scaleX(0); }
    88%, 100% { transform: scaleX(1); }
  }

  @media (prefers-reduced-motion: no-preference) {
    .pill { animation: popInPill 480ms cubic-bezier(0.22, 1, 0.36, 1) both; }
    .emblem { animation: emblemSplit 980ms cubic-bezier(0.22, 1, 0.36, 1) both; }
    .shockwave { animation: shockwavePulse 900ms cubic-bezier(0.16, 1, 0.3, 1) 180ms both; }
    .wordmark-wrap { animation: wordReveal 760ms cubic-bezier(0.22, 1, 0.36, 1) 240ms both; }
    .sheen { animation: sheenSweep 1600ms cubic-bezier(0.22, 1, 0.36, 1) 220ms infinite; }
    .accent-bar { animation: barFill 1300ms cubic-bezier(0.22, 1, 0.36, 1) 220ms both; }
  }
</style>
</head>
<body>
  <div class="stage">
    <div class="shockwave"></div>
    <div class="pill">
      <div class="emblem">
        <img src="${logoSrc}" alt="ejsPDF" />
        <div class="sheen"></div>
      </div>
      <div class="wordmark-wrap">
        <div class="wordmark-row">
          <div class="brand">ejs<span>PDF</span></div>
          <div class="ver">v${safeVersion}</div>
        </div>
        <div class="sub">Evangelische Jugend</div>
        <div class="accent-track">
          <div class="accent-bar"></div>
        </div>
      </div>
    </div>
  </div>
</body>
</html>`;
}

function buildKineticRingHtml(logoSrc: string, safeVersion: string): string {
  return `<!doctype html>
<html lang="de">
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body {
    width: 100%;
    height: 100%;
    background: transparent !important;
    overflow: hidden;
    user-select: none;
    -webkit-user-select: none;
    font-family: -apple-system, BlinkMacSystemFont, "SF Pro Display", "Segoe UI", Roboto, sans-serif;
  }
  body {
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .stage {
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    width: 360px;
    height: 280px;
    transition: opacity 240ms cubic-bezier(0.22, 1, 0.36, 1), transform 240ms cubic-bezier(0.22, 1, 0.36, 1);
  }
  body.is-exiting .stage {
    opacity: 0;
    transform: scale(0.92);
  }
  .aura {
    position: absolute;
    top: 12px;
    width: 170px;
    height: 170px;
    border-radius: 999px;
    background: radial-gradient(circle, rgba(56, 189, 248, 0.42) 0%, rgba(19, 92, 245, 0.22) 45%, transparent 72%);
    filter: blur(16px);
    pointer-events: none;
  }
  .ring-wrap {
    position: relative;
    width: 158px;
    height: 158px;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .ring-svg {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    overflow: visible;
  }
  .ring-outer {
    transform-origin: 79px 79px;
  }
  .core {
    position: relative;
    width: 102px;
    height: 102px;
    border-radius: 999px;
    background: linear-gradient(155deg, rgba(15, 23, 42, 0.94) 0%, rgba(9, 14, 28, 0.96) 100%);
    border: 1px solid rgba(148, 163, 184, 0.26);
    box-shadow: 0 24px 50px -12px rgba(2, 6, 23, 0.8), 0 0 26px rgba(19, 92, 245, 0.32);
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 18px;
  }
  .core-inner {
    width: 100%;
    height: 100%;
    border-radius: 18px;
    background: #ffffff;
    padding: 8px;
    display: flex;
    align-items: center;
    justify-content: center;
    box-shadow: 0 4px 16px rgba(0, 0, 0, 0.25);
  }
  .core-inner img {
    width: 100%;
    height: 100%;
    object-fit: contain;
    display: block;
  }
  .title-pill {
    margin-top: 16px;
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 7px 18px;
    border-radius: 999px;
    background: rgba(11, 18, 34, 0.88);
    border: 1px solid rgba(148, 163, 184, 0.22);
    box-shadow: 0 18px 36px -12px rgba(2, 6, 23, 0.72);
    backdrop-filter: blur(18px);
    -webkit-backdrop-filter: blur(18px);
  }
  .letters {
    display: flex;
    font-size: 20px;
    font-weight: 800;
    letter-spacing: -0.02em;
    color: #f8fafc;
  }
  .letters span {
    display: inline-block;
  }
  .letters .accent {
    color: #38bdf8;
  }
  .ver {
    font-size: 10px;
    font-weight: 700;
    color: rgba(186, 230, 253, 0.82);
    background: rgba(56, 189, 248, 0.14);
    border-radius: 999px;
    padding: 1.5px 7px;
  }

  @keyframes corePop {
    0% { opacity: 0; transform: scale(0.72); }
    100% { opacity: 1; transform: scale(1); }
  }
  @keyframes arcDraw {
    0% { stroke-dashoffset: 389; opacity: 0.4; }
    65% { stroke-dashoffset: 40; opacity: 1; }
    100% { stroke-dashoffset: 0; opacity: 1; }
  }
  @keyframes outerSpin {
    from { transform: rotate(0deg); }
    to { transform: rotate(-360deg); }
  }
  @keyframes pillRise {
    0% { opacity: 0; transform: translateY(10px) scale(0.94); }
    100% { opacity: 1; transform: translateY(0) scale(1); }
  }
  @keyframes letterFade {
    0% { opacity: 0; transform: translateY(6px); }
    100% { opacity: 1; transform: translateY(0); }
  }
  @keyframes auraBreath {
    0%, 100% { opacity: 0.65; transform: scale(0.95); }
    50% { opacity: 1; transform: scale(1.08); }
  }

  @media (prefers-reduced-motion: no-preference) {
    .core { animation: corePop 520ms cubic-bezier(0.22, 1, 0.36, 1) both; }
    .ring-main { animation: arcDraw 1150ms cubic-bezier(0.22, 1, 0.36, 1) 120ms both; }
    .ring-outer { animation: outerSpin 8s linear infinite; }
    .title-pill { animation: pillRise 480ms cubic-bezier(0.22, 1, 0.36, 1) 260ms both; }
    .aura { animation: auraBreath 2.6s ease-in-out infinite; }
    .letters span { animation: letterFade 360ms cubic-bezier(0.22, 1, 0.36, 1) both; }
    .letters span:nth-child(1) { animation-delay: 280ms; }
    .letters span:nth-child(2) { animation-delay: 340ms; }
    .letters span:nth-child(3) { animation-delay: 400ms; }
    .letters span:nth-child(4) { animation-delay: 460ms; }
    .letters span:nth-child(5) { animation-delay: 520ms; }
    .letters span:nth-child(6) { animation-delay: 580ms; }
  }
</style>
</head>
<body>
  <div class="stage">
    <div class="aura"></div>
    <div class="ring-wrap">
      <svg class="ring-svg" viewBox="0 0 158 158" fill="none" aria-hidden="true">
        <defs>
          <linearGradient id="ejsGrad" x1="0" y1="0" x2="158" y2="158" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stop-color="#135cf5" />
            <stop offset="55%" stop-color="#38bdf8" />
            <stop offset="100%" stop-color="#e0f2fe" />
          </linearGradient>
        </defs>
        <circle cx="79" cy="79" r="62" stroke="rgba(148,163,184,0.22)" stroke-width="3.5" />
        <circle
          class="ring-main"
          cx="79"
          cy="79"
          r="62"
          stroke="url(#ejsGrad)"
          stroke-width="3.5"
          stroke-linecap="round"
          stroke-dasharray="389.56"
          stroke-dashoffset="0"
          transform="rotate(-90 79 79)"
        />
        <circle
          class="ring-outer"
          cx="79"
          cy="79"
          r="72"
          stroke="rgba(56,189,248,0.45)"
          stroke-width="1.2"
          stroke-dasharray="18 14 4 14"
          stroke-linecap="round"
        />
      </svg>
      <div class="core">
        <div class="core-inner">
          <img src="${logoSrc}" alt="ejsPDF" />
        </div>
      </div>
    </div>

    <div class="title-pill">
      <div class="letters" aria-label="ejsPDF">
        <span>e</span><span>j</span><span>s</span><span class="accent">P</span><span class="accent">D</span><span class="accent">F</span>
      </div>
      <div class="ver">v${safeVersion}</div>
    </div>
  </div>
</body>
</html>`;
}

export function buildTransparentSplashHtml(options: TransparentSplashOptions): string {
  const safeVersion = escapeHtml(options.version);
  const safeLogo = escapeHtml(options.logoDataUrl);
  if (options.style === 'kinetic-ring') {
    return buildKineticRingHtml(safeLogo, safeVersion);
  }
  return buildRiotSplitHtml(safeLogo, safeVersion);
}
