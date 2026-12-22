import { createFileRoute, redirect } from "@tanstack/react-router";

import { parseShelfSearch } from "@/lib/shelf";

/** The search now lives on the shelf: old links and bookmarks still lead to it. */
export const Route = createFileRoute("/search")({
  validateSearch: parseShelfSearch,
  beforeLoad: ({ search }) => {
    throw redirect({ to: "/albums", search, replace: true });
  },
});
