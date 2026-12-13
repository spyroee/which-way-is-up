// How the water leaves a failing embankment dam: empirical breach equations from real failures.
//   Peak outflow       Qp = 0.607 V^0.295 H^1.24          (Froehlich 1995)
//   Breach formation   tf = 63.2 sqrt(V / (g H^2))        (Froehlich 2008)
// V = released volume in m3, H = water height above the breach bottom in m.
// The hydrograph is a triangle: it rises for tf (at most half of its length) and holds exactly V.

export function breach(V, H) {
  const peak = 0.607 * Math.pow(V, 0.295) * Math.pow(H, 1.24);
  const length = 2 * V / peak;
  const rise = Math.min(63.2 * Math.sqrt(V / (9.81 * H * H)), length / 2);
  return {
    peak, rise, length, volume: V,
    q(t) { return t <= 0 || t >= length ? 0 : t < rise ? peak * t / rise : peak * (length - t) / (length - rise); },
  };
}
