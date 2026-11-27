# M17 · AI matting · Try this

A new mask shape, **AI Matte**, that follows a person through a clip (decision 136, Proposed). You draw a rough shape round them on one frame. SAM 2.1 turns it into an outline of the person, then MatAnyone 2 follows them through the whole clip, with soft edges. Like any mask, it can limit where an effect, a clip or an adjustment layer shows.

MatAnyone 2 is for **non-commercial use only** (S-Lab License 1.0). SAM 2.1 is Apache-2.0. See `DEPENDENCIES.md`.

This takes about 25 minutes. Use one of your clips with a person moving in it.

## In Terminal

Open a new Terminal tab with Cmd+T. Don't use the tab running `npm run agent`. Quit the app if it's open. Paste one line at a time, without any ``` marks:

```
cd ~/Desktop/video/Developer/Ginosa
npm run matting-setup
npm run check
npm run snapshot -- --scenario mattegpu
cat renders/ui/mattegpu.json
npm run snapshot -- --scenario aimatte
cat renders/ui/aimatte.json
npm run snapshot -- --scenario aimattereal
cat renders/ui/aimattereal.json
open renders/ui/aimattereal-compare.png
npm run snapshot -- --scenario aimatteui
cat renders/ui/aimatteui.json
open renders/ui/aimatteui.png
npm start
```

- [ ] `npm run matting-setup` ends by checking both models. It's already set up on your Mac, so it should finish quickly.
- [ ] `npm run check` ends with **Tests 518 passed (518)**.
- [ ] `mattegpu`: `"verdict":"pass"`, `"checked":8`, `"worst"` under 0.004.
- [ ] `aimatte`: `"verdict":"pass"`.
  - `"outline"`'s `"iou"` is 0.9 or more.
  - `"score"`'s `"meanIou"` is 0.9 or more, and `"worstIou"` 0.8 or more.
  - `"key"` says `"afterMove":"ready"`, `"afterTrim":"waiting"`, `"afterUndo":"ready"`.
- [ ] `aimattereal`: `"verdict":"pass"`, with `"meanPrecision"` 0.95 or more and `"inView"`'s `"medianIou"` 0.85 or more.
- [ ] `aimattereal-compare.png`: six frames of your football clip.
  - Each row is the footage, ginosa's matte of the ball carrier over a checkerboard, and the background remover's result.
  - From frame 40 to 130 he should be cut out about as cleanly as in the remover's result.
  - Later he goes behind other players, and faint scraps of them can show.
- [ ] `aimatteui`: `"verdict":"pass"`. `"export"`'s `"worstError"` is under 0.02, and `"outsideMean"` is 0.
- [ ] `aimatteui.png` shows three things:
  - the Masks window with the AI Matte's settings, saying **Matte ready: 200 frames**
  - the ball carrier alone on black on the Program monitor, with his outline in purple
  - Effect Controls with the same status under the clip's Mask menu

## Your clip

### Making one

- [ ] Put a clip with a person on the timeline and select it. In Effect Controls, open **Opacity › Mask** and choose **New AI Matte (follows a person in this clip)…**. The Masks window opens with the new shape.
- [ ] Move the playhead to a frame where the person is clear: whole, not blurred, not behind anyone. Press **Outline Here**.
- [ ] Drag the rough rectangle round the person on the Program monitor. It doesn't need to be tight. If a rectangle catches someone else, set **Rough shape** to Ellipse or Pen path.
- [ ] Press **Show Outline**. After a few seconds SAM 2.1's outline of the person shows in purple. If it took the wrong thing, move or reshape the rough shape and press it again.
- [ ] Press **Make Matte**. The status shows how far it's got. At Standard quality, expect about 4 frames a second on 1080p footage. While it works, the rough shape stands in.
- [ ] When it says **Matte ready**, play the clip: only the person shows.

### Using it

- [ ] Use the same mask on an effect instead. Set the clip's Opacity › Mask back to None, add **Invert** to the clip and pick the mask in Invert's Mask menu. Only the person is inverted. Tick **Invert** beside the menu, and everything except the person is inverted.
- [ ] Set **Feather** to 10 px and **Expansion** to 5 px in the Masks window. The edge softens and grows.
- [ ] **+ Shape** › Rectangle with **Subtract** cuts a part out of the matte, for example a hand.
- [ ] Two people: add a second AI Matte shape to the same mask, drawn round the other person. Each makes its own matte.

### Edits

- [ ] Drag the clip along the timeline. The matte stays ready.
- [ ] Trim the clip. The rough shape shows again, and after a moment the matte is made again. Undo, and the old one is back at once.
- [ ] Change **Quality** to Fast. A new matte is made, quicker and a bit softer. Go back to Standard, and the earlier one is still in the cache.
- [ ] Press **Stop** while one is being made. It stops, and the rough shape stays.

### Export and the cache

- [ ] Export the clip (Cmd+M). The person is matted in the file. If a matte isn't ready yet, export says **Making the AI Mattes first…** and makes it.
- [ ] In the Cache window, the project lists **AI mattes**. Clear them, and the shapes show their rough shapes while their mattes are made again.

## Known limits

- When the person goes behind someone else, the matte can leave faint scraps of the people in front instead of going empty. Trim the clip there, or put a Subtract shape over them.
- A fast, motion-blurred arm or foot can come out faint.
- One AI Matte follows one person. Up to four can show on one frame.

## Anything wrong

Tell me what you did, what you expected and what happened. A screenshot helps.
