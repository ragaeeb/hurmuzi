/**
 * Maintain the ROM catalog stored in R2, independent of app deployments.
 *
 *   bun run catalog:pull [file]   download the live catalog (default: ./catalog.json)
 *   bun run catalog:push [file]   validate, upload and purge the edge cache
 *
 * Uses your locally authenticated `cf` CLI.
 */
import { existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseCatalog, parseJsonLenient } from '../src/lib/catalog/romCatalog';

const BUCKET = 'hurmuzi-roms';
const KEY = 'catalog.json';
const ZONE = 'al-iyaal.club';
const CATALOG_URL = 'https://snes.al-iyaal.club/catalog.json';
const DEFAULT_FILE = 'catalog.json';

async function cf(args: string[], { quiet = false } = {}): Promise<{ code: number; stdout: string }> {
    const proc = Bun.spawn(['cf', ...args], { stderr: quiet ? 'pipe' : 'inherit', stdout: 'pipe' });
    const [stdout, code] = await Promise.all([new Response(proc.stdout).text(), proc.exited]);
    return { code, stdout };
}

async function ensureBucket(): Promise<void> {
    const { stdout } = await cf(['r2', 'buckets', 'list'], { quiet: true });
    if (!stdout.includes(`"${BUCKET}"`)) {
        console.log(`Creating bucket ${BUCKET}...`);
        const { code } = await cf(['r2', 'buckets', 'create', '--name', BUCKET]);
        if (code !== 0) {
            throw new Error('Failed to create the R2 bucket');
        }
    }
}

async function pull(file: string): Promise<void> {
    const { code, stdout } = await cf(['r2', 'objects', 'get', KEY, '--bucket-name', BUCKET, '--text']);
    if (code !== 0) {
        throw new Error(`No ${KEY} in ${BUCKET} yet. Create ${file} and run: bun run catalog:push`);
    }
    parseCatalog(parseJsonLenient(stdout));
    await Bun.write(file, stdout.endsWith('\n') ? stdout : `${stdout}\n`);
    console.log(`Saved ${file}`);
}

async function push(file: string): Promise<void> {
    if (!existsSync(file)) {
        throw new Error(`${file} not found. Run bun run catalog:pull first, or create it as a JSON array.`);
    }
    const raw = parseJsonLenient(await Bun.file(file).text()) as unknown[];
    const entries = parseCatalog(raw);
    if (entries.length !== raw.length) {
        throw new Error(`${raw.length - entries.length} invalid entr(ies): each needs an http(s) url (a bare URL string is fine; title is optional)`);
    }

    // Upload a strict-JSON copy so a hand-edited file (e.g. trailing commas) never reaches R2; the original is untouched.
    const upload = join(tmpdir(), `hurmuzi-catalog-${process.pid}.json`);
    await Bun.write(upload, `${JSON.stringify(raw, null, 2)}\n`);

    await ensureBucket();
    const put = await cf([
        ...['r2', 'objects', 'put', KEY, '--bucket-name', BUCKET],
        ...['--file', upload, '--content-type', 'application/json'],
    ]);
    rmSync(upload, { force: true });
    if (put.code !== 0) {
        throw new Error('Upload failed');
    }

    const purge = await cf(['cache', 'purge', '-z', ZONE, '-f', '--body', JSON.stringify({ files: [CATALOG_URL] })], {
        quiet: true,
    });
    console.log(`Uploaded ${entries.length} ROMs to ${BUCKET}/${KEY}`);
    console.log(purge.code === 0 ? 'Edge cache purged' : `Cache purge failed; edge copies refresh on their own later`);
}

const [command, file = DEFAULT_FILE] = process.argv.slice(2);
try {
    if (command === 'pull') {
        await pull(file);
    } else if (command === 'push') {
        await push(file);
    } else {
        console.error('Usage: bun scripts/catalog.ts <pull|push> [file]');
        process.exit(1);
    }
} catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
}
