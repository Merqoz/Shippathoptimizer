# Sail Route Planner

Plans a sailing trip on the Norwegian coast between Bergen and Haugesund. It uses the depths from Kartverket, the wind and current from MET Norway, and the polar diagram of your own boat.

**[Open the app in your browser](https://merqoz.github.io/Shippathoptimizer/)**

![A trip from Bergen to Haugesund with a night in Klokkarvik](docs/night-stops.png)

> This is a planning aid. Do not navigate by it. Check the official chart before you sail.

## What it does

- **Start now:** up to six different routes, with the best one highlighted.
- **Best time:** compares every start hour in the next 24 hours.
- **Night stops:** finds the best start time in the whole forecast, and a harbour to sleep in on the way.
- **Signs on the map:** where the engine goes on and off, and where to take a reef or half the foresail.
- **Your boat:** photo, draft, mast height and polar. It reads a polar from a CSV file or from a picture of the graph.
- **How sure:** checks each trip against 30 versions of the forecast.

The full guide is in [README.txt](README.txt).

## Two ways to use it

**In the browser.** Open the link above. The page gets new weather about every three hours. Your boat and your polars are only saved in your own browser.

**On a Windows PC.** Click the green **Code** button, then **Download ZIP**. Right-click the zip file, choose **Extract all**, and double-click `Start.bat`. It gets the newest weather each time you start it. Nothing is installed.

## How the web page gets its weather

Everything runs at GitHub, so your PC can be off. [page.yml](.github/workflows/page.yml) gets the forecast with the same script as on a PC, checks that the app can read it, and puts the page online. If there is no new forecast, the page keeps the one it has. Then [next.yml](.github/workflows/next.yml) waits three hours and starts it again.

Two things must be switched on once, under **Settings**:

1. **Pages**: set **Source** to GitHub Actions.
2. **Environments**, **three-hours**: choose **Wait timer**, write 180, and save.

- What happened the last time: [log.txt](https://merqoz.github.io/Shippathoptimizer/data/log.txt)
- To get new weather at once: **Actions**, **Web page**, **Run workflow**
- The updates stop when nothing in the repository has changed for 60 days. Start them again in the same way.
- GitHub's own clock is only the reserve, because it often starts hours late.

## The files

| Folder or file | What is in it |
|---|---|
| `app/index.html`, `app/js` | The app. `engine.js` is the route calculation. |
| `app/data/places.js` | Harbours, main fairways, bridges and narrow sounds. Edit this to add a harbour. |
| `app/data/chart.js` | Depths in squares of 25 m |
| `app/start.ps1`, `app/fetch.cs` | Get the forecast |
| `app/polars` | A polar to use as a template |
| `tests` | Checks that run with Node. Nothing to install: `node tests/known.js` |

`known.js` compares the calculation with trips worked out by hand. `agree.js` and `many.js` take longer: they compare the two ways of searching, and try every pair of harbours.

The others need a downloaded forecast in `app/data`. `forecast.js` checks that the app can read it, `compare.js` compares it with MET Norway's simpler forecast, and `open.js` opens the app in Edge or Chrome and presses **Start now**. After each change GitHub also runs `Start.bat` on a Windows PC.

## Data

Depths, coastline and tide table: Kartverket, CC BY 4.0. Wind, waves and current: MET Norway, CC BY 4.0. Coastline outside the chart: © OpenStreetMap contributors, ODbL. More in [licences.txt](app/licences.txt).
