# Last Car Out: build plan

Spec: [design.md](design.md). No dependencies, no build step. Tests: `npm test`.

| Step | Files | Proof it works |
|---|---|---|
| 1. Traffic engine | `osm.js` `buildNetwork(osm,{bbox,polygon})`, `sim.js` `simulate(net,scenario)` | one lane at 900 cars/h empties 900 cars in 1 h; every car is accounted for |
| 2. Fire and fixes | `sim.js` `fireArrival`, `fixes.js` `candidates(net,scenario,base)`, `compare` | fire is fastest downwind; an extra lane is found when it is the answer |
| 3. Live map | `index.html`, `style.css`, `app.js`, `worker.js` | plays Paradise and a searched town in the browser |
| 4. Paradise check | `docs/paradise-check.html` | each NIST fact beside the model's answer |

Likely to go wrong for a real person: town not found, map server down, town with no way out, fire placed on the only exit, huge city.
