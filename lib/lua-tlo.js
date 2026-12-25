// SPDX-License-Identifier: MIT
'use strict';

// Lua-specific adapter for the Hailstone Lua TLO API, e.g.
//   mq.TLO.Me.Level()
//   mq.TLO.Target.Buff(1).Duration.TotalSeconds()
//
// The shared catalogue and dotted-chain logic in lib/tlo.js stay
// language-neutral. This module only translates a Lua chain at the cursor into
// the canonical form those functions understand (Member[index].Child), and
// renders completion details back in Lua syntax.

const SCALAR_GIVES = new Set(['bool', 'float', 'int', 'string']);

function isIdentPart(ch) {
  return ch !== undefined && /[A-Za-z0-9_]/.test(ch);
}

function isScalarGives(gives) {
  // No declared result type means the member's plain value, e.g.
  // Me.Level / Target.Name; in Lua that is read by calling it with no args.
  return gives === null || gives === undefined || SCALAR_GIVES.has(gives);
}

function longBracketAt(text, i) {
  if (text[i] !== '[') return null;
  let j = i + 1;
  let eq = 0;
  while (text[j] === '=') {
    eq++;
    j++;
  }
  if (text[j] !== '[') return null;
  const closer = ']' + '='.repeat(eq) + ']';
  const end = text.indexOf(closer, j + 1);
  if (end === -1) {
    return { end: text.length, unclosed: true };
  }
  return { end: end + closer.length, unclosed: false };
}

function skipQuoted(text, i) {
  const quote = text[i];
  const len = text.length;
  i++;
  while (i < len) {
    const ch = text[i];
    if (ch === '\\') {
      i += 2;
      continue;
    }
    if (ch === quote) return i + 1;
    if (ch === '\n' || ch === '\r') return -1;
    i++;
  }
  return -1;
}

function skipWs(text, i) {
  while (i < text.length && /\s/.test(text[i])) i++;
  return i;
}

function findOccurrences(text) {
  const found = [];
  const len = text.length;
  let i = 0;
  while (i < len) {
    const ch = text[i];
    if (ch === '-' && text[i + 1] === '-') {
      const lb = longBracketAt(text, i + 2);
      if (lb) {
        if (lb.unclosed) return { found, blocked: true };
        i = lb.end;
        continue;
      }
      const nl = text.indexOf('\n', i + 2);
      if (nl === -1) return { found, blocked: true };
      i = nl + 1;
      continue;
    }
    if (ch === '"' || ch === "'") {
      const end = skipQuoted(text, i);
      if (end === -1) return { found, blocked: true };
      i = end;
      continue;
    }
    if (ch === '[') {
      const lb = longBracketAt(text, i);
      if (lb) {
        if (lb.unclosed) return { found, blocked: true };
        i = lb.end;
        continue;
      }
    }
    if (
      ch === 'm' &&
      text.startsWith('mq', i) &&
      !isIdentPart(text[i - 1]) &&
      text[i - 1] !== '.' &&
      !isIdentPart(text[i + 2])
    ) {
      const m = /^mq\s*\.\s*TLO(?![A-Za-z0-9_])/.exec(text.slice(i));
      if (m) {
        found.push({ start: i, end: i + m[0].length });
        i += m[0].length;
        continue;
      }
    }
    i++;
  }
  return { found, blocked: false };
}

function findMatchingParen(text, open) {
  const len = text.length;
  let depth = 0;
  let i = open;
  while (i < len) {
    const ch = text[i];
    if (ch === '"' || ch === "'") {
      const end = skipQuoted(text, i);
      if (end === -1) return -1;
      i = end;
      continue;
    }
    if (ch === '-' && text[i + 1] === '-') {
      const lb = longBracketAt(text, i + 2);
      if (lb) {
        if (lb.unclosed) return -1;
        i = lb.end;
        continue;
      }
      const nl = text.indexOf('\n', i + 2);
      if (nl === -1) return -1;
      i = nl + 1;
      continue;
    }
    if (ch === '[') {
      const lb = longBracketAt(text, i);
      if (lb) {
        if (lb.unclosed) return -1;
        i = lb.end;
        continue;
      }
    }
    if (ch === '(') {
      depth++;
    } else if (ch === ')') {
      depth--;
      if (depth === 0) return i;
    }
    i++;
  }
  return -1;
}

function canonicalSegment(name, argsRaw) {
  if (argsRaw === null) return name;
  if (argsRaw.trim() === '') return name;
  // The shared catalogue only needs to know that the member is indexed; the
  // actual expression can contain quotes, dots and brackets that would confuse
  // the language-neutral chain splitter.
  return name + '[arg]';
}

function buildContext(text, occurrence, segs, partial, segStart, options) {
  const len = text.length;
  let canonical = segs.join('.');
  if (partial) {
    canonical = canonical ? canonical + '.' + partial : partial;
  } else if (options.afterDot) {
    canonical = canonical ? canonical + '.' : '';
  }
  const root = segs.length === 0;
  const luaText = text.slice(occurrence.start, len);
  const prefix = text.slice(occurrence.start, segStart);
  return {
    canonical,
    root,
    luaText,
    prefix,
    partial,
    canComplete: options.canComplete !== false,
  };
}

function parseChain(text, occurrence) {
  const len = text.length;
  let pos = skipWs(text, occurrence.end);
  if (text[pos] !== '.') return null;
  pos++;

  const segs = [];
  while (true) {
    pos = skipWs(text, pos);
    const segStart = pos;
    let name = '';
    while (pos < len && isIdentPart(text[pos])) {
      name += text[pos];
      pos++;
    }
    if (pos >= len) {
      return buildContext(text, occurrence, segs, name, segStart, {
        afterDot: name === '',
        canComplete: true,
      });
    }
    if (!name) return null;

    let argsRaw = null;
    if (text[pos] === '(') {
      const close = findMatchingParen(text, pos);
      if (close === -1) return null;
      argsRaw = text.slice(pos + 1, close);
      pos = close + 1;
    }
    segs.push(canonicalSegment(name, argsRaw));

    const next = skipWs(text, pos);
    if (next >= len) {
      if (next !== pos) return null; // trailing whitespace, not a live chain
      return buildContext(text, occurrence, segs, '', len, {
        afterDot: false,
        canComplete: argsRaw === null,
      });
    }
    if (text[next] !== '.') return null;
    pos = next + 1;
  }
}

function contextBefore(text) {
  if (typeof text !== 'string' || !text) return null;
  const { found, blocked } = findOccurrences(text);
  if (blocked || found.length === 0) return null;
  for (let i = found.length - 1; i >= 0; i--) {
    const ctx = parseChain(text, found[i]);
    if (ctx) return ctx;
  }
  return null;
}

function insertion(item) {
  if (item.kind === 'root') return item.name;
  if (item.index) return item.name + '($1)';
  if (isScalarGives(item.gives)) return item.name + '()';
  // Complex result: stop at the member so it can be chained further.
  return item.name;
}

function displayPath(ctx, item) {
  if (item.kind === 'root') return ctx.prefix + item.name;
  const suffix = item.index ? '(...)' : (isScalarGives(item.gives) ? '()' : '');
  return ctx.prefix + item.name + suffix;
}

module.exports = { contextBefore, insertion, displayPath };
