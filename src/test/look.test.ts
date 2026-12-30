import { expect, it } from "vitest";

import { DEFAULT_LOOK, normalizeLook, wearLook } from "@/lib/look";

it("keeps a known look and leaves out what it does not know", () => {
  expect(normalizeLook({ theme: "mare", art: "bars" })).toEqual({ theme: "mare", art: "bars" });
  expect(normalizeLook({ theme: "toString", art: "none" })).toEqual({ theme: "onda", art: "none" });
  expect(normalizeLook(null)).toEqual(DEFAULT_LOOK);
});

it("wears the last look again when Onda opens", () => {
  wearLook({ theme: "bosco", art: "record" });
  document.documentElement.dataset["theme"] = "";
  wearLook();
  expect(document.documentElement.dataset["theme"]).toBe("bosco");
});
