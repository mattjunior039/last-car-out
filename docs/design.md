# Last Car Out: design

**What it is.** A website. Pick a town, watch everyone try to leave at once, light a fire, and get the changes that help most.

**Who it is for.** Residents, councils and fire-safe groups planning ahead. It is not live emergency advice, and the page says so.

**Must do**
- Any town with OpenStreetMap roads, plus Paradise and Pacific Palisades saved so the demo never depends on a server.
- Thousands of cars moving on the real map. Fire spreads with the wind and closes roads.
- Try many fixes and rank them by fewer cars met by fire, then by minutes saved.
- Stack the best same-day changes into one plan, never turn every road outbound, and test the plan on other days and on slower departures.
- Check the Paradise run against NIST Technical Note 2252 and show the misses as well as the hits.

**Will not do.** Live fire feeds, turn-by-turn routes, accounts, a server.

**Approaches considered**
- Everything in the browser (chosen): judges can open a link, nothing to host, runs take under a second.
- Python server with SUMO: more detailed traffic, but hosting and set-up put the deadline at risk.
- Precomputed videos of a few towns: safest, but nobody could try their own town.

**Model.** Each road segment holds a limited number of cars and lets a limited number out per hour, so jams form and spill back. Drivers re-choose the quickest open route every two minutes. Fire grows as an ellipse. Car counts and road capacities are assumptions, and the page lists them.
