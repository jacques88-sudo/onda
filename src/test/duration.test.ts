import { expect, test } from "vitest";

import { factsLabel, totalDurationLabel, type Track } from "@/lib/music";

const songs = (...seconds: number[]) =>
  seconds.map((duration_seconds) => ({ duration_seconds }) as Track);

test("says how long some songs last together", () => {
  expect(totalDurationLabel(songs(262))).toBe("4 min 22 s");
  expect(totalDurationLabel(songs(240))).toBe("4 min");
  expect(totalDurationLabel(songs(45))).toBe("45 s");
  expect(totalDurationLabel(songs(1500, 1185))).toBe("45 min");
  expect(totalDurationLabel(songs(3590))).toBe("1 h");
  expect(totalDurationLabel(songs(3600, 1440))).toBe("1 h 24 min");
});

test("leaves the time out when it is not known", () => {
  expect(factsLabel(songs(0))).toBe("1 brano");
  expect(factsLabel(songs(200, 0))).toBe("2 brani · 3 min 20 s");
});
