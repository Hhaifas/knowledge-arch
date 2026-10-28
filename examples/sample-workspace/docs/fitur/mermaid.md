---
title: Diagram Mermaid
sidebar_position: 1
---

# Diagram Mermaid

Diagram ditulis sebagai code block ` ```mermaid ` dan dirender menjadi SVG.

## Flowchart

```mermaid
flowchart LR
  A[Tulis di Studio] --> B{Simpan}
  B -->|commit| C[(Git)]
  C --> D[Reader]
```

## Sequence

```mermaid
sequenceDiagram
  participant S as Studio
  participant A as API
  participant G as Git
  S->>A: PUT /files (baseSha)
  A->>G: commit
  G-->>A: sha baru
  A-->>S: 200 OK
```

## State

```mermaid
stateDiagram-v2
  [*] --> Draft
  Draft --> Review
  Review --> Published
  Review --> Draft
```
