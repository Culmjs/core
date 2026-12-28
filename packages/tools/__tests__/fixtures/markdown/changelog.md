---
title: Changelog
nav: Changelog
summary: What changed in each release. Lattice follows semantic versioning from 2.0.
---

## 3.2.0

_18 February 2026_

- **Added** `doc.conflicts()` reports concurrent writes to counters and sets, not only registers.
- **Added** `sqlite()` runs on Bun with no extra package.
- **Changed** Presence sends at most one update every 50 ms. It was 16 ms.
- **Fixed** A `move` in a list no longer duplicates an item that was moved three times while offline.

## 3.1.2

_9 January 2026_

- **Fixed** `session.flush()` resolves when there is nothing to send.
- **Fixed** A snapshot written by 2.x loads again. It failed when the document had no text field.

## 3.1.0

_2 December 2025_

- **Added** Field-level write rules in `authorize`.
- **Added** `encrypted()` wraps any storage adapter.
- **Changed** The save format is 31% smaller for documents with long text.

## 3.0.0

_14 October 2025_

> [!WARNING] This release has breaking changes
> `doc.set()` and `doc.get()` are gone. Use `change` and `read`. The save format is new. 3.x reads files from 2.x, and 2.x cannot read files from 3.x.

- **Changed** Shapes are required. A document without a shape no longer opens.
- **Removed** The CommonJS build.
- **Removed** `connect({ autoRetry })`. Use `retry`.

## 2.4.0

_30 June 2025_

- **Added** `doc.anchor()` and `doc.resolve()` for cursors that follow the text.
- **Deprecated** `doc.set()` and `doc.get()`.
