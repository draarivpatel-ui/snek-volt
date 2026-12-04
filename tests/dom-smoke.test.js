const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const htmlPath = path.join(root, 'index.html');
const readmePath = path.join(root, 'README.md');
const html = fs.readFileSync(htmlPath, 'utf8');
const readme = fs.readFileSync(readmePath, 'utf8');
const css = html;

test('index.html starts with DOCTYPE and sets lang="en"', () => {
  assert.match(html, /^<!doctype html>/i);
  assert.match(html, /<html[^>]+lang="en"/i);
});

test('head includes charset, viewport, title, and description meta', () => {
  assert.match(html, /<meta\s+charset="utf-8"/i);
  assert.match(html, /<meta\s+name="viewport"[^>]+width=device-width/i);
  assert.match(html, /<title>[^<]{10,}<\/title>/i);
  assert.match(html, /<meta\s+name="description"[^>]+content="[^"]{30,}"/i);
});

test('head includes complete OpenGraph and Twitter meta tags plus inline SVG favicon', () => {
  assert.match(html, /<meta\s+property="og:title"[^>]+content="[^"]+"/i);
  assert.match(html, /<meta\s+property="og:description"[^>]+content="[^"]+"/i);
  assert.match(html, /<meta\s+property="og:type"[^>]+content="website"/i);
  assert.match(html, /<meta\s+property="og:url"[^>]+content="https:\/\/aariv\.xyz\/snek-volt\/"/i);
  assert.match(html, /<meta\s+name="twitter:card"[^>]+content="summary_large_image"/i);
  assert.match(html, /<link\s+rel="icon"[^>]+href="data:image\/svg\+xml/i);
});

test('skip-link targets matching main landmark id and noscript fallback is present', () => {
  assert.match(html, /<a\s+class="[^"]*skip-link[^"]*"\s+href="#rig">Skip to main content<\/a>/);
  assert.match(html, /<main[^>]+id="rig"/);
  assert.match(html, /<noscript>[\s\S]+?<\/noscript>/i);
});

test('document has exactly one h1 and follows logical heading hierarchy', () => {
  const h1s = html.match(/<h1\b/gi) || [];
  assert.strictEqual(h1s.length, 1, `Expected 1 <h1>, found ${h1s.length}`);
  const headings = [...html.matchAll(/<h([1-6])\b/gi)].map(m => Number(m[1]));
  assert.strictEqual(headings[0], 1, 'First heading must be h1');
  for (let i = 1; i < headings.length; i++) {
    assert.ok(headings[i] - headings[i - 1] <= 1, `Heading jumped from h${headings[i - 1]} to h${headings[i]}`);
  }
});

test('all DOM id attributes in index.html are unique', () => {
  const htmlWithoutScripts = html.replace(/<script[\s\S]*?<\/script>/gi, '');
  const ids = [...htmlWithoutScripts.matchAll(/\sid="([^"]+)"/g)].map(m => m[1]);
  assert.ok(ids.length >= 5, 'Expected at least 5 id attributes in DOM');
  const seen = new Set();
  for (const id of ids) {
    assert.ok(!seen.has(id), `Duplicate DOM id found: ${id}`);
    seen.add(id);
  }
});

test('CSS includes overflow-x clip, focus-visible ring, prefers-reduced-motion, and tabular-nums', () => {
  assert.match(css, /overflow-x:\s*clip/);
  assert.match(css, /:focus-visible/);
  assert.match(css, /prefers-reduced-motion:\s*reduce/);
  assert.match(css, /font-variant-numeric:\s*tabular-nums/);
});

test('reduced-motion support is intentional rather than a global transition kill', () => {
  assert.ok(!/\*\s*{[^}]*transition-duration:\s*0\.01ms/.test(css), 'global 0.01ms transition kill is still present');
  assert.match(css, /\.btn, \.led, \.pol-badge, \.overlay\s*{\s*transition:\s*none !important/);
});

test('rail reset restores a flat trace buffer, sample cursor, and clock', () => {
  assert.match(html, /reset\(\) {\s*trans = \[\]; amp = 10; sag = 0; buf\.fill\(3300\); head = 0; acc = 0; t = 0;\s*}/);
});

test('repository contains zero em-dashes, en-dashes, emojis, or personal contact leaks', () => {
  const dashRegex = /[\u2013\u2014]/;
  const emojiRegex = /[\u{1F300}-\u{1FAFF}]/u;
  assert.ok(!dashRegex.test(html), 'index.html contains an en-dash or em-dash');
  assert.ok(!dashRegex.test(readme), 'README.md contains an en-dash or em-dash');
  assert.ok(!emojiRegex.test(html), 'index.html contains an emoji');
  assert.ok(!emojiRegex.test(readme), 'README.md contains an emoji');
  assert.ok(!/[a-z0-9._%+-]+@gmail\.com/i.test(html + readme), 'Personal email leaked');
});

test('circuit snake board, oscilloscope rail monitor, polarity controls, and audio synth exist', () => {
  for (const id of ['rig', 'sound', 'pause', 'score', 'best', 'length', 'pol-name', 'charge-num', 'charge-meter', 'board', 'overlay', 'btn-pol', 'btn-dash', 'scope', 'ro-rail', 'ro-ripple', 'ro-clock', 'status']) {
    assert.ok(html.includes(`id="${id}"`), `Missing DOM id ${id}`);
  }
  assert.match(html, /AudioContext|webkitAudioContext/);
});

test('desktop Pygame companion script and sprite assets exist alongside web build', () => {
  assert.ok(fs.existsSync(path.join(root, 'main.py')));
  assert.ok(fs.existsSync(path.join(root, 'requirements.txt')));
  assert.ok(fs.existsSync(path.join(root, 'assets/capacitor_orb.png')));
  assert.ok(fs.existsSync(path.join(root, 'assets/emp_hazard.png')));
});

const mainPy = fs.readFileSync(path.join(root, 'main.py'), 'utf8');

test('WCAG 2.1.4: character-key shortcuts can be switched off', () => {
  assert.match(html, /id="keys"[^>]*role="switch"/);
  assert.match(html, /keysEnabled/);
  assert.match(html, /CHAR_CODES\s*=\s*new Set\(\[?"KeyW"/);
  assert.match(html, /!keysEnabled\s*&&\s*CHAR_CODES\.has\(e\.code\)/);
});

test('shortcut switch copy says character keys rather than implying all keys are off', () => {
  assert.match(html, /Character keys on/);
  assert.match(html, /Character keys off/);
});

test('policy picker exposes real buttons instead of focusable table rows', () => {
  assert.match(html, /lab-rowpick/);
  assert.ok(!/tabindex="0" aria-current/.test(html), 'table rows are still keyboard-focusable non-buttons');
  assert.ok(!/tbody\.addEventListener\("keydown"/.test(html), 'keyboard behavior is still trapped on table rows');
});

test('lab SVG artifacts do not create inert keyboard stops', () => {
  assert.ok(!/tabindex="0" role="img"/.test(html), 'focusable but non-actionable SVG nodes remain');
});

test('title stands alone: no tagline or helper paragraph under the h1', () => {
  const h1Match = html.match(/<h1>[\s\S]*?<\/h1>/);
  assert.ok(h1Match);
  const after = html.slice(h1Match.index + h1Match[0].length, h1Match.index + h1Match[0].length + 400);
  assert.ok(!/<p\b/.test(after.split('</div>')[0]), 'helper paragraph directly under h1');
  assert.ok(!/class="[^"]*tagline/.test(html), 'tagline element still present');
});

test('every CSS custom property referenced is defined in the stylesheet', () => {
  const styleBlock = (html.match(/<style[\s\S]*?<\/style>/) || [''])[0];
  const defined = new Set([...styleBlock.matchAll(/(--[a-z0-9-]+)\s*:/gi)].map(m => m[1]));
  const used = [...styleBlock.matchAll(/var\((--[a-z0-9-]+)\)/gi)].map(m => m[1]);
  for (const prop of used) {
    assert.ok(defined.has(prop), `CSS uses undefined custom property ${prop}`);
  }
});

test('clock presets lock outside the ready state and smooth scrolling stays banned', () => {
  assert.match(html, /function setClock\(idx\)\s*{\s*if \(mode !== "ready"\) return;/);
  assert.ok(!/scroll-behavior\s*:\s*smooth/.test(html));
});

test('polarity flips are announced to the live region', () => {
  assert.match(html, /flipPolarity\(\)\s*{[\s\S]*?announce\(`Polarity/);
});

test('main.py gameplay guards match the web build', () => {
  assert.match(mainPy, /for _ in range\(300\):/, 'spawn_orb must bound retries');
  assert.match(mainPy, /for _ in range\(30\):[\s\S]*?>= 6/, 'spawn_emp must keep min distance from head');
  assert.match(mainPy, /in self\.portals:\s*\n\s*continue/, 'magnetic pull must skip portal cells');
  assert.match(mainPy, /POS_COLOR if ring\["polarity"\] > 0 else NEG_COLOR/, 'negative EMP rings must use amber');
  assert.match(mainPy, /self\.sprites\s*=/, 'sprite assets must be wired into draw');
});

test('README claims match the actual release and dash multiplier', () => {
  assert.ok(!/snek-volt-macos|snek-volt-linux/.test(readme), 'README claims unreleased executables');
  assert.match(readme, /~1\.75x/, 'README must state the real ~1.75x dash multiplier');
  assert.ok(!/sprint at `?2x`? grid speed|\(`2x` speed\)/.test(readme));
});
