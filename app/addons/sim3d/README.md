# Sail simulator

Sails the routes of the planner in real time: your boat and five ghosts, one on each route. You can steer yourself, or let the helmsman do it.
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
- `helm.js` the helmsman: follows a route, steers softly back when he is off, tacks when the wind is ahead, keeps away from shallow water, and starts the engine when there is hardly any wind.
- `way.js` the shortest way by water back to the route, round islands and shallows. The helmsman asks for it when he cannot steer straight back.
- `fleet.js` all boats and the clock.

### view/

`air.js` light, sky and haze. `sea.js` water. `land.js` coast and hills. `yacht.js` the boat model. `marks.js` wakes, buoys and streaks in the wind. `camera.js` where you look from. `chart.js` the small map.

### data/

- `heights.js` heights of the land between Bergen and Haugesund, squares of 50 m, from Copernicus DEM GLO-30. Made on GitHub by `world/heights.py`. Elsewhere the hills are made up from the coast line.
- `sample.js` five routes from Haugesund to Bergen, for opening `index.html` on its own.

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

Left and right (or A and D) steer. Space tacks. H: helmsman on or off. E: engine. C: camera. P: pause. Plus and minus: time. M: small map. Drag to look around, scroll to come closer, double-click to look straight again.

## Checks

`node tests/sim3d.js` lets six boats sail three trips without graphics: all must arrive, none may run aground, and each must need the time that the planner says, give or take 5 %. `node tests/fleets.js` does the same on 270 trips with winds from every side, `node tests/world.js` out in the world, and `node tests/open.js` in Edge or Chrome with the weather of the day.
