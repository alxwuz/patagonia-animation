# Backpacks spot — animated concept ad

A 31-second animated ad for Patagonia backpacks, written in plain JavaScript and
drawn entirely on one `<canvas>`. There are no image or video assets and no
libraries. Fonts come from Google Fonts, with fallbacks.

![Hero shot](poster.jpg)

> Unofficial concept/spec work. It is not affiliated with or endorsed by
> Patagonia, Inc. The pack and the patch artwork are original illustrations,
> and the brand's logo is not reproduced.

## Storyboard

| Time | Scene | Copy |
| --- | --- | --- |
| 0 – 12.6 s | Pre-dawn to golden hour over granite spires. The camera pans while a lone hiker crosses the ridge. | *Some places don't come to you.* / *So you go to them.* |
| 11.7 – 19 s | An iris opens from the hiker's pack into the hero pack on a topo map, and feature callouts draw on. | *Built for the long way around.* |
| 18.2 – 25 s | Night camp: Milky Way, a shooting star, a glowing tent, a campfire with sparks, and the pack against a boulder. | *Carry what matters. Leave the rest.* |
| 24.2 – 31 s | End card with a sunrise mark, wordmark and call to action. Loops through black. | *Wear it out. Repair it. Pass it on.* |

## Run it

Open `index.html` in a browser. No build step or server is needed.

- **Space / K**: play or pause. **← / →**: seek ±2 s. **Home / R**: restart.
- Click the video to play or pause, and drag the bar to scrub.
- **Export** records one full pass in the browser and downloads a 1080p WebM
  (or MP4 in Safari).
- URL options: `?t=16.5` starts at a given time, `?paused` starts paused, and
  `?capture` shows a bare full-viewport canvas for automated rendering.
- With `prefers-reduced-motion`, the page opens paused on the end card.

### Render an MP4

```sh
npm i -D playwright && npx playwright install chromium   # once
node tools/render-mp4.js backpacks-spot.mp4 30 1920x1080
```

This renders frame by frame through `window.ad.renderAt(t)`, so the output is
smooth however fast the machine is. You need `ffmpeg` on your PATH.

## How it works

- **Every frame is a pure function of time.** `render(t)` holds no animation
  state. Particles, the walk cycle, fire flicker and twinkles are all computed
  from `t`, which is what makes scrubbing, looping and frame-exact export work.
- **Timeline and compositor.** `SEGMENTS` lists each scene's time window and how
  it enters: an iris clip, or a crossfade through an offscreen layer. Scenes
  that are fully covered are skipped.
- **Terrain.** Seeded midpoint-displacement ridgelines, with ridged-noise granite
  towers on top. Parallax layers get atmospheric haze, clipped snowlines,
  shadowed faces, and a rim light that fades with distance from the sun.
- **Topo map.** Marching squares over a hills-plus-noise height field, traced
  once into two `Path2D`s (regular and index contours) and drifted each frame.
- **Post-processing.** A vignette, film grain that re-jitters 24 times a second,
  and fades to black at both ends so the loop is seamless.
- All drawing happens in a fixed 1920×1080 space that is scaled to the display
  size and device pixel ratio (capped at 2×).

## Files

- `index.html`: the player page (markup, styles and controls)
- `ad.js`: the animation, with scenes, compositor, playback and export
- `tools/render-mp4.js`: headless MP4 renderer
- `poster.jpg`: a still of the hero frame
