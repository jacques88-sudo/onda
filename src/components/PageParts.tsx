import { Link, useCanGoBack, useRouter } from "@tanstack/react-router";
import { ArrowLeft, ChevronLeft, Music2, Play, Shuffle, User } from "lucide-react";
import type { ReactNode } from "react";

import { hueOf } from "@/components/Cover";
import { usePlayer } from "@/components/player/PlayerProvider";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useCoverUrl } from "@/hooks/use-library";
import { countLabel, totalDurationLabel, type Track } from "@/lib/music";

export function Page({ children }: { children: ReactNode }) {
  return (
    <div className="library-page mx-auto w-full max-w-5xl px-4 pt-5 sm:px-8 sm:pt-8">
      {children}
    </div>
  );
}

export function PageTitle({
  title,
  subtitle,
  action,
}: {
  title: string;
  subtitle?: string;
  action?: ReactNode;
}) {
  return (
    <header className="library-page-title mb-5 grid grid-cols-[minmax(0,1fr)_auto] items-end gap-3">
      <div className="min-w-0">
        <h1 className="truncate text-2xl font-bold sm:text-3xl">{title}</h1>
        {subtitle && <p className="mt-1 truncate text-sm text-muted-foreground">{subtitle}</p>}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </header>
  );
}

function ShuffleButton({ tracks }: { tracks: Track[] }) {
  const player = usePlayer();
  return (
    <Button
      type="button"
      size="lg"
      variant="secondary"
      disabled={tracks.length === 0}
      onClick={() =>
        player.playTracks(tracks, Math.floor(Math.random() * tracks.length), { shuffle: true })
      }
      className="rounded-full px-6"
    >
      <Shuffle /> Casuale
    </Button>
  );
}

export function PlayButtons({ tracks, label = "Riproduci" }: { tracks: Track[]; label?: string }) {
  const player = usePlayer();
  return (
    <div className="flex flex-wrap gap-2">
      <Button
        type="button"
        size="lg"
        disabled={tracks.length === 0}
        onClick={() => player.playTracks(tracks, 0, { shuffle: false })}
        className="rounded-full bg-brand px-6 font-semibold text-primary-foreground hover:opacity-90"
      >
        <Play className="fill-current" /> {label}
      </Button>
      <ShuffleButton tracks={tracks} />
    </div>
  );
}

export function BackLink({
  to,
  label,
}: {
  to: "/albums" | "/artists" | "/playlists";
  label: string;
}) {
  return (
    <Link
      to={to}
      className="mb-5 inline-flex items-center gap-1 rounded-md text-sm text-muted-foreground transition-colors hover:text-foreground"
    >
      <ChevronLeft className="size-4" /> {label}
    </Link>
  );
}

export function CollectionHeader({
  cover,
  eyebrow,
  title,
  subtitle,
  tracks,
  children,
}: {
  cover: ReactNode;
  eyebrow: string;
  title: string;
  subtitle?: string;
  tracks: Track[];
  children?: ReactNode;
}) {
  return (
    <header className="mb-8 flex flex-col items-center gap-5 text-center sm:flex-row sm:items-end sm:gap-7 sm:text-left">
      {cover}
      <div className="min-w-0 max-w-full flex-1">
        <p className="text-xs font-semibold uppercase tracking-widest text-primary">{eyebrow}</p>
        <h1 className="mt-1 text-3xl font-bold text-balance sm:text-5xl">{title}</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {subtitle ? `${subtitle} · ` : ""}
          {countLabel(tracks.length)}
          {tracks.length > 0 ? ` · ${totalDurationLabel(tracks)}` : ""}
        </p>
        <div className="mt-5 flex flex-wrap items-center justify-center gap-2 sm:justify-start">
          <PlayButtons tracks={tracks} />
          {children}
        </div>
      </div>
    </header>
  );
}

/** Wide picture at the top of an artist or album page, with the name and the play buttons under it. */
export function CollectionHero({
  coverId,
  seed,
  person = false,
  backTo,
  backLabel,
  title,
  subtitle,
  tracks,
  playLabel = "Riproduci",
  badge,
  children,
}: {
  coverId: string | null | undefined;
  seed: string;
  /** Artist photos keep the faces in view; album covers are centred. */
  person?: boolean;
  backTo: "/albums" | "/artists";
  backLabel: string;
  title: string;
  subtitle?: string;
  tracks: Track[];
  playLabel?: string;
  /** Something shown over the corner of the picture, such as the spinning record. */
  badge?: ReactNode;
  children?: ReactNode;
}) {
  const player = usePlayer();
  const url = useCoverUrl(coverId);
  const router = useRouter();
  const canGoBack = useCanGoBack();
  const hue = hueOf(seed);
  const Icon = person ? User : Music2;
  return (
    <header className="collection-hero">
      <div className="hero-banner">
        <div
          className="hero-fade"
          style={
            url
              ? undefined
              : {
                  backgroundImage: `linear-gradient(135deg, oklch(0.5 0.13 ${hue}), oklch(0.3 0.09 ${(hue + 50) % 360}))`,
                }
          }
        >
          {url ? (
            <img
              src={url}
              alt=""
              loading="eager"
              fetchPriority="high"
              decoding="async"
              width={640}
              height={640}
              data-person={person}
              className="hero-banner-art"
            />
          ) : (
            <Icon aria-hidden className="absolute inset-0 m-auto size-24 text-(--genre-ink)/65" />
          )}
        </div>
        <button
          type="button"
          aria-label={`Torna indietro (${backLabel})`}
          className="hero-back"
          onClick={() => (canGoBack ? router.history.back() : void router.navigate({ to: backTo }))}
        >
          <ArrowLeft aria-hidden />
        </button>
        {badge && <div className="hero-badge">{badge}</div>}
      </div>
      <h1 className="relative text-4xl leading-none font-bold text-balance sm:mt-6 sm:text-5xl">
        {title}
      </h1>
      <p className="relative mt-2 text-sm text-muted-foreground">
        {subtitle ? `${subtitle} · ` : ""}
        {countLabel(tracks.length)}
        {tracks.length > 0 ? ` · ${totalDurationLabel(tracks)}` : ""}
      </p>
      <div className="mt-4 flex items-center gap-2">
        <ShuffleButton tracks={tracks} />
        {children}
        <Button
          type="button"
          aria-label={playLabel}
          disabled={tracks.length === 0}
          onClick={() => player.playTracks(tracks, 0, { shuffle: false })}
          className="ml-auto size-15 shrink-0 rounded-full [&_svg]:size-6.5"
        >
          <Play className="translate-x-px fill-current" />
        </Button>
      </div>
    </header>
  );
}

export function EmptyState({
  icon,
  title,
  text,
  action,
}: {
  icon: ReactNode;
  title: string;
  text: string;
  action?: ReactNode;
}) {
  return (
    <div className="mx-auto flex max-w-sm flex-col items-center py-16 text-center">
      <div className="mb-5 flex size-20 items-center justify-center rounded-3xl bg-brand text-primary-foreground shadow-glow [&_svg]:size-9">
        {icon}
      </div>
      <h2 className="text-xl font-semibold">{title}</h2>
      <p className="mt-2 text-sm text-pretty text-muted-foreground">{text}</p>
      {action && <div className="mt-6">{action}</div>}
    </div>
  );
}

export function ListSkeleton() {
  return (
    <div className="grid gap-3" aria-hidden>
      {Array.from({ length: 8 }, (_, i) => (
        <div key={i} className="flex items-center gap-3">
          <Skeleton className="size-11 rounded-lg" />
          <div className="grid flex-1 gap-2">
            <Skeleton className="h-4 w-2/5" />
            <Skeleton className="h-3 w-1/4" />
          </div>
        </div>
      ))}
    </div>
  );
}
