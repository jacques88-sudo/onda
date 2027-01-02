import { useQueryClient } from "@tanstack/react-query";
import { Link, useLocation } from "@tanstack/react-router";
import {
  BarChart3,
  Clock,
  Compass,
  Disc3,
  Heart,
  Headphones,
  House,
  ListMusic,
  MicVocal,
  WifiOff,
} from "lucide-react";
import { useEffect, type ReactNode } from "react";

import logo from "@/assets/logo.svg";
import logoLight from "@/assets/logo-light.svg";
import { ClockWindow } from "@/components/ClockWindow";
import { FolderSync } from "@/components/FolderSync";
import { ImportButton } from "@/components/ImportButton";
import { usePhoneIcons } from "@/components/PhoneIcon";
import { ContinueHere } from "@/components/player/ContinueHere";
import { NowPlaying, PlayerBar } from "@/components/player/PlayerUI";
import { usePlayerSheet } from "@/components/player/sheet";
import { PlayerProvider, usePlayer } from "@/components/player/PlayerProvider";
import { SettingsIcon } from "@/components/ProfilePhoto";
import { CoversProvider, useCoverEnrichment, useOnline, useTracks } from "@/hooks/use-library";
import { useClockWidget } from "@/hooks/use-clock-widget";
import { useListening } from "@/hooks/use-listening";
import { useDeskClock } from "@/hooks/use-desk-clock";
import { useLargeScreen } from "@/hooks/use-media";
import { useReadyPlaylists, useWornLook } from "@/hooks/use-settings";
import { followAccount } from "@/lib/account";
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
      <picture>
        <source srcSet={logoLight} media="(prefers-color-scheme: light)" />
        <img src={logo} alt="" width={43} height={36} className="h-9 w-auto" />
      </picture>
      <span className="font-display text-2xl font-bold tracking-tight">Onda</span>
    </span>
  );
}

function Sidebar() {
  const { tracks } = useTracks();
  const online = useOnline();
  const large = useLargeScreen();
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
        {large && (
          <Link
            to="/clock"
            className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-[15px] font-medium text-muted-foreground hover:bg-sidebar-accent"
          >
            <Clock className="size-5" /> Orologio
          </Link>
        )}
        <Link
          to="/settings"
          className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-[15px] font-medium text-muted-foreground hover:bg-sidebar-accent"
          activeProps={{ className: "bg-sidebar-accent text-foreground!" }}
        >
          <SettingsIcon photoClass="size-6" /> Impostazioni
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
      className="pb-safe library-nav fixed inset-x-0 bottom-0 z-40 bg-background md:hidden"
    >
      <ul className="grid h-(--nav-h) grid-cols-4">
        {NAV.map(({ to, label, icon: Icon, exact }) => (
          <li key={to}>
            <Link
              to={to}
              activeOptions={{ exact }}
              className="flex h-full flex-col items-center justify-center gap-1 text-[11px] font-medium text-muted-foreground transition-colors"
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
  const alone = useLocation({ select: ({ pathname }) => pathname === "/clock" });
  useReadyPlaylists(useTracks().tracks);
  useWornLook();
  useCoverEnrichment();
  useWantedInbox();
  usePhoneIcons();
  useClockWidget();
  const listening = useListening();
  useDeskClock();
  const queryClient = useQueryClient();
  useEffect(() => followAccount(queryClient), [queryClient]);

  useEffect(() => {
    void registerOffline();
  }, []);

  // The clock has the whole screen for itself.
  if (alone)
    return (
      <main className="min-h-dvh">
        <FolderSync />
        {children}
      </main>
    );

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
        <header className="mobile-library-header flex items-center justify-between px-4 pt-3 md:hidden">
          <Link to="/" aria-label="Onda, vai alla home" className="rounded-lg">
            <Logo />
          </Link>
          <div className="flex items-center gap-1">
            <ImportButton
              iconOnly
              variant="ghost"
              size="icon"
              className="size-11 rounded-full [&_svg]:size-5.5"
            />
            <Link
              to="/clock"
              aria-label="Apri l'orologio"
              className="flex size-11 items-center justify-center rounded-full hover:bg-accent"
            >
              <Clock className="size-5" />
            </Link>
            <Link
              to="/favorites"
              aria-label="Apri i preferiti"
              className="flex size-11 items-center justify-center rounded-full hover:bg-accent"
            >
              <Heart className="size-5" />
            </Link>
            <Link
              to="/settings"
              aria-label="Apri le impostazioni"
              className="flex size-11 items-center justify-center rounded-full hover:bg-accent"
            >
              <SettingsIcon photoClass="size-8" />
            </Link>
          </div>
        </header>
        <FolderSync />
        {children}
      </main>
      <ContinueHere listening={listening} />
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
        <ClockWindow />
      </PlayerProvider>
    </CoversProvider>
  );
}
