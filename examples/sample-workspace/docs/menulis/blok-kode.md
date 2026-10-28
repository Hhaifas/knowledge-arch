---
title: Blok kode
sidebar_position: 5
---

# Blok kode

Blok kode dengan bahasa dan judul:

```ts title="src/salam.ts"
export function salam(nama: string): string {
  return `Halo, ${nama}!`;
}
```

Highlight baris lewat meta string dan nomor baris:

```js {2,4-5} showLineNumbers
const a = 1;
const b = 2; // disorot
const c = 3;
const d = 4; // disorot
const e = 5; // disorot
```

Highlight lewat komentar ajaib:

```python
def hitung(x):
    # highlight-next-line
    return x * 2
```

Bahasa lain:

```bash
pnpm dev:reader
```

```json
{ "label": "Menulis", "position": 3 }
```

```yaml
title: Contoh
tags: [panduan]
```

Blok tanpa bahasa:

```
teks apa adanya
```

Blok kode yang memuat sintaks MDX harus tetap utuh: `{/* bukan komentar sungguhan */}`

````md
```js
// blok kode bersarang dengan empat backtick
```
````
