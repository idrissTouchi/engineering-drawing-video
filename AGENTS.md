# Working rules

## Cloud only — no local machine

**From now on this project is built in the cloud, and only in the cloud.** The
renderer of record is this Linux cloud workspace and the GitHub Actions runner in
`.github/workflows/render.yml`. Nothing here is run on the user's computer any
more:

- Do not run builds, smoke tests, `npm`/`pip` installs or `ffmpeg` on a local
  machine, and do not ask the user to run them there. Run them in the cloud
  workspace (or dispatch the workflow) instead.
- The older local copy of this project that lives on the user's laptop is frozen
  reference material. Never sync to it, never build from it, never modify it.
- Anything a build needs must be installable on a headless Linux cloud host: no
  Windows fonts, no GUI tools, no interactive logins. `edge-tts` needs outbound
  HTTPS only (no API key).
- Assume the cloud machine may have no `sudo`: `scripts/setup.sh` installs a
  static `ffmpeg`/`ffprobe` into `~/.local/bin` when `apt-get` is unavailable,
  and `edge-tts` via `pip --user`.

## Delivery rule (not optional)

Every finished video is published as a GitHub Release asset on the tag
`videos-v1`, and the user gets the **direct link**:

```
https://github.com/idrissTouchi/engineering-drawing-video/releases/download/videos-v1/<video>.mp4
```

- Never deliver a finished film through the chat file panel: it rejects files
  over 25 MB, and every lesson is 130–460 MB.
- Never deliver one through a preview server: it stops when the session ends.
- Publish with `scripts/publish_video.sh <file> [tag]`, or set
  `PUBLISH_TAG=videos-v1` on a `build_*.sh` run. The script prints the link.
- After publishing, check the link returns HTTP 200 and the byte size matches
  the local file before you give it to the user.

This repo renders course videos from code. Nothing is hand-edited in an editor:
narration, music, SFX and every frame come out of these scripts.

- Build a video with `bash build_intro.sh`, `bash build_ed13.sh`,
  `bash build_showcase.sh` or `bash build_cnc.sh`. Never patch an `.mp4`; change
  the scene code and re-render.
- `cnc_script.json` owns Lesson 01: the words and the section map. `cncvo/timing.json`
  (written by `vo.py` via `cnc_prep.mjs`) is the only clock the scenes, reveals
  and SFX read — never hardcode seconds in `cnc.mjs`. The section line counts
  must add up to the number of lines, and `cnc_prep.mjs` checks that.
- Every finished film goes to `videos/` (`videos/intro.mp4`, `videos/ed13.mp4`,
  `videos/showcase.mp4`, plus the `*_silent.mp4` intermediates). That folder is
  the single place to look for produced videos; it is ignored by git. CI uploads
  `videos/<video>.mp4` as the run artifact.
- Check layout without a full render: `bash scripts/smoke.sh intro 4,20,40`
  writes PNGs to `smoke_frames/`.
- `introvo/timing.json` (written by `vo.py`) is the single source of truth for
  time. Scenes, SFX cues and the mix all read it; do not hand-edit it or hardcode
  seconds in scene code.
- Keep the narration locked: `VOICE`, `RATE` = −4 %, `PITCH` = −4 Hz live in
  `vo.py`. Changing them changes the identity of the course.
- `TECH` (Franklin Gothic Demi Cond) and `SANS` (Segoe UI) are Windows fonts.
  `engine.mjs` registers the bundled open stand-ins in `assets/fonts` when the
  real families are missing, so keep those family names in scene code.
- Everything must stay inside 1920×1080 and text must never collide with artwork
  or other text. Fix the layout, not the frame size.
- Never commit `*.mp4`, `*.wav`, `*.mp3`, `node_modules/` or `introvo/` — they
  are generated (see `.gitignore`).
- Cloud builds run on Linux. If it works on Windows and not in CI, suspect a
  font, path or shell assumption, not the renderer.

## Animation layer (`motion.mjs`)

The intros and lessons keep their locked look. `motion.mjs` is the reusable
creative layer for new films: 2D cameras and easing, a real perspective camera
with shaded solids, cuts, light and particles.

- Reach for it instead of hand-rolling easings or a perspective divide. Add a
  primitive once, then use it everywhere.
- Scene code stays deterministic: no `Math.random()`, no `Date.now()`. Use
  `noise2(x, y, seed)` so a re-render is frame-identical.
- `showcase.mjs` is the test-bed. Prove a new effect there before a lesson:
  `bash scripts/smoke.sh showcase 1.5,6.5,14,21,26`, then
  `bash build_showcase.sh`.
- `cnc.mjs` is the Lesson 01 film. Smoke it with
  `bash scripts/smoke.sh cnc 4,40,115,160,240,290,330` before a 10 000-frame
  render; the machine is boxes plus a `lathe` cutter, so keep the face count in
  the low thousands.
- The reel's timing comes from `showcase_beats.json` (one entry per shot, plus
  cut kind and SFX cues). Never hardcode cut times in scene code.
- Keep the palette and the type families. `draw3d` lights every solid from one
  key light, one cool fill and one rim; do not add scene-local lights.
- A realistic machined part is a `lathe` profile, not a pile of boxes: stepped
  diameters, collars and chamfers come out of `[radius, y]` pairs.
- Type must stay readable: section headlines 84-104 px, labels 20-26 px, and
  nothing a viewer has to read below 20 px. Use `headline` (auto-fit to `maxW`)
  and `reveal` (per-word stagger) instead of raw `text` for titles.
- The intro and lesson 13 renderers are frozen references. Do not port them to
  the new layer unless the user asks.
