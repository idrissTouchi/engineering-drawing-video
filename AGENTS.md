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

This repo renders course videos from code. Nothing is hand-edited in an editor:
narration, music, SFX and every frame come out of these scripts.

- Build a video with `bash build_intro.sh` or `bash build_ed13.sh`. Never patch
  an `.mp4`; change the scene code and re-render.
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
