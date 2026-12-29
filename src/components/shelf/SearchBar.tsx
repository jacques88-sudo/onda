import {
  ArrowLeft,
  CalendarDays,
  ChevronRight,
  Clock,
  GalleryHorizontal,
  Guitar,
  Heart,
  Play,
  Search,
  SearchX,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import { EmptyState } from "@/components/PageParts";
import { LetterShelf } from "@/components/shelf/LetterShelf";
import { SpineRows } from "@/components/shelf/SpineShelves";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { countLabel, type Track } from "@/lib/music";
import { isLength } from "@/lib/search";
import {
  activeFilters,
  BROWSE,
  filterShelves,
  sectionId,
  standingFilter,
  type ShelfSearch,
} from "@/lib/shelf";

/** Changes some of the search; `step` adds a step the back button undoes. */
export type SetSearch = (
  patch: { [K in keyof ShelfSearch]: ShelfSearch[K] | undefined },
  step?: boolean,
) => void;

/** True after scrolling down, false again as soon as the page goes up. */
function useScrolledAway() {
  const [away, setAway] = useState(false);
  useEffect(() => {
    let last = window.scrollY;
    const onScroll = () => {
      const now = window.scrollY;
      if (Math.abs(now - last) < 8) return;
      setAway(now > last && now > 260);
      last = now;
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  return away;
}

export function SearchBar({
  search,
  setSearch,
  rail,
}: {
  search: ShelfSearch;
  setSearch: SetSearch;
  /** Whether the column of letters is on screen and needs its room. */
  rail: boolean;
}) {
  const [focused, setFocused] = useState(false);
  const away = useScrolledAway() && !focused;
  // Scrolling the results with a finger puts the keyboard away, and then the bar.
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!focused) return;
    const onMove = () => input.current?.blur();
    window.addEventListener("touchmove", onMove, { passive: true });
    return () => window.removeEventListener("touchmove", onMove);
  }, [focused]);
  const count = activeFilters(search).length;
  const open = search.browse !== undefined;
  return (
    <div
      className="shelf-search flex gap-2"
      data-away={away}
      data-rail={rail}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
    >
      <div className="relative min-w-0 flex-1">
        <Search
          aria-hidden
          className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-muted-foreground"
        />
        <Input
          ref={input}
          type="search"
          enterKeyHint="search"
          autoComplete="off"
          value={search.q ?? ""}
          onChange={(event) =>
            setSearch({
              q: event.target.value,
              disc: undefined,
              folder: undefined,
              browse: undefined,
            })
          }
          onKeyDown={(event) => {
            // Puts the keyboard away: the results are already there.
            if (event.key === "Enter") event.currentTarget.blur();
          }}
          aria-label="Cerca nello scaffale"
          placeholder="Brani, artisti, album"
          className="h-12 rounded-full border-transparent bg-card pr-4 pl-11 text-base shadow-none"
        />
      </div>
      <Button
        type="button"
        variant={count > 0 ? "default" : "secondary"}
        className="h-12! rounded-full px-4"
        aria-expanded={open}
        aria-label={count > 0 ? `Filtri, ${count} in uso` : "Filtri"}
        onClick={() => {
          window.scrollTo({ top: 0 });
          setSearch(
            { browse: open ? undefined : "menu", folder: undefined, disc: undefined },
            !open,
          );
        }}
      >
        <SlidersHorizontal /> Filtri
      </Button>
    </div>
  );
}

export function FilterChips({
  search,
  setSearch,
  tracks,
  onPlay,
}: {
  search: ShelfSearch;
  setSearch: SetSearch;
  tracks: Track[];
  onPlay: () => void;
}) {
  const filters = activeFilters(search);
  if (filters.length === 0) return null;
  return (
    <div className="mb-4 flex items-center justify-between gap-2">
      <ul aria-label="Filtri attivi" className="flex min-w-0 flex-wrap gap-2">
        {filters.map(({ key, label }) => (
          <li key={key}>
            <button
              type="button"
              className="search-chip gap-1.5"
              data-selected="true"
              aria-label={`Togli il filtro ${label}`}
              onClick={() => setSearch({ [key]: undefined, disc: undefined, folder: undefined })}
            >
              {label}
              <X aria-hidden className="size-3.5" />
            </button>
          </li>
        ))}
      </ul>
      {tracks.length > 0 && !search.folder && (
        <Button type="button" className="h-10 shrink-0 rounded-full px-4" onClick={onPlay}>
          <Play className="fill-current" /> {countLabel(tracks.length)}
        </Button>
      )}
    </div>
  );
}

const MENU = [
  { id: "genre", icon: Guitar },
  { id: "year", icon: CalendarDays },
  { id: "length", icon: Clock },
] as const;

/** The menu of filters, or the values of the one that was picked. */
export function FilterList({
  tracks,
  search,
  setSearch,
  spines,
  onSpines,
}: {
  tracks: Track[];
  search: ShelfSearch;
  setSearch: SetSearch;
  /** Records seen from their side, or by their covers. */
  spines: boolean;
  onSpines: (spines: boolean) => void;
}) {
  const { browse, liked } = search;
  const shelves = useMemo(
    () => (browse && browse !== "menu" ? filterShelves(tracks, browse) : []),
    [tracks, browse],
  );
  const rows = useMemo(
    () =>
      shelves.map(({ id, title, discs }) => ({ id, title, records: discs.map(standingFilter) })),
    [shelves],
  );
  // The record turned, or else the value already in use.
  const inUse = browse && browse !== "menu" ? search[browse] : undefined;
  const open = search.disc ?? (inUse === undefined ? null : String(inUse));
  // Coming back to choose again: show the shelf it was taken from.
  const placed = useRef<string>(undefined);
  useLayoutEffect(() => {
    if (!browse || placed.current === browse) return;
    placed.current = browse;
    const from = shelves.find((shelf) => shelf.discs.some((disc) => disc.id === open));
    if (from) document.getElementById(sectionId(from.id))?.scrollIntoView({ block: "center" });
    else window.scrollTo({ top: 0 });
  }, [browse, shelves, open]);
  const picked = { disc: undefined, folder: undefined, browse: undefined };

  if (browse === "menu") {
    const labels = new Map(activeFilters(search).map(({ key, label }) => [key, label]));
    return (
      <ul aria-label="Filtri" className="filter-menu">
        {MENU.map(({ id, icon: Icon }) => (
          <li key={id}>
            <button
              type="button"
              className="filter-row"
              onClick={() => setSearch({ browse: id, disc: undefined }, true)}
            >
              <span className="filter-row-icon">
                <Icon aria-hidden />
              </span>
              <span className="truncate text-left text-lg font-semibold">{BROWSE[id]}</span>
              <span className="truncate text-sm text-primary">{labels.get(id)}</span>
              <ChevronRight aria-hidden className="size-5 text-muted-foreground" />
            </button>
          </li>
        ))}
        <li>
          <button
            type="button"
            className="filter-row"
            aria-pressed={liked === true}
            onClick={() => setSearch({ ...picked, liked: liked ? undefined : true })}
          >
            <span className="filter-row-icon">
              <Heart aria-hidden />
            </span>
            <span className="truncate text-left text-lg font-semibold">Preferiti</span>
            <span className="truncate text-sm text-primary">{liked ? "Attivo" : ""}</span>
            <span />
          </button>
        </li>
        <li>
          <button
            type="button"
            className="filter-row"
            aria-pressed={!spines}
            onClick={() => {
              onSpines(!spines);
              setSearch(picked);
            }}
          >
            <span className="filter-row-icon">
              <GalleryHorizontal aria-hidden />
            </span>
            <span className="truncate text-left text-lg font-semibold">
              Copertine al posto dei dorsi
            </span>
            <span className="truncate text-sm text-primary">{spines ? "" : "Attivo"}</span>
            <span />
          </button>
        </li>
      </ul>
    );
  }
  if (!browse) return null;
  const pick = (id: string) => {
    window.scrollTo({ top: 0 });
    setSearch(
      {
        ...picked,
        ...(browse === "genre" ? { genre: id } : {}),
        ...(browse === "year" ? { year: Number(id), decade: undefined } : {}),
        ...(browse === "length" && isLength(id) ? { length: id } : {}),
      },
      true,
    );
  };
  return (
    <section aria-label={BROWSE[browse]} className="mt-2">
      <div className="mb-4 flex items-center gap-2">
        <Button
          variant="ghost"
          size="icon"
          aria-label="Torna ai filtri"
          onClick={() => setSearch({ browse: "menu", disc: undefined })}
        >
          <ArrowLeft />
        </Button>
        <h2 className="truncate text-2xl font-bold">{BROWSE[browse]}</h2>
      </div>
      {shelves.some((shelf) => shelf.discs.length > 0) && spines ? (
        <SpineRows
          key={browse}
          shelves={rows}
          current={[]}
          disc={search.disc}
          onTurn={(key) => setSearch({ disc: key ?? undefined })}
          onPick={pick}
        />
      ) : shelves.some((shelf) => shelf.discs.length > 0) ? (
        shelves.map(({ id, title, discs }) => (
          <LetterShelf
            key={id}
            letter={id}
            title={title}
            discs={discs}
            open={discs.find((disc) => disc.id === open)?.id ?? null}
            playingDisc={null}
            onTurn={(turned) => setSearch({ disc: turned })}
            onPick={pick}
          />
        ))
      ) : (
        <EmptyState
          icon={<SearchX />}
          title="Ancora niente qui"
          text="Puoi aggiungere genere e anno dalle informazioni di ogni brano."
        />
      )}
    </section>
  );
}
