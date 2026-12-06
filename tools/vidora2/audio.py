"""Generate the original Dark Reveal soundtrack without external audio."""

import argparse
from pathlib import Path
import wave

import numpy as np


RATE = 48_000
DURATION = 10
CUES = {
    "atmosphere": 0.08,
    "reveal": 1.55,
    "key_light": 3.50,
    "detail": 6.00,
    "close": 8.00,
}

TAU = 2 * np.pi


def clock(seconds: float) -> np.ndarray:
    return np.arange(round(seconds * RATE)) / RATE


def smooth(value: np.ndarray) -> np.ndarray:
    value = np.clip(value, 0, 1)
    return value * value * (3 - 2 * value)


def band_noise(
    rng: np.random.Generator, frames: int, low: float, high: float
) -> np.ndarray:
    """Smooth band-limited noise, with unit RMS for predictable stem gains."""
    frequency = np.fft.rfftfreq(frames, 1 / RATE)
    weight = frequency**2 / (frequency**2 + low**2)
    weight /= 1 + (frequency / high) ** 4
    spectrum = np.fft.rfft(rng.standard_normal(frames)) * weight
    band = np.fft.irfft(spectrum, n=frames)
    return band / np.sqrt(np.mean(band**2))


def pan(signal: np.ndarray, position: float | np.ndarray) -> np.ndarray:
    """Equal-power stereo placement. Position ranges from -1 to +1."""
    angle = (position + 1) * np.pi / 4
    return np.column_stack((signal * np.cos(angle), signal * np.sin(angle)))


def swell(
    rng: np.random.Generator, seconds: float, low: float, high: float
) -> np.ndarray:
    t = clock(seconds)
    progress = t / seconds
    contour = smooth(progress / 0.8) * (1 - smooth((progress - 0.80) / 0.20))
    dark = band_noise(rng, len(t), low, high * 0.48)
    air = band_noise(rng, len(t), low * 1.8, high)
    mix = dark * (1 - progress) + air * progress
    return pan(mix * contour, 0.9 * (progress - 0.5))


def impact(rng: np.random.Generator, root: float) -> np.ndarray:
    t = clock(1.5)
    fall = 0.11 * (1 - np.exp(-t / 0.11))
    sub = np.sin(TAU * (root * t + 42 * fall)) * np.exp(-4.4 * t)
    harmonics = np.sin(TAU * (2 * root * t + 35 * fall)) * np.exp(-8 * t)
    texture = band_noise(rng, len(t), 90, 700) * np.exp(-14 * t)
    contour = smooth(t / 0.016) * smooth((1.5 - t) / 0.13)
    return pan((sub + 0.28 * harmonics + 0.15 * texture) * contour, 0)


def glass(root: float, position: float) -> np.ndarray:
    t = clock(1.6)
    partials = ((1.0, 1.0, 3.2), (2.37, 0.26, 5.0), (3.16, 0.12, 7.7))
    tone = sum(
        np.sin(TAU * root * ratio * t) * gain * np.exp(-decay * t)
        for ratio, gain, decay in partials
    )
    tone *= smooth(t / 0.041) * smooth((1.6 - t) / 0.19)
    result = pan(tone, position)
    for delay, gain in ((0.062, 0.23), (0.114, 0.13), (0.181, 0.07)):
        offset = round(delay * RATE)
        result[offset:] += gain * pan(tone[:-offset], -position)
    return result


def ambience(rng: np.random.Generator, t: np.ndarray) -> np.ndarray:
    tone = np.zeros(len(t))
    for frequency, gain, drift, phase in (
        (55.0, 0.55, 0.17, 0.0),
        (82.41, 0.27, 0.13, 0.7),
        (110.0, 0.21, 0.21, 2.5),
        (164.81, 0.09, 0.12, 1.0),
    ):
        wavering = 0.36 * np.sin(TAU * drift * t + phase)
        tone += gain * np.sin(TAU * frequency * t + wavering) * (
            0.80 + 0.20 * np.cos(TAU * drift * t + phase)
        )
    room = pan(tone, 0)
    for channel, phase in enumerate((0.0, 1.4)):
        air = band_noise(rng, len(t), 84, 810)
        room[:, channel] += 0.15 * air * (0.76 + 0.24 * np.cos(TAU * 0.21 * t + phase))
    fade = smooth((t - CUES["atmosphere"]) / 0.90)
    fade *= 0.70 + 0.30 * smooth((t - CUES["reveal"]) / 2.3)
    return room * fade[:, None]


def place(track: np.ndarray, clip: np.ndarray, second: float, gain: float) -> None:
    start = round(second * RATE)
    length = min(len(clip), len(track) - start)
    track[start:start + length] += gain * clip[:length]


def mix_dark_reveal() -> np.ndarray:
    """Return the click-free 10 s stereo PCM master (shape: frames × channels)."""
    rng = np.random.default_rng(2573)
    t = clock(DURATION)
    bed = ambience(rng, t)
    effects = np.zeros_like(bed)
    duck = np.ones(len(t))

    reveal = CUES["reveal"]
    close = CUES["close"]
    for second in (reveal, close):
        before = smooth((t - (second - 0.11)) / 0.11)
        after = 1 - smooth((t - second) / 0.56)
        duck -= 0.28 * before * after

    place(effects, swell(rng, 0.94, 115, 1550), reveal - 0.87, 0.071)
    place(effects, impact(rng, 43.65), reveal, 0.38)
    place(effects, swell(rng, 0.78, 240, 1770), CUES["key_light"] - 0.56, 0.035)
    place(effects, glass(329.63, 0.36), CUES["key_light"], 0.056)
    place(effects, glass(523.25, -0.34), CUES["detail"], 0.084)
    place(effects, impact(rng, 55), close, 0.23)
    place(effects, glass(220, 0.12), close, 0.067)

    master = 0.30 * bed * duck[:, None] + effects
    master *= smooth((t[-1] - t) / 1.35)[:, None]
    # Preserve cue dynamics while reserving encoder headroom.
    master *= min(1.50, 10 ** (-2 / 20) / np.max(np.abs(master)))
    return np.rint(32767 * master).astype("<i2")


def write_dark_reveal(path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(path), "wb") as output:
        output.setparams((2, 2, RATE, 0, "NONE", "not compressed"))
        output.writeframes(mix_dark_reveal().tobytes())


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    write_dark_reveal(parser.parse_args().output)


if __name__ == "__main__":
    main()
