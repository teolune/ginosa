# M16 · Grading · Try this

The grading tools from Premiere's Lumetri Color, as three effects in **Colour & Light** and a scopes window (decision 135, Proposed):

- **Colour Wheels** for shadows, midtones and highlights.
- **Hue Curves**.
- **HSL Secondary**, to pick out one colour and correct just that.
- **Colour Scopes**.

This takes about 20 minutes. Use one of your clips with a sky, skin or a strong colour in it.

## In Terminal

Open a new Terminal tab with Cmd+T. Don't use the tab running `npm run agent`. Quit the app if it's open. Paste one line at a time, without any ``` marks:

```
cd ~/Desktop/video/Developer/Ginosa
npm run check
npm run snapshot -- --scenario gradinggpu
cat renders/ui/gradinggpu.json
npm run snapshot -- --scenario exportgrading
cat renders/ui/exportgrading.json
npm run snapshot -- --scenario gradingui
cat renders/ui/gradingui.json
open renders/ui/gradingui.png
npm start
```

- [ ] `npm run check` ends with **Tests 504 passed (504)**.
- [ ] `gradinggpu`: `"verdict":"pass"`, `"checked":26`, `"worst"` under 0.004. `"msPer4kFrame"` shows each effect's time on a 4K frame, a few milliseconds at most.
- [ ] `exportgrading`: `"verdict":"pass"`, `"previewError"` under 0.004, `"exportError"` under 0.006. `"hslChange"` is 0 for every patch except the third.
- [ ] `gradingui`: `"verdict":"pass"`:
  - `"waveformPeaks"` equal `"wantPeaks"`.
  - `"updatesWhilePlaying"` is 8 or more.
  - `"curve"` is `0.15,0.5 0.25,0.75 0.35,0.5`.
  - `"mask"` is `[0,0,1,0,0]`.
- [ ] `gradingui.png`: Effect Controls with the three wheels (the Shadows puck to the right, at 90°), and the Colour Scopes window over the preview, showing four scopes.

## Your clip

### Colour Scopes

- [ ] Window › **Colour Scopes** (⌥⇧8). Four scopes of the Program monitor's picture: Waveform, Parade, Vectorscope and Histogram. Click a scope's button to turn it off or on. Waveform can show Luma or RGB, and Brightness makes faint traces easier to see.
- [ ] Play: the scopes follow the picture.
- [ ] On a shot with a person, the skin should sit near the thin orange line on the vectorscope.

### Colour Wheels

- [ ] Add **Colour Wheels** to a clip or an adjustment layer.
- [ ] Drag the Shadows puck towards blue: the darks go blue, and white stays white.
- [ ] Drag the Highlights puck towards orange: the brights warm up, and black stays black.
- [ ] Double-click a wheel to centre it again. Drag the slider beside it to brighten or darken that range.
- [ ] Watch the vectorscope while you push: the picture moves the same way as the puck.
- [ ] Each wheel's Hue, Amount and Luminance keyframe like any value. Right-click one and link it to a Channel Rack channel to make the colour pump with the kick.

### Hue Curves

- [ ] Add **Hue Curves**. The tabs are Hue vs Sat, Hue vs Hue, Hue vs Luma, Luma vs Sat and Sat vs Sat.
- [ ] In **Hue vs Sat**, click on the line above the blues and drag the point down: only the blues lose colour. The two extra points either side keep it local. Drag one off the graph, or double-click it, to remove it.
- [ ] In **Hue vs Hue**, push a green point up or down and watch it turn yellower or bluer.
- [ ] In **Luma vs Sat**, pull the left end down to take the colour out of the shadows.
- [ ] **Flatten** puts a curve back.

### HSL Secondary

- [ ] Add **HSL Secondary**. Press **Pick Colour**, then click a colour in the Program monitor, say a sky or a jacket. The key's hue, saturation and lightness are set around it.
- [ ] Set **Show Mask** to *White on black*: what the key picks is white. Widen or soften the ranges until it covers what you want, and raise **Denoise** or **Blur** if the edges speckle. Then set Show Mask back to Off.
- [ ] In **Correction**, push the wheel, warm it with Temperature, or drop Saturation: only the picked colour changes. **Invert** changes everything else instead.
- [ ] Export a few seconds and check the file looks like the preview.
- [ ] Tell me: do the wheels feel like Lumetri's, in reach and direction? Does Pick Colour land where you'd expect? Is anything missing that you use in Lumetri?
