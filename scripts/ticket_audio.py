"""Render the stereo sprite for src/music/lotterySounds.js, see docs/MUSIC.md."""

from pathlib import Path
from subprocess import run

import imageio_ffmpeg
import numpy as np

from ticket_foil import foil
from ticket_score import outcome, seal

RATE = 44100
LEVELS = {'coins': 1, 'gift': .77, 'jackpot': .86, 'miss': .75}


def sprite():
    # The scratch loop is 0.1–1.1 s. Pad it with its own ends to avoid
    # encoding transients at either loop point. Then 3 seals and 4 results.
    audio = np.zeros((round(9.75 * RATE), 2), dtype='<f4')
    rub = foil(RATE)
    pad = RATE // 10
    audio[:RATE + 2 * pad] = np.concatenate((rub[-pad:], rub, rub[:pad]))

    def put(start, wave, duration):
        assert len(wave) < round(duration * RATE)
        pos = round(start * RATE)
        audio[pos:pos + len(wave)] = wave

    for order in range(3):
        put(1.25 + .5 * order, seal(order, RATE) * .81, .46)
    for index, (kind, gain) in enumerate(LEVELS.items()):
        put(2.75 + 1.75 * index, outcome(kind, RATE) * gain, 1.70)
    assert np.isfinite(audio).all() and np.abs(audio).max() < .75
    return audio


if __name__ == '__main__':
    dest = Path(__file__).resolve().parents[1] / 'public' / 'sounds' / 'lottery.mp3'
    dest.parent.mkdir(parents=True, exist_ok=True)
    run([
        imageio_ffmpeg.get_ffmpeg_exe(), '-hide_banner', '-loglevel', 'error',
        '-f', 'f32le', '-ar', str(RATE), '-ac', '2', '-i', 'pipe:0',
        '-map_metadata', '-1', '-c:a', 'libmp3lame', '-q:a', '3', '-y', str(dest),
    ], input=sprite().tobytes(), check=True)
