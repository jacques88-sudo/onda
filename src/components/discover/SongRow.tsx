import {
  Bookmark,
  BookmarkCheck,
  Disc3,
  ExternalLink,
  MoreVertical,
  ThumbsDown,
} from "lucide-react";
import { memo } from "react";

import { PreviewCover, type Preview } from "@/components/discover/preview";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { previewUrl, type Suggestion } from "@/lib/discover";

interface RowProps {
  song: Suggestion;
  note: string;
  /** True when it is in "Da avere". */
  saved: boolean;
  preview: Preview;
  onToggle: () => void;
  onDismiss?: () => void;
}

const idOf = (song: Suggestion) => `song-${song.id}`;
const SHOWN = ["id", "title", "artist", "album", "cover"] as const;

/** Whether a row would look the same: a long list is saved many times while it fills in. */
function sameRow(a: RowProps, b: RowProps): boolean {
  const heard = ({ song, preview }: RowProps) =>
    preview.state?.id === idOf(song) ? preview.state : null;
  return (
    a.note === b.note &&
    a.saved === b.saved &&
    heard(a) === heard(b) &&
    SHOWN.every((field) => a.song[field] === b.song[field])
  );
}

/** A song the listener does not have, with a taste of it and where to find it. */
export const SongRow = memo(function SongRow({
  song,
  note,
  saved,
  preview,
  onToggle,
  onDismiss,
}: RowProps) {
  const words = encodeURIComponent(`${song.artist} ${song.title}`.trim());
  const places = [
    ["YouTube", `https://www.youtube.com/results?search_query=${words}`],
    ["Spotify", `https://open.spotify.com/search/${words}`],
    [
      "Deezer",
      song.id > 0
        ? `https://www.deezer.com/track/${song.id}`
        : `https://www.deezer.com/search/${words}`,
    ],
  ] as const;
  return (
    <li className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 rounded-2xl p-2 [contain-intrinsic-size:auto_6rem] [content-visibility:auto] hover:bg-accent/60">
      <PreviewCover
        preview={preview}
        id={idOf(song)}
        find={song.id > 0 ? () => previewUrl(song.id) : null}
        cover={song.cover}
        title={song.title}
      />
      <div className="min-w-0">
        <p className="truncate font-medium">{song.title}</p>
        <p className="truncate text-sm text-muted-foreground">
          {song.artist || "Artista da trovare"}
        </p>
        {song.album && (
          <p className="flex items-center gap-1 text-xs text-muted-foreground">
            <Disc3 aria-hidden className="size-3 shrink-0" />
            <span className="sr-only">Album: </span>
            <span className="truncate">{song.album}</span>
          </p>
        )}
        <p className="line-clamp-2 text-xs text-primary">{note}</p>
      </div>
      <div className="flex">
        <Button
          type="button"
          variant="ghost"
          size="icon-lg"
          aria-pressed={saved}
          aria-label={saved ? `Togli ${song.title} da Da avere` : `Metti ${song.title} in Da avere`}
          onClick={onToggle}
          className={saved ? "rounded-full text-primary" : "rounded-full text-muted-foreground"}
        >
          {saved ? <BookmarkCheck /> : <Bookmark />}
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-lg"
              aria-label={`Altre azioni per ${song.title}`}
              className="rounded-full text-muted-foreground"
            >
              <MoreVertical />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-60">
            {places.map(([name, href]) => (
              <DropdownMenuItem key={name} asChild className="min-h-11">
                <a href={href} target="_blank" rel="noopener noreferrer">
                  <ExternalLink /> Apri su {name}
                </a>
              </DropdownMenuItem>
            ))}
            {onDismiss && (
              <DropdownMenuItem className="min-h-11" onSelect={onDismiss}>
                <ThumbsDown /> Non mi interessa
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </li>
  );
}, sameRow);
