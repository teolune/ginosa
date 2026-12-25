# ginosa

A music video editor and experimental visual effects workstation. It's a personal project, built for one machine: a MacBook Pro (Apple silicon) running macOS.

ginosa pairs a Premiere-style editor with a modular GPU effects system. Effects can be keyframed or driven by the music (bands, transients, beats, tempo), and they apply through adjustment layers. Tool windows float inside the workspace, FL Studio style.

The full plan, with stages, milestones and every design decision, lives in the Stage 2 Technical Plan doc. The repo keeps its own record of decisions in [`docs/DECISIONS.md`](docs/DECISIONS.md).

## Status

**M19 · Effects, parts 1 and 2.** Seven new effects (RGB Split, Pixel Sort, Shake, Strobe, Glow, Echo, VHS & CRT) and **Blob Tracking**, and the effects menu remade with picture tiles, one entry per effect with its presets in Effect Controls, effects **On the Beat** to drag onto Channel Rack channels, a + to make your own, and a **Blur** effect (`docs/M19-try-this.md`). Built on **M16 · Grading.** The grading tools from Premiere's Lumetri: **Colour Wheels** (shadows, midtones and highlights), **Hue Curves** (hue vs saturation, hue and luma; luma vs saturation; saturation vs saturation) and **HSL Secondary** (a key on hue, saturation and lightness, picked from the Program monitor, with its own correction), and a **Colour Scopes** window (waveform, parade, vectorscope, histogram) (`docs/M16-try-this.md`). Built on M15's Datamosh Bake: a real codec mosh, baked in the background with FFglitch (keyframes removed at cuts, frames repeated on the beat, motion vectors pushed, turned and transferred from another track) and played in place, re-baked when anything it depends on changes (`docs/M15-try-this.md`). Built on M14's live datamosh (its look shows while a bake is made), automation clips and the tempo map (W2), A live GPU datamosh with all its modes as built-in presets, reset triggers, bloom, codec character and motion transfer from another track, tested side by side with a real codec mosh of your footage. Built on Look LUTs, M13's Gradient Map, M12's Posterize Time and Channel Rack, M11's grain, M10's Colour & Light, Mosaic and built-in presets, M9's masks, stateful effects and render cache, M8's audio and modulation, M7's keyframes, M6's effects, M5's export, M4's playback, M3's timeline, M2's media and M1's projects. Since then, your wireframes' phase 1: the purple look, title screen, Control Panel, frames (landscape and portrait) and a folder browser (`docs/Control-Panel-try-this.md`); and the Channel Rack from your illustration: sections, cubes, linking values to channels, and Automatic Detection from the song on A1, separated into stems on this Mac (`docs/Channel-Rack-try-this.md`); and **multi-camera** (W5): takes synced to the song by their sound, a clip on each key, recording with the keys, favourite parts marked with M, B-roll and Automatic cutting on the beat, in a window laid out as your design (`docs/Multi-camera-try-this.md`). Since then, **M18 · the performance slider** from your design: six steps under the preview from System Default to Performance Mode, each lighter on the Mac and changing only the preview (`docs/M18-try-this.md`). And before it, **M17 · AI matting**: an **AI Matte** mask shape that follows a person through a clip (SAM 2.1 outlines them from a rough shape; MatAnyone 2 follows them), made in the background and kept in the cache (`docs/M17-try-this.md`).

## Setup (once)

```bash
bash scripts/doctor.sh      # checks macOS, Node, FFmpeg, git, GitHub CLI
bash scripts/setup.sh       # installs npm dependencies
```

## Everyday commands

| Command | What it does |
| --- | --- |
| `npm start` | Builds and opens the app as it really runs: use this for editing |
| `npm run dev` | Opens the app with live reload and React's development checks (slower; for working on ginosa) |
| `npm run check` | Typecheck + unit tests |
| `npm run test-media` | Generates synthetic test clips in `media/test/`, and the heavy-conditions media in `media/heavy/` (tones, big photos, a panorama) |
| `npm run render -- --input <file> --frames 0,24 --effect invert` | Renders frames through the GPU pipeline to PNG (in `renders/`), without opening a window |
| `npm run doctor` | Re-runs the environment check |
| `npm run stems-setup` | Once: sets up the Channel Rack's detection (stem separation with BS-RoFormer-SW through mlx-audio-separator and Demucs through demucs-mlx, then the drum transcriber, DrumSep and ADTOF, the bass ear, Basic Pitch, and Beat This! for the tempo and bar 1, in `.stems/`, with a private Python 3.12 there when the Mac has none it can use; about 2.5 GB). The Cache window shows it under Detection models, to delete or set up again |
| `npm run ffglitch-setup` | Once: downloads FFglitch 0.10.2 (GPL) for Datamosh Bake into `.ffglitch/` (about 75 MB; Set Up FFglitch in Effect Controls does the same). Delete `.ffglitch/` to remove it |
| `npm run bench-media` | Downloads the detection bench's test songs into `media/bench/` (the STAR Drums preview, about 97 MB, and BabySlakh, 883 MB) |
| `npm run detect-lab -- env` | The detection lab: tries models in `.stems/venv` on this Mac (`env` lists what's installed and the GPU; `w43-score -18` scores the drum transcriber's ways of combining ADTOF and DrumSep; `listen <song>` runs Detect's own transcriber on a bench song; `w44-tune` and `bass-app` the bass ear on BabySlakh); results in `media/bench/lab/` |
| `npm run agent` | Lets Claude run the commands above on this Mac (see `scripts/agent-runner.mjs`) |
| `npm run sync-test` | Plays a flash-and-beep clip and measures picture/sound sync; writes `renders/sync/sync.json` |
| `npm run speed-test` | Plays speed, reverse, hold and dissolve clips and checks every frame; writes `renders/speed/speed.json` |
| `npm run snapshot -- --scenario effectsgpu` | Runs every effect setting and blend mode on the GPU and compares with the CPU maths; writes `renders/ui/effectsgpu.json` (also `masksgpu`, `feedbackgpu`, `colourlightgpu` and `graingpu`) |
| `npm run snapshot -- --scenario exportcolourlight` | M10's effects and Kick Flash through playback and export, against the CPU maths; writes `renders/ui/exportcolourlight.json` (also `exportgrain`) |
| `npm run snapshot -- --scenario posterize` | M12's done-when test: Posterize Time's holds in every exported frame against the beat grid, and a Channel Rack row driving Kick Flash; writes `renders/ui/posterize.json` |
| `npm run snapshot -- --scenario exportmosh` | M14: Datamosh exported twice, played, scrubbed and with motion transfer from a hidden track, each checked; writes `renders/ui/exportmosh.json` (also `datamoshgpu`, on the GPU alone) |
| `npm run snapshot -- --scenario timelineperf4k` | The timeline's speed with your Apple Log clips: pinch, scroll and frame steps timed by the screen's frames, and 4 s of playback; writes `renders/ui/timelineperf4k.json` (`timelineperf` uses the test clips) |
| `npm run snapshot -- --scenario effectsperf` | What a stack of 10 effects costs: adding each one, selecting, dragging a value, stepping, catching up, each effect's GPU time and playback; writes `renders/ui/effectsperf.json` |
| `npm run snapshot -- --scenario controlpanel` | The Control Panel and frames: tempo detection, the tempo knob's range, ×2/÷2, the metronome's clicks against the beat grid (plays sound), Play/Pause/Stop, a new adjustment layer, frames, the media column and the folder browser; writes `renders/ui/controlpanel.json` and a picture of the portrait frame |
| `npm run snapshot -- --scenario catchup4k` | Catching up Datamosh on your 4K Apple Log clips after Channel Rack edits: cold, after an edit (checked identical to a full replay), Play after an edit, Play-Pause-Play, and at 1/2 resolution; writes `renders/ui/catchup4k.json` |
| `npm run snapshot -- --scenario heavy` | Heavy conditions (the review of 12 Nov): a Datamosh export's memory, cube and effect edits while playing (with the sound measured), a stuck catch-up, 14 sounds at once, the graphics card reset, 24 big photos and a 12000 px panorama; needs `npm run test-media`; writes `renders/ui/heavy.json` |
| `npm run snapshot -- --scenario detectbench` | The detection bench (W4.1): Detect on songs whose hits are known (the test drums, the answer keys in `media/bench/keys`), by bands, by each separator set up (BS-RoFormer-SW, Demucs) and by the best with the drum transcriber, each channel's F-measure within ±30 ms (bass notes ±50 ms); and each song's tempo and bar 1 by the mix and by Beat This!, against your DAW's where the key has it; writes `renders/ui/detectbench.json` |
| `npm run snapshot -- --scenario rackdetect` | The Channel Rack's Automatic Detection on the test drums on A1 (by stems when set up, else by bands): kicks on the beats, claps on 2 and 4, hi-hats on the 8ths; a Kick cube's moment played from the drums stem, and the doubtful cubes it marked; writes `renders/ui/rackdetect.json` (`rackui`: linking, cubes and the doubtful cubes' pop-up through the interface) |
| `npm run snapshot -- --scenario effectsmenu` | M19: the effects menu used by hand: every effect in one tile, Flash and Mosaic dragged onto channels, Exposure Up made with +, stars, search, Grain's presets in Effect Controls; an export that must flash exactly on the kick's cubes. Writes `renders/ui/effectsmenu.json` and `.png` (`effectsmenuedit` and `effectsmenupresets`: the same, left with the editor or the presets showing) |
| `npm run snapshot -- --scenario beateffects` | M19: each On the Beat effect exported on one kick, measured against the same moving shot without it, before, on and after the hit. Writes `renders/ui/beateffects.json` |
| `npm run snapshot -- --scenario vfxgpu` | M19 part 2: RGB Split, Shake, Strobe, Glow, Echo, VHS & CRT, Pixel Sort and Blob Tracking on the GPU against their CPU references, and each one's time on a 4K frame. Writes `renders/ui/vfxgpu.json` |
| `npm run snapshot -- --scenario vfxsheet` | M19 part 2, to look at: the first clip in Reference Materials (read only) with each new effect and preset, side by side. Writes `renders/ui/vfxsheet.png` (`vfxsheet2`: Pixel Sort, Shake and Echo; `vfxsheet3`: Blob Tracking) |
| `npm run snapshot -- --scenario rackchannel` | The Channel Rack after the `rackui` scene (decisions 129–130): the whole section shown, 16 cubes a bar with bar numbers; Kick's window (double-click its name) listing, linking, unlinking, adding Mosaic on a new adjustment layer and renaming; a cube's amounts carried to the end of its section. Writes `renders/ui/rackchannel.json` and `.png` |
| `npm run snapshot -- --scenario automation` | Automation clips (W2.1): a square's Opacity and Scale follow one clip's curve; the export measured against the curve and played back frame for frame against the export; writes `renders/ui/automation.json` (`docs/Automation-try-this.md`) |
| `npm run snapshot -- --scenario automationeditor` | The automation editor (W2.2): a clip with all seven shapes, opened by double-clicking it; its curve read back from the editor's pixels and compared with playback column by column; adding, snapping, dragging, tension, the shape menu, deleting, picking a value and dragging the clip's name onto one. Writes `renders/ui/automationeditor.json` and `.png` |
| `npm run snapshot -- --scenario tempoauto` | Tempo automation (W2.3): Automate BPM, a ramp from 120 to 140 BPM; Posterize Time's holds, a cube on every beat and the metronome checked against beats worked out by hand, in the export frame by frame and in real-time playback. Writes `renders/ui/tempoauto.json` and `.png` |
| `npm run snapshot -- --scenario automationtogether` | W2.4: one automation clip moving the tempo (120 → 140 BPM) and a square's Scale; the export's square and flashes against the sums by hand, playback against the file, the metronome against the beats. Writes `renders/ui/automationtogether.json` and `.png` |
| `npm run snapshot -- --scenario datamoshbake` | M15: Datamosh Bake on an adjustment layer over a cut; the melt, the export, playback and jumps against the bake; a change re-baking (the live look meanwhile) and undo finding the old bake; Push X and motion transfer measured on a still; every tool and moment at once; a clip's own bake. Sets FFglitch up first if it isn't. Writes `renders/ui/datamoshbake.json` and `.png` |
| `npm run snapshot -- --scenario multicamsync` | W5.1: takes synced to the song on A1 by their sound (Sync to Song by Sound): three takes within a millisecond, a take of noise left alone and flagged, one undo. Writes `renders/ui/multicamsync.json` |
| `npm run snapshot -- --scenario multicam` | W5.2–W5.3: a group made from three takes in the Media panel (synced), the multi-camera view, recording with the keys while the song plays, each piece against its take alone, switching a piece by key, a sync point. Writes `renders/ui/multicam.json` and `.png` |
| `npm run snapshot -- --scenario multicamauto` | Your Multi-Camera design and W5.4–W5.5: the Control Panel button, Add Clip + and Add to Multi-Camera, the window's preview against the Program monitor, Mark Clip and M, dragging a mark, B-Roll from the right-click menu, and Make the Edit cutting every bar, with the gap flagged and listed and one undo. Writes `renders/ui/multicamauto.json` and `.png` |
| `npm run snapshot -- --scenario gradinggpu` | M16: Colour Wheels, Hue Curves and HSL Secondary on the GPU against their CPU maths (26 cases on 16 colours, and all three stacked), and each one's time on a 4K frame. Writes `renders/ui/gradinggpu.json` |
| `npm run snapshot -- --scenario exportgrading` | M16 end to end: the three on an adjustment layer over the patches clip, the key picked from one patch, in the preview and a 10-bit HEVC export against the CPU maths. Writes `renders/ui/exportgrading.json` |
| `npm run snapshot -- --scenario gradingui` | M16 through the app: the Colour Scopes on the patches (each at its luma, on its vectorscope place, in its histogram bin; reading while playing), a drag on a colour wheel, a click on a hue curve, Pick Colour on a patch, and White on Black. Writes `renders/ui/gradingui.json` and `.png` |
| `npm run matting-setup` | M17: sets AI matting up in `.matting/` (Python, PyTorch, MatAnyone 2 and SAM 2.1, about 750 MB; models checked against their SHA-256) |
| `npm run snapshot -- --scenario mattingbench` | M17: MatAnyone 2's speed on this Mac's GPU at 360p, 540p, 720p and 1080p. Writes `renders/ui/mattingbench.json` |
| `npm run snapshot -- --scenario mattegpu` | M17: mattes into the frame's matte picture (placed, grown, softened) and read by masks, on the GPU against the CPU. Writes `renders/ui/mattegpu.json` |
| `npm run snapshot -- --scenario aimatte` | M17: an AI Matte on a made-up clip of a figure (made once into `media/test`) against its true matte: the outline, every frame of the matte, the picture, and its key (move, trim, undo). Writes `renders/ui/aimatte.json` |
| `npm run snapshot -- --scenario aimattereal` | M17 on real footage (`media/test/bgremover_left.mp4`): the ball carrier's matte against a background remover's result. Writes `renders/ui/aimattereal.json` and a comparison sheet, `renders/ui/aimattereal-compare.png` |
| `npm run snapshot -- --scenario aimatteui` | M17 through the app: New AI Matte, the rough shape, Show Outline, Make Matte, the status, and an export against the clip × its matte. Writes `renders/ui/aimatteui.json` and `.png` |
| `npm run snapshot -- --scenario perfslider` | M18: the performance slider's six steps on Datamosh over your two 4K Apple Log clips (Reference Materials, read only): what a second of playing and a jump while paused cost at each, and the slider through the app. Writes `renders/ui/perfslider.json` and `.png` |
| `npm run snapshot -- --scenario perfsliderexport` | M18: the same export at System Default and in Performance Mode, compared. Writes `renders/ui/perfsliderexport.json` |
| `npm run snapshot -- --scenario perfsliderui` | M18: the slider open at Performance Mode with its squares, for the screenshot. Writes `renders/ui/perfsliderui.json` and `.png` |
| `npm run snapshot -- --scenario tabs` | Projects as tabs (decision 128): three projects opened, switched (by click, the menu and Control-Tab), shown from home and closed by ×; each keeps its edits, undo, playhead and crash journal; the clef measured on its side on whole screen pixels. `tabshome` ends on the home page with the tabs open. Writes `renders/ui/tabs.json` and `.png` |
| `npm run mosh-reference` | M14's side by side: your Apple Log clips moshed by Datamosh and by a real MPEG-4 bitstream edit (`scripts/codec-mosh.py`), as contact sheets and videos in `renders/m14/footage` |
| `npm run snapshot -- --scenario feedback` | M9's done-when test: Feedback exported, played, scrubbed and cached, each checked; writes `renders/ui/feedback.json` |
| `npm run export-test` | Exports test projects and reads the files back: A/V sync, colour and tags in four formats, every frame of speed/reverse/dissolve; writes `renders/export/*.json` |
| `npm run snapshot -- --scenario workspace` | Saves a screenshot of the app in a scripted state to `renders/ui/` (scenarios: start, workspace, windows, settings, docked, recovery, recovered, media, source, waveform, cache, icons, timeline, drag, composite, playback, sync) |

### Render harness flags

| Flag | Default | Meaning |
| --- | --- | --- |
| `--input <path>` | required | Video file to render from |
| `--frames 0,24,48` | `0` | Frame numbers (0-based) |
| `--effect none\|invert` | `none` | M0 test shader |
| `--amount 0..1` | `1` | Effect amount |
| `--out <dir>` | `renders/<file name>` | Output folder |
| `--show` | off | Show the window while rendering |

Each run writes one PNG per frame plus `report.json`, which holds GPU and codec diagnostics, clip info and per-frame timings.

## Layout

```
src/
  main/       Electron main process: windows, menus, projects, read-only media protocol,
              media probing and optimised copies (FFmpeg), cache service, render harness
  preload/    The bridge between main and renderer (window.ginosa)
  renderer/   Interface and GPU rendering (WebGPU + WGSL)
  engine/     Editing engine: plain TypeScript, no UI code, unit-tested
  shared/     Types and helpers used by every side
scripts/      doctor, setup, test-media generator
docs/         decisions log, milestone checklists
```

## Principles

- Original media is only ever opened read-only. Everything ginosa generates lives in its cache (`~/Movies/ginosa Cache` by default), and deleting is only possible inside it.
- The engine stays separate from the interface.
- Nothing pretends to work: unfinished features are labelled as such.
- Every milestone ends with a working app and a "Try this" checklist in `docs/`.
