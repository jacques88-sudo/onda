import "fake-indexeddb/auto";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";

import { useSetting } from "@/hooks/use-settings";

it("keeps a choice saved while everything is being read again", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const client = new QueryClient();
  let setting: ReturnType<typeof useSetting> | undefined;
  const One = () => {
    setting = useSetting("one");
    return null;
  };
  const root = createRoot(document.createElement("div"));
  act(() =>
    root.render(
      <QueryClientProvider client={client}>
        <One />
      </QueryClientProvider>,
    ),
  );
  await vi.waitFor(() => expect(client.getQueryData(["settings", "one"])).toBeNull());

  // As at the end of a look at the music folder, when the ready-made playlists arrive.
  await act(async () => {
    const again = client.invalidateQueries();
    await Promise.all([setting?.[1]("new"), again]);
  });
  expect(client.getQueryData(["settings", "one"])).toBe("new");
  act(() => root.unmount());
});
