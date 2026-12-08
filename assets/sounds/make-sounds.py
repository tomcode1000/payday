"""Make Dayo's sounds: short, soft, original tones synthesised here (no samples, nothing licensed).

    python assets/sounds/make-sounds.py

paid.wav      a bright two-note coin chime          (a payment arrived)
invested.wav  a quick rising sparkle                (money went into a stock)
guard.wav     a soft, low two-note "not now"        (the price was not fair, so Payday waited)
"""

import wave
from pathlib import Path

import numpy as np

HERE = Path(__file__).parent
RATE = 44100


def bell(freq: float, dur: float, decay: float, vol: float = 1.0) -> np.ndarray:
    """A bell-like tone: a few inharmonic partials, a 4 ms attack, exponential decay."""
    t = np.arange(int(RATE * dur)) / RATE
    partials = [(1.0, 1.0), (2.0, 0.42), (3.01, 0.18), (4.2, 0.08)]
    s = sum(a * np.sin(2 * np.pi * freq * m * t) for m, a in partials)
    env = np.exp(-t / decay) * np.minimum(1, t / 0.004)
    return vol * s * env


def soft(freq: float, dur: float, decay: float, vol: float = 1.0) -> np.ndarray:
    """A round, mellow tone (sine plus a touch of the octave), for the gentle 'not now'."""
    t = np.arange(int(RATE * dur)) / RATE
    s = np.sin(2 * np.pi * freq * t) + 0.25 * np.sin(2 * np.pi * freq * 2 * t)
    env = np.exp(-t / decay) * np.minimum(1, t / 0.012)
    return vol * s * env


def place(track: np.ndarray, clip: np.ndarray, at: float) -> None:
    i = int(RATE * at)
    track[i : i + len(clip)] += clip[: len(track) - i]


def write(name: str, track: np.ndarray, peak: float) -> None:
    track = track / np.max(np.abs(track)) * peak
    fade = int(RATE * 0.02)
    track[-fade:] *= np.linspace(1, 0, fade)
    pcm = (track * 32767).astype('<i2')
    with wave.open(str(HERE / name), 'wb') as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(RATE)
        w.writeframes(pcm.tobytes())
    print('wrote', name, f'{len(track) / RATE:.2f}s')


def main() -> None:
    # Paid: E6 then B6, like a coin landing.
    t = np.zeros(int(RATE * 0.75))
    place(t, bell(1318.5, 0.5, 0.12, 0.8), 0.0)
    place(t, bell(1975.5, 0.6, 0.18), 0.09)
    write('paid.wav', t, 0.55)

    # Invested: C5 E5 G5 C6, a quick rising sparkle.
    t = np.zeros(int(RATE * 0.9))
    for i, f in enumerate([523.25, 659.25, 783.99, 1046.5]):
        place(t, bell(f, 0.55, 0.16, 0.7 + 0.1 * i), 0.07 * i)
    write('invested.wav', t, 0.5)

    # Guard: G4 then D4, soft and low: "not now", not an alarm.
    t = np.zeros(int(RATE * 0.6))
    place(t, soft(392.0, 0.3, 0.09), 0.0)
    place(t, soft(293.66, 0.4, 0.13), 0.13)
    write('guard.wav', t, 0.4)


if __name__ == '__main__':
    main()
