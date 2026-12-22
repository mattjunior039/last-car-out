# Way Out

Pick a town, watch everyone try to leave at once, light a wildfire, and find the changes that get people out.

**[Open the live page](https://mattjunior039.github.io/way-out/)**

It runs entirely in the browser. There is nothing to install and no server to keep up.

## Run it

```bash
python3 -m http.server 8777
```

Then open http://localhost:8777. Tests need Node 22 or newer: `npm test`.

## How it works

1. **Roads.** `osm.js` turns OpenStreetMap roads into one-way links between junctions. Main roads that cross the edge of the map are the ways out.
2. **Traffic.** `sim.js` gives each link room for a limited number of cars and lets a limited number out per hour. When a road fills up, the one behind it stops too. Drivers re-choose the quickest open road every two minutes.
3. **Fire.** An oval that grows with the wind. A road it reaches is shut to new cars for an hour.
4. **Fixes.** `fixes.js` lists changes based on where the jam forms: turn all lanes outbound, add a lane, open a short link, take fewer cars, leave in two waves. Each runs three times against the same three random starts. A gain only counts if all three agree. Road changes also show how many fewer cars would do as much good.
5. **The full plan.** Adds the most useful same-day change, then the next most useful given that one, for up to four. One main road always stays open for fire engines. Then it runs the plan again on worse days: more cars, slower roads, a faster fire, a wind shift, and the busiest way out blocked.

## Is it right?

We compared it with the federal record of the 2018 evacuation of Paradise. [What matched and what did not](docs/paradise-check.html).

## Limits

For planning ahead only. In an emergency, follow official orders. Car counts, lane capacities and how long fire shuts a road are assumptions. Fire ignores terrain, embers and firefighters. Suggested links ignore houses, walls and cliffs.

## Built with

- Plain JavaScript, Canvas and Web Workers. No libraries.
- Roads © OpenStreetMap contributors (ODbL), through the Overpass and Nominatim services. Town populations from Wikidata when the map has none.
- NIST Technical Note 2252 for the Paradise record.
- The Overpass typeface.
- Claude Code helped write the code, tests and text.
