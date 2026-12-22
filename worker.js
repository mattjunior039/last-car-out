import { simulate } from './sim.js';
let net;
onmessage = ({ data }) => {
  if (data.net) { net = data.net; return; }
  try {
    const result = simulate(net, data.scenario), t = result.trips;
    postMessage({ id: data.id, result }, t ? [t.from.buffer, t.link.buffer, t.time.buffer, t.exposedAt.buffer] : []);
  } catch (e) { postMessage({ id: data.id, error: String(e.message || e) }); }
};
