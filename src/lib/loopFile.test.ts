import { afterEach, describe, expect, it } from 'vitest';
import { REC_KINDS } from '../data/instruments';
import { FILE_VERSION, LoopFileError, decodeLoopFile, describeFileProblem, encodeLoopFile, loopFileName, moveSounds, recordingsIn, toPcm, type LoopFile } from './loopFile';
import { KITS } from './pads';
import { addRecording, deleteRecording, findSlots, getRecording, type Recording } from './recordings';
import { BPM_MAX, createDefaultPattern } from './state';
import oldFile from './fixtures/loop-file-v3.txt?raw';

const sound = (seed: number, length = 4000) => Float32Array.from({ length }, (_, i) => 0.7 * Math.sin(i * (0.05 + seed / 100)));

const recording = (kind: Recording['kind'], seed = 1): Recording => ({
  kind,
  name: `Take ${seed}`,
  rate: 48000,
  data: sound(seed),
  start: 0.1,
  end: 0.9,
  tone: 60,
  fade: 20,
  grit: 5,
  reverse: true,
  note: 57,
  cents: -12,
});

function loop(): LoopFile {
  const base = createDefaultPattern();
  return {
    pattern: {
      ...base,
      bpm: 97,
      key: 3,
      scale: 'minor',
      rowInstruments: base.rowInstruments.map((kind, row) => (row === 1 ? 'rec2' : kind)),
      lanes: [{ kind: 'piano', pitch: 2, muted: false, notes: [{ start: 1, length: 5, offset: 3 }] }],
    },
    pads: KITS[1].pads.map((pad, index) => (index === 0 ? { kind: 'rec5' as const, offset: 4 } : pad)),
    recordings: [recording('rec2', 1), recording('rec5', 2)],
  };
}

const problemWith = async (bytes: Uint8Array<ArrayBuffer>) => {
  try {
    await decodeLoopFile(bytes);
    return null;
  } catch (error) {
    return error instanceof LoopFileError ? error.problem : 'crashed';
  }
};

/** Seal a file by hand, the way someone who had read the app's code could. */
async function forge(header: unknown): Promise<Uint8Array<ArrayBuffer>> {
  const text = new TextEncoder().encode(JSON.stringify(header));
  const body = new Uint8Array(12 + text.length);
  body.set([...new TextEncoder().encode('PICARDY'), 1]);
  new DataView(body.buffer).setUint32(8, text.length, true);
  body.set(text, 12);
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode('picardysound loop file'), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const seal = new Uint8Array(await crypto.subtle.sign('HMAC', key, body));
  const file = new Uint8Array(body.length + 32);
  file.set(body);
  file.set(seal, body.length);
  return file;
}

afterEach(async () => {
  for (const kind of REC_KINDS) await deleteRecording(kind);
});

describe('loop files', () => {
  it('brings back the loop, layers, pads and recordings', async () => {
    const before = loop();
    const after = await decodeLoopFile(await encodeLoopFile(before));
    expect(after.pattern).toEqual(before.pattern);
    expect(after.pads).toEqual(before.pads);
    after.recordings.forEach(({ data, ...about }, index) => {
      const { data: original, ...expected } = before.recordings[index];
      expect(about).toEqual(expected);
      expect(toPcm(data)).toEqual(toPcm(original));
    });
  });

  it('refuses anything made elsewhere', async () => {
    const encode = (text: string) => new TextEncoder().encode(text) as Uint8Array<ArrayBuffer>;
    expect(await problemWith(new Uint8Array(0))).toBe('foreign');
    expect(await problemWith(encode('{"tiles":[]}'))).toBe('foreign');
    expect(await problemWith(encode('RIFF....WAVEfmt '))).toBe('foreign');
    expect(await problemWith(encode('PICARD'))).toBe('foreign');
    // Knowing the first few letters isn't enough.
    expect(await problemWith(encode('PICARDY\u0001 and then nonsense that goes on for long enough'))).toBe('damaged');
  });

  it('refuses a file with any byte changed, or cut short', async () => {
    const file = await encodeLoopFile({ ...loop(), recordings: [recording('rec2'), recording('rec5')] });
    for (const at of [9, 40, Math.floor(file.length / 2), file.length - 1]) {
      const changed = file.slice();
      changed[at] ^= 1;
      expect(await problemWith(changed)).toBe('damaged');
    }
    expect(await problemWith(file.slice(0, file.length - 500))).toBe('damaged');
    expect(await problemWith(file.slice(0, 9))).toBe('damaged');
  });

  it('says when a file comes from a later version', async () => {
    const file = await encodeLoopFile(loop());
    file[7] = FILE_VERSION + 1;
    expect(await problemWith(file)).toBe('newer');
    expect(describeFileProblem(new LoopFileError('newer'))).toContain('newer');
  });

  it('opens files from before repeats and slides', async () => {
    // Made by version 3 itself.
    const old = Uint8Array.from(atob(oldFile.trim()), (letter) => letter.charCodeAt(0));
    expect((await decodeLoopFile(old)).pattern).toMatchObject({"bpm": 97, "lanes": [{"kind": "pad", "pitch": -3, "muted": false, "level": 130, "notes": [{"start": 0.5, "length": 7.25, "offset": 12}, {"start": 16, "length": 16, "offset": -5, "level": 60}]}], "piano": {"kind": "bells", "muted": true, "level": 80, "notes": [{"start": 0, "length": 4, "offset": -24}, {"start": 1.25, "length": 6, "offset": 7}, {"start": 1.25, "length": 6, "offset": 24, "level": 50}]}});
  });

  it('opens files from before volumes existed', async () => {
    const old = Uint8Array.from(atob('UElDQVJEWQF3EQAAeyJwYXR0ZXJuIjp7InRpbGVzIjpbW3RydWUsZmFsc2UsZmFsc2UsZmFsc2UsdHJ1ZSxmYWxzZSxmYWxzZSxmYWxzZSx0cnVlLGZhbHNlLGZhbHNlLGZhbHNlLHRydWUsZmFsc2UsZmFsc2UsZmFsc2UsdHJ1ZSxmYWxzZSxmYWxzZSxmYWxzZSx0cnVlLGZhbHNlLGZhbHNlLGZhbHNlLHRydWUsZmFsc2UsZmFsc2UsZmFsc2UsdHJ1ZSxmYWxzZSxmYWxzZSxmYWxzZV0sW2ZhbHNlLGZhbHNlLGZhbHNlLGZhbHNlLHRydWUsZmFsc2UsZmFsc2UsZmFsc2UsZmFsc2UsZmFsc2UsZmFsc2UsZmFsc2UsdHJ1ZSxmYWxzZSxmYWxzZSxmYWxzZSxmYWxzZSxmYWxzZSxmYWxzZSxmYWxzZSx0cnVlLGZhbHNlLGZhbHNlLGZhbHNlLGZhbHNlLGZhbHNlLGZhbHNlLGZhbHNlLHRydWUsZmFsc2UsZmFsc2UsZmFsc2VdLFtmYWxzZSxmYWxzZSx0cnVlLGZhbHNlLGZhbHNlLGZhbHNlLHRydWUsZmFsc2UsZmFsc2UsZmFsc2UsdHJ1ZSxmYWxzZSxmYWxzZSxmYWxzZSx0cnVlLGZhbHNlLGZhbHNlLGZhbHNlLHRydWUsZmFsc2UsZmFsc2UsZmFsc2UsdHJ1ZSxmYWxzZSxmYWxzZSxmYWxzZSx0cnVlLGZhbHNlLGZhbHNlLGZhbHNlLHRydWUsZmFsc2VdLFt0cnVlLGZhbHNlLGZhbHNlLHRydWUsZmFsc2UsZmFsc2UsdHJ1ZSxmYWxzZSxmYWxzZSxmYWxzZSx0cnVlLHRydWUsZmFsc2UsZmFsc2UsdHJ1ZSxmYWxzZSx0cnVlLGZhbHNlLGZhbHNlLHRydWUsZmFsc2UsZmFsc2UsdHJ1ZSxmYWxzZSxmYWxzZSxmYWxzZSx0cnVlLHRydWUsZmFsc2UsZmFsc2UsdHJ1ZSxmYWxzZV0sW3RydWUsZmFsc2UsZmFsc2UsZmFsc2UsZmFsc2UsZmFsc2UsZmFsc2UsZmFsc2UsdHJ1ZSxmYWxzZSxmYWxzZSxmYWxzZSxmYWxzZSxmYWxzZSxmYWxzZSxmYWxzZSx0cnVlLGZhbHNlLGZhbHNlLGZhbHNlLGZhbHNlLGZhbHNlLGZhbHNlLGZhbHNlLHRydWUsZmFsc2UsZmFsc2UsZmFsc2UsZmFsc2UsZmFsc2UsZmFsc2UsZmFsc2VdLFtmYWxzZSxmYWxzZSxmYWxzZSxmYWxzZSxmYWxzZSxmYWxzZSx0cnVlLGZhbHNlLGZhbHNlLGZhbHNlLGZhbHNlLGZhbHNlLGZhbHNlLGZhbHNlLHRydWUsZmFsc2UsZmFsc2UsZmFsc2UsZmFsc2UsZmFsc2UsZmFsc2UsZmFsc2UsdHJ1ZSxmYWxzZSxmYWxzZSxmYWxzZSxmYWxzZSxmYWxzZSxmYWxzZSxmYWxzZSx0cnVlLGZhbHNlXSxbZmFsc2UsZmFsc2UsZmFsc2UsdHJ1ZSxmYWxzZSxmYWxzZSxmYWxzZSx0cnVlLGZhbHNlLGZhbHNlLGZhbHNlLHRydWUsZmFsc2UsZmFsc2UsZmFsc2UsdHJ1ZSxmYWxzZSxmYWxzZSxmYWxzZSx0cnVlLGZhbHNlLGZhbHNlLGZhbHNlLHRydWUsZmFsc2UsZmFsc2UsZmFsc2UsdHJ1ZSxmYWxzZSxmYWxzZSxmYWxzZSx0cnVlXSxbZmFsc2UsZmFsc2UsdHJ1ZSxmYWxzZSxmYWxzZSxmYWxzZSxmYWxzZSxmYWxzZSxmYWxzZSxmYWxzZSx0cnVlLGZhbHNlLGZhbHNlLGZhbHNlLGZhbHNlLGZhbHNlLGZhbHNlLGZhbHNlLHRydWUsZmFsc2UsZmFsc2UsZmFsc2UsZmFsc2UsZmFsc2UsZmFsc2UsZmFsc2UsdHJ1ZSxmYWxzZSxmYWxzZSxmYWxzZSxmYWxzZSxmYWxzZV0sW3RydWUsZmFsc2UsZmFsc2UsZmFsc2UsZmFsc2UsZmFsc2UsZmFsc2UsZmFsc2UsdHJ1ZSxmYWxzZSxmYWxzZSxmYWxzZSxmYWxzZSxmYWxzZSxmYWxzZSxmYWxzZSx0cnVlLGZhbHNlLGZhbHNlLGZhbHNlLGZhbHNlLGZhbHNlLGZhbHNlLGZhbHNlLHRydWUsZmFsc2UsZmFsc2UsZmFsc2UsZmFsc2UsZmFsc2UsZmFsc2UsZmFsc2VdLFtmYWxzZSx0cnVlLGZhbHNlLGZhbHNlLGZhbHNlLGZhbHNlLGZhbHNlLHRydWUsZmFsc2UsdHJ1ZSxmYWxzZSxmYWxzZSxmYWxzZSxmYWxzZSxmYWxzZSx0cnVlLGZhbHNlLHRydWUsZmFsc2UsZmFsc2UsZmFsc2UsZmFsc2UsZmFsc2UsdHJ1ZSxmYWxzZSx0cnVlLGZhbHNlLGZhbHNlLGZhbHNlLGZhbHNlLGZhbHNlLHRydWVdXSwicm93UGl0Y2giOlswLDAsMCwwLDAsMCwwLDAsMCwwXSwiY2VsbFBpdGNoIjpbW251bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbF0sW251bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbF0sW251bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbF0sW251bGwsbnVsbCxudWxsLDUsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbF0sW251bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbF0sW251bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbF0sW251bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbF0sW251bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbF0sW251bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbF0sW251bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbF1dLCJyb3dJbnN0cnVtZW50cyI6WyJraWNrIiwiY2xhcCIsImhhdCIsImFjaWQiLCJvcmdhbiIsInN0YWIiLCJrYWxpbWJhIiwicGlhbm8iLCJyYWluIiwic2hha2VyIl0sInJvd011dGVkIjpbZmFsc2UsdHJ1ZSxmYWxzZSxmYWxzZSxmYWxzZSxmYWxzZSxmYWxzZSxmYWxzZSxmYWxzZSxmYWxzZV0sImJwbSI6OTcsInN3aW5nIjo1MCwia2V5IjoyLCJzY2FsZSI6Im1pbm9yIiwiY2hvcmQiOiJtYXRjaCIsImxhbmVzIjpbeyJraW5kIjoicGFkIiwicGl0Y2giOjIsIm11dGVkIjpmYWxzZSwibm90ZXMiOlt7InN0YXJ0IjowLCJsZW5ndGgiOjcsIm9mZnNldCI6LTJ9LHsic3RhcnQiOjksImxlbmd0aCI6MjAsIm9mZnNldCI6M31dfSx7ImtpbmQiOiJiYXNzIiwicGl0Y2giOjAsIm11dGVkIjp0cnVlLCJub3RlcyI6W3sic3RhcnQiOjQsImxlbmd0aCI6NCwib2Zmc2V0IjowfV19XX0sInBhZHMiOlt7ImtpbmQiOiJraWNrIiwib2Zmc2V0IjotMn0seyJraW5kIjoicmltIiwib2Zmc2V0IjowfSx7ImtpbmQiOiJoYXQiLCJvZmZzZXQiOi00fSx7ImtpbmQiOiJzaGFrZXIiLCJvZmZzZXQiOjB9LHsia2luZCI6ImtpY2siLCJvZmZzZXQiOjN9LHsia2luZCI6ImNsYXAiLCJvZmZzZXQiOi01fSx7ImtpbmQiOiJyaW0iLCJvZmZzZXQiOjd9LHsia2luZCI6InJhaW4iLCJvZmZzZXQiOjB9LHsia2luZCI6ImJhc3MiLCJvZmZzZXQiOi0zfSx7ImtpbmQiOiJiYXNzIiwib2Zmc2V0IjoyfSx7ImtpbmQiOiJwaWFubyIsIm9mZnNldCI6LTV9LHsia2luZCI6InBpYW5vIiwib2Zmc2V0IjotMn0seyJraW5kIjoicGlhbm8iLCJvZmZzZXQiOjJ9LHsia2luZCI6InBpYW5vIiwib2Zmc2V0Ijo1fSx7ImtpbmQiOiJwaWFubyIsIm9mZnNldCI6N30seyJraW5kIjoicGlhbm8iLCJvZmZzZXQiOjEwfV0sInJlY29yZGluZ3MiOltdfdHcqtwGI9MQLfpzNNiFDorDQo+FII2zDa0VIsAVN+vA'), (letter) => letter.charCodeAt(0));
    const { pattern } = await decodeLoopFile(old);
    expect(pattern.lanes[0].notes[1]).toEqual({ start: 9, length: 20, offset: 3 });
    expect(pattern.rowLevel[0]).toBe(100);
  });

  it('opens files from before the piano roll, and keeps its sound when recordings move', async () => {
    const old = Uint8Array.from(atob('UElDQVJEWQLgFwAAeyJwYXR0ZXJuIjp7InRpbGVzIjpbW3RydWUsZmFsc2UsZmFsc2UsZmFsc2UsdHJ1ZSxmYWxzZSxmYWxzZSxmYWxzZSx0cnVlLGZhbHNlLGZhbHNlLGZhbHNlLHRydWUsZmFsc2UsZmFsc2UsZmFsc2UsdHJ1ZSxmYWxzZSxmYWxzZSxmYWxzZSx0cnVlLGZhbHNlLGZhbHNlLGZhbHNlLHRydWUsZmFsc2UsZmFsc2UsZmFsc2UsdHJ1ZSxmYWxzZSxmYWxzZSxmYWxzZV0sW2ZhbHNlLGZhbHNlLGZhbHNlLGZhbHNlLHRydWUsZmFsc2UsZmFsc2UsZmFsc2UsZmFsc2UsZmFsc2UsZmFsc2UsZmFsc2UsdHJ1ZSxmYWxzZSxmYWxzZSxmYWxzZSxmYWxzZSxmYWxzZSxmYWxzZSxmYWxzZSx0cnVlLGZhbHNlLGZhbHNlLGZhbHNlLGZhbHNlLGZhbHNlLGZhbHNlLGZhbHNlLHRydWUsZmFsc2UsZmFsc2UsZmFsc2VdLFtmYWxzZSxmYWxzZSx0cnVlLGZhbHNlLGZhbHNlLGZhbHNlLHRydWUsZmFsc2UsZmFsc2UsZmFsc2UsdHJ1ZSxmYWxzZSxmYWxzZSxmYWxzZSx0cnVlLGZhbHNlLGZhbHNlLGZhbHNlLHRydWUsZmFsc2UsZmFsc2UsZmFsc2UsdHJ1ZSxmYWxzZSxmYWxzZSxmYWxzZSx0cnVlLGZhbHNlLGZhbHNlLGZhbHNlLHRydWUsZmFsc2VdLFt0cnVlLGZhbHNlLGZhbHNlLHRydWUsZmFsc2UsZmFsc2UsdHJ1ZSxmYWxzZSxmYWxzZSxmYWxzZSx0cnVlLHRydWUsZmFsc2UsZmFsc2UsdHJ1ZSxmYWxzZSx0cnVlLGZhbHNlLGZhbHNlLHRydWUsZmFsc2UsZmFsc2UsdHJ1ZSxmYWxzZSxmYWxzZSxmYWxzZSx0cnVlLHRydWUsZmFsc2UsZmFsc2UsdHJ1ZSxmYWxzZV0sW3RydWUsZmFsc2UsZmFsc2UsZmFsc2UsZmFsc2UsZmFsc2UsZmFsc2UsZmFsc2UsdHJ1ZSxmYWxzZSxmYWxzZSxmYWxzZSxmYWxzZSxmYWxzZSxmYWxzZSxmYWxzZSx0cnVlLGZhbHNlLGZhbHNlLGZhbHNlLGZhbHNlLGZhbHNlLGZhbHNlLGZhbHNlLHRydWUsZmFsc2UsZmFsc2UsZmFsc2UsZmFsc2UsZmFsc2UsZmFsc2UsZmFsc2VdLFtmYWxzZSxmYWxzZSxmYWxzZSxmYWxzZSxmYWxzZSxmYWxzZSx0cnVlLGZhbHNlLGZhbHNlLGZhbHNlLGZhbHNlLGZhbHNlLGZhbHNlLGZhbHNlLHRydWUsZmFsc2UsZmFsc2UsZmFsc2UsZmFsc2UsZmFsc2UsZmFsc2UsZmFsc2UsdHJ1ZSxmYWxzZSxmYWxzZSxmYWxzZSxmYWxzZSxmYWxzZSxmYWxzZSxmYWxzZSx0cnVlLGZhbHNlXSxbZmFsc2UsZmFsc2UsZmFsc2UsdHJ1ZSxmYWxzZSxmYWxzZSxmYWxzZSx0cnVlLGZhbHNlLGZhbHNlLGZhbHNlLHRydWUsZmFsc2UsZmFsc2UsZmFsc2UsdHJ1ZSxmYWxzZSxmYWxzZSxmYWxzZSx0cnVlLGZhbHNlLGZhbHNlLGZhbHNlLHRydWUsZmFsc2UsZmFsc2UsZmFsc2UsdHJ1ZSxmYWxzZSxmYWxzZSxmYWxzZSx0cnVlXSxbZmFsc2UsZmFsc2UsdHJ1ZSxmYWxzZSxmYWxzZSxmYWxzZSxmYWxzZSxmYWxzZSxmYWxzZSxmYWxzZSx0cnVlLGZhbHNlLGZhbHNlLGZhbHNlLGZhbHNlLGZhbHNlLGZhbHNlLGZhbHNlLHRydWUsZmFsc2UsZmFsc2UsZmFsc2UsZmFsc2UsZmFsc2UsZmFsc2UsZmFsc2UsdHJ1ZSxmYWxzZSxmYWxzZSxmYWxzZSxmYWxzZSxmYWxzZV0sW3RydWUsZmFsc2UsZmFsc2UsZmFsc2UsZmFsc2UsZmFsc2UsZmFsc2UsZmFsc2UsdHJ1ZSxmYWxzZSxmYWxzZSxmYWxzZSxmYWxzZSxmYWxzZSxmYWxzZSxmYWxzZSx0cnVlLGZhbHNlLGZhbHNlLGZhbHNlLGZhbHNlLGZhbHNlLGZhbHNlLGZhbHNlLHRydWUsZmFsc2UsZmFsc2UsZmFsc2UsZmFsc2UsZmFsc2UsZmFsc2UsZmFsc2VdLFtmYWxzZSx0cnVlLGZhbHNlLGZhbHNlLGZhbHNlLGZhbHNlLGZhbHNlLHRydWUsZmFsc2UsdHJ1ZSxmYWxzZSxmYWxzZSxmYWxzZSxmYWxzZSxmYWxzZSx0cnVlLGZhbHNlLHRydWUsZmFsc2UsZmFsc2UsZmFsc2UsZmFsc2UsZmFsc2UsdHJ1ZSxmYWxzZSx0cnVlLGZhbHNlLGZhbHNlLGZhbHNlLGZhbHNlLGZhbHNlLHRydWVdXSwicm93UGl0Y2giOlswLDAsMCwwLDAsMCwwLDAsMCwwXSwiY2VsbFBpdGNoIjpbW251bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbF0sW251bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbF0sW251bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbF0sW251bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbF0sW251bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbF0sW251bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbF0sW251bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbF0sW251bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbF0sW251bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbF0sW251bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbF1dLCJyb3dJbnN0cnVtZW50cyI6WyJraWNrIiwiY2xhcCIsImhhdCIsImFjaWQiLCJvcmdhbiIsInN0YWIiLCJrYWxpbWJhIiwicGlhbm8iLCJyYWluIiwic2hha2VyIl0sInJvd011dGVkIjpbZmFsc2UsZmFsc2UsZmFsc2UsZmFsc2UsZmFsc2UsZmFsc2UsZmFsc2UsZmFsc2UsZmFsc2UsZmFsc2VdLCJyb3dMZXZlbCI6WzEwMCwxMDAsNjAsMTAwLDEwMCwxMDAsMTAwLDEwMCwxMDAsMTAwXSwiY2VsbExldmVsIjpbW251bGwsbnVsbCxudWxsLG51bGwsMTYwLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsXSxbbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsXSxbbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsXSxbbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsXSxbbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsXSxbbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsXSxbbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsXSxbbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsXSxbbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsXSxbbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsLG51bGwsbnVsbCxudWxsXV0sImJwbSI6OTcsInN3aW5nIjo1MCwia2V5IjoyLCJzY2FsZSI6Im1pbm9yIiwiY2hvcmQiOiJtYXRjaCIsImxhbmVzIjpbeyJraW5kIjoicGFkIiwicGl0Y2giOjIsIm11dGVkIjpmYWxzZSwibGV2ZWwiOjE0MCwibm90ZXMiOlt7InN0YXJ0IjowLjcxODc1LCJsZW5ndGgiOjcuNDA2MjUsIm9mZnNldCI6LTIsImxldmVsIjozNX0seyJzdGFydCI6OSwibGVuZ3RoIjoyMCwib2Zmc2V0IjozfV19XX0sInBhZHMiOlt7ImtpbmQiOiJraWNrIiwib2Zmc2V0IjotMn0seyJraW5kIjoicmltIiwib2Zmc2V0IjowfSx7ImtpbmQiOiJoYXQiLCJvZmZzZXQiOi00fSx7ImtpbmQiOiJzaGFrZXIiLCJvZmZzZXQiOjB9LHsia2luZCI6ImtpY2siLCJvZmZzZXQiOjN9LHsia2luZCI6ImNsYXAiLCJvZmZzZXQiOi01fSx7ImtpbmQiOiJyaW0iLCJvZmZzZXQiOjd9LHsia2luZCI6InJhaW4iLCJvZmZzZXQiOjB9LHsia2luZCI6ImJhc3MiLCJvZmZzZXQiOi0zfSx7ImtpbmQiOiJiYXNzIiwib2Zmc2V0IjoyfSx7ImtpbmQiOiJwaWFubyIsIm9mZnNldCI6LTV9LHsia2luZCI6InBpYW5vIiwib2Zmc2V0IjotMn0seyJraW5kIjoicGlhbm8iLCJvZmZzZXQiOjJ9LHsia2luZCI6InBpYW5vIiwib2Zmc2V0Ijo1fSx7ImtpbmQiOiJwaWFubyIsIm9mZnNldCI6N30seyJraW5kIjoicGlhbm8iLCJvZmZzZXQiOjEwfV0sInJlY29yZGluZ3MiOltdfcy83CRcLTjk3rIXRv4zFugyrKPF75fqGNF8EQkuwmeD'), (letter) => letter.charCodeAt(0));
    expect((await decodeLoopFile(old)).pattern.piano.notes).toEqual([]);
    const { pattern, pads } = loop();
    const sung = { ...pattern, piano: { kind: 'rec5' as const, muted: false, notes: [{ start: 0, length: 4, offset: 7 }] } };
    const file = await decodeLoopFile(await encodeLoopFile({ pattern: sung, pads, recordings: loop().recordings }));
    expect(file.pattern.piano).toEqual(sung.piano);
    expect(moveSounds(file.pattern, file.pads, new Map([['rec5', 'rec3']])).pattern.piano.kind).toBe('rec3');
  });

  it('checks the contents even when the seal is right', async () => {
    const { pattern, pads } = { ...loop(), pattern: createDefaultPattern(), pads: KITS[0].pads };
    expect(await problemWith(await forge({ pattern, pads, recordings: [] }))).toBeNull();
    expect(await problemWith(await forge(null))).toBe('damaged');
    expect(await problemWith(await forge({ pattern: { tiles: 'x' }, pads, recordings: [] }))).toBe('damaged');
    expect(await problemWith(await forge({ pattern, pads: [], recordings: [] }))).toBe('damaged');
    expect(await problemWith(await forge({ pattern, pads, recordings: [{ kind: 'rec1', rate: 48000, samples: 400000 }] }))).toBe('damaged');
    // Names a recording it doesn't bring.
    expect(await problemWith(await forge({ pattern: loop().pattern, pads, recordings: [] }))).toBe('damaged');
    const wild = await decodeLoopFile(await forge({ pattern: { ...pattern, bpm: 9999 }, pads, recordings: [] }));
    expect(wild.pattern.bpm).toBe(BPM_MAX);
  });

  it('names files so they sort by date', () => {
    expect(loopFileName(106, new Date(2026, 11, 3, 9, 5))).toBe('picardysound-2026-12-03-0905-106bpm.picardy');
  });
});

describe('importing recordings', () => {
  it('never lands on one of yours', () => {
    addRecording('rec2', sound(9), 48000);
    const mine = getRecording('rec2');
    const { slots, fresh } = findSlots(loop().recordings);
    expect(slots.get('rec2')).toBe('rec1');
    expect(slots.get('rec5')).toBe('rec3');
    expect(fresh.map((item) => item.kind)).toEqual(['rec1', 'rec3']);
    expect(getRecording('rec2')).toBe(mine);
    const { pattern, pads } = moveSounds(loop().pattern, loop().pads, slots);
    expect(recordingsIn(pattern, pads)).toEqual(['rec1', 'rec3']);
  });

  it('recognises a sound you already have', async () => {
    addRecording('rec1', sound(3), 48000);
    const mine = getRecording('rec1')!;
    const file = await decodeLoopFile(
      await encodeLoopFile({ pattern: { ...createDefaultPattern(), lanes: [{ kind: 'rec1', pitch: 0, muted: false, notes: [] }] }, pads: KITS[0].pads, recordings: [mine] }),
    );
    expect(findSlots(file.recordings).fresh).toEqual([]);
    expect(findSlots(file.recordings).slots.get('rec1')).toBe('rec1');
  });

  it('says how many are free when they don’t fit', () => {
    REC_KINDS.slice(0, 7).forEach((kind, index) => addRecording(kind, sound(10 + index), 48000));
    const { fresh, free } = findSlots(loop().recordings);
    expect(free).toBe(1);
    expect(fresh).toHaveLength(2);
  });
});
