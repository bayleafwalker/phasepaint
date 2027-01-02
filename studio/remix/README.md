# Remix

[Open Remix](https://bayleafwalker.github.io/phasepaint/studio/remix/), pick a painting and make it yours. Turn the hue,
change single colours, slow the water or stop it, and frame it wide, square or
portrait. **Copy link** shares the result.
**Save painting** writes a `.phasepaint` file and **Save picture** a PNG up to
2,880 pixels long, scaled by whole numbers.

Open any layered painting file too, or send one from the Scene editor or Light
desk. A small painting of your own, up to about 24 KB
compressed, travels inside the link itself. Some chat apps cut links that long,
and larger paintings have to be saved as files.

A link to a built-in painting holds only these choices. [recipe.mjs](recipe.mjs) reads it strictly: a damaged link shows
the original painting and says so. Colours that several layers share change
together. Speeds are exact fractions of the original loop.

Run `npm run test:studio` for the browser walk through every Studio tool. It
uses Playwright's Chromium, or the one named in `CHROME`.
