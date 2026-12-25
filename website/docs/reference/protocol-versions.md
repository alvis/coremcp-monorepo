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
