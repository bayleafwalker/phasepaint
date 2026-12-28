# The passing light

An original coastal cove generated from text alone with the built-in image generator. The stepped silhouettes leave a clear gap between the sea arch and the sun. The lantern's four panes and the strips of mint foam provide contrasting opportunities for motion.

## Palette preparation

The final opaque indexed plate contains 256 colours on a 1720 × 720 grid. It fills a 3440 × 1440 display at two physical pixels per art pixel on each axis. The conversion used Sharp 0.35.5.

```js
await sharp(source)
  .resize(1720, 720, { fit: 'cover' })
  .removeAlpha()
  .png({ palette: true, colours: 256, dither: 0.72 })
  .toFile('demo.png')
```

## Motion studies

All positions use the final grid with the origin at top left. The timing suggestions are independent.

- Sweep lemon light through the four glass panes between (1442, 82) and (1499, 108) once every eight seconds. Leave the dark mullions in place. Dim all panes as the lamp turns away.
- Move the three foam bands along their curved crests at different rates. At the middle of the cove their paths roughly follow y + 0.125x = 600, 690 and 795. Preserve the still rocks.
- Let highlights move across the surface in short horizontal strokes. The sun trail sits between x 515 and 734 from y 360 to 606. The reflection through the arch sits between x 280 and 446 from y 393 to 552.
- Drift long violet cloud banks more slowly than the water. Leave the gulls near (1110, 134) and (1178, 157) legible against the sky.

## Generation prompt

Brand new original pixel artwork, 2.39 : 1 ultra-wide edge-to-edge horizontal panoramic landscape. A jewel-like, utterly tranquil coastal cove at rose sunset in the style of a masterfully hand-drawn early 1990s Amiga Deluxe Paint adventure game background with stepped pixel edges and vibrant indexed color. Clear strong unusual shapes. On the RIGHT third on a high black-violet shelf of rock, a modest cobalt BLUE tapered lighthouse with a tiny dark conical roof, one small annex, iron balcony and a vivid LEMON YELLOW illuminated lantern room in a crisp rectangular band of glowing glass. Leave clear sky to either side of the lantern room, no drawn beam. A curving pale footpath and tiny patches of salmon wildflowers edge the purple rocks. A low arc of volcanic basalt with a large natural sea arch rises from the ocean in the LEFT third, its inner aperture showing luminous horizon, coral sunset sky reflected in the water beneath. A low warm peach sun in the open gap slightly left of center, a long broken vertical path of gold reflecting on the bay. Overhead sky tiers of deep raspberry rose, guava orange and pale butter, with lavender and apricot flat-edged layered clouds floating free of the horizon. A pair of tiny gulls. Entire bottom half of the painting is an expanse of exquisite living JADE, emerald and turquoise seawater, deep bottle teal shadows broken into distinct staggered horizontal pixel strokes and three sweeping curving bands of breaking surf with foamy pale mint lace-like crests, waves rolling toward the viewer diagonally. On the far lower left, a few dark rugged rocks with golden orange lichens. Keep main lower middle clear for moving waves. Dramatic sculpted silhouettes, stunning complementary colour contrast and exquisite controlled small pixel clusters, deliberate stepped palette ramps, modest selective ordered dithering. Extensive intricate detail with clean open space and calm areas for the eye. All key shapes clear inside 80 percent height. No people, text, frame, interface, signage, boats, sun rays, gradient fills, spray blur, airbrush, painterly strokes or photographic detail.
