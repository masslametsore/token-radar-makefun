// Token Launch Radar (model radar-2): the entry program.
//
// Reads the sealed snapshot, scores every pre-token protocol with the calibrated model in
// lib/model.ts, and hands in four things: the ranked board (board.json), the dashboard's data
// (data.js), the dashboard and screenshots copied from this repository, and the dossier the
// judge reads, written last with the vendored library because the scorer rebuilds it from the
// same output and compares bytes.
//
//   node main.ts --input <snapshot.json|directory> --output <directory>
// Defaults follow the grader: /input and /output (or $MAKEFUN_OUTPUT_DIR outside it).

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildRadar, dataScript, parseSnapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const repoDir = fileURLToPath(new URL('.', import.meta.url));

// The scorer's caps, as the kit's rules state them: the text cap shapes the dossier's bytes,
// the rest only refuse. The 1.5 MiB dossier ceiling the gate holds is watched after writing.
const DOSSIER_TEXT_BYTES = 65_536;
const SCREENSHOT_LIMITS = { max: 4, max_bytes: 524_288 };
const DASHBOARD_LIMITS = { max_files: 400, max_bytes: 4_194_304 };
const DOSSIER_GATE_BYTES = 1_572_864;
const IMAGE_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

/** A `--name value` or `--name=value` argument, or the fallback when absent. */
function readArg(name: string, fallback: string): string {
  const args = process.argv.slice(2);
  const at = args.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < args.length) return args[at + 1]!;
  const inline = args.find((a) => a.startsWith(`--${name}=`));
  return inline === undefined ? fallback : inline.slice(name.length + 3);
}

function fail(message: string, code: number): never {
  process.stderr.write(`token radar: ${message}\n`);
  process.exit(code);
}

const inputArg = readArg('input', '/input');
const snapshotPath = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(snapshotPath)) {
  fail(`no snapshot at ${snapshotPath}: pass --input <snapshot.json|directory> or mount the sealed /input`, 2);
}
const outputDir = readArg('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

const snapshot = parseSnapshot(readFileSync(snapshotPath, 'utf8'));
const { board, radar } = buildRadar(snapshot);
const issue = boardIssue(board, snapshot);
if (issue !== null) fail(`the model wrote a board the gate refuses: ${issue}`, 1);

mkdirSync(outputDir, { recursive: true });
writeFileSync(join(outputDir, 'board.json'), `${JSON.stringify({ rows: board })}\n`);
writeFileSync(join(outputDir, 'data.js'), dataScript(radar));

/** Copy a directory's regular files across, skipping dot-names the dossier would refuse. */
function copyPlainFiles(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  const copied: string[] = [];
  for (const name of readdirSync(from).sort()) {
    if (name.startsWith('.')) continue;
    const source = join(from, name);
    if (!statSync(source).isFile()) continue;
    copyFileSync(source, join(to, name));
    copied.push(name);
  }
  return copied;
}

const dashboardFiles = copyPlainFiles(join(repoDir, 'dashboard'), join(outputDir, 'dashboard'));
const shotFiles = copyPlainFiles(join(repoDir, 'screenshots'), join(outputDir, 'screenshots'));
if (shotFiles.length < 3) {
  fail(`screenshots/ holds ${shotFiles.length} images: hand in 3, the board, a detail view and a filtered view`, 1);
}
for (const name of shotFiles) {
  if (!IMAGE_NAME.test(name)) fail(`screenshots/${name}: a name is letters, digits and . _ -, 1 to 128 characters`, 1);
}

const dossier = buildDossier(outputDir, {
  text_max_bytes: DOSSIER_TEXT_BYTES,
  screenshots: SCREENSHOT_LIMITS,
  dashboard: DASHBOARD_LIMITS,
});
if (dossier.byteLength > DOSSIER_GATE_BYTES) {
  fail(`the dossier is ${dossier.byteLength} bytes, past the gate's 1.5 MiB: shrink the screenshots`, 1);
}
writeFileSync(join(outputDir, 'dossier.json'), dossier);

process.stdout.write(
  `token radar: ${snapshot.protocols.length} protocols read, ${snapshot.watchlist.length} on the watchlist, ` +
    `${board.length} rows ranked (${radar.early_size} early, ${radar.live_size} live set aside)\n` +
    `token radar: wrote board.json, data.js, dashboard/ (${dashboardFiles.length} files), screenshots/ (${shotFiles.length} images) ` +
    `and dossier.json (${dossier.byteLength} bytes)\n`,
);
