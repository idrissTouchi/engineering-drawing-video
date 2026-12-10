# Engineering Drawing — Video Studio

Code-generated videos for the **Engineering Drawing** course (Mister Idriss).
Narration, score, sound effects and every single frame are produced by scripts,
so a video is reproducible, diff-able and re-editable instead of being assembled
by hand in an editor.

Output: **1920×1080, 30 fps**, H.264 (`libx264`, CRF 18–19, High@4.2,
`+faststart`) with AAC 192 kb/s 48 kHz stereo.

- Narrator: `en-US-AndrewNeural` (Microsoft Edge TTS, no API key), rate −4 %,
  pitch −4 Hz — identical to every lesson.
- No licensed media: the music bed and all SFX are synthesized in `audio.mjs`;
  the only bundled assets are the two SIL OFL fonts.

## Download links (permanent)

Every finished video is published as a **GitHub Release asset** and has a
direct download link:

```
https://github.com/idrissTouchi/engineering-drawing-video/releases/download/videos-v1/<video>.mp4
```

Do **not** send 400–460 MB videos through the chat file panel: it rejects
files over 25 MB. Do **not** rely on a preview server for delivery either: it
stops when the session ends. Rebuilds replace the asset with the same name, so
the link stays valid.

```bash
PUBLISH_TAG=videos-v1 bash build_cnc4.sh     # build + publish + print the link
```

`scripts/publish_video.sh <file> [tag]` does the upload on its own (needs `gh`
and `GH_TOKEN` with `contents: write`). In Actions, `.github/workflows/render.yml`
publishes after a normal build, and `.github/workflows/publish.yml` publishes
already-built files over HTTP.

## Build in the cloud (no local machine)

**This project is cloud-only from now on.** Builds run on cloud machines — this
Linux cloud workspace or the GitHub Actions runner — never on the user's
computer. The older local copy on the laptop is frozen: do not build from it,
sync to it, or change it. A cloud host needs no Windows fonts, no GUI and no
API key, and may have no `sudo`: `scripts/setup.sh` installs a static
`ffmpeg`/`ffprobe` into `~/.local/bin` when `apt-get` is not usable.

**GitHub Actions** — the renderer of record:

1. Actions → **Render video** → *Run workflow*.
2. Pick `intro`, `ed13`, `showcase` or `cnc`; optionally tick `smoke` to render
   frames only.
3. Download `<video>.mp4` from the run's **Artifacts**.

From a terminal: `gh workflow run render.yml -f video=intro`.

**Codespaces** — open the repo in a Codespace; `.devcontainer/` installs Node,
Python, ffmpeg, `edge-tts` and the npm packages, then run `bash build_intro.sh`.

## Build on the cloud machine

```bash
bash scripts/setup.sh                 # ffmpeg, edge-tts, npm ci — safe to re-run
bash scripts/smoke.sh intro 4,20,40   # frames only, fast check
bash build_intro.sh                   # -> videos/intro.mp4
bash build_ed13.sh                    # -> videos/ed13.mp4
bash build_showcase.sh                # -> videos/showcase.mp4
bash build_cnc.sh                     # -> videos/cnc.mp4 (Lesson 01, 5:40)
```

**Every finished film lands in `videos/`** — `intro.mp4`, `ed13.mp4`,
`showcase.mp4` and the silent intermediates. That is the one folder to open to
find what has been rendered; `videos/` is ignored by git because it is
rebuilt, never hand-edited.

`scripts/setup.sh` is only needed once per machine, and it must be run on the
cloud host — not on a laptop. On hosts without `sudo` it puts a static
`ffmpeg`/`ffprobe` in `~/.local/bin`, so keep that directory on `PATH`
(`export PATH="$HOME/.local/bin:$PATH"`).

## Pipeline

| # | Step | File | Product |
|---|------|------|---------|
| 1 | Narration → per-line MP3 | `vo.py` (+ `intro_lines.json` / `ed13_lines.json` / `cnc_script.json`) | `introvo/vo.wav`, `cncvo/timing.json` |
| 2 | Cue list from the timing | `sfx_intro.mjs`, `sfx_ed13.mjs`, `cnc_cues.mjs` | `*/sfx.json` |
| 3 | Score, ducking, SFX mix | `audio.mjs` | `*/mix.wav` |
| 4 | Canvas frames → ffmpeg | `render_intro.mjs`, `render_ed13.mjs`, `cnc.mjs` | `videos/*_silent.mp4` |
| 5 | Mux picture + mix | `build_*.sh` | `videos/<video>.mp4` |

`vo.py` runs first on purpose: it writes `timing.json`, and the scenes, the SFX
cues and the mix all take their clock from it, so picture and voice cannot drift.

### Files

| File | Role |
|------|------|
| `engine.mjs` | Shared renderer: palette, text metrics, 2D/3D primitives, timeline from `timing.json`, ffmpeg pipe, `MODE=dump` |
| `drawing13.mjs` | The drawing sheet used as artwork (views, title block, dimensions) |
| `render_intro.mjs` | 7 scenes: hook → 5 modules → roadmap close |
| `render_ed13.mjs` | Lesson 13, 8 sections on one continuous sheet |
| `cnc_script.json` | Lesson 01: narration plus its 9 section map (line counts, cut kind, SFX per line) |
| `cnc.mjs` | Lesson 01 renderer: the machining centre as real solids, the facing pass, and the 7 teaching parts |
| `cnc_prep.mjs`, `cnc_cues.mjs` | Script → `vo.py` input and gaps; narration timing → SFX cue sheet |
| `intro_lines.json` | The 7 narration paragraphs of the intro (one per scene) |
| `ed13_lines.json` | Narration paragraphs of lesson 13 |
| `audio.mjs` | Procedural Dm–Bb–F–C pad, pulse, transitions, ducking, cue synth |
| `vo_fill.py` | Re-synthesizes missing/tiny MP3s when the TTS endpoint flakes |
| `scripts/smoke.sh` | Dumps a few PNG frames for a fast layout check |

## Creative animation layer (`motion.mjs`)

The course videos stay exactly as rendered before; `motion.mjs` is the layer that
makes *new* films more cinematic. Everything is still code and still
deterministic — no editor, no licence, no GPU.

| In `motion.mjs` | What you get |
|---|---|
| `ease`, `spring`, `stagger` | eased curves and springs, plus ordered motion: item *i* starts after item *i−1* |
| `cam2d` | dolly, zoom, rotation and seeded hand-held shake for 2D shots |
| `camera`, `camRig`, `projector` | a perspective camera, and eased camera moves (push-in, crane, arc) that start and stop instead of running at one speed |
| `gear`, `extrude`, `lathe`, `grid`, `draw3d` | solids: extruded outlines with real bores, revolved machined profiles (stepped shafts, collars, chamfers), one key light with a cool fill, a rim and a metal sheen, plus depth fog |
| `contactShadow` | the pool of shade under a solid, so parts sit in a space instead of floating |
| `headline`, `reveal` | type: auto-fitted big headlines and per-word masked reveals |
| `transition` | `whip`, `zoom`, `wipe`, `glitch`, `iris`, `dissolve` between two rendered layers |
| `bloomFrom`, `lightRays`, `flare`, `flash`, `vignette` | light: bloom, god rays, anamorphic flare, impact flash |
| `particles`, `speedLines` | air and motion at the edges of the frame |

Solids are built once and moved with a model matrix, so a turntable costs one
`mat4` per frame; faces are lit by one key light, a cool fill and a rim, with a
half-vector sheen that reads as machined metal, and edges are drawn as ink. That
keeps the engineering look instead of a generic 3D render.

`lathe` is how a realistic part is modelled: a short `[radius, y]` profile is
revolved, and its rings draw themselves as machined witness lines. A stepped
shaft or a collared hub is a dozen numbers, not a modelling session.

Type is deliberately large — section headlines are 84–104 px on a 1080p frame,
with labels at 20–26 px and never below 20 px for anything a viewer must read.

`showcase.mjs` is the test-bed: a 29-second reel driven by
`showcase_beats.json` (5 shots, cut kinds, SFX cues) and scored by the same
`audio.mjs` bed as the lessons.

```bash
bash build_showcase.sh                            # -> videos/showcase.mp4
bash scripts/smoke.sh showcase 1.5,6.5,14,21,26   # frames only
```

Add an effect to `motion.mjs`, prove it in the reel, then use it in a lesson.
The intro and lesson 13 renderers are unchanged: their frames are still the
locked ones.

## Lesson 01 — Introduction to CNC Machining

`videos/cnc.mp4` is the first landscape CNC lesson: 1920×1080, 30 fps, 5:40,
narrated by the same locked voice. Nine sections follow the brief — hook, what
CNC is, the acronym, how it works, CNC vs conventional, advantages and
limitations, applications, the eight-step process, and the closing/next-lesson
card.

The machine is not a picture: it is boxes and a revolved cutter in `cnc.mjs`, and
the facing pass actually lowers the top face of the workpiece while the tool
sweeps it, with deterministic chips and a contact flare at the cut. The part
shown finished is a `lathe` boss on an extruded flange with a real centre bore
and four bolt holes.

`cnc_script.json` holds the words and the section map; `cnc_prep.mjs` writes the
plain line list and the per-line pauses (0.45 s, 0.9 s between sections), and
`vo.py` writes `cncvo/timing.json`. Scene starts, every reveal and the SFX cues
all read that one clock. `node cnc_prep.mjs` fails if the section counts do not
add up to the number of lines.

```bash
bash scripts/smoke.sh cnc 4,40,115,160,240,290,330   # frames only
bash build_cnc.sh                                    # -> videos/cnc.mp4
```

## The look (locked)

Background `#05080F`; ink `#EAF2FF`, dim `#A3BAD6`, faint `#5A7092`;
accents cyan `#3FD8F2`, mint `#6FF2CE`, amber `#FFB43A`, warning `#FF6B7A`.

Type: `TECH` = Franklin Gothic Demi Cond for headlines and labels, `SANS` =
Segoe UI for body copy. Both are Windows fonts, so `assets/fonts/` ships
open-licence stand-ins (Roboto Condensed SemiBold, Inter Regular/SemiBold).
`engine.mjs` registers them under the original family names only when the real
font is not installed, which keeps one set of layout code for Windows and Linux.
`FONT_STANDINS=force` uses the stand-ins on Windows too (layout check);
`FONT_STANDINS=off` disables them.

A cloud render therefore uses the stand-ins and is visually near-identical, not
byte-identical, to a Windows render.

## Changing a video

- **Words** — edit the strings in `*_lines.json`. One line per scene; the
  pipeline keeps 0.50 s of lead-in, 0.50 s between lines and 2.2 s of tail.
  Delete the ignored `*/timing.json` (and `*/l*.mp3`) to force new timings.
- **Scenes / artwork** — edit `render_*.mjs`. Every scene is a function
  `(ctx, t, env)`; `t` is seconds into the scene's narration line.
- **Sound** — `sfx_*.mjs` maps cues to narration beats; `audio.mjs` holds the
  score and the synth voices (`tick`, `swoosh`, `riser`, `ding`, `chime`, …).
- **Check before rendering the full video**:

  ```bash
  bash scripts/smoke.sh intro 4,20,40   # -> smoke_frames/t4.00.png, …
  ```

  Frames must stay inside 1920×1080 and text must never overlap artwork or other
  text. A full intro render is ~2000 frames, so always smoke-test first.

## Troubleshooting

- **`edge-tts` fails or returns tiny files** — the TTS endpoint is remote and
  sometimes throttles. `vo.py` retries 8× with backoff; if a line is still empty,
  run `VO_DIR=introvo LINES_FILE=intro_lines.json python vo_fill.py` and rebuild.
- **`ffmpeg: command not found`** — `bash scripts/setup.sh`.
- **`no 3D outline font found`** — `assets/fonts/RobotoCondensed-SemiBold.ttf`
  is missing, or set `FONT_FILE=/path/to/font.ttf`.
- **Wrong durations after editing** — an old `*/timing.json` is being reused;
  delete the directory and rebuild.
- **Video plays but has no sound** — the mux step ran before `mix.wav` existed;
  rerun `bash build_intro.sh` (it is sequential and fails loudly).

## Not in the repo

`videos/` (all finished films and silent intermediates), `*/mix.wav`,
`*/l*.mp3` and `introvo|voed13/timing.json` are generated, and ignored by git.
Rebuild them with the scripts above; CI uploads `videos/<video>.mp4` as a run
artifact. Open `videos/` to find every film that has been produced.
