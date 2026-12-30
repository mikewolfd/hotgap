import { STATE_CODES } from "@hotgap/core";
import { expect, it } from "vitest";
import { coverageShape, TILE_ORDER, TILES, tileNeighbor } from "./tiles.js";

it("places all 50 states and DC once on the 12 by 8 grid in reading order", () => {
  expect(TILE_ORDER).toHaveLength(51);
  expect([...TILE_ORDER].sort()).toEqual([...STATE_CODES].sort());
  const cells = TILE_ORDER.map(code => {
    const [row, col] = TILES[code];
    expect(row >= 1 && row <= 8).toBe(true);
    expect(col >= 1 && col <= 12).toBe(true);
    return row * 12 + col;
  });
  expect(cells).toEqual([...new Set(cells)].sort((a, b) => a - b));
});

it("moves across row breaks and vertically past holes, without wrapping at the edges", () => {
  for (const [i, code] of TILE_ORDER.entries()) {
    expect(tileNeighbor(code, "Home")).toBe("AK");
    expect(tileNeighbor(code, "End")).toBe("FL");
    expect(tileNeighbor(code, "ArrowLeft")).toBe(TILE_ORDER[i - 1] ?? null);
    expect(tileNeighbor(code, "ArrowRight")).toBe(TILE_ORDER[i + 1] ?? null);
    const column = TILE_ORDER.filter(other => TILES[other][1] === TILES[code][1]);
    expect(tileNeighbor(code, "ArrowUp")).toBe(column[column.indexOf(code) - 1] ?? null);
    expect(tileNeighbor(code, "ArrowDown")).toBe(column[column.indexOf(code) + 1] ?? null);
  }
  expect(tileNeighbor("WA", "ArrowUp")).toBe("AK");
  expect(tileNeighbor("ID", "ArrowUp")).toBeNull();
  expect(tileNeighbor("DC", "Enter")).toBeNull();
  expect(tileNeighbor("XX", "Home")).toBeNull();
});

it("draws coverage and gaps at annual pay coordinates, independently of dollar valuations", () => {
  const band = (from: number, through: number) => ({ from, through });
  const c = { expanded: false, adults: [band(0, 4000)], kids: [band(0, 56000)], basic: [], gaps: [band(5000, 26000)] };
  const svg = coverageShape(c, 100000, true, 0, 0, 100, 100);
  expect(svg).toContain('x="5" y="6" width="21"');
  expect(svg).toContain('width="56"');
  expect(svg).toContain('fill="var(--bm-drop)"');
  expect(coverageShape(c, 100000, false)).not.toContain("--bm-compare");
});
