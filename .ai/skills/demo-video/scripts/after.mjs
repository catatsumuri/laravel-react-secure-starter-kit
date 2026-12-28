// Runs in laravel.test: writes subtitles and a contact sheet with one frame per caption.
import { execFileSync } from 'node:child_process';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';

const dir = process.argv[2];
const report = JSON.parse(readFileSync(`${dir}/report.json`, 'utf8'));
const captions = report.captions.map((c) => ({ ...c, end: c.end ?? report.seconds }));
const time = (s) => new Date(Math.round(s * 1000)).toISOString().slice(11, 23);

writeFileSync(`${dir}/captions.json`, JSON.stringify(captions, null, 4));
writeFileSync(
    `${dir}/subtitles.vtt`,
    'WEBVTT\n\n' + captions.map((c) => `${time(c.start)} --> ${time(c.end)}\n${c.text}\n`).join('\n'),
);

const ffmpeg = (...args) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...args]);
const frames = captions.map((c, i) => {
    const file = `${dir}/frame-${String(i).padStart(2, '0')}.png`;
    ffmpeg('-ss', String(c.start + (c.end - c.start) * 0.45), '-i', `${dir}/video.webm`, '-frames:v', '1', file);

    return file;
});
ffmpeg('-pattern_type', 'glob', '-i', `${dir}/frame-*.png`, '-vf', `scale=640:-1,tile=2x${Math.ceil(frames.length / 2)}`, '-frames:v', '1', `${dir}/frames.png`);
frames.forEach((file) => rmSync(file));

console.log(`${dir}: ${report.seconds.toFixed(1)}s, ${captions.length} captions`);
report.warnings.forEach((warning) => console.log(`WARNING ${warning}`));
