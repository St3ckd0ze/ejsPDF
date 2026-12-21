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
    width: 720px;
    height: 360px;
    transition: opacity 240ms cubic-bezier(0.22, 1, 0.36, 1), transform 240ms cubic-bezier(0.22, 1, 0.36, 1);
  }
  body.is-exiting .stage {
    opacity: 0;
    transform: scale(1.04);
  }
  .pill {
    position: relative;
    display: flex;
    align-items: center;
    width: 530px;
    height: 170px;
    padding: 26px 46px 26px 26px;
    overflow: visible;
  }
  .pill-bg {
    position: absolute;
    inset: 0;
    z-index: 0;
    border-radius: 38px;
    background: rgba(11, 18, 34, 0.90);
    border: 1px solid rgba(148, 163, 184, 0.24);
    box-shadow: 0 34px 76px -18px rgba(2, 6, 23, 0.84), 0 0 0 1px rgba(56, 189, 248, 0.14) inset;
    backdrop-filter: blur(24px);
    -webkit-backdrop-filter: blur(24px);
    transform-origin: center center;
  }
  .emblem-anchor {
    position: relative;
    z-index: 2;
    width: 118px;
    height: 118px;
    flex-shrink: 0;
  }
  .aura-glow {
    position: absolute;
    left: 50%;
    top: 50%;
    z-index: 0;
    width: 240px;
    height: 240px;
    border-radius: 999px;
    transform: translate(-50%, -50%);
    background:
      radial-gradient(circle at 38% 42%, rgba(19, 92, 245, 0.52) 0%, rgba(56, 189, 248, 0.30) 36%, transparent 68%),
      radial-gradient(circle at 68% 62%, rgba(220, 38, 38, 0.26) 0%, rgba(239, 68, 68, 0.12) 38%, transparent 68%);
    filter: blur(22px);
    pointer-events: none;
  }
  .shockwave {
    position: absolute;
    left: 50%;
    top: 50%;
    z-index: 1;
    width: 126px;
    height: 126px;
    border-radius: 32px;
    transform: translate(-50%, -50%) scale(0.8);
    opacity: 0;
    pointer-events: none;
  }
  .shockwave-1 {
    border: 2.5px solid rgba(56, 189, 248, 0.85);
    box-shadow: 0 0 34px rgba(19, 92, 245, 0.55);
  }
  .shockwave-2 {
    border: 1.5px solid rgba(248, 113, 113, 0.62);
    box-shadow: 0 0 26px rgba(56, 189, 248, 0.35);
  }
  .emblem {
    position: relative;
    z-index: 2;
    width: 118px;
    height: 118px;
    border-radius: 28px;
    background: linear-gradient(180deg, #ffffff 0%, #f3f6fb 100%);
    padding: 6px;
    display: flex;
    align-items: center;
    justify-content: center;
    box-shadow:
      0 18px 42px -10px rgba(19, 92, 245, 0.58),
      0 0 0 1px rgba(255, 255, 255, 0.72) inset;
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
    background: linear-gradient(115deg, transparent 24%, rgba(255, 255, 255, 0.82) 50%, transparent 76%);
    transform: translateX(-145%);
    pointer-events: none;
  }
  .wordmark-wrap {
    position: relative;
    z-index: 2;
    overflow: hidden;
    display: flex;
    flex-direction: column;
    justify-content: center;
    margin-left: 30px;
    width: 310px;
    padding-right: 4px;
  }
  .wordmark-row {
    display: flex;
    align-items: baseline;
    gap: 12px;
  }
  .brand {
    font-size: 56px;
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
    font-size: 13px;
    font-weight: 700;
    color: rgba(186, 230, 253, 0.92);
    background: rgba(148, 163, 184, 0.16);
    border: 1px solid rgba(148, 163, 184, 0.24);
    border-radius: 999px;
    padding: 3px 10px;
    letter-spacing: 0.02em;
  }
  .sub {
    margin-top: 8px;
    font-size: 11px;
    font-weight: 600;
    letter-spacing: 0.14em;
    text-transform: uppercase;
    color: rgba(186, 230, 253, 0.78);
    white-space: nowrap;
  }
  .accent-track {
    position: relative;
    margin-top: 14px;
    width: 290px;
    height: 3.5px;
    border-radius: 999px;
    background: rgba(148, 163, 184, 0.22);
    overflow: hidden;
  }
  .accent-bar {
    position: absolute;
    inset: 0;
    border-radius: 999px;
    background: linear-gradient(90deg, #135cf5 0%, #38bdf8 58%, #e0f2fe 100%);
    transform-origin: left center;
    box-shadow: 0 0 16px rgba(56, 189, 248, 0.78);
  }

  /* Exakte Zentrierung: pill-Mitte = 265px, emblem-anchor Ruhe-Mitte = 26 + 59 = 85px -> Versatz = 180px */
  @keyframes emblemGlide {
    0% { transform: translateX(180px); }
    42% { transform: translateX(180px); }
    100% { transform: translateX(0); }
  }
  @keyframes emblemImpact {
    0% { opacity: 0; transform: scale(0.58); filter: brightness(2.0); }
    24% { opacity: 1; transform: scale(1.06); filter: brightness(1.38); }
    42% { opacity: 1; transform: scale(1); filter: brightness(1); }
    100% { opacity: 1; transform: scale(1); filter: brightness(1); }
  }
  @keyframes auraPulse {
    0% { opacity: 0; transform: translate(-50%, -50%) scale(0.65); }
    26% { opacity: 0.95; transform: translate(-50%, -50%) scale(1.08); }
    62% { opacity: 0.55; transform: translate(-50%, -50%) scale(0.96); }
    100% { opacity: 0.42; transform: translate(-50%, -50%) scale(0.92); }
  }
  @keyframes shockwaveRing1 {
    0% { opacity: 0; transform: translate(-50%, -50%) scale(0.8); }
    18% { opacity: 0.95; transform: translate(-50%, -50%) scale(1.02); }
    72%, 100% { opacity: 0; transform: translate(-50%, -50%) scale(1.92); }
  }
  @keyframes shockwaveRing2 {
    0% { opacity: 0; transform: translate(-50%, -50%) scale(0.82); }
    24% { opacity: 0.72; transform: translate(-50%, -50%) scale(1.06); }
    82%, 100% { opacity: 0; transform: translate(-50%, -50%) scale(2.22); }
  }
  @keyframes pillUnfold {
    0% { opacity: 0; transform: scaleX(0.32) scaleY(0.88); }
    100% { opacity: 1; transform: scaleX(1) scaleY(1); }
  }
  @keyframes wordReveal {
    0%, 26% { opacity: 0; transform: translateX(-34px); clip-path: inset(0 100% 0 0); }
    100% { opacity: 1; transform: translateX(0); clip-path: inset(0 0 0 0); }
  }
  @keyframes sheenSweep {
    0%, 32% { transform: translateX(-145%); }
    74%, 100% { transform: translateX(165%); }
  }
  @keyframes barFill {
    0%, 24% { transform: scaleX(0); }
    90%, 100% { transform: scaleX(1); }
  }

  @media (prefers-reduced-motion: no-preference) {
    .emblem-anchor { animation: emblemGlide 1060ms cubic-bezier(0.22, 1, 0.36, 1) both; }
    .emblem { animation: emblemImpact 900ms cubic-bezier(0.22, 1, 0.36, 1) both; }
    .aura-glow { animation: auraPulse 1400ms cubic-bezier(0.22, 1, 0.36, 1) 40ms both; }
    .shockwave-1 { animation: shockwaveRing1 860ms cubic-bezier(0.16, 1, 0.3, 1) 110ms both; }
    .shockwave-2 { animation: shockwaveRing2 1040ms cubic-bezier(0.16, 1, 0.3, 1) 210ms both; }
    .pill-bg { animation: pillUnfold 640ms cubic-bezier(0.22, 1, 0.36, 1) 380ms both; }
    .wordmark-wrap { animation: wordReveal 760ms cubic-bezier(0.22, 1, 0.36, 1) 400ms both; }
    .sheen { animation: sheenSweep 1750ms cubic-bezier(0.22, 1, 0.36, 1) 360ms infinite; }
    .accent-bar { animation: barFill 1180ms cubic-bezier(0.22, 1, 0.36, 1) 380ms both; }
  }
</style>
</head>
<body>
  <div class="stage">
    <div class="pill">
      <div class="pill-bg"></div>
      <div class="emblem-anchor">
        <div class="aura-glow"></div>
        <div class="shockwave shockwave-1"></div>
        <div class="shockwave shockwave-2"></div>
        <div class="emblem">
          <img src="${logoSrc}" alt="ejsPDF" />
          <div class="sheen"></div>
        </div>
      </div>
      <div class="wordmark-wrap">
        <div class="wordmark-row">
          <div class="brand">ejs<span>PDF</span></div>
          <div class="ver">v${safeVersion}</div>
        </div>
        <div class="sub">Evangelische Jugend Schlebusch</div>
        <div class="accent-track">
          <div class="accent-bar"></div>
        </div>
      </div>
    </div>
  </div>
</body>
</html>`;
}

export function buildTransparentSplashHtml(options: TransparentSplashOptions): string {
  const safeVersion = escapeHtml(options.version);
  const safeLogo = escapeHtml(options.logoDataUrl);
  return buildRiotSplitHtml(safeLogo, safeVersion);
}
