/**
 * Buang komentar MDX `{/* ... *\/}` dari teks markdown, kecuali di dalam code block
 * (``` / ~~~) dan inline code. Dipakai untuk membuat deskripsi halaman: Docusaurus
 * tidak membuang komentar MDX dari excerpt otomatis.
 */
export function stripMdxComments(markdown: string): string {
  const lines = markdown.split(/(?<=\n)/);
  let result = '';
  let prose = '';
  let fence: string | null = null;

  const flushProse = () => {
    result += prose.replace(/(`+)[\s\S]*?\1|\{\s*\/\*[\s\S]*?\*\/\s*\}/g, (match, ticks) =>
      ticks ? match : '',
    );
    prose = '';
  };

  for (const line of lines) {
    const marker = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    if (fence) {
      result += line;
      if (
        marker &&
        marker[0] === fence[0] &&
        marker.length >= fence.length &&
        !/\S/.test(line.trim().slice(marker.length))
      ) {
        fence = null;
      }
    } else if (marker) {
      flushProse();
      fence = marker;
      result += line;
    } else {
      prose += line;
    }
  }
  flushProse();
  return result;
}
