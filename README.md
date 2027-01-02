# Sail Route Planner

Plans a trip between any two ports in the world, with the wind, the waves and the current: for a sailboat with your own polar diagram, for an oil tanker, or for a small fishing boat. Between Bergen and Haugesund in Norway it also knows the depths, the bridges and the tide.

**[Open the app in your browser](https://merqoz.github.io/Shippathoptimizer/)**

![Five routes from Stockholm to Mariehamn, with the best one highlighted](docs/any-port.png)

> This is a planning aid. Do not navigate by it. Check the official chart before you sail.

## What it does

- **Any port:** type a name, or click anywhere on a map of the whole world.
- **Draw your own route:** click the corners on the map, or type course and distance. The app works out the time on your line, tacks where the wind is ahead, and goes round land.
- **Your own points:** pull the route line to a place you want to sail by, and choose sail or engine for each stretch.
- **Your own circles:** areas where the engine is on, where it stays off, or where no route may go.
- **Weather on the map:** wind, gusts, waves and current in colours, with moving streaks and arrows.
- **Sea marks:** lights with their coloured sectors, buoys, beacons and perches, with the symbols of a sea chart and visible from far out. Point at one to see what it is. Click a light to see from where it looks white, red or green.
- **Timeline:** the whole forecast hour by hour. Drag it, and the boat and the weather on the map follow.
- **Start now:** up to six different routes, with the best one highlighted.
- **Best time:** compares every start hour in the next 24 hours.
- **Night stops:** finds the best start time in the whole forecast, and a harbour to sleep in on the way.
- **Signs on the map:** where the engine goes on and off, and where to take a reef or half the foresail.
- **Your boat:** photo, draft, mast height and polar. It reads a polar from a CSV file or from a picture of the graph.
- **Kinds of boat:** sailboat, oil tanker or fishing boat. For the two motor ships the app works out the engine power, and tells what current, wind and waves do to the time, the energy and the fuel of the trip. Choose a size, loaded or empty, or type in your own ship.
- **Wind on a ship:** how hard the wind pushes her back or on and sideways, how far she drifts, and what it does to her speed, hour by hour.
- **Oil of a tanker:** heavy oil in open water, gas oil near land, in tonnes and barrels, with signs on the map where she changes.
- **How sure:** checks each trip against 30 versions of the forecast.
- **Sail in 3D:** a simulator where you sail the trip in real time, in the wind and waves of the forecast. Five ghost boats sail the five routes beside you. Steer yourself, or let the helmsman do it.
- **Water level in 3D:** how high the sea stands now, in metres above the zero of the chart, with the next high and low water. The sea falls and rises along the shore. In Norway it is Kartverket's forecast, elsewhere it is worked out from the nearest tide stations.
- **Lights at night in 3D:** lighthouses, lanterns and buoys stand where they really stand. In the dark each blinks in its own rhythm, in the colour that it has from where your boat is.
- **Other ships in 3D:** car ferries on their real lines, cargo ships, fishing boats and small boats. A card tells who keeps clear, which rule says so, and what to do.

![Your sailboat in a fresh breeze in front of a cargo ship. A card says that she keeps clear of you, and why](docs/simulator.jpg)

![Four tankers leave Haugesund side by side: yours, the grey one that has a calm day without current, and one on each of the other routes](docs/tanker-start.jpg)

![The oil tanker in 33 knots of wind. A card tells how much energy the engine has given so far, how hard the wind pushes her, and how she stands against the same ship on a calm day](docs/tanker.jpg)

![The same tanker without cargo: she lies four metres higher, shows her red paint, and the wind pushes her harder](docs/tanker-empty.jpg)

![A trip of the oil tanker from Haugesund to Bergen. The quickest start saves 36 minutes and 3.0 MWh against the slowest, and a table tells what current, wind and waves do to time, energy and oil](docs/tanker-plan.png)

![The fishing boat in rough water, with a man at the net hauler](docs/fishing.jpg)

![The boats lie still in Bergen. Houses stand on the slopes where the town really is, and a card shows that the water is 1.42 m above the zero of the chart and still rising](docs/bergen.jpg)

![The same rock at low water and at high water: brown seaweed and grey barnacles come out of the sea, and a black edge marks high water](docs/tide.jpg)

![Leaving Haugesund at night in the simulator: three lights gleam green, red and white on the water, and signs tell the colour, rhythm and distance of each](docs/night.jpg)

![The map with the symbols of a sea chart. The light Ryvarden was clicked: its white, red and green sectors cover the water, and a card tells what it does](docs/marks.png)

![Drawing a route by hand: four corners on the map from Haugesund to the west of Austevoll, and a line to the pointer with its course and distance](docs/draw.png)

![A route by two own points: a stop of an hour in Mosterhamn, and the engine on to the next point. The timeline below shows the wind, the waves, the current and the sails hour by hour](docs/own-points.png)

![Three circles on the map: one where the engine is on, one where it stays off, and one that keeps the routes out](docs/circles.png)

![A trip from Bergen to Haugesund with a night in Klokkarvik](docs/night-stops.png)

Outside the frame between Bergen and Haugesund the app knows only the coast. It keeps away from land, but not from shallows, rocks and bridges, and it leaves out the tidal stream. The simulator shows the water level there too.

The full guide is in [README.txt](README.txt).

## The simulator

Plan a trip and press **Sail in 3D** on the map. The arrow keys turn the wheel, Space tacks, and H gives the wheel to the helmsman. He follows the route, comes softly back to it when he is off, tacks when the wind is ahead, and keeps away from shallow water. The five ghosts have the same helmsman. The clock runs from as fast as in nature to 300 times faster.

Other ships are at sea too, made up but on real ferry lines and in real fairways. When you and a ship come too close, a card tells who keeps clear, by which rule, and what to do. The ships, the ghosts and the helmsman all follow the same rules: the international ones (COLREG), and in Norway rule 44, by which small boats keep clear of ferries and other bigger ships in narrow water.

The lights and marks come from the same lists as on the map. A light is seen no further than it carries in clear weather, only when it stands above the horizon, and not through a hill. Its colour is that of the sector the boat is in, from the list of lights. When you head for a light with sectors and see red or green, the sign tells to which side the white one lies. 

The water level comes from tide stations: 3,596 in the world, and Kartverket's tide zones between Bergen and Haugesund. In eight places in Norway it was at most about 3 cm from Kartverket's own tables. Wind and air pressure move the sea too. In Norway, and with internet, the simulator asks Kartverket for the forecast that has this in it. In the picture the sea stays where it is, and the land with all that stands on it goes up and down.

Sun, moon, stars and planets stand where they really are. Between Bergen and Haugesund hills, woods and towns are where they are in nature, in squares of 50 m. Elsewhere the hills come from the internet and the woods are made up. Single trees and houses are made up everywhere, and so are the clouds.

It is an add-on in a folder of its own, [app/addons/sim3d](app/addons/sim3d/README.md), and the planner works without it. Inside there are two parts that do not mix: an engine without graphics, which knows the wind, the waves and how the boats move, and a 3D view with [three.js](https://threejs.org), which draws what the engine says. It is for fun and practice, not for navigation.

![The parts of the project: the planner, the simulator with its helmsman, engine, other ships and 3D view, and what can come later](docs/plan.png)

## The motor ships

The engine gives the same power all the way, and [ship.js](app/js/ship.js) works out how fast that drives the ship, hour by hour: against the water (the tanker by the method of Holtrop and Mennen), the wind (W. Blendermann's wind tunnel numbers for loaded tankers, empty tankers and fishing boats), and the waves (STAWAVE-1 for the tanker, Kreitner's formula for the small boat). The current carries her along. The same sum runs in the planner and, second by second, in the simulator, where the mass of the ship, her slow turning and her pilot come on top.

**Wind.** A ship has no sails, but her hull and house stand in the wind. It holds her back from ahead and pushes her on a little from behind. From the side it makes her drift and turns her bow, so she points a little into the wind and holds some rudder. All of that is in the calculation and in the choice of route. An empty tanker lies higher, and the wind pushes her sideways with half as much again. The fishing boat also has limits for the weather, like the sailboat: 30 knots of wind, gusts of 42 and waves of 3 m, unless you change them. In bad weather she therefore keeps behind the islands.

**Oil.** In open water the tanker burns heavy oil, which is what is left when crude oil is refined, and near land gas oil. [oil.js](app/js/oil.js) works out where she changes. You choose where open water begins, and whether she has a scrubber. Without one she burns gas oil in the emission control areas too.

![A trip of the tanker from Rotterdam to Bergen on 2 January 2027. Signs on the route tell where she changes to heavy oil and back to gas oil, the bar under the map shows the same by the hour, and on the right a small picture tells how hard the wind pushes her](docs/oil.png)

| | Oil tanker | Fishing boat |
|---|---|---|
| Size | 183 m long, 32.2 m wide, 11 m deep | 14.9 m long, 5.2 m wide, 2.4 m deep |
| Speed on a calm day | 13 knots | 9 knots |
| Engine power for that | 4.3 of 9.5 MW | 173 of 350 kW |
| What she burns | 23.3 t of heavy oil a day | 47 l an hour |

There are larger and smaller ships to choose from, and you can type in your own: what she burns a day is enough for the app to fit itself to her.

**How good is it?** For each of the five tankers the app is fitted to one number of the Baltic Exchange's standard ships: what she burns loaded at 13 knots. They publish three more for each: loaded at 11 knots, empty at 12 and at 11. The app comes within 6 % of those on average, and the worst one is 19 % off. Those ships have no scrubber, and its pumps take a little more oil, which the app leaves out.

An example on the sample day: from Haugesund to Bergen the tanker needs 5 h 11 min and 25.7 MWh on a calm day. Started at 08:00, with the tide, she needs 4 h 47 min and 23.7 MWh. Started at 12:00 it is 36 minutes more.

## Two ways to use it

**In the browser.** Open the link above. The page gets new weather about every three hours. Your boat and your polars are only saved in your own browser.

**On a Windows PC.** Click the green **Code** button, then **Download ZIP**. Right-click the zip file, choose **Extract all**, and double-click `Start.bat`. It gets the newest weather each time you start it. Nothing is installed.

## How the web page gets its weather

Everything runs at GitHub, so your PC can be off. [page.yml](.github/workflows/page.yml) gets the detailed forecast with the same script as on a PC, cuts the forecast for the whole world into pieces with [wind.py](.github/wind.py), checks that the app can read them, and puts the page online. If there is no new forecast, the page keeps the one it has. Then [next.yml](.github/workflows/next.yml) waits three hours and starts it again.

Two things must be switched on once, under **Settings**:

1. **Pages**: set **Source** to GitHub Actions.
2. **Environments**, **three-hours**: choose **Wait timer**, write 180, and save.

- What happened the last time: [log.txt](https://merqoz.github.io/Shippathoptimizer/data/log.txt)
- To get new weather at once: **Actions**, **Web page**, **Run workflow**
- The updates stop when nothing in the repository has changed for 60 days. Start them again in the same way.
- GitHub's own clock is only the reserve, because it often starts hours late.

## The map of the world

It is made by [world.yml](.github/workflows/world.yml), which runs only when something in the folder `world` changes, or by hand. The result is a branch of its own, `world-map`, so that the code stays small. The page and the PC version both read the pieces from the web page.

The heights of the land for the simulator are made in the same way by [heights.yml](.github/workflows/heights.yml), on the branch `land-heights`, and the ferry lines of Europe by [ferries.yml](.github/workflows/ferries.yml), on the branch `ferry-lines`.

## The sea marks

[marks.yml](.github/workflows/marks.yml) gets them: for Norway from the list of the Norwegian Coastal Administration (Kystverket), with the sectors, rhythm, height and range of each light, and for the rest of the world from OpenStreetMap. It cuts them into squares on the branch `sea-marks`, and [page.yml](.github/workflows/page.yml) puts these on the web page. The squares between Stavanger and Bergen also come with the app, so they are there without the internet. To renew them: **Actions**, **Sea marks**, **Run workflow**.

## The files

| Folder or file | What is in it |
|---|---|
| `app/index.html`, `app/js` | The app. `engine.js` is the route calculation, `region.js` makes the chart and the weather for a trip out in the world, `sky.js` paints the weather on the map and `timeline.js` the timeline. |
| `app/data/places.js` | Main fairways, bridges and narrow sounds between Bergen and Haugesund |
| `app/data/ports.js`, `app/data/world.js` | Ports, names, and the coarse coast of the whole world |
| `app/data/chart.js` | Depths in squares of 25 m |
| `app/data/marks.js`, `app/js/marks.js`, `app/js/lights.js` | The sea marks between Stavanger and Bergen, how they are fetched and drawn, and what a light does and shows from where |
| `app/js/ship.js`, `app/js/oil.js`, `app/js/boatdraw.js` | The tanker and the fishing boat: what holds them back, what the engine burns, where it burns heavy oil, and how they look on the map |
| `app/addons/sim3d` | The simulator, with [its own guide](app/addons/sim3d/README.md) |
| `app/start.ps1`, `app/fetch.cs` | Get the forecast |
| `app/polars` | A polar to use as a template |
| `world` | Makes the map of the world, the list of ports, the sea marks, the heights of the land and the ferry lines |
| `tests` | Checks that run with Node. Nothing to install: `node tests/known.js` |

`known.js` compares the calculation with trips worked out by hand. `agree.js` and `many.js` take longer: they compare the two ways of searching, and try every pair of harbours. `sim3d.js` lets six boats sail three trips in the simulator without graphics: all must arrive in about the planned time, and none may run aground. `fleets.js` does the same on 270 trips, with winds from every side, and takes a quarter of an hour. `rules.js` checks who gives way at sea, `traffic.js` lets the six boats sail among the other ships, `ships.js` checks the motor ships: what they burn against published numbers of 15 cases, the wind on them by hand, and the table of a trip against a sum of its own. `oil.js` checks where the tanker may burn heavy oil, and where she changes. `ship3d.js` lets them sail without graphics: turning, stopping, and trips between ports taken at random. `lights.js` checks the rhythm, the colours and the range of the lights against the list of lights, `drawn.js` checks routes that are drawn by hand, and `sailed.js` lets the boats sail such routes.

The others need a downloaded forecast in `app/data`. `forecast.js` checks that the app can read it, `compare.js` compares it with MET Norway's simpler forecast, and `open.js` opens the app in Edge or Chrome, presses **Start now**, and lets the six boats of the simulator sail the whole trip. `world.js` sails trips out in the world with the finished page, and checks that they stay off the land. After each change GitHub also runs `Start.bat` on a Windows PC.

## Data

Depths, coastline and tide table: Kartverket, CC BY 4.0. Wind, waves and current there: MET Norway, CC BY 4.0. Wind, waves and sea currents for the rest of the world: © ECMWF, CC BY 4.0. Sea marks in Norway: Kystverket, NLOD 2.0. Coast, harbours, marinas, ferry lines, and sea marks outside Norway: © OpenStreetMap contributors, ODbL. Towns with a port: UN/LOCODE and GeoNames, CC BY 4.0. Heights of the land: Copernicus DEM GLO-30, © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018, provided under COPERNICUS by the European Union and ESA; all rights reserved. More in [licences.txt](app/licences.txt).
