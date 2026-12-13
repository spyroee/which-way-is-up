// Derna terrain from the open Terrain Tiles on AWS (SRTM / EU-DEM), already downloaded to <dir>/dem12.
import { readFileSync } from 'node:fs'; import { readPng } from './png.mjs';
import { project, metresPerPixel, terrarium } from '../js/terrain.js';
export const Z = 12, X0 = 2303, Y0 = 1651, TX = 4, TY = 5, DAM = [32.6594, 22.5771];
export function ground(dir) {
  const nx = TX * 256, ny = TY * 256, z = new Float32Array(nx * ny);
  for (let b = 0; b < TY; b++) for (let a = 0; a < TX; a++) {
    const p = readPng(readFileSync(`${dir}/dem12/12_${X0 + a}_${Y0 + b}.png`));
    for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) { const i = (y * 256 + x) * p.bpp; z[(b * 256 + y) * nx + a * 256 + x] = terrarium(p.data[i], p.data[i + 1], p.data[i + 2]); }
  }
  return { nx, ny, dx: metresPerPixel(32.71, Z), z };
}
export const cellOf = (la, lo) => { const [a, b] = project(la, lo, Z); return [a - X0 * 256, b - Y0 * 256]; };
