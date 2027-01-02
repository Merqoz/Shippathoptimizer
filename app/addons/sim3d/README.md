# Sail simulator

Sails the routes of the planner in real time: your boat and five ghosts, one on each route, among other ships that follow the rules at sea. The boat is the one of the planner: a sailboat, an oil tanker or a small fishing boat. You can steer yourself, or let the helmsman do it.
It is an add-on: the planner loads only `addon.js`, and works just as well without this folder. For fun and practice, not for navigation.

## Three parts that do not mix

| Part | Folder | What it does | What it must not do |
|---|---|---|---|
| Engine | `engine/` | wind with gusts, waves, current, depths, how the boats move, the helmsman, the clock | draw anything. It also runs in Node, without a browser |
| 3D view | `view/` | sea, sky, land, boats, cameras, small map, with three.js (`lib/three.js`) | decide anything. It draws what the engine says |
| Page | `index.html`, `main.js`, `style.css` | takes the trip, starts both, turns keys and buttons into steering | |

### engine/

- `world.js` reads wind, gusts, current and waves from the forecast at any place and time, lets gusts travel over the water, and knows how far it is to land and shallows.
- `waves.js` twenty waves on top of each other. The view draws exactly these, and the boats ride on them.
- `boat.js` speed from your polar, picking up speed and slowing down, rudder, heel, drift, reefs, running aground.
- `ship.js` a motor ship and her pilot. The forces are those of the planner (`js/ship.js`), here on her mass, second by second: water, waves, and the wind, which holds her back or pushes her on, pushes her sideways and turns her bow. She turns as K. Nomoto describes it: the turn builds up slowly, and circle and delay grow with her length. The pilot plans a curve in every bend, and puts the rudder over as early as she needs. He knows the current and the wind, and so how far beside her bow she goes. In narrow water he does not overtake. She counts kWh, fuel and how much of it is heavy oil, and what goes against water, wind and waves.
- `helm.js` the helmsman of a sailboat: follows a route, steers softly back when he is off, tacks when the wind is ahead, keeps away from shallow water, keeps clear of other ships when the rules say so, and starts the engine when there is hardly any wind, or no room to tack.
- `way.js` the shortest way by water back to the route, round islands and shallows. The helmsman asks for it when he cannot steer straight back.
- `rules.js` who keeps clear when two ships meet (COLREG rules 9 and 12 to 18, and rule 44 in Norway), and which course is clear. One question, one answer: it remembers nothing.
- `traffic.js` the other ships: their lanes, how they turn and stop, who meets whom, and how they keep clear. It tells each of the six boats about the ships that matter in `boat.meets`.
- `tide.js` the height of the water: from the nearest tide stations by water, or from Kartverket's zones, for stops along the route, and in Norway with Kartverket's forecast laid over it. Heights are metres above the zero of the chart.
- `heaven.js` where sun, moon, planets and stars stand, and how the air colours their light.
- `marks.js` lights and buoys: which light an eye sees from a place, in which colour, how bright, and to which side the white sector lies. What a light does second by second is in `js/lights.js` of the planner.
- `fleet.js` all boats and the clock. With a motor ship the first ghost (`fleet.calm`) is the same ship on the same route on a calm day, without current and other ships: what the two have needed up to the same place is the cost of the weather. `fleet.ships(true, lines, norway)` puts the other ships to sea.

### view/

`air.js` light, sky, clouds, sun, moon, stars and haze. `foam.js` where waves break, and the foam along the hulls and in their wakes: two maps on the water that the graphics card keeps. `spray.js` drops that fly up when a bow dips. `glow.js` the last step of each picture: glow round bright places, and the range of light of the screen. `sea.js` water. `ripple.js` the small waves and the wake pattern. `mirror.js` the picture of boats and land in the water. `land.js` coast and hills. `relief.js` real heights from the internet outside the detailed chart. `trees.js` the trees along the shores. `tide.js` the poles with a scale, and the card with the water level. `yacht.js` the sailboat. `vessel.js` the tanker and the fishing boat. `camera.js` where you look from; it climbs over a hill that stands between. `marks.js` wakes, buoys and streaks in the wind. `ships.js` the other ships, built out of plates and boxes, with their lights in the dark. `lights.js` lighthouses, lamps, buoys and perches, their light in the dark with the gleam on the water, and the lamps of the six boats. `town.js` houses round the harbours, with light in the windows. `camera.js` where you look from. `chart.js` the small map, with the symbols of a sea chart (`js/marks.js` of the planner).

### data/

- `heights.js` heights of the land between Bergen and Haugesund, squares of 50 m, from Copernicus DEM GLO-30. Made on GitHub by `world/heights.py`. Elsewhere the heights come from the internet (`view/relief.js`), and without it the hills are made up from the coast line.
- `cover.js` how much of each square of 50 m is forest and how much is built on, between Bergen and Haugesund, from ESA WorldCover 2021. Made on GitHub by `world/cover.py`.
- `tides.js` 3,596 tide stations of the world and 242 places in Kartverket's tide zones. Made by `world/tides.mjs`, with tables that `world/levels.py` fetched once.
- `stars.js` 2,176 stars. Made by `world/stars.mjs`.
- `ferries.js` ferry lines of Europe, © OpenStreetMap contributors. Made on GitHub by `world/ferries.py`. Elsewhere there are no ferries, only the other ships.
- `sample.js` five routes from Haugesund to Bergen, for opening `index.html` on its own.

## How the other ships find their way

1. **Lanes.** Ferries sail on their real lines. Cargo ships and others follow a fairway from one edge of the chart to another, past the start and the finish, found by a search that likes the middle of the water. Some cross the route over open water, and small boats go to and fro beside it. Each lane has two sides, because ships keep to the right.
2. **Look-out.** Every second each ship asks how close she and each other ship will come if both go straight on. When that is too close, `rules.js` says who keeps clear, and that stays so until they are well past.
3. **Keeping clear.** The one who must tries courses to both sides, and lower speeds, and takes the one that costs least: rather to starboard, not in front of the other one, and early, because a big ship turns slowly. Two ships in the same lane that are nearly as fast as each other do not overtake: the one behind keeps so far back that she can stop.
4. **Holding on.** The other one holds her course and speed. When nothing happens, she sounds five short blasts and acts herself.

The helmsman of the six boats does the same, with the courses that a sailing boat can sail. When you steer, his choice is the advice on the card.

## How the lights work

1. **Where.** Each mark stands where the list says. The land of the picture is not exact, so a lamp keeps its real height above the sea, and its foot follows the ground.
2. **Seen or not.** A light carries as far as the list says for that colour in clear weather. It must stand above the horizon, which is 2.08 nautical miles times the square roots of both heights in metres, added up. And no hill may stand between: some lamps are asked for each picture, so each about once a second.
3. **Colour.** The bearing from the boat to the light tells the sector. In the gaps between the sectors there is no light.
4. **Rhythm.** Light and dark follow the list, in real seconds, also when the clock of the trip runs faster.
5. **How bright.** By the distance and by how much of the light a mile of air lets through (0.74), as the eye takes it: ten times the light looks one step brighter.

## How the picture is drawn

1. **Sky.** Two small tables say how much light comes through the air and how much is scattered many times. From these the graphics card draws the whole sky into round pictures, one without clouds and one with them. The clouds have depth: for each direction the light is followed through the layer. Only a twentieth of that picture is renewed each time. Dome, water, haze and the light on the boats all read from these pictures.
2. **Water.** The twenty waves of the engine give the shape, as high as the forecast says. Where their tops are sharp enough they break and leave foam, which dissolves in some seconds. How much of the sea is white follows the wind (Monahan and O'Muircheartaigh, 1980). On top lie two patches of small waves, each the sum of some ten thousand, worked out anew for each picture with a fast Fourier transform on the graphics card. How steep they are follows the wind. Boats, land and houses are drawn once more as seen from under the surface, in half the size, and the sea breaks that picture with its waves.
3. **Tide.** The sea stays at height 0 of the picture. What goes up and down is the land with all that stands on it: by mean high water, where the coast line of the chart lies, minus the height of the water now.
4. **Land.** Squares of 3200 m, cut into four again and again near the boat, down to a point every 6 m. Trees are flat drawings that turn to the eye, within 950 m.
5. **Last step.** The picture has the full range of light. Bright places get a glow, and then it is fitted to the screen.
6. **Slow computers.** Below 30 pictures a second something is left out every few seconds: dots, smooth edges, the mirror picture, trees, shadows, the small waves (`EASE` in `main.js`). Phones begin with fewer of them. `?low` in the address tries that, `?plain` the picture for graphics cards without the full range of light.

## The trip

The planner answers `PLANNER.trip()` with one object, and `addon.js` sends it to the page as a message `{ sim3d: 'trip', trip }`:

| Field | Meaning |
|---|---|
| `from`, `to`, `zone` | names of the ports, and the time zone of the start |
| `start`, `t0` | when the forecast begins (milliseconds since 1970), and when the trip starts (hours after that) |
| `plane` | the flat map: `['utm', west, north]` for the detailed chart, or `['around', lat, lon, width, height]` (see `js/plane.js`) |
| `chart` | `{ w, h, cell, depth, world }`: squares of `cell` metres with a depth class. 0 is land, 1 is less than 5 m |
| `weather` | `{ wind, current, gust, wave }`: fields as in `js/engine.js` |
| `boat` | name, length, mast, draft, engine speed, for a motor ship `ship: { type, length, beam, draft, full, height, speed, max, fit }` with type `tanker` or `fishing` (full: her draft with cargo, max: her engine in kW, fit: see `js/ship.js`), `least` (the engine starts when the sails give less, in knots), reefs, polar and how much of it she reaches |
| `routes`, `selected` | each route: `points` (metres), `modes` (0 and 1: wind from port and starboard, 2: engine), `hours`, `nm`, `title`, `color`, `own`, `sailOnly` (never the engine because of weak wind), for a tanker `oil`: what she burns along the way, `[{ to, kind }]` with `to` in metres from the start and kind `gas` or `heavy` |
| `quiet` | circles `{ x, y, r }` where the helmsman may not start the engine |
| `towns` | ports on the chart: `{ x, y, rank }`, for the houses |
| `marks` | lights, buoys and other marks: `{ x, y, turn, kind, side, colours, top, dir, name, light, more, wide }`. They come from `PLANNER.marks(trip)`, which answers a little later because some may have to be fetched. A light is described in `js/lights.js` |

## Keys

Left and right (or A and D) steer. Space tacks. H: helmsman on or off. E: engine (a motor ship: stop). S: slow. C: camera. P: pause. Plus and minus: time. M: small map. Drag to look around, scroll to come closer, double-click to look straight again.

## Checks

`node tests/sim3d.js` lets six boats sail three trips without graphics: all must arrive, none may run aground, and each must need the time that the planner says, give or take 5 %. `node tests/fleets.js` does the same on 270 trips with winds from every side, `node tests/world.js` out in the world, and `node tests/open.js` in Edge or Chrome with the weather of the day.

`node tests/tide.js` compares the water level with Kartverket's tables for eight places, and checks the service's answers and some other seas. `node tests/heaven.js` checks sun and moon against known dates, among them the eclipse of 12 August 2026, and the colours of the sky.

`node tests/ships.js` and `node tests/ship3d.js` check the motor ships: power, speed, turning and stopping against known numbers, trips against the plan, and that nobody runs aground or touches another ship. To look at one alone, open `index.html?ship=tanker` or `?ship=fishing`.

`node tests/lights.js` checks the lights: rhythm, colour from thousands of places, how far they are seen, and that towards a light green stands to starboard of white and red to port.

`node tests/rules.js` asks who keeps clear in cases that everybody at sea knows, and in 200,000 meetings by chance: both ships must always come to the same answer. `node tests/traffic.js` lets the six boats sail among the other ships: all must arrive, no boat may touch a ship, and giving way may cost only a little time.
