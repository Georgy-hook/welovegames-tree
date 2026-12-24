"""Legacy score player. Exports outside the live Sound playlist."""

import json
import random
import re
import sys
from functools import lru_cache
from importlib import import_module
from pathlib import Path
from subprocess import run

import imageio_ffmpeg
import numpy as np
from scipy import signal

import first_snow as fs
from first_snow import RATE, TAU, freq, noise, release, seconds
from winter_scores.winds import wind

ROOT = Path(__file__).resolve().parents[1]
SCORES = {
    'skate-race': 'skates', 'after-midnight': 'skates',
    'lantern-waltz': 'lanterns', 'last-tram': 'lanterns',
    'tangerine-bossa': 'coffee', 'gingerbread': 'coffee',
    'polar-lights': 'north', 'toy-parade': 'north',
    'silver-chimes': 'chimes',
}


def midi(pitch):
    if isinstance(pitch, int):
        return pitch
    name, accidental, octave = re.fullmatch(r'([A-G])([b#]?)(-?\d+)', pitch).groups()
    return (12 * (int(octave) + 1) + (0, 2, 4, 5, 7, 9, 11)['CDEFGAB'.index(name)]
            + {'#': 1, 'b': -1, '': 0}[accidental])


def string_note(voice, note, length):
    """Felt, nylon and pizzicato have different attack points and damping."""
    piano = voice == 'piano'
    pluck = voice == 'pluck'
    t = seconds(length + (.70 if piano else .37))
    f = freq(note)
    p = TAU * f * (t + (.00018 if piano else .00065) * (1 - np.exp(-48 * t)))
    y = np.zeros_like(t)
    for h in range(1, 13):
        if h * f > 15000:
            break
        if piano:
            # Coupled, slightly stretched strings; the upper partials die away first.
            angle = p * h * (1 + h * h * .000065)
            wave = .59 * np.sin(angle) + .25 * np.sin(angle * 1.00093) + .16 * np.sin(angle * .9987)
            energy = np.sin(h * .42) * 1.87 / h ** 1.37
            decay = (.57 + .22 * h ** 1.52) * (f / 270) ** .34
        else:
            wave = np.sin(p * h * (1 + h * h * .000018))
            energy = np.sin(h * (.51 if pluck else .82)) / h ** 1.31
            energy *= .93 + .25 * np.exp(-((f * h - 212) / 81) ** 2)
            decay = (3.3 if pluck else .96) + h ** 1.45 * .34
        y += energy * wave * np.exp(-t * decay)
    y *= release(t, length, .093 if piano else .045)
    y += .042 * noise(t, 520, 3900) * np.exp(-t / .011)
    y += .030 * noise(t, 80, 610) * np.exp(-t / .029)
    y *= 1 - np.exp(-t / (.003 if piano else .0016))
    return np.tanh(y * (1.14 if piano else 1.45)) * (320 / f) ** .11


@lru_cache(maxsize=288)
def sample(voice, note, length):
    if voice == 'rhodes':
        y = fs.keys(note, length, False)
    elif voice in ('vibes', 'bells'):
        y = fs.mallet(note, length, voice == 'bells')
    elif voice == 'bass':
        y = fs.upright(note, length)
    elif voice in ('piano', 'guitar', 'pluck'):
        y = string_note(voice, note, length)
    elif voice == 'organ':
        t = seconds(length + .33)
        rotor = np.sin(TAU * 1.18 * t + note * .017)
        p = TAU * freq(note) * t + .115 * rotor
        y = .51 * np.sin(p) + .19 * np.sin(2 * p) + .082 * np.sin(3 * p)
        y += .12 * np.sin(.5 * p) + .18 * np.sin(3 * p) * np.exp(-t * 13)
        y *= (.95 + .05 * rotor) * (1 - np.exp(-t / .013)) * release(t, length, .041)
    elif voice in ('celesta', 'chime'):
        clock = voice == 'chime'
        t = seconds(length + (2.1 if clock else .95))
        p = TAU * freq(note) * t
        y = .58 * np.sin(p) + .22 * np.sin(p * 1.0019)
        y *= np.exp(-t * (.67 if clock else 1.71))
        partials = ((.5, .21), (1.202, .13), (2.01, .28), (2.71, .15), (3.98, .16)) if clock else (
            (2.003, .13), (3.07, .16), (5.88, .18), (8.18, .066))
        for h, amp in partials:
            y += amp * np.sin(h * p) * np.exp(-t * h * (.67 if clock else 1.50))
        y *= (1 - np.exp(-t / .002)) * release(t, length, .31 if clock else .134)
    else:
        y = wind(voice, note, length) * (1.15 if voice in ('flute', 'clarinet') else 1)
    return y.astype('f', copy=False)


def drum_kit():
    kick, strokes = fs.percussion()
    kit = {'kick': [kick], **dict(zip(('swish', 'brush', 'hat', 'sleigh'), zip(*strokes)))}
    t = seconds(1.40)
    for _ in range(6):
        metal = noise(t, 2600, 12800)
        ride = metal * (.56 * np.exp(-t * 27) + .20 * np.exp(-t * 4.7))
        for hz in (563, 895, 1392, 2047, 2713, 3846, 4310, 6505):
            ride += .093 * np.sin(TAU * hz * fs.rng.uniform(.997, 1.003) * t) * np.exp(-t * 4.8)
        kit.setdefault('ride', []).append(ride)
        kit.setdefault('crash', []).append((noise(t, 1100, 11000) * .64 + ride) * np.exp(-t * 3.8))
        kit.setdefault('shaker', []).append(metal * np.exp(-((t - .033) / .025) ** 2))
        rim = np.sin(TAU * 513 * t) + .55 * np.sin(TAU * 1607 * t)
        kit.setdefault('rim', []).append((rim + .64 * noise(t, 710, 6500)) * np.exp(-t * 61))
        snap = noise(t, 1000, 6800) * np.exp(-t * 43)
        kit.setdefault('snap', []).append(snap + .67 * np.roll(snap, 449) + .48 * np.roll(snap, 780))
        tom = np.sin(TAU * (136 * t + 1.33 * (1 - np.exp(-34 * t))))
        kit.setdefault('tom', []).append(tom * np.exp(-t * 10) + .29 * rim * np.exp(-t * 64))
    return {name: [s.astype('f') for s in variants] for name, variants in kit.items()}


class Band:
    """All score times are in quarter notes. The score and players use independent RNGs."""

    def __init__(self, track):
        seed = int.from_bytes(track['id'].encode(), 'big')
        self.rng = random.Random(seed)
        self.player = random.Random(seed + 1)
        fs.rng = np.random.default_rng(seed)
        for instrument in (sample, fs.mallet, fs.keys, fs.upright):
            instrument.cache_clear()
        self.kit = drum_kit()
        self.bpm, self.beats, self.bars = track['bpm'], track['beats'], track['bars']
        self.beat = 60 / self.bpm
        self.mix = np.zeros((2, round(self.bars * self.beats * self.beat * RATE)), 'f')

    def hit(self, at, wave, gain, pan, jitter):
        if not (0 <= at < self.bars * self.beats and gain >= 0 and -1 <= pan <= 1):
            raise ValueError((at, gain, pan))
        i = max(0, round((at * self.beat + self.player.gauss(0, jitter)) * RATE))
        n = min(len(wave), self.mix.shape[1] - i)
        gain *= self.player.uniform(.944, 1.056)
        for channel, pos in zip(self.mix, (-1, 1)):
            channel[i:i+n] += wave[:n] * (gain * (.5 * (1 + pos * pan)) ** .5)

    def note(self, voice, at, pitch, dur, gain, pan=0):
        if dur <= 0 or at + dur > self.bars * self.beats + .001:
            raise ValueError((voice, at, pitch, dur))
        sound = sample(voice, midi(pitch), round(dur * self.beat, 2))
        self.hit(at, sound, gain, pan, .0036 if voice == 'bass' else .0062)

    def drum(self, name, at, gain, pan=0):
        self.hit(at, self.player.choice(self.kit[name]), gain, pan, .0036)

    def chord(self, voice, at, pitches, dur, gain, pan=0, strum=.018):
        if isinstance(pitches, str):
            pitches = pitches.split()
        for i, pitch in enumerate(pitches):
            self.note(voice, at + i * strum, pitch, dur, gain, pan)

    def line(self, voice, at, pattern, gain, pan=0, swing=.5, gate=.9, step=.5):
        tokens = pattern.split() if isinstance(pattern, str) else pattern

        def tick(i):
            return step * (i + (2 * swing - 1 if i % 2 else 0))

        for i, pitch in enumerate(tokens):
            if pitch in ('.', '-'):
                continue
            j = i + 1
            while j < len(tokens) and tokens[j] == '-':
                j += 1
            self.note(voice, at + tick(i), pitch, (tick(j) - tick(i)) * gate,
                      gain * (.89 if i % 2 else 1), pan)

    def finish(self):
        # A small wooden room, with the last chord left to ring into silence.
        send = self.mix.mean(axis=0)
        t = seconds(1.65)
        for channel in self.mix:
            impulse = fs.rng.standard_normal(len(t)) * np.exp(-4.9 * t)
            impulse[t < .019] = 0
            impulse = signal.sosfilt(signal.butter(2, (180, 6400), 'bandpass',
                                                   fs=RATE, output='sos'), impulse)
            impulse *= .166 / np.linalg.norm(impulse)
            for delay, gain in ((.031, .105), (.057, -.072), (.081, .054), (.123, .041)):
                impulse[round((delay + self.player.uniform(-.003, .003)) * RATE)] += gain
            channel += signal.oaconvolve(send, impulse.astype('f'))[:len(channel)]
            channel[:] = signal.sosfilt(signal.butter(2, 32, 'highpass', fs=RATE, output='sos'),
                                        np.tanh(channel * 1.44))
        for end, length in ((False, .005), (True, .71)):
            ramp = np.linspace(0, 1, round(length * RATE))
            if end:
                self.mix[:, -len(ramp):] *= ramp[::-1]
            else:
                self.mix[:, :len(ramp)] *= ramp
        return self.mix.T.astype('<f4', copy=False).tobytes()


def render(track):
    slug = track['id']
    print('Rendering', slug, flush=True)
    band = Band(track)
    score = import_module('winter_scores.' + SCORES[slug])
    getattr(score, slug.replace('-', '_'))(band)
    pcm = band.finish()
    ff = [imageio_ffmpeg.get_ffmpeg_exe(), '-hide_banner', '-nostats', '-f', 'f32le',
          '-ar', str(RATE), '-ac', '2', '-i', 'pipe:0']
    measurement = run(ff + ['-af', 'ebur128=peak=true', '-f', 'null', '-'],
                      input=pcm, capture_output=True, check=True).stderr
    level = float(re.findall(rb'I:\s+([-\d.]+) LUFS', measurement)[-1])
    peak = float(re.findall(rb'Peak:\s+([-\d.]+) dBFS', measurement)[-1])
    # Match First Snow (-23.6 LUFS decoded). LAME at 128k attenuates by ~0.45 dB.
    gain = min(-23.6 + .45 - level, -2 - peak)
    output = ROOT / 'work/legacy-jazz' / (slug + '.mp3')
    output.parent.mkdir(parents=True, exist_ok=True)
    output.parent.mkdir(exist_ok=True, parents=True)
    run(ff + ['-loglevel', 'error', '-af', f'volume={gain:.2f}dB',
              '-c:a', 'libmp3lame', '-b:a', '128k', '-metadata',
              'title=' + track['ru'] + ' / ' + track['en'], '-metadata', 'artist=WELOVEYOLKI',
              '-metadata', 'album=WELOVEYOLKI · WELOVEGAMES', '-y', str(output)],
        input=pcm, check=True)
    print(f'{slug}: {band.bars * band.beats * band.beat:.1f}s, PCM {level + gain:.1f} LUFS, '
          f'{peak + gain:.1f} dBTP', flush=True)


if __name__ == '__main__':
    tracks = json.loads((ROOT / 'scripts/winter_scores/legacy-tracks.json').read_text(encoding='utf-8'))
    selected = sys.argv[1:] or list(SCORES)
    if set(selected) - SCORES.keys():
        raise SystemExit('Available scores: ' + ', '.join(SCORES))
    for row in tracks:
        if row['id'] in selected:
            render(row)
