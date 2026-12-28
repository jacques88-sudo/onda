import { createFileRoute } from "@tanstack/react-router";
import { ExternalLink, ImagePlus, Loader2, MicVocal, Play } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import { ArtistChooser } from "@/components/ArtistChooser";
import { ArtistHeart } from "@/components/ArtistHeart";
import { Cover } from "@/components/Cover";
import { BackLink, CollectionHero, EmptyState, ListSkeleton, Page } from "@/components/PageParts";
import { usePlayer } from "@/components/player/PlayerProvider";
import { TrackList } from "@/components/TrackList";
import { Button } from "@/components/ui/button";
import { useArtistInfo, useTracks } from "@/hooks/use-library";
import { artistOf, factsLabel, groupAlbums, totalDurationLabel } from "@/lib/music";

export const Route = createFileRoute("/artists/$artist")({
  // The chosen album stays in the address, so coming back finds it still chosen.
  validateSearch: (search: Record<string, unknown>): { album?: string } =>
    typeof search["album"] === "string" ? { album: search["album"] } : {},
  head: ({ params }) => ({
    meta: [
      { title: `${params.artist} — Onda` },
      {
        name: "description",
        content: `Brani, album e informazioni su ${params.artist} nella tua libreria Onda.`,
      },
      { property: "og:title", content: `${params.artist} — Onda` },
      { property: "og:description", content: `Ascolta ${params.artist} dalla tua libreria.` },
      { property: "og:type", content: "profile" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: ArtistPage,
});

function ArtistPage() {
  const { artist: name } = Route.useParams();
  const { album: chosenId } = Route.useSearch();
  const navigate = Route.useNavigate();
  const player = usePlayer();
  const { tracks, isLoading } = useTracks();
  const mine = useMemo(() => tracks.filter((t) => artistOf(t) === name), [tracks, name]);
  const albums = useMemo(() => groupAlbums(mine), [mine]);
  const ordered = useMemo(() => albums.flatMap((a) => a.tracks), [albums]);
  const chosen = albums.find((a) => a.id === chosenId);
  const choose = (album?: string) =>
    void navigate({ search: album ? { album } : {}, replace: true, resetScroll: false });
  const shelf = useRef<HTMLElement>(null);
  const tapped = useRef(false);
  useEffect(() => {
    // Brings the albums to the top after a tap, so the songs under them come into view.
    if (!tapped.current) return;
    tapped.current = false;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    shelf.current?.scrollIntoView({ behavior: still ? "auto" : "smooth", block: "start" });
  }, [chosenId]);
  const { info, searching } = useArtistInfo(name);
  const [choosing, setChoosing] = useState(false);
  const fans = info?.fans ? new Intl.NumberFormat("it").format(info.fans) : null;

  const found = !isLoading && mine.length > 0;

  return (
    <Page>
      {!found && <BackLink to="/artists" label="Artisti" />}
      {isLoading ? (
        <ListSkeleton />
      ) : mine.length === 0 ? (
        <EmptyState
          icon={<MicVocal />}
          title="Artista non trovato"
          text="Non ci sono più brani di questo artista nella tua libreria."
        />
      ) : (
        <>
          <CollectionHero
            coverId={info?.image_id ?? mine.find((t) => t.cover_id)?.cover_id}
            seed={name}
            person
            backTo="/artists"
            backLabel="Artisti"
            title={name}
            {...(fans ? { subtitle: `${fans} fan su Deezer` } : {})}
            tracks={ordered}
            playLabel="Ascolta tutto l'artista"
          >
            <Button
              type="button"
              size="lg"
              variant="secondary"
              className="rounded-full px-5"
              aria-label="Cambia foto dell'artista"
              onClick={() => setChoosing(true)}
            >
              <ImagePlus /> Foto
            </Button>
            <ArtistHeart name={name} />
          </CollectionHero>
          {choosing && (
            <ArtistChooser
              name={name}
              albums={albums.map((a) => a.name)}
              info={info}
              onClose={() => setChoosing(false)}
            />
          )}

          <section ref={shelf} className="my-6 scroll-mt-24" aria-label="Album">
            <h2 className="mb-3 text-lg font-semibold">Album</h2>
            <ul className="album-tiles">
              {albums.map((album) => (
                <li key={album.id}>
                  <button
                    type="button"
                    aria-pressed={album.id === chosen?.id}
                    onClick={() => {
                      tapped.current = album.id !== chosen?.id;
                      choose(album.id === chosen?.id ? undefined : album.id);
                    }}
                    className="album-tile"
                  >
                    <Cover
                      coverId={album.coverId}
                      seed={album.name}
                      className="w-full rounded-none"
                    />
                    <span className="album-tile-name">
                      <span className="line-clamp-2">{album.name}</span>
                      <small>{totalDurationLabel(album.tracks)}</small>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </section>

          <section aria-label={chosen ? `Brani di ${chosen.name}` : "Tutti i brani"}>
            <div className="mb-3 flex min-h-11 items-center gap-2">
              <div className="min-w-0 flex-1">
                <h2 className="text-lg font-semibold text-balance">
                  {chosen ? chosen.name : "Tutti i brani"}
                </h2>
                {chosen && (
                  <p className="text-sm text-muted-foreground">{factsLabel(chosen.tracks)}</p>
                )}
              </div>
              {chosen && (
                <>
                  <Button type="button" variant="ghost" size="sm" onClick={() => choose()}>
                    Mostra tutti
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    size="icon"
                    className="size-11 shrink-0 rounded-full"
                    aria-label={`Riproduci l'album ${chosen.name}`}
                    onClick={() => player.playTracks(chosen.tracks, 0, { shuffle: false })}
                  >
                    <Play className="fill-current" />
                  </Button>
                </>
              )}
            </div>
            <TrackList key={chosen?.id ?? "all"} tracks={chosen?.tracks ?? ordered} cards />
          </section>

          {searching && (
            <p className="mt-8 flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" /> Cerco informazioni su {name}…
            </p>
          )}
          {info?.bio && (
            <section aria-label="Biografia" className="mt-8 rounded-2xl bg-card p-5">
              <p className="text-[15px] leading-relaxed text-pretty text-card-foreground/90">
                {info.bio}
              </p>
              {info.url && (
                <a
                  href={info.url}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-3 inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline"
                >
                  Continua su Wikipedia <ExternalLink className="size-3.5" />
                </a>
              )}
            </section>
          )}
        </>
      )}
    </Page>
  );
}
