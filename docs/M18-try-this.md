# M18 · Performance slider · Try this

Your performance slider (decision 124). The menu under the preview that said **Full** is now a button. It opens a small slider with six steps, from **System Default** up to **Performance Mode**. Each step makes the preview lighter on the Mac. Export always runs everything in full.

This takes about 15 minutes. Use your heaviest project: Datamosh on Apple Log clips is ideal.

## In Terminal

Open a new Terminal tab with Cmd+T. Don't use the tab running `npm run agent`. Quit the app if it's open. Paste one line at a time, without any ``` marks:

```
cd ~/Desktop/video/Developer/Ginosa
npm run check
npm run snapshot -- --scenario perfsliderexport
cat renders/ui/perfsliderexport.json
npm run snapshot -- --scenario perfsliderui
open renders/ui/perfsliderui.png
npm run snapshot -- --scenario perfslider
cat renders/ui/perfslider.json
npm start
```

- [ ] `npm run check` ends with **Tests 526 passed (526)**.
- [ ] `perfsliderexport`: `"verdict":"pass"`, `"worstDifference":0`.
- [ ] `perfsliderui.png`: the slider open above the button, purple at the bottom and pink at the top, with Performance Mode picked. Thirteen squares sit along the top of the frame (Datamosh and twelve Inverts). The picture is blocky and has no effects.
- [ ] `perfslider`: `"verdict":"pass"`. It takes about 3 minutes and uses your two Apple Log clips (read only).
  - `"msPerSecondOfPlay"` falls at each step from 1 to 5: about 600, 280, 170, 85 and 45.
  - `"stillAfterJumpMs"` is a few seconds at steps 1 and 2, and under 100 from step 3 up.

## Your project

- [ ] Click the button under the preview. The slider opens above it. Click outside it, or press Esc, and it folds back.
- [ ] Drag it, click a step's name, or use ↑ and ↓ while it's open. The button's dot takes the step's colour.
- [ ] **1/2:** the preview is a bit softer. Jumping around a Datamosh clip is faster than at System Default.
- [ ] **1/4:** jump far into a Datamosh clip while paused. The picture shows at once instead of catching up. The mosh carries on, or starts again, from there, so it can look different from the export until you step back down.
- [ ] **1/8** and **1/16:** play. The picture with effects updates every 2nd or 4th frame, and the sound keeps going.
- [ ] **Performance Mode:** play. No effects run. A square for each effect source playing (an adjustment layer, an effect on a clip, an automation clip) sits along the top of the frame and pulses with its strength, so you still see the rhythm.
- [ ] Back at **System Default**, everything looks as before. Export at any step: the file is the same.

## Colours

- [ ] `perfsliderui.png` shows 13 squares: your 11 colours in order, then the first two again with **I** in them.
- [ ] In your project, add effects to a clip in Performance Mode: each new one takes the next colour. Delete one, and the next effect you add takes its colour.
- [ ] Play: each square keeps its colour the whole way. Save, close and open the project again: the same colours.

## Anything wrong

Tell me what you did, what you expected and what happened. A screenshot helps.
