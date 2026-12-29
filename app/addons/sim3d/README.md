# Sail simulator

Sails the routes of the planner in real time: your boat and five ghosts, one on each route, among other ships that follow the rules at sea. You can steer yourself, or let the helmsman do it.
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
- `helm.js` the helmsman: follows a route, steers softly back when he is off, tacks when the wind is ahead, keeps away from shallow water, keeps clear of other ships when the rules say so, and starts the engine when there is hardly any wind, or no room to tack.
- `way.js` the shortest way by water back to the route, round islands and shallows. The helmsman asks for it when he cannot steer straight back.
- `rules.js` who keeps clear when two ships meet (COLREG rules 9 and 12 to 18, and rule 44 in Norway), and which course is clear. One question, one answer: it remembers nothing.
- `traffic.js` the other ships: their lanes, how they turn and stop, who meets whom, and how they keep clear. It tells each of the six boats about the ships that matter in `boat.meets`.
- `fleet.js` all boats and the clock. `fleet.ships(true, lines, norway)` puts the other ships to sea.

### view/

`air.js` light, sky and haze. `sea.js` water. `land.js` coast and hills. `yacht.js` the boat model. `marks.js` wakes, buoys and streaks in the wind. `ships.js` the other ships, built out of plates and boxes, with their lights in the dark. `camera.js` where you look from. `chart.js` the small map.

### data/

- `heights.js` heights of the land between Bergen and Haugesund, squares of 50 m, from Copernicus DEM GLO-30. Made on GitHub by `world/heights.py`. Elsewhere the hills are made up from the coast line.
- `ferries.js` ferry lines of Europe, © OpenStreetMap contributors. Made on GitHub by `world/ferries.py`. Elsewhere there are no ferries, only the other ships.
- `sample.js` five routes from Haugesund to Bergen, for opening `index.html` on its own.

## How the other ships find their way

1. **Lanes.** Ferries sail on their real lines. Cargo ships and others follow a fairway from one edge of the chart to another, past the start and the finish, found by a search that likes the middle of the water. Some cross the route over open water, and small boats go to and fro beside it. Each lane has two sides, because ships keep to the right.
2. **Look-out.** Every second each ship asks how close she and each other ship will come if both go straight on. When that is too close, `rules.js` says who keeps clear, and that stays so until they are well past.
3. **Keeping clear.** The one who must tries courses to both sides, and lower speeds, and takes the one that costs least: rather to starboard, not in front of the other one, and early, because a big ship turns slowly. Two ships in the same lane that are nearly as fast as each other do not overtake: the one behind keeps so far back that she can stop.
4. **Holding on.** The other one holds her course and speed. When nothing happens, she sounds five short blasts and acts herself.

The helmsman of the six boats does the same, with the courses that a sailing boat can sail. When you steer, his choice is the advice on the card.

## The trip

The planner answers `PLANNER.trip()` with one object, and `addon.js` sends it to the page as a message `{ sim3d: 'trip', trip }`:

| Field | Meaning |
|---|---|
| `from`, `to`, `zone` | names of the ports, and the time zone of the start |
| `start`, `t0` | when the forecast begins (milliseconds since 1970), and when the trip starts (hours after that) |
| `plane` | the flat map: `['utm', west, north]` for the detailed chart, or `['around', lat, lon, width, height]` (see `js/plane.js`) |
| `chart` | `{ w, h, cell, depth, world }`: squares of `cell` metres with a depth class. 0 is land, 1 is less than 5 m |
| `weather` | `{ wind, current, gust, wave }`: fields as in `js/engine.js` |
| `boat` | name, length, mast, draft, engine speed, `least` (the engine starts when the sails give less, in knots), reefs, polar and how much of it she reaches |
| `routes`, `selected` | each route: `points` (metres), `modes` (0 and 1: wind from port and starboard, 2: engine), `hours`, `nm`, `title`, `color`, `own`, `sailOnly` (never the engine because of weak wind) |
| `quiet` | circles `{ x, y, r }` where the helmsman may not start the engine |

## Keys

Left and right (or A and D) steer. Space tacks. H: helmsman on or off. E: engine. S: slow. C: camera. P: pause. Plus and minus: time. M: small map. Drag to look around, scroll to come closer, double-click to look straight again.

## Checks

`node tests/sim3d.js` lets six boats sail three trips without graphics: all must arrive, none may run aground, and each must need the time that the planner says, give or take 5 %. `node tests/fleets.js` does the same on 270 trips with winds from every side, `node tests/world.js` out in the world, and `node tests/open.js` in Edge or Chrome with the weather of the day.

`node tests/rules.js` asks who keeps clear in cases that everybody at sea knows, and in 200,000 meetings by chance: both ships must always come to the same answer. `node tests/traffic.js` lets the six boats sail among the other ships: all must arrive, no boat may touch a ship, and giving way may cost only a little time.
