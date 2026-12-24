# M19 · Effects, parts 1 and 2 · Try this

The effects menu remade after Output Portal's: picture tiles at the left, effects at the right. There's one entry per effect, with its presets in Effect Controls. **On the Beat** holds effects you drag onto Channel Rack channels, with a + to make your own. There's also a new **Blur** effect.

Part 2 adds seven effects from your list: **RGB Split**, **Pixel Sort**, **Shake**, **Strobe**, **Glow**, **Echo** and **VHS & CRT**. If you've done part 1, skip to **The new effects**.

This takes about 15 minutes. Use a project with a song on A1 and cubes on the Kick.

## In Terminal

Open a new Terminal tab with Cmd+T. Don't use the tab running `npm run agent`. Quit the app if it's open. Paste one line at a time, without any ``` marks:

```
cd ~/Desktop/video/Developer/Ginosa
npm run check
npm run snapshot -- --scenario effectsmenu
open renders/ui/effectsmenu.png
npm run snapshot -- --scenario beateffects
cat renders/ui/beateffects.json
npm run snapshot -- --scenario vfxsheet
open renders/ui/vfxsheet.png
npm run snapshot -- --scenario vfxsheet2
open renders/ui/vfxsheet2.png
npm start
```

- [ ] `npm run check` ends with **Tests 551 passed (551)**.
- [ ] `effectsmenu`: `"verdict":"pass"`, and `flashes` and `expected` are both 7, 25, 38. In the picture, the Kick channel is lit up because an effect is being held over it.
- [ ] `beateffects`: `"verdict":"pass"`. For each of the 24 effects, `before` is close to 0 and `onHit` is clearly higher.
- [ ] `vfxsheet.png` and `vfxsheet2.png` show your first Apple Log clip with every new effect and preset. Your clip is only read.

## The menu

- [ ] Open **Add Effects** (Option+9). Nine tiles are at the left. Click each one: its effects show at the right.
- [ ] Hover over an effect: the line at the bottom says what it does.
- [ ] Click a star, then open **Favourites**: it's there. Click the star again and it's gone.
- [ ] Search for `mosaic`: you get the ordinary one and the On the Beat one, each saying where it's from.

## Presets in Effect Controls

- [ ] Drag **Grain** (Texture) onto a clip and select the clip. At the top of Grain in Effect Controls there's a bar that says **Default**.
- [ ] Click › and ‹ to step through the presets. Click the name to see them all.
- [ ] Change the Amount: the bar says **Custom**. Cmd+Z brings the preset back.
- [ ] Click the name, then **Save as Preset…**: yours is in that menu from now on, in every project.

## On the Beat

- [ ] Open the Channel Rack, then drag **Flash** onto the Kick. All the channels get a dashed outline while you drag, and the Kick lights up when you're over it.
- [ ] A layer called **Kick effects** appears above your video. Play: the picture flashes on every kick.
- [ ] Drag **Bloom (Datamosh)** onto the Kick too. It joins the same layer. On moving footage, the picture smears on the kick and heals before the next one.
- [ ] Drag **Mosaic** onto the Clap: it gets its own layer.
- [ ] Double-click a Kick cube and lower one amount: that kick hits softer. Turn the Kick's strength knob: all of them change.
- [ ] Right-click any effect › **Put on Kick** does the same without dragging.
- [ ] Cmd+Z takes each one off again, one at a time.

## Make your own

- [ ] In On the Beat, click **+ Make your own**. Name it, leave **Basic Correction** and **Exposure**, and slide to +50%. It says +2.5 stops.
- [ ] Save, then drag it onto the Kick. The exposure goes up by that much on each kick.
- [ ] Make another with **Blur**, and one that goes down instead of up. **+ Another setting** moves two things at once.
- [ ] Right-click one of yours to edit, duplicate or delete it. Open another project: yours are still there.

## The new effects

- [ ] **Glitch › Pixel Sort** on a clip. Step through its presets, then move **Darkest** and **Brightest**: they choose which parts melt.
- [ ] **Glitch › RGB Split.** Try the **Toxic** and **3D Glasses** presets.
- [ ] **Impact › Shake.** No black gaps show at the edges, even with **Earthquake**.
- [ ] **Impact › Glow.** Lower **Threshold** and more of the picture glows. **Violet Haze** tints it.
- [ ] **Impact › Echo** on someone moving against something dark: frozen copies stay behind them. For light backgrounds, use **Shadow Clones**.
- [ ] **Impact › Strobe** flashes on 1/8 notes. Fast flashing can set off seizures, so warn viewers if you use a lot of it.
- [ ] **Lo-fi › VHS & CRT.** Compare **Worn Out** and **Old Television**.
- [ ] In **On the Beat**, drag **Shake** and **RGB Split** onto the Kick, and **Tape Tear (VHS)** onto the Clap. Play.

## Good to know

- An effect dropped on a channel goes over everything below it, for the whole song. To put one on just some clips, select them, then double-click the channel's name › **+ New effect…**.
- If you add footage or song past the end of a channel's layer, stretch the layer to cover it. The next effect you drop there starts a new layer otherwise.
- How long each hit lasts is the channel's **fall**, shown beside the linked value in Effect Controls (150 ms at first). For Datamosh, a longer fall is a longer mosh.

## Anything wrong

Tell me what you did, what you expected and what happened. A screenshot helps.
