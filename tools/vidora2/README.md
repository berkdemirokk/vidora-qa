# Dark Reveal reference render

The FORM 07 clip is an off-device art-direction reference. It composites an original virtual perfume bottle over a procedural set and uses a separate synthesized soundtrack. The original matte and modeled source are controlled test assets. The clip does not validate iOS export, source photo segmentation, real glass transmission, or generative AI.

## Reproduce

The reference uses Blender 4.3 with Cycles, Python 3 with Pillow and NumPy, FFmpeg with libx264 and AAC, and the system DejaVu Sans and DejaVu Serif fonts.

```sh
output=/tmp/vidora2-reference
mkdir -p "$output"
blender --background --python-exit-code 1 --python tools/vidora2/perfume_fixture.py -- "$output/form07-rgba.png"
blender --background --python-exit-code 1 --python tools/vidora2/perfume_fixture.py -- "$output/form07-rgba-high.png" --high-resolution
python tools/vidora2/perfume_inputs.py "$output/form07-rgba.png" \
  --high-resolution-source "$output/form07-rgba-high.png" --output "$output/inputs"
python tools/vidora2/audio.py "$output/dark-reveal.wav"
python tools/vidora2/dark_reveal.py "$output/form07-rgba.png" --audio "$output/dark-reveal.wav" \
  --output "$output/dark-reveal-reference.mp4"
python tools/vidora2/verify_video.py "$output/dark-reveal-reference.mp4" "$output/evidence"
```

The five input conditions share the same modeled bottle so segmentation errors can be compared while the geometry and label stay fixed. They include a tilted phone-style image, a clean studio frame, a cluttered set, a noisy low-light exposure and a high-resolution frame made from the larger native model render. All five are synthetic. The low-light and cluttered fixtures cover controlled perturbations and still need to be supplemented with licensed real photos for device quality evaluation.

The original fixture, set, lettering treatment and soundtrack were created for this project. No photos, stock media, third-party brand artwork, or audio recordings were incorporated. DejaVu Sans and DejaVu Serif are loaded from the host and are not distributed with the renderer. Their license permits use in rasterized output. [DejaVu license](https://dejavu-fonts.github.io/License.html)

To match the bottle in the iOS QA fixture, use the repository's bundled amber bottle cutout and set the closing title separately:

```sh
python tools/vidora2/dark_reveal.py apps/mobile/assets/sample-product-cutout.png \
  --audio "$output/dark-reveal.wav" --title AMBRE --descriptor PARFUM \
  --output "$output/ambre-dark-reveal-reference.mp4"
```

Add `--plinth` to the AMBRE command to reproduce the staged version with a lit display base and contact shadow. The Python render provides an art-direction comparison. The iOS renderer has its own Core Graphics implementation.

## iOS simulator: actual Photos input

The cinematic QA workflow keeps the bundled cutout as a control and tests a
second, isolated app install with the [unmasked JPEG fixture](fixtures/ATTRIBUTION.md).
It seeds Photos via `xcrun simctl addmedia`, taps the system Photos picker,
requires all three native preview frames, renders through the app and verifies a
newly generated MP4 from that fresh app container. It does not silently use the
bundled sample if the picker or cutout fails. The fixture, screenshots, MP4 and
review frames are kept under `evidence/gallery`; Maestro logs and the last screen
show where a failed run stopped. For manual runs, use a newly created simulator
with exactly this one photo; don't uninstall a personal device's app or erase
a simulator with data you need.

Review the source beside frames at 4.5, 6.8 and 8.9 seconds: label spelling and
legibility, cap and shoulder contours, bottle transparency, edge halos and
whether the camera move hides any of these. Technical format/audio checks alone
do not pass this visual review. Simulator results are not TestFlight or
physical-iPhone results.
