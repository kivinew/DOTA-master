/**
 * Shared page shell — port of templates/base.html (header, nav, footer,
 * theme switcher, tooltip portals).
 */
import { html, RawHtml, raw } from "./format";

export interface LayoutOptions {
  title: string;
  path: string;
  content: RawHtml | string;
  extraCss?: string[];
  containerClass?: string;
  stratzEnabled?: boolean;
  accountId?: string;
  steamId64?: string;
}

const CSS_FILES: Array<[string, number]> = [
  ["css/dota.css", 23],
  ["css/dota-modern.css", 2],
  ["css/match-detail.css", 18],
  ["css/stratz.css", 2],
];

const NAV: Array<{ href: string; label: string; matches: (path: string) => boolean }> = [
  { href: "/", label: "Дашборд", matches: (path) => path === "/" },
  { href: "/games", label: "Игры", matches: (path) => path.startsWith("/games") },
  { href: "/errors", label: "Ошибки", matches: (path) => path.startsWith("/errors") },
  {
    href: "/macro",
    label: "Анализ",
    matches: (path) => path.startsWith("/macro") || path.startsWith("/report"),
  },
  { href: "/heroes", label: "Герои", matches: (path) => path.startsWith("/heroes") },
  {
    href: "/dark-carnival",
    label: "Dark Carnival",
    matches: (path) => path.startsWith("/dark-carnival"),
  },
  { href: "/api", label: "API", matches: (path) => path.startsWith("/api") },
];

const THEME_SCRIPT = `
    <script>
        (function() {
            'use strict';
            const THEME_KEY = 'dota_master_theme';
            const toggleBtn = document.getElementById('theme-toggle');
            const html = document.documentElement;
            const themeColorMeta = document.getElementById('theme-color');
            function updateToggleIcon() {
                const isDark = html.getAttribute('data-theme') === 'dark';
                const sun = toggleBtn && toggleBtn.querySelector('.theme-icon-sun');
                const moon = toggleBtn && toggleBtn.querySelector('.theme-icon-moon');
                if (sun && moon) {
                    sun.style.display = isDark ? 'inline' : 'none';
                    moon.style.display = isDark ? 'none' : 'inline';
                }
            }
            function applyTheme(theme) {
                html.setAttribute('data-theme', theme);
                if (themeColorMeta) themeColorMeta.content = theme === 'dark' ? '#0e0f11' : '#f4f5f6';
                updateToggleIcon();
            }
            function getSavedTheme() {
                try {
                    const saved = localStorage.getItem(THEME_KEY);
                    return saved === 'light' || saved === 'dark' ? saved : null;
                } catch (_) { return null; }
            }
            function toggleTheme() {
                const next = html.getAttribute('data-theme') === 'light' ? 'dark' : 'light';
                try { localStorage.setItem(THEME_KEY, next); } catch (_) {}
                applyTheme(next);
                void html.offsetWidth;
            }
            applyTheme(getSavedTheme() || 'dark');
            if (toggleBtn) toggleBtn.addEventListener('click', toggleTheme);
            document.addEventListener('keydown', function(e) {
                if (e.ctrlKey && e.shiftKey && e.key === 'T') { e.preventDefault(); toggleTheme(); }
            });
        })();
    </script>`;

const TOOLTIP_SCRIPT = `
    <script>
        // Tooltip portal: [data-tooltip] и .skill-badge показываются вне панелей
        // с clip-path, иначе тултип обрезается рамкой блока.
        (function() {
            'use strict';
            var tip = null;
            var current = null;
            function ensureTip() {
                if (tip) return tip;
                tip = document.createElement('div');
                tip.className = 'tooltip-portal';
                tip.setAttribute('role', 'tooltip');
                document.body.appendChild(tip);
                return tip;
            }
            function hideTip() {
                if (tip) { tip.classList.remove('show'); tip.textContent = ''; }
                current = null;
            }
            function positionTip(el) {
                var tt = ensureTip();
                var pad = 12;
                var rect = el.getBoundingClientRect();
                var tw = tt.offsetWidth || 220;
                var th = tt.offsetHeight || 60;
                var x = rect.left + rect.width / 2 - tw / 2;
                var y = rect.top - th - 10;
                if (y < pad) y = rect.bottom + 10;
                x = Math.max(pad, Math.min(x, window.innerWidth - tw - pad));
                if (y + th > window.innerHeight - pad) y = Math.max(pad, window.innerHeight - th - pad);
                tt.style.left = x + 'px';
                tt.style.top = y + 'px';
            }
            function showTip(el) {
                if (current === el) return;
                hideTip();
                current = el;
                var tt = ensureTip();
                tt.textContent = el.getAttribute('data-tooltip') || '';
                tt.classList.add('show');
                positionTip(el);
            }
            function targetOf(e) {
                return e.target && e.target.closest ? e.target.closest('[data-tooltip]') : null;
            }
            document.addEventListener('mouseover', function(e) {
                var el = targetOf(e);
                if (el && el !== current) showTip(el);
            });
            document.addEventListener('mouseout', function(e) {
                var el = targetOf(e);
                if (el && (!e.relatedTarget || !el.contains(e.relatedTarget))) hideTip();
            });
            document.addEventListener('focusin', function(e) {
                var el = targetOf(e);
                if (el) showTip(el);
            });
            document.addEventListener('focusout', function(e) {
                var el = targetOf(e);
                if (el && (!e.relatedTarget || !el.contains(e.relatedTarget))) hideTip();
            });
            document.addEventListener('click', function(e) {
                var el = targetOf(e);
                if (el) showTip(el); else hideTip();
            });
            window.addEventListener('scroll', hideTip, true);
            window.addEventListener('resize', hideTip);
        })();
    </script>`;

export function layout(options: LayoutOptions): string {
  const path = options.path || "/";
  const nav = NAV.map((item) => {
    const active = item.matches(path) ? " active" : "";
    return `<a href="${item.href}" class="nav-link${active}">${item.label}</a>`;
  }).join("\n            ");

  const cssLinks = CSS_FILES.map(
    ([file, version]) => `<link rel="stylesheet" href="/static/${file}?v=${version}">`,
  )
    .concat((options.extraCss ?? []).map((file) => `<link rel="stylesheet" href="/static/${file}">`))
    .join("\n        ");

  const content = options.content instanceof RawHtml ? options.content.value : options.content;
  const stratz = options.stratzEnabled ? ' · <a href="https://stratz.com" target="_blank" rel="noopener">Stratz</a>' : "";
  const accountId = options.accountId ?? "41099157";
  const steamId64 = options.steamId64 ?? "76561198001364885";
  const containerClass = options.containerClass ? `container ${options.containerClass}` : "container";

  return `<!DOCTYPE html>
<html lang="ru" data-theme="dark">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>${escapeTitle(options.title)}</title>
    <meta id="theme-color" name="theme-color" content="#0e0f11">
    <link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'%3E%3Ctext y='.9em' font-size='90'%3E%E2%9A%94%3C/text%3E%3C/svg%3E">
    ${cssLinks}
</head>
<body>
    <header class="dota-header">
        <a href="/" class="dota-logo">
            <div class="dota-logo-icon">⚔️</div>
            <div>
                <div class="dota-logo-text">DOTA_MASTER</div>
                <div class="dota-logo-sub">Dota 2 Analytics</div>
            </div>
        </a>
        <nav class="nav-bar">
            ${nav}
        </nav>
        <button id="theme-toggle" class="theme-toggle" aria-label="Переключить тему" title="Переключить тему (Ctrl+Shift+T)">
            <span class="theme-icon-sun" aria-hidden="true">☀️</span>
            <span class="theme-icon-moon" aria-hidden="true">🌙</span>
        </button>
    </header>

    <main class="${containerClass}">
${content}
        <div class="dota-footer">
            DOTA_MASTER v1.0 · Данные из
            <a href="https://www.opendota.com/players/${accountId}/matches" target="_blank" rel="noopener">OpenDota</a>${stratz}
            · SteamID64: ${steamId64} ·
            <a href="https://steamcommunity.com/id/kivinew/" target="_blank" rel="noopener">kivinew</a>
            · <a href="/api">API</a>
        </div>
    </main>
${THEME_SCRIPT}
${TOOLTIP_SCRIPT}
</body>
</html>`;
}

function escapeTitle(title: string): string {
  return title.replace(/[<>&"]/g, (char) =>
    ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" })![char] as string,
  );
}

/** Small helper for the repeated "source switcher" panel. */
export function sourceSwitcher(currentSource: string, stratzEnabled: boolean): RawHtml {
  return html`<div class="dota-section" style="margin-bottom: 1.5rem;">
    <div class="dota-section-title">Источник данных</div>
    <p class="muted fs-sm mb-sm">
        Откуда подгружать матчи в базу Cloudflare D1. Выбор запоминается и используется автообновлением.
        ${stratzEnabled ? "" : html`<span class="badge badge-warn">Stratz выключен: нет STRATZ_API_KEY</span>`}
    </p>
    <div class="filter-row" style="display: flex; flex-wrap: wrap; gap: .75rem; align-items: center;">
        <div class="source-toggle" id="source-toggle" role="group" aria-label="Источник данных">
            <button type="button" class="source-btn${currentSource === "opendota" ? " active" : ""}" data-source="opendota">OpenDota</button>
            <button type="button" class="source-btn${currentSource === "stratz" ? " active" : ""}" data-source="stratz"${stratzEnabled ? "" : raw(' disabled title="Нужен STRATZ_API_KEY"')}>Stratz</button>
        </div>
        <button type="button" id="fetch-now" class="btn btn-primary">Загрузить из <span id="fetch-source-label">${currentSource === "stratz" ? "Stratz" : "OpenDota"}</span></button>
        <span id="fetch-status" class="muted fs-sm" role="status" aria-live="polite"></span>
    </div>
</div>
<script src="/static/js/fetch-source.js?v=1" defer></script>`;
}
