# Content, Markdown Docs, SRT/VTT Subtitles & i18n Parity MCP Server

A **100% offline, zero-dependency, zero-network** Model Context Protocol (MCP) server for technical writers, content creators, video editors, and localization engineers to audit Markdown docs, readability, SRT/WebVTT subtitles, and i18n JSON translation parity directly inside Claude, Cursor, Windsurf, or CI pipelines.

## Why 100% Offline?
- **Zero external network calls** — audit unreleased docs, client subtitle tracks, and proprietary localization JSON files locally with zero data leakage.
- **Zero npm dependencies** — pure Node.js (`>=18.0.0`), single auditable file (`server.mjs`), instant cold start.

## Tools Included (5)
1. **`analyze_readability`** — Computes Flesch Reading Ease, Flesch-Kincaid Grade Level, word/sentence/syllable counts, reading time, and passive-voice ratio.
2. **`lint_markdown_docs`** — Lints Markdown/MDX docs for YAML frontmatter, heading level skips (`H1 -> H3`), duplicate heading slugs, unclosed fenced code blocks, missing image alt text, and empty links.
3. **`audit_and_shift_subtitles`** — Parses `.srt` and `.vtt` subtitles to catch overlapping cues, >42-char lines, >21 CPS broadcast reading-speed violations, shifts all timecodes by `offsetMs`, and converts `SRT <-> WebVTT`.
4. **`audit_i18n_json_parity`** — Recursively compares base vs target locale JSON files (`en.json` vs `ko.json` etc.) to detect missing keys, orphan keys, empty values, and mismatched interpolation placeholders (`{name}`, `{{count}}`, `%s`).
5. **`format_content_slugs_and_limits`** — Generates URL-safe slugs and checks character limits for SEO Meta Title (60), Meta Description (160), YouTube Title (100), X/Twitter (280), and LinkedIn (3000).

## Quick Start (Claude Desktop / Cursor / Windsurf)

```json
{
  "mcpServers": {
    "content-docs-i18n": {
      "command": "npx",
      "args": ["-y", "github:OnTechnologyCo/content-docs-i18n-mcp"]
    }
  }
}
```

Or run locally:
```bash
git clone https://github.com/OnTechnologyCo/content-docs-i18n-mcp.git
cd content-docs-i18n-mcp
npm test
npm start
```

## Live Data & Market Intelligence Companion APIs
Need live SaaS pricing, remote tech jobs, prediction markets, DeFi yields, or LLM pricing feeds? Explore our Pay-Per-Event API Actors on Apify Store:
- [OnTechnologyCo Apify Store Actors](https://apify.com/billionman)

## License
MIT © OnTechnologyCo
