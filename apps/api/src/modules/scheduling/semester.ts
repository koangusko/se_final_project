import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { SemesterCalendar } from "@class/shared/scheduling";
import type { DateStr } from "@class/shared/time";

/** 各學期行事曆，來源是 cli/seed-data/calendar-<學期>.json，依開學日排序 */
const dataDir = path.join(import.meta.dirname, "../../cli/seed-data");
const calendars: SemesterCalendar[] = readdirSync(dataDir)
  .filter((name) => /^calendar-\d{4}\.json$/.test(name))
  .map((name) => SemesterCalendar.parse(JSON.parse(readFileSync(path.join(dataDir, name), "utf8"))))
  .toSorted((a, b) => a.classStart.localeCompare(b.classStart));

/** date 所在的學期；不在任何學期內時回傳下一個學期；都沒有回傳 null */
export function semesterFor(date: DateStr): SemesterCalendar | null {
  return calendars.find((calendar) => date <= calendar.classEnd) ?? null;
}
