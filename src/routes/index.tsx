import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import { Disc3, Heart, Headphones, Plus } from "lucide-react";
import { useMemo, type ReactNode } from "react";

import { BatteryNotice } from "@/components/BatteryNotice";
import { Cover } from "@/components/Cover";
import { HomeArt } from "@/components/HomeArt";
import { ImportButton } from "@/components/ImportButton";
import { MacLink } from "@/components/MacCard";
import { InstallNotice } from "@/components/InstallNotice";
import { ListSkeleton, Page } from "@/components/PageParts";
import { Moods } from "@/components/Moods";
import { usePlayer } from "@/components/player/PlayerProvider";
import { useArtistImages, usePlaylists, usePlays, useTracks } from "@/hooks/use-library";
import { useHomeLayout, useLook, usePlaylistCovers } from "@/hooks/use-settings";
import { artistKey } from "@/lib/db";
import { isApple } from "@/lib/apple";
import { albumIdOf, albumOf, artistOf, autoPlaylistTracks, countLabel, factsLabel, groupAlbums, groupArtists, type Track } from "@/lib/music";
import { HOME_SECTIONS, type HomeSectionId } from "@/lib/settings";

export const Route = createFileRoute("/")({
  validateSearch: (search: Record<string, unknown>): { q?: string; genre?: string; sort?: string } => ({
    ...(typeof search["q"] === "string" ? { q: search["q"] } : {}),
    ...(typeof search["genre"] === "string" ? { genre: search["genre"] } : {}),
    ...(typeof search["sort"] === "string" ? { sort: search["sort"] } : {}),
  }),
  beforeLoad: ({ search }) => {
    if (search.q || search.genre || search.sort) throw redirect({ to: "/local", search });
  },
  head: () => ({ meta: [
    { title: "Onda — Home" },
    { name: "description", content: "Ritrova i tuoi album, le playlist e gli artisti nella home di Onda. La tua musica resta sul dispositivo." },
    { property: "og:title", content: "Onda — La tua musica" },
    { property: "og:description", content: "Album, playlist e preferiti della tua libreria locale." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary_large_image" },
  ] }),
  component: Home,
});

function HomeSection({ title, more, children }: { title: string; more: ReactNode; children: ReactNode }) {
  return <section className="home-section" aria-label={title}>
    <div className="mb-4 flex items-center justify-between gap-3">
      <h2 className="text-xl font-bold sm:text-3xl">{title}</h2>
      {more}
    </div>
    {children}
  </section>;
}

/** Places after "I tuoi brani" and "Preferiti": playlists first, then the last albums heard. */
const SHORTCUTS = 6;
const MORE = "shrink-0 rounded text-sm font-medium text-primary";

/** A row of tracks that start playing when touched. */
function TrackRow({ tracks }: { tracks: Track[] }) {
  const player = usePlayer();
  return <ul className="home-media-row">
    {tracks.map((track, i) => <li key={track.id}>
      <button type="button" onPointerDown={() => player.warm(track)} onClick={() => player.playTracks(tracks, i, { shuffle: false })} aria-label={`Riproduci ${track.title}`} className="media-card w-full text-left">
        <Cover coverId={track.cover_id} seed={albumOf(track)} className="w-full rounded-[14px]" />
        <p className="mt-3 truncate font-semibold">{track.title}</p><p className="truncate text-sm text-muted-foreground">{artistOf(track)}</p>
      </button>
    </li>)}
  </ul>;
}

function Home() {
  const plays = usePlays();
  const [layout] = useHomeLayout();
  const [{ theme, art }] = useLook();
  const { tracks, isLoading } = useTracks();
  const { playlists } = usePlaylists();
  const covers = usePlaylistCovers();
  const images = useArtistImages();
  const albums = useMemo(() => groupAlbums(tracks).sort((a, b) =>
    Math.max(...b.tracks.map(t => t.created_at)) - Math.max(...a.tracks.map(t => t.created_at))), [tracks]);
  const artists = useMemo(() => groupArtists(tracks), [tracks]);
  const liked = tracks.filter(t => t.liked);
  const byId = new Map(tracks.map(t => [t.id, t]));
  const recent = useMemo(() => autoPlaylistTracks("recent", tracks, plays, 12), [tracks, plays]);
  const lastAlbums = useMemo(() => {
    const seen = new Map<string, Track>();
    for (const track of autoPlaylistTracks("recent", tracks, plays, 60))
      if (track.album.trim() && !seen.has(albumIdOf(track))) seen.set(albumIdOf(track), track);
    return [...seen.values()];
  }, [tracks, plays]);
  const top = useMemo(() => autoPlaylistTracks("top", tracks, plays, 12), [tracks, plays]);

  return <div className="home-screen" data-art={art}>
    {art !== "none" && <div aria-hidden className="home-art"><HomeArt art={art} theme={theme} /></div>}
    <Page>
      <header className="mb-5 pt-2">
        <h1 className="text-3xl font-bold tracking-tight sm:text-5xl">Bentornato</h1>
      </header>
      <BatteryNotice />
      <InstallNotice />
      <MacLink />
      <nav aria-label="Accessi rapidi" className="home-quick-grid">
        <Link to="/local" className="home-quick-card"><span className="quick-art"><Headphones /></span><span>I tuoi brani</span></Link>
        <Link to="/favorites" className="home-quick-card"><span className="quick-art quick-favorites"><Heart /></span><span>Preferiti</span></Link>
        {playlists.slice(0, SHORTCUTS / 2).map(playlist => {
          const first = playlist.trackIds.map(id => byId.get(id)).find(Boolean);
          return <Link key={playlist.id} to="/playlists/$playlistId" params={{ playlistId: playlist.id }} className="home-quick-card">
            <Cover coverId={covers[playlist.id] ?? first?.cover_id} seed={playlist.name} className="size-14 rounded-none" /><span>{playlist.name}</span>
          </Link>;
        })}
        {lastAlbums.slice(0, SHORTCUTS - Math.min(playlists.length, SHORTCUTS / 2)).map(track =>
          <Link key={albumIdOf(track)} to="/albums/$album" params={{ album: albumIdOf(track) }} className="home-quick-card">
            <Cover coverId={track.cover_id} seed={albumOf(track)} className="size-14 rounded-none" /><span>{albumOf(track)}</span>
          </Link>)}
      </nav>
      {isLoading ? <ListSkeleton /> : tracks.length === 0 ? (
        <section className="home-welcome">
          <Disc3 aria-hidden className="mb-4 size-12 text-primary" />
          <h2 className="text-2xl font-bold">La home prende vita con la tua musica</h2>
          <p className="mt-3 max-w-sm text-sm text-muted-foreground">{isApple() ? "Scegli i brani dall'app File: Onda ne tiene una copia. Qui compariranno" : "Scegli la cartella della tua musica: qui compariranno"} copertine, album, playlist e artisti. Tutto resta su questo dispositivo.</p>
          <ImportButton className="mt-6 rounded-full" />
        </section>
      ) : (() => {
        const sections: Record<HomeSectionId, ReactNode> = {
          moods: (
        <HomeSection key="moods" title={HOME_SECTIONS.moods} more={null}>
          <Moods tracks={tracks} />
        </HomeSection>
          ),
          albums: (
        <HomeSection key="albums" title={HOME_SECTIONS.albums} more={<Link to="/albums" className={MORE}>Vedi tutto</Link>}>
          <ul className="home-media-row">
            {albums.slice(0, 12).map((album, i) => <li key={album.id}>
              <Link to="/albums/$album" params={{ album: album.id }} className="media-card">
                <Cover coverId={album.coverId} seed={album.name} priority={i === 0} className="w-full rounded-[14px]" />
                <p className="mt-3 truncate font-semibold">{album.name}</p><p className="truncate text-sm text-muted-foreground">{album.artist}</p>
              </Link>
            </li>)}
          </ul>
        </HomeSection>
          ),
          recent: recent.length === 0 ? null : (
        <HomeSection key="recent" title={HOME_SECTIONS.recent} more={<Link to="/playlists/auto/$kind" params={{ kind: "recent" }} className={MORE}>Vedi tutto</Link>}>
          <TrackRow tracks={recent} />
        </HomeSection>
          ),
          top: top.length === 0 ? null : (
        <HomeSection key="top" title={HOME_SECTIONS.top} more={<Link to="/playlists/auto/$kind" params={{ kind: "top" }} className={MORE}>Vedi tutto</Link>}>
          <TrackRow tracks={top} />
        </HomeSection>
          ),
          playlists: (
        <HomeSection key="playlists" title={HOME_SECTIONS.playlists} more={<Link to="/playlists" className={MORE}>Vedi tutto</Link>}>
          <ul className="home-media-row">
            <li><Link to="/favorites" className="media-card"><span className="favorite-art"><Heart className="size-12 fill-current" /></span><p className="mt-3 font-semibold">Brani che ti piacciono</p><p className="text-sm text-muted-foreground">{countLabel(liked.length)}</p></Link></li>
            {playlists.map(playlist => {
              const first = playlist.trackIds.map(id => byId.get(id)).find(Boolean);
              return <li key={playlist.id}><Link to="/playlists/$playlistId" params={{ playlistId: playlist.id }} className="media-card"><Cover coverId={covers[playlist.id] ?? first?.cover_id} seed={playlist.name} className="w-full rounded-[14px]" /><p className="mt-3 truncate font-semibold">{playlist.name}</p><p className="text-sm text-muted-foreground">{countLabel(playlist.trackIds.filter(id => byId.has(id)).length)}</p></Link></li>;
            })}
            {playlists.length === 0 && <li><Link to="/playlists" className="media-card"><span className="new-playlist-art"><Plus className="size-10" /></span><p className="mt-3 font-semibold">Crea una playlist</p><p className="text-sm text-muted-foreground">La musica, a modo tuo</p></Link></li>}
          </ul>
        </HomeSection>
          ),
          artists: (
        <HomeSection key="artists" title={HOME_SECTIONS.artists} more={<Link to="/artists" className={MORE}>Vedi tutto</Link>}>
          <ul className="home-media-row">
            {artists.slice(0, 12).map(artist => <li key={artist.name}><Link to="/artists/$artist" params={{ artist: artist.name }} className="media-card text-center"><Cover coverId={images[artistKey(artist.name)] ?? artist.coverId} seed={artist.name} round className="w-full" /><p className="mt-3 truncate font-semibold">{artist.name}</p><p className="text-sm text-muted-foreground">{factsLabel(artist.tracks)}</p></Link></li>)}
          </ul>
        </HomeSection>
          ),
        };
        return layout.filter(item => item.visible).map(item => sections[item.id]);
      })()}
    </Page>
  </div>;
}
