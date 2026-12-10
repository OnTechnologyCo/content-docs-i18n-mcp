import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import {
  analyzeReadability,
  lintMarkdownDocs,
  auditAndShiftSubtitles,
  auditI18nJsonParity,
  formatContentSlugsAndLimits,
} from './server.mjs';

// Test 1: Readability & Markdown Linter
const rd = analyzeReadability('Simple sentences make docs easy to read. Clear writing helps developers ship faster.');
assert.ok(rd.fleschReadingEase >= 60);
assert.equal(rd.sentenceCount, 2);

const md = lintMarkdownDocs('# Title\n\n### Skipped H2\n\n![](img.png)\n\n[broken]()');
assert.ok(md.issues.some((i) => i.id === 'MD-001'));
assert.ok(md.issues.some((i) => i.id === 'MD-003'));
assert.ok(md.issues.some((i) => i.id === 'MD-004'));
console.log('TEST 1 PASS: Readability & Markdown linter');

// Test 2: Subtitles, i18n parity & slugs
const srt = `1
00:00:01,000 --> 00:00:03,000
Hello world!

2
00:00:02,500 --> 00:00:04,000
This subtitle line is definitely way too long for standard forty two char broadcast limits.`;
const sub = auditAndShiftSubtitles({ content: srt, offsetMs: 1000, targetFormat: 'vtt' });
assert.equal(sub.outputFormat, 'vtt');
assert.ok(sub.output.startsWith('WEBVTT'));
assert.ok(sub.output.includes('00:00:02.000 --> 00:00:04.000'));
assert.ok(sub.issues.some((i) => i.id === 'SUB-003'));
assert.ok(sub.issues.some((i) => i.id === 'SUB-005'));

const i18n = auditI18nJsonParity({
  baseJson: JSON.stringify({ nav: { home: 'Home', greet: 'Hello {name}!' }, footer: 'Copyright' }),
  targetJson: JSON.stringify({ nav: { home: '홈', greet: '안녕하세요!' }, extra: 'Orphan' }),
});
assert.equal(i18n.passed, false);
assert.deepEqual(i18n.missingKeys, ['footer']);
assert.deepEqual(i18n.orphanKeys, ['extra']);
assert.equal(i18n.placeholderMismatches.length, 1);

const sl = formatContentSlugsAndLimits({ title: 'Hello, MCP World 2026!', description: 'Short SEO description', postBody: 'Tweet' });
assert.equal(sl.slug, 'hello-mcp-world-2026');
assert.equal(sl.checks.seoMetaTitle.ok, true);
console.log('TEST 2 PASS: SRT/VTT subtitle QA, i18n JSON parity & slugs');

// Test 3: Live MCP stdio JSON-RPC handshake
const child = spawn(process.execPath, ['server.mjs'], {
  cwd: new URL('.', import.meta.url),
  stdio: ['pipe', 'pipe', 'pipe'],
});
const responses = [];
child.stdout.setEncoding('utf8');
child.stdout.on('data', (chunk) => {
  for (const line of chunk.split('\n').filter(Boolean)) responses.push(JSON.parse(line));
});
const sendReq = (obj) => child.stdin.write(JSON.stringify(obj) + '\n');
sendReq({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} });
sendReq({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} });
sendReq({
  jsonrpc: '2.0',
  id: 3,
  method: 'tools/call',
  params: { name: 'format_content_slugs_and_limits', arguments: { title: 'Test Title' } },
});
child.stdin.end();
await new Promise((r) => child.on('close', r));
assert.equal(responses.length, 3);
assert.equal(responses[1].result.tools.length, 5);
assert.equal(JSON.parse(responses[2].result.content[0].text).slug, 'test-title');
console.log('TEST 3 PASS: MCP stdio JSON-RPC (5 tools verified)');
