#!/usr/bin/env node
/**
 * Content, Markdown Docs, SRT/VTT Subtitles & i18n Parity MCP Server
 * 100% offline, zero-dependency, zero-network Node.js MCP server (JSON-RPC 2.0 over stdio).
 */

import { createInterface } from 'node:readline';

const SERVER_INFO = {
  name: 'content-docs-i18n-mcp',
  version: '1.0.0',
};

const PROTOCOL_VERSION = '2024-11-05';

const r2 = (n) => Math.round(n * 100) / 100;

// ── 1. Readability Analyzer (Flesch-Kincaid) ─────────────────────────────────
function countSyllables(word) {
  const w = word.toLowerCase().replace(/[^a-z]/g, '');
  if (!w) return 0;
  if (w.length <= 3) return 1;
  const trimmed = w.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, '').replace(/^y/, '');
  const groups = trimmed.match(/[aeiouy]{1,2}/g);
  return Math.max(1, groups ? groups.length : 1);
}

export function analyzeReadability(text) {
  const clean = String(text || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/[#>*_`[\]()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!clean) {
    return { wordCount: 0, sentenceCount: 0, readingTimeMinutes: 0, fleschReadingEase: 0, fleschKincaidGrade: 0 };
  }

  const sentences = clean.split(/[.!?]+/).map((s) => s.trim()).filter(Boolean);
  const words = clean.split(/\s+/).filter((w) => /[a-zA-Z0-9\uAC00-\uD7A3]/.test(w));
  const sentenceCount = Math.max(1, sentences.length);
  const wordCount = Math.max(1, words.length);
  const syllables = words.reduce((sum, w) => sum + (/[a-zA-Z]/.test(w) ? countSyllables(w) : 1), 0);

  const avgSentenceLength = wordCount / sentenceCount;
  const avgSyllablesPerWord = syllables / wordCount;
  const fleschReadingEase = 206.835 - 1.015 * avgSentenceLength - 84.6 * avgSyllablesPerWord;
  const fleschKincaidGrade = 0.39 * avgSentenceLength + 11.8 * avgSyllablesPerWord - 15.59;

  const passiveMatches = clean.match(/\b(?:is|are|was|were|be|been|being)\s+[a-z]+ed\b/gi) || [];
  const passiveRatioPct = (passiveMatches.length / sentenceCount) * 100;

  return {
    wordCount,
    sentenceCount,
    syllableCount: syllables,
    avgSentenceLength: r2(avgSentenceLength),
    readingTimeMinutes: r2(wordCount / 220),
    fleschReadingEase: r2(Math.max(0, Math.min(100, fleschReadingEase))),
    fleschKincaidGrade: r2(Math.max(0, fleschKincaidGrade)),
    passiveVoiceMatches: passiveMatches.length,
    passiveVoicePct: r2(passiveRatioPct),
    audienceLevel:
      fleschKincaidGrade <= 6 ? 'Elementary / Broad' :
      fleschKincaidGrade <= 10 ? 'Plain English (Ideal for Web/Docs)' :
      fleschKincaidGrade <= 13 ? 'College / Technical' : 'Academic / Dense',
  };
}

// ── 2. Markdown / MDX Docs Linter ────────────────────────────────────────────
export function lintMarkdownDocs(markdown) {
  const raw = String(markdown || '').replace(/\r\n/g, '\n');
  const lines = raw.split('\n');
  const issues = [];

  const hasFrontmatter = /^---\n[\s\S]*?\n---/.test(raw);
  let inFence = false;
  let prevHeadingLevel = 0;
  let h1Count = 0;
  const headingSlugs = new Set();

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const lineNo = i + 1;

    if (/^\s*```/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;

    const hMatch = line.match(/^(#{1,6})\s+(.+)$/);
    if (hMatch) {
      const level = hMatch[1].length;
      const text = hMatch[2].trim();
      if (level === 1) h1Count++;
      if (prevHeadingLevel > 0 && level > prevHeadingLevel + 1) {
        issues.push({ id: 'MD-001', severity: 'medium', line: lineNo, message: `Heading level skipped: H${prevHeadingLevel} -> H${level} ("${text}").` });
      }
      prevHeadingLevel = level;
      const slug = text.toLowerCase().replace(/[^a-z0-9\s-]/g, '').replace(/\s+/g, '-');
      if (headingSlugs.has(slug)) {
        issues.push({ id: 'MD-002', severity: 'low', line: lineNo, message: `Duplicate heading slug "#${slug}".` });
      }
      headingSlugs.add(slug);
    }

    if (/!\[\s*\]\([^)]+\)/.test(line)) {
      issues.push({ id: 'MD-003', severity: 'high', line: lineNo, message: 'Image is missing alt text (![](...)).' });
    }
    if (/\[[^\]]+\]\(\s*\)/.test(line)) {
      issues.push({ id: 'MD-004', severity: 'high', line: lineNo, message: 'Empty Markdown link destination ([text]()).' });
    }
  }

  if (inFence) {
    issues.push({ id: 'MD-005', severity: 'critical', line: lines.length, message: 'Unclosed fenced code block (```).' });
  }
  if (h1Count === 0) {
    issues.push({ id: 'MD-006', severity: 'medium', line: 1, message: 'Document has no H1 heading.' });
  } else if (h1Count > 1) {
    issues.push({ id: 'MD-007', severity: 'low', line: 1, message: `Multiple H1 headings (${h1Count}) found; use one H1 per page.` });
  }

  const penalty = issues.reduce((s, x) => s + (x.severity === 'critical' ? 35 : x.severity === 'high' ? 18 : x.severity === 'medium' ? 10 : 4), 0);
  const score = Math.max(0, 100 - penalty);

  return {
    score,
    grade: score >= 90 ? 'A' : score >= 75 ? 'B' : score >= 60 ? 'C' : score >= 40 ? 'D' : 'F',
    hasFrontmatter,
    h1Count,
    headingCount: headingSlugs.size,
    issues,
  };
}

// ── 3. SRT / WebVTT Subtitle QA, Shifting & Conversion ───────────────────────
function parseTimecodeMs(tc) {
  const m = String(tc).trim().match(/^(?:(\d{1,2}):)?(\d{2}):(\d{2})[.,](\d{3})$/);
  if (!m) return null;
  const h = Number(m[1] || 0);
  const min = Number(m[2]);
  const sec = Number(m[3]);
  const ms = Number(m[4]);
  return ((h * 3600 + min * 60 + sec) * 1000) + ms;
}

function formatTimecodeMs(ms, format = 'srt') {
  const clamped = Math.max(0, Math.round(ms));
  const h = Math.floor(clamped / 3600000);
  const m = Math.floor((clamped % 3600000) / 60000);
  const s = Math.floor((clamped % 60000) / 1000);
  const rem = clamped % 1000;
  const sep = format === 'vtt' ? '.' : ',';
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}${sep}${String(rem).padStart(3, '0')}`;
}

export function auditAndShiftSubtitles({ content, offsetMs = 0, targetFormat = 'keep' }) {
  const raw = String(content || '').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').trim();
  const isVtt = /^WEBVTT\b/i.test(raw);
  const outFmt = targetFormat === 'keep' ? (isVtt ? 'vtt' : 'srt') : targetFormat;
  const blocks = raw.replace(/^WEBVTT[^\n]*\n+/, '').split(/\n{2,}/);

  const cues = [];
  const issues = [];

  for (let i = 0; i < blocks.length; i++) {
    const lines = blocks[i].split('\n').map((l) => l.trim()).filter(Boolean);
    if (!lines.length) continue;
    const arrowIdx = lines.findIndex((l) => l.includes('-->'));
    if (arrowIdx === -1) continue;
    const [startStr, endStr] = lines[arrowIdx].split('-->').map((s) => s.trim().split(/\s+/)[0]);
    const startMs = parseTimecodeMs(startStr);
    const endMs = parseTimecodeMs(endStr);
    const textLines = lines.slice(arrowIdx + 1);
    const text = textLines.join('\n');

    if (startMs === null || endMs === null) {
      issues.push({ id: 'SUB-001', severity: 'critical', cue: cues.length + 1, message: `Invalid timecode: "${lines[arrowIdx]}".` });
      continue;
    }
    const durSec = (endMs - startMs) / 1000;
    if (durSec <= 0) {
      issues.push({ id: 'SUB-002', severity: 'critical', cue: cues.length + 1, message: 'Cue end time is <= start time.' });
    }
    const maxLineLen = Math.max(0, ...textLines.map((l) => l.length));
    if (maxLineLen > 42) {
      issues.push({ id: 'SUB-003', severity: 'medium', cue: cues.length + 1, message: `Subtitle line length ${maxLineLen} chars exceeds 42-char readability limit.` });
    }
    const charCount = text.replace(/\s+/g, ' ').length;
    const cps = durSec > 0 ? charCount / durSec : 999;
    if (cps > 21) {
      issues.push({ id: 'SUB-004', severity: 'medium', cue: cues.length + 1, message: `Reading speed ${r2(cps)} CPS exceeds 21 CPS Netflix/broadcast standard.` });
    }
    if (cues.length > 0 && startMs < cues[cues.length - 1].endMs) {
      issues.push({ id: 'SUB-005', severity: 'high', cue: cues.length + 1, message: `Cue overlaps previous cue by ${cues[cues.length - 1].endMs - startMs}ms.` });
    }

    cues.push({ startMs, endMs, text });
  }

  const shifted = cues.map((c, idx) => {
    const s = formatTimecodeMs(c.startMs + Number(offsetMs || 0), outFmt);
    const e = formatTimecodeMs(c.endMs + Number(offsetMs || 0), outFmt);
    return outFmt === 'vtt' ? `${s} --> ${e}\n${c.text}` : `${idx + 1}\n${s} --> ${e}\n${c.text}`;
  });

  const output = (outFmt === 'vtt' ? 'WEBVTT\n\n' : '') + shifted.join('\n\n');

  return {
    sourceFormat: isVtt ? 'vtt' : 'srt',
    outputFormat: outFmt,
    cueCount: cues.length,
    offsetMs: Number(offsetMs || 0),
    issueCount: issues.length,
    issues,
    output,
  };
}

// ── 4. i18n JSON Key & Placeholder Parity Audit ──────────────────────────────
function flattenObj(obj, prefix = '', out = {}) {
  for (const [k, v] of Object.entries(obj || {})) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      flattenObj(v, key, out);
    } else {
      out[key] = v === null || v === undefined ? '' : String(v);
    }
  }
  return out;
}

function extractPlaceholders(str) {
  const matches = String(str).match(/\{\{[^}]+\}\}|\{[a-zA-Z0-9_]+\}|%[sdif]/g) || [];
  return [...new Set(matches)].sort();
}

export function auditI18nJsonParity({ baseJson, targetJson }) {
  const baseObj = typeof baseJson === 'string' ? JSON.parse(baseJson) : baseJson;
  const targetObj = typeof targetJson === 'string' ? JSON.parse(targetJson) : targetJson;
  const baseFlat = flattenObj(baseObj);
  const targetFlat = flattenObj(targetObj);

  const missingKeys = [];
  const orphanKeys = [];
  const emptyValues = [];
  const placeholderMismatches = [];

  for (const [k, baseVal] of Object.entries(baseFlat)) {
    if (!(k in targetFlat)) {
      missingKeys.push(k);
      continue;
    }
    const targetVal = targetFlat[k];
    if (targetVal.trim() === '' && baseVal.trim() !== '') {
      emptyValues.push(k);
    }
    const bp = extractPlaceholders(baseVal);
    const tp = extractPlaceholders(targetVal);
    if (JSON.stringify(bp) !== JSON.stringify(tp)) {
      placeholderMismatches.push({ key: k, expected: bp, actual: tp });
    }
  }

  for (const k of Object.keys(targetFlat)) {
    if (!(k in baseFlat)) orphanKeys.push(k);
  }

  const totalBase = Object.keys(baseFlat).length;
  const covered = totalBase - missingKeys.length - emptyValues.length;
  const coveragePct = totalBase > 0 ? r2((covered / totalBase) * 100) : 100;

  return {
    totalBaseKeys: totalBase,
    totalTargetKeys: Object.keys(targetFlat).length,
    coveragePct,
    passed: missingKeys.length === 0 && emptyValues.length === 0 && placeholderMismatches.length === 0,
    missingKeys,
    orphanKeys,
    emptyValues,
    placeholderMismatches,
  };
}

// ── 5. Slug & Social/SEO Character Limit Formatter ───────────────────────────
export function formatContentSlugsAndLimits({ title = '', description = '', postBody = '' }) {
  const slug = String(title || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-');

  const checks = {
    seoMetaTitle: { length: title.length, limit: 60, ok: title.length > 0 && title.length <= 60 },
    youtubeTitle: { length: title.length, limit: 100, ok: title.length > 0 && title.length <= 100 },
    seoMetaDescription: { length: description.length, limit: 160, ok: description.length > 0 && description.length <= 160 },
    xTwitterPost: { length: postBody.length, limit: 280, ok: postBody.length <= 280 },
    linkedinPost: { length: postBody.length, limit: 3000, ok: postBody.length <= 3000 },
  };

  return { slug, checks };
}

// ── MCP Tool Definitions ─────────────────────────────────────────────────────
const TOOLS = [
  {
    name: 'analyze_readability',
    description: 'Compute Flesch Reading Ease, Flesch-Kincaid Grade Level, reading time, sentence length, and passive-voice ratio 100% offline.',
    inputSchema: {
      type: 'object',
      properties: { text: { type: 'string', description: 'Article, blog post, or documentation text.' } },
      required: ['text'],
    },
  },
  {
    name: 'lint_markdown_docs',
    description: 'Lint Markdown/MDX docs offline: checks YAML frontmatter, heading level skips, duplicate slugs, unclosed code fences, missing image alt text, and empty links.',
    inputSchema: {
      type: 'object',
      properties: { markdown: { type: 'string', description: 'Raw Markdown/MDX content.' } },
      required: ['markdown'],
    },
  },
  {
    name: 'audit_and_shift_subtitles',
    description: 'Audit SRT/WebVTT subtitles offline for overlapping cues, >42-char lines, >21 CPS reading speed, shift all timecodes by offsetMs, and convert between SRT and VTT.',
    inputSchema: {
      type: 'object',
      properties: {
        content: { type: 'string', description: 'Raw .srt or .vtt subtitle text.' },
        offsetMs: { type: 'number', description: 'Optional millisecond shift (positive or negative).' },
        targetFormat: { type: 'string', enum: ['keep', 'srt', 'vtt'], description: 'Output format (default: keep).' },
      },
      required: ['content'],
    },
  },
  {
    name: 'audit_i18n_json_parity',
    description: 'Recursively compare base vs target i18n JSON translation files offline: flags missing keys, orphan keys, empty values, and mismatched {placeholder}/{{var}}/%s tokens.',
    inputSchema: {
      type: 'object',
      properties: {
        baseJson: { type: 'string', description: 'Base locale JSON string (e.g. en.json).' },
        targetJson: { type: 'string', description: 'Target locale JSON string (e.g. ko.json).' },
      },
      required: ['baseJson', 'targetJson'],
    },
  },
  {
    name: 'format_content_slugs_and_limits',
    description: 'Generate URL-safe slugs and validate SEO Meta Title/Description, YouTube, X/Twitter, and LinkedIn character limits offline.',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        description: { type: 'string' },
        postBody: { type: 'string' },
      },
    },
  },
];

// ── JSON-RPC 2.0 Stdio Transport ─────────────────────────────────────────────
function send(msg) {
  process.stdout.write(JSON.stringify(msg) + '\n');
}

function handleRequest(req) {
  const { id, method, params } = req;
  if (method === 'initialize') {
    return send({
      jsonrpc: '2.0',
      id,
      result: { protocolVersion: PROTOCOL_VERSION, capabilities: { tools: {} }, serverInfo: SERVER_INFO },
    });
  }
  if (method === 'notifications/initialized') return;
  if (method === 'tools/list') return send({ jsonrpc: '2.0', id, result: { tools: TOOLS } });

  if (method === 'tools/call') {
    const name = params?.name;
    const args = params?.arguments || {};
    try {
      let data;
      if (name === 'analyze_readability') data = analyzeReadability(args.text);
      else if (name === 'lint_markdown_docs') data = lintMarkdownDocs(args.markdown);
      else if (name === 'audit_and_shift_subtitles') data = auditAndShiftSubtitles(args);
      else if (name === 'audit_i18n_json_parity') data = auditI18nJsonParity(args);
      else if (name === 'format_content_slugs_and_limits') data = formatContentSlugsAndLimits(args);
      else return send({ jsonrpc: '2.0', id, error: { code: -32601, message: `Unknown tool: ${name}` } });
      return send({ jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] } });
    } catch (err) {
      return send({ jsonrpc: '2.0', id, result: { isError: true, content: [{ type: 'text', text: `Error: ${err.message}` }] } });
    }
  }
  if (id !== undefined) send({ jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${method}` } });
}

const isMain = process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop());
if (isMain) {
  const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
  rl.on('line', (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    try {
      handleRequest(JSON.parse(trimmed));
    } catch {
      send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } });
    }
  });
}
