import { describe, expect, it } from "vitest";
import { fit, transform } from "./placement.ts";

const box = { x: 100, y: 100, w: 50, h: 40 };

describe("transform", () => {
  it("移動時不超出畫布", () => {
    expect(transform(box, "move", 20, -10, 1000, 600)).toEqual({ x: 120, y: 90, w: 50, h: 40 });
    expect(transform(box, "move", -500, 900, 1000, 600)).toEqual({ x: 0, y: 560, w: 50, h: 40 });
  });

  it("拉右下角放大，拉左上角時右下角固定", () => {
    expect(transform(box, "se", 10, 20, 1000, 600)).toEqual({ x: 100, y: 100, w: 60, h: 60 });
    expect(transform(box, "nw", -10, -20, 1000, 600)).toEqual({ x: 90, y: 80, w: 60, h: 60 });
  });

  it("縮放不小於最小尺寸，也不超出畫布", () => {
    expect(transform(box, "se", -100, -100, 1000, 600)).toEqual({ x: 100, y: 100, w: 10, h: 10 });
    expect(transform(box, "ne", 2000, -500, 1000, 600)).toEqual({ x: 100, y: 0, w: 900, h: 140 });
  });
});

describe("fit", () => {
  it("把超出畫布的矩形推回來", () => {
    expect(fit({ x: -5, y: 590, w: 50, h: 40 }, 1000, 600)).toEqual({ x: 0, y: 560, w: 50, h: 40 });
  });
});
