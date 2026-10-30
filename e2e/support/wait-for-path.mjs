// Tunggu sampai sebuah path ada (reader menunggu worktree hasil seed), maks. 3 menit.
import { existsSync } from 'node:fs';

const target = process.argv[2];
const deadline = Date.now() + 180_000;
while (!existsSync(target)) {
  if (Date.now() > deadline) throw new Error(`Tidak muncul: ${target}`);
  await new Promise((resolve) => setTimeout(resolve, 1000));
}
