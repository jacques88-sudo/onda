import { Link } from "@tanstack/react-router";
import {
  BarChart3,
  Compass,
  Disc3,
  Heart,
  Headphones,
  House,
  ListMusic,
  MicVocal,
  Settings,
  WifiOff,
} from "lucide-react";
import { useEffect, type ReactNode } from "react";

import { FolderSync } from "@/components/FolderSync";
import { ImportButton } from "@/components/ImportButton";
import { NowPlaying, PlayerBar } from "@/components/player/PlayerUI";
import { usePlayerSheet } from "@/components/player/sheet";
import { PlayerProvider, usePlayer } from "@/components/player/PlayerProvider";
import { CoversProvider, useCoverEnrichment, useOnline, useTracks } from "@/hooks/use-library";
import { useReadyPlaylists } from "@/hooks/use-settings";
import { countLabel, sizeLabel } from "@/lib/music";
import { useWantedInbox } from "@/hooks/use-wanted";
import { registerOffline } from "@/lib/pwa";
import { cn } from "@/lib/utils";

const NAV = [
  { to: "/", label: "Home", icon: House, exact: true },
  { to: "/albums", label: "Scaffale", icon: Disc3, exact: false },
  { to: "/discover", label: "Scopri", icon: Compass, exact: false },
  { to: "/playlists", label: "Playlist", icon: ListMusic, exact: false },
] as const;

export function Logo({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <span className="flex size-9 items-center justify-center rounded-xl bg-brand shadow-glow">
        <svg viewBox="0 0 24 24" aria-hidden className="size-5 text-primary-foreground">
          <g fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
            <path d="M4 10v4M8 7.5v9M12 4.5v15M16 8.5v7M20 10.5v3" />
          </g>
        </svg>
      </span>
      <span className="font-display text-2xl font-bold tracking-tight">Onda</span>
    </span>
  );
}

function Sidebar() {
  const { tracks } = useTracks();
  const online = useOnline();
  const bytes = tracks.reduce((sum, t) => sum + t.size_bytes, 0);
  return (
    <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r border-sidebar-border bg-sidebar p-5 md:flex">
      <Link to="/" className="mb-8 rounded-lg" aria-label="Onda, vai alla home">
        <Logo />
      </Link>
      <ImportButton className="mb-6 w-full rounded-full" />
      <nav aria-label="Sezioni" className="grid gap-1">
        {NAV.map(({ to, label, icon: Icon, exact }) => (
          <Link
            key={to}
            to={to}
            activeOptions={{ exact }}
            className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-[15px] font-medium text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-foreground"
            activeProps={{ className: "bg-sidebar-accent text-foreground!" }}
          >
            <Icon className="size-5" /> {label}
          </Link>
        ))}
        <Link
          to="/local"
          className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-[15px] font-medium text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-foreground"
          activeProps={{ className: "bg-sidebar-accent text-foreground!" }}
        >
          <Headphones className="size-5" /> Tutti i brani
        </Link>
        <Link
          to="/favorites"
          className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-[15px] font-medium text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-foreground"
          activeProps={{ className: "bg-sidebar-accent text-foreground!" }}
        >
          <Heart className="size-5" /> Preferiti
        </Link>
        <Link
          to="/artists"
          className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-[15px] font-medium text-muted-foreground hover:bg-sidebar-accent"
          activeProps={{ className: "bg-sidebar-accent text-foreground!" }}
        >
          <MicVocal className="size-5" /> Artisti
        </Link>
        <Link
          to="/stats"
          className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-[15px] font-medium text-muted-foreground hover:bg-sidebar-accent"
          activeProps={{ className: "bg-sidebar-accent text-foreground!" }}
        >
          <BarChart3 className="size-5" /> Statistiche
        </Link>
        <Link
          to="/settings"
          className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-[15px] font-medium text-muted-foreground hover:bg-sidebar-accent"
          activeProps={{ className: "bg-sidebar-accent text-foreground!" }}
        >
          <Settings className="size-5" /> Impostazioni
        </Link>
      </nav>
      <div className="mt-auto grid gap-1 text-xs text-muted-foreground">
        {!online && (
          <p className="flex items-center gap-1.5 text-foreground">
            <WifiOff className="size-3.5" /> Senza rete: la musica funziona lo stesso
          </p>
        )}
        <p>
          {countLabel(tracks.length)} · {sizeLabel(bytes)}
        </p>
      </div>
    </aside>
  );
}

function BottomNav() {
  return (
    <nav
      aria-label="Sezioni"
      className="pb-safe library-nav fixed inset-x-0 bottom-0 z-40 border-t border-border bg-card/95 backdrop-blur-xl md:hidden"
    >
      <ul className="grid h-(--nav-h) grid-cols-4">
        {NAV.map(({ to, label, icon: Icon, exact }) => (
          <li key={to}>
            <Link
              to={to}
              activeOptions={{ exact }}
              className="flex h-full flex-col items-center justify-center gap-1 text-[11px] font-medium text-muted-foreground transition-colors"
              activeProps={{ className: "text-primary!" }}
            >
              <Icon className="size-5.5" />
              {label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

function Frame({ children }: { children: ReactNode }) {
  const { current } = usePlayer();
  const sheet = usePlayerSheet();
  useReadyPlaylists(useTracks().tracks);
  useCoverEnrichment();
  useWantedInbox();

  useEffect(() => {
    void registerOffline();
  }, []);

  return (
    <div className="min-h-dvh">
      <Sidebar />
      <main
        className={cn(
          "pt-safe md:pl-64",
          current
            ? "pb-[calc(var(--nav-h)+var(--player-h)+env(safe-area-inset-bottom)+2rem)] md:pb-28"
            : "pb-[calc(var(--nav-h)+env(safe-area-inset-bottom)+1.5rem)] md:pb-10",
        )}
      >
        <header className="mobile-library-header flex items-center justify-between border-b border-border bg-card px-4 py-3 md:hidden">
          <Link to="/" aria-label="Onda, vai alla home" className="rounded-lg">
            <Logo />
          </Link>
          <div className="flex items-center gap-1">
            <ImportButton size="sm" className="rounded-full" label="Aggiungi" />
            <Link
              to="/favorites"
              aria-label="Apri i preferiti"
              className="flex size-11 items-center justify-center rounded-full text-primary hover:bg-accent"
            >
              <Heart className="size-5" />
            </Link>
            <Link
              to="/settings"
              aria-label="Apri le impostazioni"
              className="flex size-11 items-center justify-center rounded-full text-muted-foreground hover:bg-accent"
            >
              <Settings className="size-5" />
            </Link>
          </div>
        </header>
        <FolderSync />
        {children}
      </main>
      <PlayerBar sheet={sheet} />
      <BottomNav />
      <NowPlaying sheet={sheet} />
    </div>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  return (
    <CoversProvider>
      <PlayerProvider>
        <Frame>{children}</Frame>
      </PlayerProvider>
    </CoversProvider>
  );
}
