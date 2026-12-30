// Reads the percent timelines of a recorded session again, with the app's own
// percent reader, and scores them against the recording's truth table.
//
//   node tools/replay-percents.mjs VIDEO TRUTH.json OUT_DIR [PIECES]
//
// VIDEO is an iPhone HDR recording from a fixed position. Next to TRUTH.json
// must be the frame reads that backend/tools/score_session.py caches, for the
// name tags. Needs ffmpeg. OUT_DIR gets NN.json for each match (the body the
// browser would post to /api/percents), index.json, reads.jsonl.gz (every
// sample) and scorecard.md. See docs/PERCENTS.md.
import { fork, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { createServer } from 'vite';

const SAMPLES_PER_SEC = 10; // as PERCENT_INTERVAL_SEC in usePercentMonitor.ts
const DEFAULT_PIECES = 6;
const MAX_PIECES = 8; // each runs one ffmpeg
const SELF = fileURLToPath(import.meta.url);

/** Runs `work` with a function that loads this folder's TypeScript. */
async function withModules(work) {
  const vite = await createServer({
    root: dirname(dirname(SELF)),
    configFile: false,
    appType: 'custom',
    logLevel: 'error',
    optimizeDeps: { noDiscovery: true },
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
  });
  try {
    return await work((name) => vite.ssrLoadModule(`/tools/percents/${name}.ts`));
  } finally {
    await vite.close();
  }
}

async function run(command, args) {
  const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'inherit'] });
  const chunks = [];
  child.stdout.on('data', (chunk) => chunks.push(chunk));
  const [code] = await once(child, 'close');
  if (code !== 0) throw new Error(`${command} failed with code ${code}`);
  return Buffer.concat(chunks).toString();
}

/** Calls `take(pixels, second)` for each sample between two moments. */
async function eachStrip(video, { fromS, toS }, strip, take) {
  const filters = [
    `fps=${SAMPLES_PER_SEC}:start_time=0`,
    `crop=${strip.width}:${strip.height}:0:${strip.top}`,
    'scale=in_color_matrix=bt2020:in_range=tv',
    'format=rgb48le',
  ];
  const args = ['-v', 'error', '-nostdin', '-hwaccel', 'auto', '-ss', `${fromS}`];
  args.push('-t', `${toS - fromS}`, '-i', video, '-vf', filters.join(','), '-f', 'rawvideo', '-');
  const ffmpeg = spawn('ffmpeg', args, { stdio: ['ignore', 'pipe', 'inherit'] });
  const closed = once(ffmpeg, 'close');
  const pixels = new Uint16Array(strip.width * strip.height * 3);
  const bytes = Buffer.from(pixels.buffer);
  let filled = 0;
  let count = 0;
  for await (const chunk of ffmpeg.stdout) {
    for (let from = 0; from < chunk.length; ) {
      const copied = chunk.copy(bytes, filled, from);
      from += copied;
      filled += copied;
      if (filled < bytes.length) continue;
      take(pixels, fromS + count / SAMPLES_PER_SEC);
      count += 1;
      filled = 0;
    }
  }
  const [code] = await closed;
  const missing = (toS - fromS) * SAMPLES_PER_SEC - count;
  if (code !== 0 || missing > SAMPLES_PER_SEC) {
    throw new Error(`ffmpeg stopped at ${fromS + count / SAMPLES_PER_SEC} s, code ${code}`);
  }
}

/** The work of one child process. */
async function readPiece({ video, quad, startedAt, strip, piece }) {
  return withModules(async (load) => {
    const { PieceReader } = await load('reader');
    const reader = new PieceReader(quad, startedAt, piece);
    await eachStrip(video, piece, strip, (data, t) => reader.take({ ...strip, data }, t));
    return reader.finish();
  });
}

async function inChild(job) {
  const child = fork(SELF, ['--piece']);
  let result = null;
  child.on('message', (message) => (result = message));
  child.send(job);
  await once(child, 'disconnect'); // after any last message, or a crash
  if (!result) throw new Error(`Piece from ${job.piece.fromS} s failed`);
  console.log(`${job.piece.fromS}-${job.piece.toS} s: ${result.matches.length} matches`);
  return result;
}

/** Name tags from the reads cached beside the truth table. */
async function loadTags(truthPath) {
  const stem = `${basename(truthPath, '.json')}.reads-`;
  const names = (await readdir(dirname(truthPath))).filter(
    (name) => name.startsWith(stem) && name.endsWith('.jsonl'),
  );
  const texts = await Promise.all(names.map((n) => readFile(join(dirname(truthPath), n), 'utf8')));
  return texts
    .flatMap((text) => text.split('\n').filter(Boolean).map((line) => JSON.parse(line)))
    .filter((read) => read.screen_type === 'gameplay' && 'left_tag' in read);
}

async function probe(video) {
  const entries = 'stream=width,height:format=duration';
  const args = ['-v', 'error', '-select_streams', 'v:0', '-show_entries', entries];
  const { streams, format } = JSON.parse(await run('ffprobe', [...args, '-of', 'json', video]));
  return { ...streams[0], durationS: Number(format.duration) };
}

async function main([video, truthPath, outDir, count = DEFAULT_PIECES]) {
  const wanted = Number(count);
  if (!outDir || !Number.isInteger(wanted) || wanted < 1 || wanted > MAX_PIECES) {
    throw new Error(`Usage: replay-percents.mjs VIDEO TRUTH.json OUT_DIR [1-${MAX_PIECES}]`);
  }
  const began = performance.now();
  const truth = JSON.parse(await readFile(truthPath, 'utf8'));
  const startedAt = Date.parse(truth.startedAt) / 1000;
  const [tags, facts] = [await loadTags(truthPath), await probe(video)];
  await withModules(async (load) => {
    const { planPieces } = await load('pieces');
    const { stripFor } = await load('strip');
    const { joinToTruth, score, sessionIdOf } = await load('score');
    const { indexRow, scorecard } = await load('report');

    const pieces = planPieces(truth.matches, facts.durationS, wanted);
    const strip = stripFor(truth.quadPx, facts);
    const jobs = pieces.map((piece) => ({ video, quad: truth.quadPx, startedAt, strip, piece }));
    const results = await Promise.all(jobs.map(inChild));

    const timelines = results.flatMap((r) => r.matches);
    const { pairs, extra } = joinToTruth(timelines, truth.matches, startedAt);
    const session = sessionIdOf(basename(video), truth.startedAt);
    const scored = pairs.map((pair) => score(pair, tags, session));
    const text = scorecard(scored, extra, {
      video: basename(video),
      startedAt,
      command: `node tools/replay-percents.mjs ${[video, truthPath, outDir].map((p) => resolve(p)).join(' ')} ${wanted}`,
      wallS: (performance.now() - began) / 1000,
      pieces: pieces.length,
    });

    await mkdir(outDir, { recursive: true });
    const save = (name, data) => writeFile(join(outDir, name), data);
    for (const { truth: row, payload } of scored) {
      const name = `${String(row.n).padStart(2, '0')}.json`;
      // A file left from an earlier run must not pass for a match not found now.
      if (payload) await save(name, JSON.stringify(payload));
      else await rm(join(outDir, name), { force: true });
    }
    await save('index.json', `${JSON.stringify(scored.map(indexRow), null, 2)}\n`);
    const reads = results.flatMap((r) => r.reads).map((read) => `${JSON.stringify(read)}\n`);
    await save('reads.jsonl.gz', gzipSync(reads.join('')));
    await save('scorecard.md', text);
    console.log(text);
  });
}

if (process.argv[2] === '--piece') {
  process.on('disconnect', () => process.exit()); // also when the parent dies
  const [job] = await once(process, 'message');
  const result = await readPiece(job);
  process.send(result, () => process.disconnect());
} else {
  await main(process.argv.slice(2));
}
