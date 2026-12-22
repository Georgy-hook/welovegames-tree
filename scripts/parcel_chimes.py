"""Original reward cues. Score times in ms from the toy's emergence."""

import numpy as np
from scipy import signal


# Attack (ms), then modes as frequency ratio, relative level, decay time (ms).
VOICES = {
    'glass': (1.6, [(1, .78, 201), (1.004, .22, 160), (2.68, .18, 68), (4.72, .12, 31)]),
    'wood': (1, [(1, 1, 50), (3.01, .38, 21), (5.7, .27, 8)]),
    'celesta': (2.5, [(1, .8, 217), (.997, .2, 247), (2, .23, 84), (3.96, .18, 51), (6.2, .1, 28)]),
    'star': (6, [(1, .69, 149), (1.006, .31, 189), (2.01, .21, 86), (3, .08, 39)]),
    'brass': (19, [(1, .7, 255), (.996, .3, 238), (2, .54, 194), (3, .34, 157),
                   (4, .14, 108), (5, .09, 92), (6, .05, 78)]),
}


def chime(tier, rate=44100):
    """Render a deterministic stereo cue. All new strikes precede the controls."""
    duration, room = {
        'common': (.92, .08), 'rare': (1.13, .14),
        'epic': (1.28, .31), 'legendary': (1.28, .19),
    }[tier]
    rng = np.random.default_rng(1225)
    mix = np.zeros((round(rate * duration), 2))

    def play(ms, note, level, pan=0, voice='celesta', sustain=1):
        out = mix[round(rate * ms / 1000):]
        t = np.arange(len(out)) / rate
        hz = 440 * 2 ** ((note - 69) / 12)
        attack, modes = VOICES[voice]
        phase = 2 * np.pi * hz * (t + .00033 * (1 - np.exp(-74 * t)))
        y = np.zeros_like(t)
        for ratio, amp, decay in modes:
            if hz * ratio < rate * .45:
                y += amp * np.sin(phase * ratio) * np.exp(-1000 * t / (decay * sustain))
        y *= 1 - np.exp(-1000 * t / attack)
        out += level * y[:, None] * np.sqrt([1 - pan, 1 + pan])

    if tier == 'common':
        # A single bauble, answered by a muted tap as it settles.
        play(0, 79, .84, -.08, 'glass')
        play(0, 67, .44, 0, 'wood')
        play(545, 72, .35, 0, 'wood')
        play(548, 76, .25, .1, 'glass', .48)
    elif tier == 'rare':
        for ms, note, level, pan in [(0, 67, .65, -.28), (115, 74, .6, -.12),
                                     (189, 76, .52, .08), (293, 79, .8, .26),
                                     (535, 84, .64, .06)]:
            play(ms, note, level, pan)
        play(541, 72, .46, -.1, 'glass')
    elif tier == 'epic':
        # A swelling halo of fifths under a descending cascade.
        for note, pan in [(60, -.38), (67, .36), (74, -.12), (76, .21)]:
            play(0, note, .32, pan, 'star', 2)
        t = np.arange(len(mix)) / rate
        mix *= (1 - np.exp(-9 * t[:, None])) ** 2 * 3
        air = signal.sosfilt(signal.butter(2, [950, 4900], 'bandpass', fs=rate, output='sos'),
                             rng.standard_normal(mix.shape), axis=0)
        mix += .09 * air * np.exp(-((t[:, None] - .27) / .145) ** 2)
        play(0, 79, .55, -.2, 'glass')
        for ms, note, level, pan in [(98, 88, .3, -.54), (212, 91, .32, .48),
                                     (290, 93, .41, -.27), (346, 91, .31, .54),
                                     (388, 88, .41, -.53), (432, 86, .4, .32),
                                     (472, 84, .53, -.27), (508, 79, .56, .26)]:
            play(ms, note, level, pan, 'star')
        play(550, 76, .72)
        play(555, 60, .65, 0, 'glass')
        play(606, 91, .24, -.43, 'star')
    else:
        # G9 pickup, then a short brass and bells cadence on C6/9.
        for ms, note, level in [(0, 74, .77), (161, 79, .67), (247, 83, .77), (507, 84, .94)]:
            play(ms, note, level, 0, 'celesta')
            play(ms, note - 12, level * .8, .09, 'brass', .62 if ms < 500 else 1)
        for note, pan in [(43, 0), (59, -.28), (65, .25), (69, -.13)]:
            play(0, note, .42, pan, 'brass', .69)
        for note, pan in [(48, 0), (55, .28), (64, -.32), (69, .18), (74, -.18)]:
            play(507, note, .49, pan, 'brass')
        play(534, 88, .55, -.35, 'glass')
        play(600, 91, .46, .34, 'star')

    # Short diffuse reflections, independent per side with a centered dry signal.
    t = np.arange(round(.47 * rate)) / rate
    tail = rng.standard_normal((len(t), 2)) * (np.exp(-10 * t) * (t > .021))[:, None]
    tail /= np.linalg.norm(tail, axis=0)
    mix += room * signal.fftconvolve(mix.mean(axis=1, keepdims=True), tail, axes=0)[:len(mix)]
    mix[:round(rate * .001)] *= np.linspace(0, 1, round(rate * .001))[:, None]
    mix = np.tanh((.39 if tier == 'legendary' else .74) * mix)
    mix = signal.sosfilt(signal.butter(2, 73, 'highpass', fs=rate, output='sos'), mix, axis=0)
    fade = round(.27 * rate)
    mix[-fade:] *= np.hanning(2 * fade)[fade:, None]
    return mix * (.55 / np.abs(mix).max())
