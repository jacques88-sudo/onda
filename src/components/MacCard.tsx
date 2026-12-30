import { Link } from "@tanstack/react-router";
import { ChevronRight, Loader2, LogOut, MonitorDown } from "lucide-react";
import { useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { joinMac, leaveMac, MacError, useMac, type MacTrouble } from "@/lib/mac";

export const MAC_TROUBLES: Record<MacTrouble, string> = {
  away: "Non riesco a raggiungere il Mac. Controlla che sia acceso e che sul telefono Tailscale sia attivo al posto di NordVPN.",
  refused: "Il Mac risponde, ma nome o password non sono giusti.",
};

/** The way to the songs of the computer, on the home, once there is one. */
export function MacLink() {
  if (!useMac()) return null;
  return (
    <Link
      to="/discover"
      search={{ tab: "mac" }}
      className="mb-4 grid min-h-14 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 rounded-2xl bg-muted px-4 py-3 hover:bg-accent focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
    >
      <MonitorDown aria-hidden className="size-5 text-primary" />
      <span className="font-semibold">Brani sul Mac</span>
      <ChevronRight aria-hidden className="size-4 text-muted-foreground" />
    </Link>
  );
}

/** Inside the card of the settings. */
export function MacPanel() {
  const mac = useMac();
  const [busy, setBusy] = useState(false);
  const [trouble, setTrouble] = useState<MacTrouble | null>(null);

  async function enter(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const said = new FormData(event.currentTarget);
    const word = (name: string) => String(said.get(name) ?? "");
    setBusy(true);
    setTrouble(null);
    try {
      await joinMac(word("address"), word("user"), word("password"));
    } catch (error) {
      setTrouble(error instanceof MacError ? error.why : "away");
    } finally {
      setBusy(false);
    }
  }

  if (mac) {
    return (
      <>
        <p className="mb-4 text-[15px] break-words">
          <span className="font-semibold">{mac.user}</span> · {mac.address.replace(/^\w+:\/\//, "")}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button asChild className="h-10 rounded-full">
            <Link to="/discover" search={{ tab: "mac" }}>
              <MonitorDown /> Vedi i brani
            </Link>
          </Button>
          <Button
            type="button"
            variant="secondary"
            className="h-10 rounded-full"
            onClick={leaveMac}
          >
            <LogOut /> Scollega
          </Button>
        </div>
      </>
    );
  }
  return (
    <form onSubmit={(event) => void enter(event)} className="grid gap-4">
      {(
        [
          ["address", "Indirizzo del Mac", "text", "url"],
          ["user", "Nome di Navidrome", "text", "username"],
          ["password", "Password di Navidrome", "password", "current-password"],
        ] as const
      ).map(([name, label, type, complete]) => (
        <div key={name} className="grid gap-1.5">
          <Label htmlFor={`mac-${name}`}>{label}</Label>
          <Input
            id={`mac-${name}`}
            name={name}
            type={type}
            autoComplete={complete}
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            required
            className="h-12 rounded-xl"
          />
        </div>
      ))}
      {trouble && (
        <p role="alert" className="text-sm text-pretty text-destructive">
          {MAC_TROUBLES[trouble]}
        </p>
      )}
      <Button type="submit" disabled={busy} className="h-11 justify-self-start rounded-full px-6">
        {busy && <Loader2 className="animate-spin" />} Collega
      </Button>
    </form>
  );
}
