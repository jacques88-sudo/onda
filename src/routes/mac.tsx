import { createFileRoute, redirect } from "@tanstack/react-router";

// The songs of the computer are in Scopri now, beside those still to be found.
export const Route = createFileRoute("/mac")({
  beforeLoad: () => {
    throw redirect({ to: "/discover", search: { tab: "mac" }, replace: true });
  },
});
