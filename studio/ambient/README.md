# Ambient

[Open Ambient](https://bayleafwalker.github.io/phasepaint/studio/ambient/) and leave it on a spare screen. The
painting follows your local time and the controls fade after four seconds.

**Open your own** takes a painting or Map room file, with its lighting file from
the [Light desk](../light/) if you have one. **Send to Ambient** there does both at
once. The painting stays on this browser and returns after a restart. North Mole
and Reed Light have light painted for every hour. Others get plain daylight,
where bright paint keeps half its glow after dark.

| Address | Effect |
| --- | --- |
| `?scene=reed-light` | Choose north-mole, reed-light, last-ferry or glasswater |
| `?weather=rain` | Start with clear, cloud, rain, fog or snow |
| `?time=18:30` | Hold one time of day |
| `?clean` | Hide every control, for wallpaper apps |

**Match where I am** is off until you choose it. Your browser asks for your
location, then the page sends it to [Open-Meteo](https://open-meteo.com/), rounded to one decimal
degree (about 11 km), once an hour. Your location is not stored. With reduced motion set,
the painting holds still and only the light changes.
