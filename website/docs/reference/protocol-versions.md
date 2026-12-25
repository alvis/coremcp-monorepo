---
title: Protocol versions
description: All five are on at once. There is nothing to choose.
---

| Version    | How it connects     | What it brought                                                                 |
| ---------- | ------------------- | ------------------------------------------------------------------------------- |
| 2026-07-28 | No session          | Every request stands alone, tools ask by ending the call, results can be cached |
| 2025-11-25 | Session             | Tasks, and questions that open a web page                                       |
| 2025-06-18 | Session             | Tools can ask the person questions, results with structure                      |
| 2025-03-26 | Session             | One HTTP address for everything, OAuth                                          |
| 2024-11-05 | Session, stdio only | The first version: tools, resources and prompts                                 |

## How a version is chosen

- A July 2026 client writes its version on every request, and is answered in that version.
- An older client names a version when it opens a session. If Core MCP knows it, both use it.
- Each request is checked against the schema of its own version, so a method that didn’t exist yet is refused.

## What works where

| Feature                      | Older versions  | July 2026            |
| ---------------------------- | --------------- | -------------------- |
| Tools, resources and prompts | Yes             | Yes                  |
| Questions to the person      | From 2025-06-18 | Yes                  |
| Tasks                        | 2025-11-25 only | No                   |
| Cache hints                  | No              | Yes                  |
| Works without a store        | One copy        | Any number of copies |

## Which clients followed

A client can only use the July 2026 version once its maker has added it. We looked at nine popular clients on 25 December 2026, and only at those whose documentation or public source code gives an answer.

| Client             | Newest version it uses                                              | Where it says so                                                                                                                                                                                        |
| ------------------ | ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Claude Code        | 2026-07-28                                                          | [Documentation](https://code.claude.com/docs/en/mcp)                                                                                                                                                    |
| GitHub Copilot CLI | 2026-07-28                                                          | [Release notes, 1.0.81](https://github.com/github/copilot-cli/blob/main/changelog.md)                                                                                                                   |
| Codex              | 2026-07-28 with programs on your machine, 2025-06-18 with addresses | [Source code](https://github.com/openai/codex/blob/main/codex-rs/rmcp-client/src/protocol_mode.rs), and [what is on by default](https://github.com/openai/codex/blob/main/codex-rs/features/src/lib.rs) |
| Cline              | 2025-11-25                                                          | [Its MCP library](https://github.com/cline/cline/blob/main/apps/vscode/package.json)                                                                                                                    |
| Continue           | 2025-11-25                                                          | [Its MCP library](https://github.com/continuedev/continue/blob/main/core/package.json)                                                                                                                  |
| Gemini CLI         | 2025-11-25                                                          | [Its MCP library](https://github.com/google-gemini/gemini-cli/blob/main/packages/core/package.json)                                                                                                     |
| LibreChat          | 2025-11-25                                                          | [Its MCP library](https://github.com/danny-avila/LibreChat/blob/main/packages/api/package.json)                                                                                                         |
| VS Code            | 2025-11-25                                                          | [Source code](https://github.com/microsoft/vscode/blob/main/src/vs/platform/mcp/common/modelContextProtocol.ts)                                                                                         |
| Zed                | 2025-11-25                                                          | [Source code](https://github.com/zed-industries/zed/blob/main/crates/context_server/src/types.rs)                                                                                                       |

This is what each client uses without extra settings, as far as these sources tell. An MCP library here is version 1 of the official TypeScript SDK, which knows versions up to 2025-11-25.
