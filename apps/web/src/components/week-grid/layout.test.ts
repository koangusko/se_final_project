import { describe, expect, it } from "vitest";
import { toInstant } from "@class/shared/time";
import { collapseCrowded, hourScale, movedInterval, periodScale, placeEvents } from "./layout.ts";

const ev = (id: string, date: string, s: string, e: string) => ({
  id,
  start: toInstant(date, s),
  end: toInstant(date, e),
});

describe("placeEvents", () => {
  it("算出星期與分鐘", () => {
    const [p] = placeEvents([ev("a", "2026-11-25", "09:10", "12:00")], "2026-11-23", 420, 1320);
    expect(p).toMatchObject({ dayIndex: 2, startMinute: 550, endMinute: 720, lane: 0, lanes: 1 });
  });

  it("不在這週的事件略過", () => {
    expect(placeEvents([ev("a", "2026-11-30", "09:00", "10:00")], "2026-11-23", 420, 1320)).toEqual(
      [],
    );
  });

  it("重疊事件分欄，不重疊的不受影響", () => {
    const placed = placeEvents(
      [
        ev("a", "2026-11-23", "09:00", "11:00"),
        ev("b", "2026-11-23", "10:00", "12:00"),
        ev("c", "2026-11-23", "13:00", "14:00"),
      ],
      "2026-11-23",
      420,
      1320,
    );
    const byId = Object.fromEntries(placed.map((p) => [p.event.id, p]));
    expect([byId.a?.lane, byId.a?.lanes]).toEqual([0, 2]);
    expect([byId.b?.lane, byId.b?.lanes]).toEqual([1, 2]);
    expect([byId.c?.lane, byId.c?.lanes]).toEqual([0, 1]);
  });
});

describe("movedInterval", () => {
  it("換天並保持長度", () => {
    const r = movedInterval(
      ev("a", "2026-11-23", "09:00", "11:00"),
      "2026-11-23",
      3,
      30,
      420,
      1320,
    );
    expect(r.start.toISOString()).toBe(toInstant("2026-11-26", "09:30").toISOString());
    expect(r.end.toISOString()).toBe(toInstant("2026-11-26", "11:30").toISOString());
  });

  it("不會拖出顯示時段", () => {
    const r = movedInterval(
      ev("a", "2026-11-23", "20:00", "22:00"),
      "2026-11-23",
      0,
      120,
      420,
      1320,
    );
    expect(r.end.toISOString()).toBe(toInstant("2026-11-23", "22:00").toISOString());
  });
});

const crowded = (n: number) =>
  placeEvents(
    [
      ...Array.from({ length: n }, (_, i) => ev(`m${i}`, "2026-11-23", "09:00", "12:00")),
      ev("lone", "2026-11-23", "14:00", "15:00"),
      ev("tue", "2026-11-24", "09:00", "10:00"),
    ],
    "2026-11-23",
    420,
    1320,
  );

describe("collapseCrowded", () => {
  it("重疊欄數不超過上限時不收", () => {
    const { events, groups } = collapseCrowded(crowded(3), 3);
    expect(groups).toEqual([]);
    expect(events).toHaveLength(5);
  });

  it("超過上限的那組收成一塊，同一天其他時段不受影響", () => {
    const { events, groups } = collapseCrowded(crowded(5), 3);
    expect(events.map((p) => p.event.id).toSorted()).toEqual(["lone", "tue"]);
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({ dayIndex: 0, startMinute: 540, endMinute: 720 });
    expect(groups[0]?.events).toHaveLength(5);
  });
});

describe("hourScale", () => {
  it("每小時一列，分鐘與高度等比例", () => {
    const s = hourScale(8 * 60, 12 * 60, 48);
    expect(s.rows).toHaveLength(4);
    expect(s.height).toBe(4 * 48);
    expect(s.y(9 * 60 + 30)).toBe(72);
    expect(s.minuteAt(72)).toBe(9 * 60 + 30);
  });

  it("下午的列線在半點，和下午的節次對齊", () => {
    const s = hourScale(8 * 60, 21 * 60, 48);
    expect(s.rows.map((r) => r.label)).toEqual([
      "08:00",
      "09:00",
      "10:00",
      "11:00",
      "12:00",
      "13:30",
      "14:30",
      "15:30",
      "16:30",
      "17:30",
      "18:30",
      "19:30",
      "20:30",
    ]);
    expect(s.rows.find((r) => r.label === "12:00")).toMatchObject({ to: 13 * 60 + 30, height: 72 });
    expect(s.rows.at(-1)).toMatchObject({ from: 20 * 60 + 30, to: 21 * 60 });
    expect(s.height).toBe(13 * 48);
  });
});

describe("periodScale", () => {
  const s = periodScale(50, 4);
  it("A–M 加午休共 14 列，午休比較矮", () => {
    expect(s.rows.map((r) => r.key).join("")).toBe("ABCDZEFGHIJKLM");
    expect(s.rows.find((r) => r.key === "Z")?.minor).toBe(true);
    expect(s.rows[4]!.height).toBeLessThan(50);
  });
  it("09:10–12:00 從 B 列開頭蓋到 D 列", () => {
    const b = s.rows[1]!;
    const d = s.rows[3]!;
    expect(s.y(9 * 60 + 10)).toBe(b.top);
    expect(s.y(12 * 60)).toBeGreaterThan(d.top);
    expect(s.y(12 * 60)).toBeLessThan(d.top + d.height);
  });
  it("點在列與列的空隙算下一節的開始", () => {
    const c = s.rows[2]!;
    expect(s.minuteAt(c.top - 2)).toBe(10 * 60 + 10);
  });
});
