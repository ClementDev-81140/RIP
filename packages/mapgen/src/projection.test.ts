import { describe, expect, it } from 'vitest';
import {
  cellCenterMeters,
  createLocalProjection,
  gridBbox,
  metersToGrid,
  type Grid,
} from './projection.ts';

const grid: Grid = { width: 140, height: 140, cellSizeMeters: 25 };
const projection = createLocalProjection({ lat: 44.074, lon: 1.80248 });

describe('projection locale', () => {
  it('place le centre à l’origine et fait l’aller-retour', () => {
    expect(projection.toMeters({ lat: 44.074, lon: 1.80248 })).toEqual({ x: 0, y: 0 });
    const back = projection.toLatLon(projection.toMeters({ lat: 44.08, lon: 1.81 }));
    expect(back.lat).toBeCloseTo(44.08, 10);
    expect(back.lon).toBeCloseTo(1.81, 10);
  });

  it('donne environ 111 km par degré de latitude', () => {
    expect(projection.toMeters({ lat: 45.074, lon: 1.80248 }).y).toBeCloseTo(111_195, -1);
  });

  it('couvre 3,5 km de côté autour du centre', () => {
    const bbox = gridBbox(projection, grid);
    const sw = projection.toMeters({ lat: bbox.south, lon: bbox.west });
    const ne = projection.toMeters({ lat: bbox.north, lon: bbox.east });
    expect(ne.x - sw.x).toBeCloseTo(3500, 6);
    expect(ne.y - sw.y).toBeCloseTo(3500, 6);
  });

  it('convertit les mètres en cellules, ligne 0 au nord', () => {
    expect(metersToGrid(grid, { x: 0, y: 0 })).toEqual({ gx: 70, gy: 70 });
    expect(metersToGrid(grid, { x: -1750, y: 1750 })).toEqual({ gx: 0, gy: 0 });
    expect(metersToGrid(grid, cellCenterMeters(grid, 3, 9))).toEqual({ gx: 3.5, gy: 9.5 });
  });
});
