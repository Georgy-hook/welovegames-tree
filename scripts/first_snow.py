"""First Snow, a 64-bar winter swing for WELOVEGAMES.

Legacy track, separate from the current Sound recording. Run under Python 3
with numpy, scipy and imageio-ffmpeg. No recordings, soundfonts or network.
"""
from functools import lru_cache
from pathlib import Path
from subprocess import run

import imageio_ffmpeg
import numpy as np
from scipy import signal

RATE = 44100
BEAT = 9 / 16  # 106 2/3 BPM, 144 seconds for two choruses
LENGTH = int(64 * 4 * BEAT * RATE)
TAU = np.pi * 2
rng = np.random.default_rng(20261221)
mix = np.zeros((2, LENGTH), dtype=np.float32)


def seconds(duration):
    return np.arange(round(RATE * duration)) / RATE


def noise(t, low, high):
    filt = signal.butter(2, (low, high), btype="bandpass", fs=RATE, output="sos")
    out = signal.sosfilt(filt, rng.standard_normal(len(t)))
    return out / (np.std(out) + 1e-10)


def hit(beat, wave, volume, pan, jitter=0.009):
    # Wrap every release, early pickup and room reflection into the next chorus.
    i = round((beat * BEAT + rng.normal(0, jitter)) * RATE) % LENGTH
    gain = volume * rng.uniform(.93, 1.07)
    size = min(len(wave), LENGTH - i)
    for channel, pos in enumerate((-1, 1)):
        level = gain * np.sqrt((1 + pos * pan) * 0.5)
        mix[channel, i:i + size] += level * wave[:size]
        if size < len(wave):
            mix[channel, :len(wave) - size] += level * wave[size:]


def freq(note):
    return 440 * 2 ** ((note - 69) / 12)


def release(t, duration, decay):
    return np.exp(-np.maximum(t - duration, 0) / decay)


@lru_cache(maxsize=180)
def keys(note, length, bright):
    # Tine pickup, detuned tone bar, hammer and damper.
    t = seconds(length + .70)
    f = freq(note)
    p = TAU * f * t
    attack = 1 - np.exp(-t / .003)
    ring = .95 * (330 / f) ** .42
    tine = (.10 + .14 * bright) * np.exp(-t / .17) * np.sin(2.001 * p)
    y = .76 * np.sin(p + tine + .15) + .22 * np.sin(.99905 * p)
    y += .32 * np.sin(2.0013 * p) * np.exp(-t / .55)
    y += (.17 + .10 * bright) * np.sin(3.003 * p + .16) * np.exp(-t / .25)
    y += .085 * np.sin(4.008 * p) * np.exp(-t / .19)
    y += (.09 + .08 * bright) * np.sin(5.015 * p) * np.exp(-t / .092)
    y += (.13 + .06 * bright) * np.sin(7.06 * p) * np.exp(-t / .025)
    y *= attack * np.exp(-t / ring) * release(t, length, .093)
    y += .041 * noise(t, 600, 4400) * np.exp(-t / .012) * attack
    y += .008 * noise(t, 90, 800) * np.exp(-abs(t - length) / .019)
    return np.tanh(1.05 * y) * (320 / f) ** .12


@lru_cache(maxsize=100)
def mallet(note, length, chime):
    t = seconds(length + 1.5)
    f = freq(note)
    p = TAU * f * t
    y = (.74 * np.sin(p) + .26 * np.sin(p * 1.0016)) * np.exp(-t / (1.1 if chime else 1.6))
    for ratio, level, ring in (
        [(2.012, .22, .58), (2.68, .28, .22), (5.43, .16, .15), (8.02, .07, .06)]
        if chime else [(3.994, .30, .16), (4.013, .12, .21), (9.67, .105, .055)]
    ):
        if ratio * f < 16000:
            y += level * np.sin(p * ratio) * np.exp(-t / ring)
    y += .033 * noise(t, 900, 5200) * np.exp(-t / .01)
    y *= 1 - np.exp(-t / (.0014 if chime else .003))
    y *= release(t, length, .25 if chime else .13)
    if not chime:
        y *= .89 + .11 * np.cos(TAU * 4.7 * t)
    return y


@lru_cache(maxsize=100)
def upright(note, length):
    # Plucked strings, slightly sharp on attack with a wooden resonant body.
    t = seconds(length + .33)
    f = freq(note)
    p = TAU * f * (t + .0013 * (1 - np.exp(-32 * t)))
    y = np.zeros_like(t)
    for h in range(1, 17):
        color = .74 + .28 * np.exp(-((h*f - 146) / 42) ** 2)
        a = np.sin(h * .65) * color / h ** 1.17
        y += a * np.sin(p * h * (1 + h * h * 2.4e-5)) * np.exp(-t * (1.35 + h ** 1.54 * .35))
    y *= (1 - np.exp(-t / .006)) * release(t, length, .037)
    y += (.09 * noise(t, 80, 460) + .027 * noise(t, 680, 3100)) * np.exp(-t / .018)
    return np.tanh(1.75 * y) * (1 - np.exp(-t / .002))


def percussion():
    t = seconds(.85)
    kick = np.sin(TAU * (54 * t + 2.4 * (1 - np.exp(-29 * t)))) * np.exp(-t * 15)
    kick *= 1 - np.exp(-t / .002)
    strokes = []
    for _ in range(12):
        swish = noise(t, 650, 5400) * np.exp(-((t - .31) / .215) ** 2)
        swish *= (1 - np.exp(-t * 35)) * (1 + .21 * np.sin(26 * t))
        brush = noise(t, 1100, 7700) * np.exp(-t / .068)
        brush += noise(t, 240, 1100) * np.exp(-t / .044) * .59
        hat = noise(t, 5900, 13500) * np.exp(-t / .065)
        hat += noise(t, 2300, 10500) * np.exp(-t / .24) * .24
        bell = np.zeros_like(t)
        for _ in range(8):
            start = rng.uniform(.001, .041)
            x = np.maximum(0, t - start)
            for hz in [2480, 3610, 5080, 7160, 9710]:
                bell += np.sin(TAU * hz * rng.uniform(.93, 1.07) * x) * np.exp(-x / rng.uniform(.035, .102))
        strokes.append((swish, brush, hat, bell / 3.8))
    return kick, strokes


# Voicings sit above the bass. The melody uses eight swung slots per bar.
chords = {
    'F':  [53, 57, 62, 67], 'F9': [57, 60, 64, 67], 'F7': [57, 62, 63, 67],
    'D':  [54, 60, 64, 69], 'D7b9': [54, 60, 63, 69], 'Dm': [53, 57, 60, 64],
    'Gm': [53, 58, 62, 69], 'G': [53, 59, 64, 69], 'C': [52, 58, 62, 69],
    'Am': [55, 60, 64, 71], 'Bb': [53, 57, 62, 65],
    'Bbm': [53, 56, 61, 67], 'Eb': [55, 61, 65, 72],
    'Gd': [53, 58, 61, 67], 'Cs': [53, 58, 62, 67], 'Cm': [55, 58, 62, 63],
}

# The walking line approaches each new harmony by step.
A = [
    ('F9', 'F',   [41, 45, 48, 37]),
    ('D', 'D7b9',  [38, 42, 45, 44]),
    ('Gm', 'Gm',  [43, 41, 38, 37]),
    ('C', 'C',    [36, 40, 43, 44]),
    ('Am', 'Am',  [45, 40, 36, 37]),
    ('D7b9','D7b9', [38, 42, 45, 44]),
    ('Gm','C',    [43, 38, 36, 40]),
    ('F', 'C',    [41, 45, 36, 40]),
]
B = [
    ('Cm', 'F7',  [36, 43, 41, 40]),
    ('Bb', 'Bb',  [34, 41, 45, 44]),
    ('Bbm', 'Eb', [34, 41, 39, 43]),
    ('Am', 'D',   [45, 40, 38, 37]),
    ('Dm', 'Dm',  [38, 41, 45, 44]),
    ('G', 'G',    [43, 47, 38, 42]),
    ('Gm','Gd',   [43, 41, 37, 38]),
    ('Cs','C',    [36, 43, 46, 40]),
]

# Two AABA choruses. Dots leave space, dashes sustain. Accidentals are flats.
head = [
    'A4 - . C5 D5 - C5 A4', 'Gb4 - A4 . E5 Eb5 D5 -',
    '. Bb4 D5 - A4 - G4 Bb4', 'C5 - - . . A4 G4 E4',
    'C5 - E5 . G5 - E5 C5', 'Gb5 - Eb5 D5 . . A4 C5',
    'Bb4 D5 F5 D5 E5 - C5 G4', 'A4 - - - . . G4 Ab4',
]
reply = [
    'A4 - C5 E5 D5 - C5 -', '. A4 Gb4 - . A4 C5 D5',
    'F5 - D5 - Bb4 A4 G4 -', 'E4 - G4 A4 Bb4 G4 . .',
    '. C5 E5 - G5 E5 C5 -', 'D5 - . C5 Bb4 A4 Gb4 -',
    'G4 - Bb4 D5 E5 . G5 E5', 'F5 - - - . . . .',
]
bridge = [
    '. G4 Bb4 D5 Eb5 - D5 C5', 'A4 . F4 - . D4 F4 A4',
    'Ab4 - Db5 - C5 - Bb4 G4', 'E4 - G4 C5 B4 A4 Gb4 -',
    '. A4 C5 D5 E5 - F5 -', 'B4 - A4 G4 D5 - B4 D5',
    'F5 - D5 Bb4 Db5 - Bb4 -', 'G4 - - . A4 G4 E4 G4',
]
later = [
    'A4 - . C5 D5 - C5 A4', 'Gb4 - A4 . Eb5 - D5 -',
    'F5 D5 . Bb4 A4 . G4 D4', 'E4 G4 A4 - Bb4 - G4 .',
    'C5 - E5 G5 . E5 D5 C5', 'A4 . Gb4 A4 C5 D5 Eb5 -',
    'D5 - Bb4 G4 A4 - G4 E4', 'F4 - - - . . . .',
]
solo = [
    '. . C5 D5 E5 G5 A5 G5', 'Gb5 - . D5 Eb5 C5 A4 Gb4',
    'G4 Bb4 D5 - F5 . G5 F5', 'E5 - D5 . . Bb4 A4 G4',
    '. E4 G4 A4 B4 C5 E5 -', '. A5 Gb5 . Eb5 D5 C5 A4',
    'Bb4 . D5 . E5 . G4 E4', 'F4 - . . . . . C4',
]
quiet = [
    'D5 - . A4 . G4 . E4', 'Gb4 - A4 C5 Eb5 - . .',
    'D5 - - . Bb4 - G4 -', '. G4 A4 Bb4 D5 - C5 -',
    'E5 . . C5 G4 - E4 -', 'Gb4 - . D4 . . A4 -',
    '. G4 Bb4 A4 G4 E4 D4 E4', 'F4 - - - . . . .',
]
end = later[:4] + [
    'E5 . G5 E5 C5 - . A4', 'Gb4 A4 C5 - Eb5 . D5 -',
    'Bb4 - D5 F5 E5 D5 C5 A4', 'F4 - - - . . . .',
]
scale = {'C': 0, 'D': 2, 'E': 4, 'F': 5, 'G': 7, 'A': 9, 'B': 11}


def pitch(s):
    return scale[s[0]] + 12 * (1 + int(s[-1])) - ('b' in s)


def swing(slot):
    return slot // 2 + (slot % 2) * .63


def chord(at, name, length, velocity, inversion):
    tones = chords[name][:]
    if inversion and tones[0] + 12 not in tones:
        tones[0] += 12
    for i, n in enumerate(sorted(tones)):
        hit(at + i * .015, keys(n, length, False), velocity, -.28 + .016 * (n - 60))


def arrange():
    kick, strokes = percussion()
    for section, tune in enumerate([head, reply, bridge, later, solo, quiet, bridge, end]):
        chart = B if section in (2, 6) else A
        # The second bridge is sparse, with a different instrument above it.
        walking = section in (1, 2, 4, 7)
        for bar, ((left, right, bass), line) in enumerate(zip(chart, tune, strict=True)):
            m = section * 8 + bar
            start = m * 4
            if m in (15, 47):
                right, bass = 'F', [41, 45, 48, 37]
            if m in (31, 63):
                right, bass = 'F', [41, 48, 45, 40]
            # Electric piano plays behind the beat. Leave space for the melody.
            comp = [
                [(0, .66, .91), (3, .46, .78), (6, .24, .65)],
                [(1, .41, .80), (4, .55, .81), (7, .17, .50)],
                [(0, .92, .85), (5, .47, .79)],
                [(1, .34, .78), (3, .28, .62), (4, .64, .89)],
            ][(bar + section) % 4]
            if section == 5:
                comp = [(0, .87, .92), (5, .48, .64)]
            if m in (31, 63):
                comp = [(0, 1.33, 1.0)]
            for slot, length, level in comp:
                chord(start + swing(slot) + .022, left if slot < 4 else right,
                      length, level * .085, (bar + slot) % 3 == 2)

            for beat, n in enumerate(bass):
                if not walking and beat % 2:
                    continue
                if m in (31, 63) and beat > 0:
                    continue
                t = start + beat
                level = .37 if beat % 2 == 0 else .30
                hit(t, upright(n, .44 if walking else .83), level, -.045, .004)
                if beat in (0, 2):
                    hit(t, kick, .083, 0, .004)

            for i in range(4):
                t = start + i
                swish, brush, hat, bell = strokes[rng.integers(len(strokes))]
                strength = (.78, .87, .95, 1, .87, .57, .81, .97)[section]
                if m in (31, 63) and i != 0:
                    continue
                hit(t - .34, swish, .017 * strength, .29 if i % 2 else -.13)
                if i % 2:
                    hit(t + .017, brush, (.037 if i == 1 else .043) * strength, .20)
                    if section != 5:
                        hit(t + .62, hat, .022 * strength, -.40)
                    if section in (0, 1, 3, 6, 7) or bar in (3, 7):
                        hit(t - .032, bell, .024 * strength, .45)
                        if i == 3 and bar in (1, 3, 5):
                            hit(t + .59, bell, .012 * strength, .37)
                if section != 5:
                    hit(t, hat, (.020 if i % 2 else .012) * strength, -.36)
                if bar in (3, 7) and i == 3:
                    hit(t + .64, brush, .023, .2)

            notes = line.split()
            assert len(notes) == 8
            for slot, token in enumerate(notes):
                if token in ('.', '-'):
                    continue
                n = pitch(token)
                at = start + swing(slot)
                stop = slot + 1
                while stop < 8 and notes[stop] == '-':
                    stop += 1
                dur = round(BEAT * (swing(stop) - swing(slot)) * .90, 2)
                level = (.22 if slot % 2 == 0 else .177) * (1 if section != 5 else .87)
                if section in (1, 4, 6):
                    hit(at + .012, mallet(n, dur, False), level * .83, .21)
                    if slot == 0:
                        hit(at + .024, keys(n - 12, dur, True), .071, -.17)
                else:
                    hit(at + .018, keys(n, dur, True), level, .09)
                # The glock answers at cadences and catches only selected melody accents.
                if (section in (0, 3, 7) and slot == 0 and bar in (0, 2, 4, 7)) or (
                    section == 5 and slot == 0
                ):
                    hit(at + .024, mallet(n + 12, dur, True), .082, .28)
            if m in (7, 15, 23, 31, 39, 47, 55, 63):
                fill = [84, 81, 79] if m in (7, 23, 39, 55) else [81, 84, 86]
                for n, offset in zip(fill, [2, 2.63, 3]):
                    hit(start + offset, mallet(n, .58, True), .095, .32)


def finish():
    # A small stereo room with a short, dark tail. Fold the decay over the loop point.
    send = mix.mean(axis=0)
    t = seconds(1.7)
    for channel in mix:
        impulse = rng.standard_normal(len(t)) * np.exp(-5.3 * t)
        impulse[t < .019] = 0
        impulse = signal.sosfilt(signal.butter(2, (180, 6400), 'bandpass',
                                               fs=RATE, output='sos'), impulse)
        impulse *= .155 / np.linalg.norm(impulse)
        for early, gain in [(.031, .10), (.057, -.071), (.081, .054), (.123, .044)]:
            impulse[int((early + rng.uniform(-.004, .004)) * RATE)] += gain
        reflected = signal.oaconvolve(send, impulse.astype('f'))
        channel += reflected[:LENGTH]
        channel[:len(t)-1] += reflected[LENGTH:]
        channel[:] = np.tanh(channel * 1.52)
    # A few milliseconds of edge taper avoid clicks on decoders without gapless support.
    fade = np.linspace(0, 1, int(RATE * .004))
    mix[:, :len(fade)] *= fade
    mix[:, -len(fade):] *= fade[::-1]
    mix[:] *= (.056 / np.sqrt(np.mean(mix ** 2)))
    print('Stereo peak %.2f dBFS' % (20 * np.log10(np.max(np.abs(mix)))))
    assert np.max(np.abs(mix)) < .88
    output = Path(__file__).resolve().parents[1] / 'work/legacy-jazz/first-snow.mp3'
    output.parent.mkdir(parents=True, exist_ok=True)
    output.parent.mkdir(exist_ok=True, parents=True)
    run([imageio_ffmpeg.get_ffmpeg_exe(), '-hide_banner', '-loglevel', 'error',
         '-f', 'f32le', '-ar', str(RATE), '-ac', '2', '-i', 'pipe:0', '-c:a', 'libmp3lame',
         '-b:a', '128k', '-metadata', 'title=Первый снег / First Snow',
         '-metadata', 'album=WELOVEYOLKI · WELOVEGAMES', '-y', str(output)],
        input=mix.T.tobytes(), check=True)


if __name__ == '__main__':
    arrange()
    finish()
