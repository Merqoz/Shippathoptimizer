# Sail Route Planner

Plans a sailing trip between any two ports in the world, with the wind, the waves, the current and the polar diagram of your own boat. Between Bergen and Haugesund in Norway it also knows the depths, the bridges and the tide.

**[Open the app in your browser](https://merqoz.github.io/Shippathoptimizer/)**

![Five routes from Stockholm to Mariehamn, with the best one highlighted](docs/any-port.png)

> This is a planning aid. Do not navigate by it. Check the official chart before you sail.

## What it does

- **Any port:** type a name, or click anywhere on a map of the whole world.
- **Your own points:** pull the route line to a place you want to sail by, and choose sail or engine for each stretch.
- **Your own circles:** areas where the engine is on, where it stays off, or where no route may go.
- **Weather on the map:** wind, gusts, waves and current in colours, with moving streaks and arrows.
- **Timeline:** the whole forecast hour by hour. Drag it, and the boat and the weather on the map follow.
- **Start now:** up to six different routes, with the best one highlighted.
- **Best time:** compares every start hour in the next 24 hours.
- **Night stops:** finds the best start time in the whole forecast, and a harbour to sleep in on the way.
- **Signs on the map:** where the engine goes on and off, and where to take a reef or half the foresail.
- **Your boat:** photo, draft, mast height and polar. It reads a polar from a CSV file or from a picture of the graph.
- **How sure:** checks each trip against 30 versions of the forecast.

![A route by two own points: a stop of an hour in Mosterhamn, and the engine on to the next point. The timeline below shows the wind, the waves, the current and the sails hour by hour](docs/own-points.png)

![Three circles on the map: one where the engine is on, one where it stays off, and one that keeps the routes out](docs/circles.png)

![A trip from Bergen to Haugesund with a night in Klokkarvik](docs/night-stops.png)

Outside the frame between Bergen and Haugesund the app knows only the coast. It keeps away from land, but not from shallows, rocks and bridges, and it leaves out the tide.

The full guide is in [README.txt](README.txt).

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

## The files

| Folder or file | What is in it |
|---|---|
| `app/index.html`, `app/js` | The app. `engine.js` is the route calculation, `region.js` makes the chart and the weather for a trip out in the world, `sky.js` paints the weather on the map and `timeline.js` the timeline. |
| `app/data/places.js` | Main fairways, bridges and narrow sounds between Bergen and Haugesund |
| `app/data/ports.js`, `app/data/world.js` | Ports, names, and the coarse coast of the whole world |
| `app/data/chart.js` | Depths in squares of 25 m |
| `app/start.ps1`, `app/fetch.cs` | Get the forecast |
| `app/polars` | A polar to use as a template |
| `world` | Makes the map of the world and the list of ports |
| `tests` | Checks that run with Node. Nothing to install: `node tests/known.js` |

`known.js` compares the calculation with trips worked out by hand. `agree.js` and `many.js` take longer: they compare the two ways of searching, and try every pair of harbours.

The others need a downloaded forecast in `app/data`. `forecast.js` checks that the app can read it, `compare.js` compares it with MET Norway's simpler forecast, and `open.js` opens the app in Edge or Chrome and presses **Start now**. `world.js` sails trips out in the world with the finished page, and checks that they stay off the land. After each change GitHub also runs `Start.bat` on a Windows PC.

## Data

Depths, coastline and tide table: Kartverket, CC BY 4.0. Wind, waves and current there: MET Norway, CC BY 4.0. Wind, waves and sea currents for the rest of the world: © ECMWF, CC BY 4.0. Coast, harbours and marinas: © OpenStreetMap contributors, ODbL. Towns with a port: UN/LOCODE and GeoNames, CC BY 4.0. More in [licences.txt](app/licences.txt).
