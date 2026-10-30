export interface Heading {
  level: number;
  text: string;
  line: number;
}

/** Heading ATX (`#`…`######`) di luar code block dan frontmatter, beserta nomor barisnya. */
export function extractHeadings(source: string): Heading[] {
  const headings: Heading[] = [];
  const lines = source.split(/\r?\n/);
  let fence: string | null = null;
  let start = 0;
  if (lines[0] === '---') {
    const end = lines.indexOf('---', 1);
    if (end > 0) start = end + 1;
  }
  for (let i = start; i < lines.length; i++) {
    const line = lines[i] ?? '';
    const marker = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    if (fence) {
      if (marker && marker[0] === fence[0] && marker.length >= fence.length) fence = null;
      continue;
    }
    if (marker) {
      fence = marker;
      continue;
    }
    const match = /^ {0,3}(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
    if (match?.[1] && match[2]) {
      headings.push({ level: match[1].length, text: match[2], line: i + 1 });
    }
  }
  return headings;
}
