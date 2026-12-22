"""Render the stereo sprite used by src/music/giftSounds.js. See docs/MUSIC.md."""

from pathlib import Path
from subprocess import run

import imageio_ffmpeg
import numpy as np

from parcel_chimes import chime
from parcel_foley import foley

RATE = 44100
SLOT = round(1.5 * RATE)
LEVELS = {'common': 1, 'rare': .77, 'epic': .96, 'legendary': 1.35}


def score():
    # Keep a silent guard between sounds, including after lossy encoding.
    samples = np.zeros((1 + len(LEVELS), SLOT, 2), dtype='<f4')
    box = foley(RATE)
    samples[0, :len(box)] = box
    for index, (tier, gain) in enumerate(LEVELS.items(), 1):
        reward = gain * chime(tier, RATE)
        samples[index, :len(reward)] = reward
    assert np.isfinite(samples).all() and np.abs(samples).max() < .8
    assert not samples[:, round(1.4 * RATE):].any()
    return samples


if __name__ == '__main__':
    dest = Path(__file__).resolve().parents[1] / 'public' / 'sounds' / 'gifts.mp3'
    dest.parent.mkdir(parents=True, exist_ok=True)
    run([
        imageio_ffmpeg.get_ffmpeg_exe(), '-hide_banner', '-loglevel', 'error',
        '-f', 'f32le', '-ar', str(RATE), '-ac', '2', '-i', 'pipe:0',
        '-map_metadata', '-1', '-c:a', 'libmp3lame', '-b:a', '160k', '-y', str(dest),
    ], input=score().tobytes(), check=True)
