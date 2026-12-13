# Which Way Is Up

**If the dam above your street broke tonight, which way would you run, and when would it be too late?**

**[Try it live](https://spyroee.github.io/which-way-is-up/)** · **[Watch the 2-minute demo](https://youtu.be/W0O7gTg-kAk)**

Which Way Is Up breaks a dam in your browser and answers for one door at a time: one direction and one deadline. It works for any of 41,135 dams, needs no server of its own, and prints a card you can tape to the floor by the door.

![Derna, 41 minutes after the dam breaks. Blue is water. Red homes are dry, but it is already too late to walk out of them.](docs/shadow.jpg)

*Derna, 41 minutes after the upper dam breaks, in the simulation. 44 homes are under water. 964 more are still dry, but nobody can walk out of them any more.*

Built for Blind Spot, 12–13 December 2026. Key phrase: **"After the headlines."**

## The problem that left the news

In September 2023 two dams above Derna, Libya broke in the night. The flood caused more than 5,000 casualties, and thousands more people went missing ([Armon et al. 2025](https://pmc.ncbi.nlm.nih.gov/articles/PMC11952095/)). The water took about half an hour to reach the city, and there was no automatic alarm ([Annunziato et al. 2024, EU Joint Research Centre](https://civil-protection-knowledge-network.europa.eu/system/files/2024-12/modelling-and-validation-of-the-derna-dam-break-event.pdf)).

The cameras left. The problem didn't:

- **Many people live below old dams.** By 2050 most people on Earth will live downstream of large dams built in the last century ([UN University, 2021](https://unu.edu/press-release/ageing-dams-pose-growing-threat)).
- **Minutes decide who lives.** In a US study of past floods, the suggested death rate for a medium-severity flood is 15 % with no warning. With 15 to 60 minutes of warning it is 2 to 4 % ([Graham 1999](https://damfailures.org/sites/default/files/wp-pdf/DSO-99-06.pdf)).
- **A warning only helps if you know where to go.** In our Derna simulation half the flooded homes were within 200 m of dry ground. But from one home beside the valley, only 6 of 36 directions got out, and those 6 led almost *towards* the noise.

## What it does

1. **Derna, one home.** A label shows where the roar is coming from. You pick a direction to run, and then see how all 36 directions would have ended.
2. **The shadow.** Ahead of the water runs a red area: homes that are still dry, but already too late to leave on foot. In this simulation it covers more than 20 times as many homes as the water does at the worst second.
3. **The siren.** Drag it along the timeline and see how many homes get out. In this simulation any siren in the first 25 minutes gets everyone out, if they know the way.
4. **Any dam on Earth.** Pick one of 41,135 dams. Your own computer loads the ground, simulates the flood and works out every escape.
5. **The floor card.** Click a door and print one A4 page in one of 8 languages. Turn it until N points north and tape it down. The arrow then points to the way out with no phone, signal or power.

## Who else works on this

We searched on 12 and 13 December 2026 for dam-break tools, evacuation maps, apps that give a direction per house, and methods for the latest time to leave.

| Who | What it does | What is missing for one family |
|---|---|---|
| [DSS-WISE Web](https://dsswiseweb-beta.ncche.olemiss.edu/about) (University of Mississippi) | Free dam-break flood modelling on the web | Needs an account. Made for US engineers and agencies |
| [HEC-LifeSim](https://www.usbr.gov/damsafety/risk/BestPractices/Chapters/C1-ConsequencesOfDamOrLeveeFailure.pdf) (US Army Corps of Engineers) | Simulates evacuation and estimates deaths | Desktop software for analysts |
| [California](https://fmds.water.ca.gov/maps/damim), [Utah](https://wwa.colorado.edu/resources/utah-hazard-planning-dashboard/utah-dam-failure-flood-maps), [Honolulu](https://www.honolulu.gov/dem/dam/) | Public maps for their own dams | Only their own dams |
| [Beat the Wave](https://www.oregon.gov/dogami/tsuclearinghouse/Pages/beatthewave.aspx) (Oregon), [Pedestrian Evacuation Analyst](https://www.usgs.gov/software/pedestrian-evacuation-analyst-tool) (USGS) | How fast you must walk to reach safety. The closest idea to ours | Beat the Wave is for tsunamis on one coast. The USGS tool needs ArcGIS |
| [FastFlood](https://fastflood.org/) | Very fast flood simulation online | We found nothing about dams or evacuation on the pages we read |

We found no public tool that takes any dam in the world and tells one front door which way to go and by when. We may have missed one. If you know it, please open an issue.

## How it works

No libraries, no build step, no API keys. About 950 long lines of JavaScript in `js/`.

1. **Ground.** 16 open elevation tiles around the dam. The code follows the river down from the dam and removes false walls that radar maps leave across valleys (`js/terrain.js`).
2. **Breach.** Peak flow from Froehlich's 1995 equation, fitted to real dam failures (`js/breach.js`).
3. **Water.** A 2D shallow-water solver: finite volumes, HLL fluxes, hydrostatic reconstruction, Manning friction. Only wet blocks are computed, so it runs in a Web Worker on a normal laptop (`js/solver.js`).
4. **Last call.** This is the core of the project. The search starts from all ground that stays dry and works *backwards* through time:

   `last(x) = min( arrival(x), max over neighbours y of min( last(y), arrival(y) ) − walk(x→y) )`

   For every spot it gives the last second you can leave on foot and still never meet the water. Walking speed depends on slope (Tobler's function) at 60 % of a fit adult's pace. The red shadow is every spot that is dry now but past its last call (`js/escape.js`).
5. **Homes.** Buildings and towns come from OpenStreetMap vector tiles, read by a small decoder of our own (`js/osm.js`).
6. **Picture.** Raw WebGL2. Each light is one mapped building (`js/view.js`).

![One door in Whaley Bridge, England: go north-west, 110 metres, within 5 minutes.](docs/one-door.jpg)

![The floor card in English and Arabic](docs/card.jpg)

## Does it match the real flood?

We compared it with what was published about Derna. Run `node tools/validate.mjs <data dir>` to repeat it.

| | This simulation | Published |
|---|---|---|
| Water reaches the city | 32 min (30 to 37 with other settings) | about 30 min (local reports), 27 min (JRC model) |
| Area of city flooded | 3.4 km² | 3.1 km² (UNOSAT), 3.3 km² (Copernicus), 2.7 km² (JRC model) |
| Buildings reached | 1,809 of 12,371 mapped | 3,087 damaged (UN-Habitat), 2,271 reached (model of Armon et al.) |

Time and area are close. **The number of buildings is too low**, so read our counts of homes as a lower bound.

`npm test` runs 12 checks. They include an exact dam-break solution (0.5 % error in depth), conservation of water, a lake that must stay still, and 300 simulated walkers who leave just before their last call. None of them is caught.

## What it can't do

- **It is not a warning system.** It doesn't know if any dam is in danger.
- **It is not an official plan.** If your town has an evacuation map, use that one.
- **The ground is coarse**, about 30 m per cell. Walls, narrow streets and underpasses are missing. Buildings don't slow the water or block the way.
- **It assumes a bad case.** The dam is full and opens completely in 6 minutes, and dams further down fail too.
- **The arrow is a straight line** to the dry ground you can reach. The real path can bend, so the card also has a small map of it.
- **People are simplified.** One walking speed and 3 minutes to get out of the door. No crowds, rain, darkness or disability.
- **Very large dams are beyond the data** behind the breach equation. The app says so after the run. It also stops after about 45 seconds of computing, so the far end of a very long flood can be missing.
- **Live runs depend on free public servers** for the ground and the buildings. If the building server is down, the water and routes still work but the homes are missing. Many dams have no recorded height, so the app makes a guess, says so, and lets you correct it.
- **The card hasn't been tested with people.** We don't know yet if a family would keep it or follow it. That is the next thing to find out.
- **The translations were written by AI.** No native speaker has checked them yet, so don't hand them out.

## Run it

```
npm start
```

Then open http://localhost:8137. You need Node.js 20 or newer and a browser with WebGL2. There is nothing to install. Any static host works too.

| Command | What it does |
|---|---|
| `npm test` | The 12 checks |
| `node tools/facts.mjs` | Every number in the Derna story |
| `node tools/any-dam.mjs 53.3264 -1.9907 24 1.288 "Toddbrook" out/t.bin.gz` | Any dam without a browser |
| `node tools/film.mjs out/film 30` | Shoots the demo video from the running page |

## How AI was used

We used Claude Code (Anthropic, model Claude Opus 5.5) for nearly everything. From the team's brief and the key phrase it proposed the idea, searched for sources, designed the last-call method, and wrote the code, the tests, the words in the app and this README. It also recorded the demo video with the script in `tools/`. The app itself contains no AI: every number in it comes from physics and a path search you can read.

All code was written during the hackathon. No older code was reused.

## Data and licences

- Code: MIT, see [LICENSE](LICENSE).
- Ground: [Terrain Tiles on AWS](https://registry.opendata.aws/terrain-tiles/) (SRTM, EU-DEM, GMTED and others).
- Buildings and places: © OpenStreetMap contributors, [ODbL](https://www.openstreetmap.org/copyright). `data/derna.bin.gz` contains this data.
- Dams: [Global Dam Watch v1.0](https://doi.org/10.6084/m9.figshare.25988293), CC BY 4.0. `data/dams.json.gz` is a shortened copy.
- Typeface: Overpass, SIL Open Font License, see `fonts/LICENSE-OFL.txt`.
- The Toddbrook (Whaley Bridge) run in the video uses the height, volume and number of people evacuated from [Wikipedia](https://en.wikipedia.org/wiki/Toddbrook_Reservoir). The dam did not fail in 2019. That scene is a what-if. It was computed before filming. A live run takes about 20 to 50 seconds, depending on the dam and the computer.
