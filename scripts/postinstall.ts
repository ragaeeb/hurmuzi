/** After `bun install`: offer to download the live ROM catalog when there is no local ./catalog.json. Never fails the install. */
import { existsSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';

if (existsSync('catalog.json') || process.env.CI) {
    process.exit(0);
}

if (!process.stdin.isTTY) {
    console.log('No ./catalog.json yet. Run `bun run catalog:pull` to download the ROM catalog for local dev.');
    process.exit(0);
}

try {
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    const answer = (await rl.question('Download the latest ROM catalog to ./catalog.json for local dev? [Y/n] ')).trim();
    rl.close();
    if (!answer || /^y/i.test(answer)) {
        const { exited } = Bun.spawn(['bun', 'scripts/catalog.ts', 'pull'], { stderr: 'inherit', stdout: 'inherit' });
        await exited;
    }
} catch {
    // Install must never fail because of this prompt.
}
