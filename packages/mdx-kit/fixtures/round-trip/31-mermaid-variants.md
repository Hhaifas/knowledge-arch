```mermaid
%%{init: {"theme": "neutral"}}%%
graph LR
  A --> B
```

:::info[Diagram di dalam admonition]

```mermaid
stateDiagram-v2
  [*] --> Draft
  Draft --> Published: publish
```

:::

Diagram dengan sintaks salah tetap harus tersimpan apa adanya:

```mermaid
flowchart TD
  A -->
```

```mermaid title="Diagram berjudul"
pie title Bahasa
  "TS" : 70
  "MD" : 30
```
