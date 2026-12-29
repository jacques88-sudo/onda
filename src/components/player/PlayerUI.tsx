import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import * as SliderPrimitive from "@radix-ui/react-slider";
import { Link } from "@tanstack/react-router";
import {
  Blend,
  ChevronDown,
  GripVertical,
  Heart,
  ListMusic,
  Loader2,
  MicVocal,
  Moon,
  Pause,
  Play,
  Radio,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  X,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ComponentProps,
  type CSSProperties,
  type ReactNode,
} from "react";
import { toast } from "sonner";

import { Cover, Equalizer, VinylRecord } from "@/components/Cover";
import { DiscStrip } from "@/components/player/DiscStrip";
import { LyricsPanel } from "@/components/player/LyricsPanel";
import { usePlayer, useProgress } from "@/components/player/PlayerProvider";
import type { PlayerSheet } from "@/components/player/sheet";
import { Turntable } from "@/components/player/Turntable";
import { SoundControls } from "@/components/SoundControls";
import { TrackPlaces } from "@/components/TrackPlaces";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useCoverColor } from "@/hooks/use-cover-color";
import { useLibraryActions } from "@/hooks/use-library";
import { useLargeScreen } from "@/hooks/use-media";
import { usePlayback } from "@/hooks/use-settings";
import { usePan } from "@/hooks/use-pan";
import { albumIdOf, albumOf, artistOf, type Track } from "@/lib/music";
import { formatDuration } from "@/lib/queue";
import { cn } from "@/lib/utils";

function SeekBar({
  className,
  scrub = null,
}: {
  className?: string;
  /** The second chosen by other means, such as the arm of the turntable. */
  scrub?: number | null;
}) {
  const { seek, current } = usePlayer();
  const { time, duration } = useProgress();
  const [dragging, setDragging] = useState<number | null>(null);
  const value = dragging ?? scrub ?? Math.min(time, duration || time);

  return (
    <div className={cn("grid gap-1.5", className)}>
      <SliderPrimitive.Root
        value={[value]}
        max={Math.max(duration, 1)}
        step={1}
        disabled={!current}
        onValueChange={(v) => setDragging(v[0] ?? 0)}
        onValueCommit={(v) => {
          seek(v[0] ?? 0);
          setDragging(null);
        }}
        className="group relative flex h-5 w-full touch-none items-center select-none"
      >
        <SliderPrimitive.Track className="relative h-1.5 w-full grow overflow-hidden rounded-full bg-foreground/15">
          <SliderPrimitive.Range className="absolute h-full rounded-full progress-hues" />
        </SliderPrimitive.Track>
        <SliderPrimitive.Thumb
          aria-label="Posizione nel brano"
          aria-valuetext={`${formatDuration(value)} di ${formatDuration(duration)}`}
          className="block size-4 rounded-full bg-foreground shadow-md transition-transform focus-visible:outline-hidden focus-visible:ring-4 focus-visible:ring-ring/40 group-hover:scale-110"
        />
      </SliderPrimitive.Root>
      <div className="flex justify-between text-xs tabular-nums text-muted-foreground">
        <span>{formatDuration(value)}</span>
        <span>{formatDuration(duration)}</span>
      </div>
    </div>
  );
}

function ThinProgress() {
  const { time, duration } = useProgress();
  const pct = duration > 0 ? Math.min(100, (time / duration) * 100) : 0;
  return (
    <div
      aria-hidden
      className="absolute inset-x-3 bottom-0 h-0.5 overflow-hidden rounded-full bg-foreground/10 md:hidden"
    >
      <div
        className="thin-progress progress-hues h-full"
        style={{ transform: `scaleX(${pct / 100})` }}
      />
    </div>
  );
}

function PlayPause({ size }: { size: "sm" | "lg" }) {
  const { playing, loading, toggle, current } = usePlayer();
  const big = size === "lg";
  return (
    <button
      type="button"
      onClick={toggle}
      disabled={!current}
      aria-label={playing ? "Pausa" : "Riproduci"}
      className={cn(
        "flex shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground transition-transform active:scale-95 focus-visible:outline-hidden focus-visible:ring-4 focus-visible:ring-ring/50 disabled:opacity-50",
        big ? "size-18" : "size-10",
      )}
    >
      {loading && !playing ? (
        <Loader2 className={cn("animate-spin", big ? "size-8" : "size-5")} />
      ) : playing ? (
        <Pause className={cn("fill-current", big ? "size-8" : "size-5")} />
      ) : (
        <Play className={cn("translate-x-px fill-current", big ? "size-8" : "size-5")} />
      )}
    </button>
  );
}

function useModeButtons({ className }: { className?: string }) {
  const { shuffle, repeat, toggleShuffle, cycleRepeat } = usePlayer();
  const repeatLabel =
    repeat === "off"
      ? "Ripeti: no"
      : repeat === "all"
        ? "Ripeti: tutta la coda"
        : "Ripeti: un brano";
  return {
    shuffle: (
      <Button
        type="button"
        variant="ghost"
        size="icon-lg"
        aria-label="Riproduzione casuale"
        aria-pressed={shuffle}
        onClick={toggleShuffle}
        className={cn(
          "rounded-full",
          shuffle ? "text-primary" : "text-muted-foreground",
          className,
        )}
      >
        <Shuffle />
      </Button>
    ),
    repeat: (
      <Button
        type="button"
        variant="ghost"
        size="icon-lg"
        aria-label={repeatLabel}
        aria-pressed={repeat !== "off"}
        onClick={cycleRepeat}
        className={cn(
          "rounded-full",
          repeat === "off" ? "text-muted-foreground" : "text-primary",
          className,
        )}
      >
        {repeat === "one" ? <Repeat1 /> : <Repeat />}
      </Button>
    ),
  };
}

/** The bar that stays at the bottom while something is in the queue. */
export function PlayerBar({ sheet }: { sheet: PlayerSheet }) {
  const { current, next, prev, playing } = usePlayer();
  const onOpen = () => sheet.setOpen(true);
  const label = useRef<HTMLSpanElement>(null);
  /** Drag up to open the player, sideways to change track. */
  const pan = usePan({
    accepts: (axis, _, dy) => axis === "x" || dy < 0,
    onMove: ({ axis, dx, dy }) => {
      if (axis === "y") sheet.drag(Math.min(0, dy));
      else if (label.current) {
        label.current.style.transform = `translate3d(${dx * 0.7}px, 0, 0)`;
        label.current.style.opacity = String(Math.max(0.2, 1 - Math.abs(dx) / 220));
      }
    },
    onEnd: ({ axis, dx, dy, vx, vy }, cancelled) => {
      if (axis === "y") {
        sheet.release(dy, vy, cancelled);
        return;
      }
      const node = label.current;
      const go = !cancelled && (Math.abs(dx) > 70 || Math.abs(vx) > 0.4);
      if (go && dx < 0) next();
      else if (go) prev(true);
      if (!node) return;
      node.style.transform = "";
      node.style.opacity = "";
      const from = go ? -Math.sign(dx) * 60 : dx * 0.7;
      node.animate(
        { transform: [`translate3d(${from}px, 0, 0)`, "none"], opacity: [go ? 0 : 0.6, 1] },
        { duration: 220, easing: "ease-out" },
      );
    },
  });
  const modes = useModeButtons({ className: "hidden lg:inline-flex" });
  if (!current) return null;

  return (
    <div
      role="region"
      aria-label="Lettore"
      className="compact-player fixed inset-x-0 bottom-[calc(var(--nav-h)+env(safe-area-inset-bottom))] z-40 overflow-hidden border border-border bg-popover shadow-lg md:bottom-0 md:left-64"
    >
      <div className="relative grid h-(--player-h) grid-cols-[minmax(0,1fr)_auto] items-center gap-2 px-2 md:h-20 md:grid-cols-[minmax(0,1fr)_minmax(0,2.2fr)_auto] md:gap-6 md:px-5">
        <button
          type="button"
          onClick={onOpen}
          {...pan}
          aria-label={`Apri il lettore: ${current.title}`}
          className="flex min-w-0 touch-none select-none items-center gap-3 rounded-xl p-1 text-left focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
        >
          <VinylRecord
            coverId={current.cover_id}
            seed={albumOf(current)}
            playing={playing}
            className="size-12"
          />
          <span ref={label} className="min-w-0">
            <span className="block truncate text-sm font-semibold">{current.title}</span>
            <span className="block truncate text-xs text-muted-foreground">
              {artistOf(current)}
            </span>
          </span>
        </button>

        <div className="hidden min-w-0 items-center gap-3 md:flex">
          {modes.shuffle}
          <Button
            type="button"
            variant="ghost"
            size="icon-lg"
            aria-label="Brano precedente"
            onClick={() => prev()}
            className="rounded-full"
          >
            <SkipBack className="fill-current" />
          </Button>
          <PlayPause size="sm" />
          <Button
            type="button"
            variant="ghost"
            size="icon-lg"
            aria-label="Brano successivo"
            onClick={next}
            className="rounded-full"
          >
            <SkipForward className="fill-current" />
          </Button>
          {modes.repeat}
          <SeekBarInline />
        </div>

        <div className="flex items-center justify-end gap-1 md:hidden">
          <PlayPause size="sm" />
          <Button
            type="button"
            variant="ghost"
            size="icon-lg"
            aria-label="Brano successivo"
            onClick={next}
            className="rounded-full"
          >
            <SkipForward className="fill-current" />
          </Button>
        </div>

        <div className="hidden justify-end md:flex">
          <Button type="button" variant="ghost" onClick={onOpen} className="rounded-full">
            <ListMusic /> Coda
          </Button>
        </div>
        <ThinProgress />
      </div>
    </div>
  );
}

function SeekBarInline() {
  const { seek } = usePlayer();
  const { time, duration } = useProgress();
  const [dragging, setDragging] = useState<number | null>(null);
  const value = dragging ?? time;
  return (
    <div className="flex min-w-0 flex-1 items-center gap-2 text-xs tabular-nums text-muted-foreground">
      <span className="w-9 text-right">{formatDuration(value)}</span>
      <SliderPrimitive.Root
        value={[value]}
        max={Math.max(duration, 1)}
        step={1}
        onValueChange={(v) => setDragging(v[0] ?? 0)}
        onValueCommit={(v) => {
          seek(v[0] ?? 0);
          setDragging(null);
        }}
        className="group relative flex h-5 min-w-0 flex-1 touch-none items-center select-none"
      >
        <SliderPrimitive.Track className="relative h-1 w-full grow overflow-hidden rounded-full bg-foreground/15">
          <SliderPrimitive.Range className="absolute h-full rounded-full progress-hues" />
        </SliderPrimitive.Track>
        <SliderPrimitive.Thumb
          aria-label="Posizione nel brano"
          className="block size-3 rounded-full bg-foreground opacity-0 shadow transition-opacity focus-visible:opacity-100 focus-visible:outline-hidden focus-visible:ring-4 focus-visible:ring-ring/40 group-hover:opacity-100"
        />
      </SliderPrimitive.Root>
      <span className="w-9">{formatDuration(duration)}</span>
    </div>
  );
}

/** How many upcoming tracks the queue lists at once; the rest follows as they play. */
const QUEUE_WINDOW = 100;

function QueueRow({
  track,
  position,
  current,
}: {
  track: Track;
  position: number;
  current: boolean;
}) {
  const player = usePlayer();
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: track.id,
    disabled: current,
  });
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cn(
        "grid grid-cols-[auto_minmax(0,1fr)_auto] items-center rounded-xl",
        current && "bg-accent/60",
        isDragging && "relative z-10 bg-popover shadow-lg",
      )}
    >
      {current ? (
        <span className="flex w-9 justify-center">
          <Equalizer active={player.playing} />
        </span>
      ) : (
        <button
          type="button"
          aria-label={`Sposta ${track.title} nella coda`}
          className="flex h-11 w-9 touch-none cursor-grab items-center justify-center rounded-lg text-muted-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring active:cursor-grabbing"
          {...attributes}
          {...listeners}
        >
          <GripVertical className="size-5" />
        </button>
      )}
      <button
        type="button"
        onClick={() => player.jumpTo(position)}
        className="flex min-w-0 items-center gap-3 rounded-xl p-2 text-left focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Cover coverId={track.cover_id} seed={albumOf(track)} className="size-10" />
        <span className="min-w-0 flex-1">
          <span className={cn("block truncate text-sm font-medium", current && "text-primary")}>
            {track.title}
          </span>
          <span className="block truncate text-xs text-muted-foreground">{artistOf(track)}</span>
        </span>
      </button>
      {current ? (
        <span className="px-3 text-xs text-muted-foreground">In ascolto</span>
      ) : (
        <Button
          type="button"
          variant="ghost"
          size="icon-lg"
          aria-label={`Togli ${track.title} dalla coda`}
          onClick={() => player.removeFromQueue(position)}
          className="rounded-full text-muted-foreground"
        >
          <X />
        </Button>
      )}
    </li>
  );
}

function QueueList() {
  const player = usePlayer();
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const shown = player.queue.slice(player.index, player.index + QUEUE_WINDOW);
  const more = player.queue.length - player.index - shown.length;

  function onDragEnd({ active, over }: DragEndEvent) {
    if (!over || active.id === over.id) return;
    const from = player.queue.findIndex((t) => t.id === active.id);
    const to = player.queue.findIndex((t) => t.id === over.id);
    if (from >= 0 && to >= 0) player.moveQueueItem(from, to);
  }

  return (
    <div className="-mx-2 min-h-0 flex-1 overflow-y-auto py-2">
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
        <SortableContext items={shown.map((t) => t.id)} strategy={verticalListSortingStrategy}>
          <ol aria-label="Coda di riproduzione">
            {shown.map((track, i) => (
              <QueueRow
                key={track.id}
                track={track}
                position={player.index + i}
                current={i === 0}
              />
            ))}
          </ol>
        </SortableContext>
      </DndContext>
      {more > 0 && (
        <p className="px-4 py-3 text-center text-xs text-muted-foreground">
          {more === 1 ? "e un altro brano" : `e altri ${more} brani`}
        </p>
      )}
    </div>
  );
}

/** One of the small buttons under the controls. The rest is passed on, so it can open a menu. */
function ToolButton({
  icon,
  label,
  on = false,
  className,
  ...props
}: { icon: ReactNode; label: string; on?: boolean } & ComponentProps<"button">) {
  return (
    <button
      type="button"
      {...props}
      className={cn(
        "grid min-h-13 min-w-0 content-center justify-items-center gap-1 rounded-xl text-[11px] font-medium transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-5",
        on ? "text-primary" : "text-muted-foreground",
        className,
      )}
    >
      <span className={cn("grid h-7 w-12 place-items-center rounded-full", on && "bg-accent")}>
        {icon}
      </span>
      <span className="max-w-full truncate">{label}</span>
    </button>
  );
}

/** Turns the overlap between tracks on and off, keeping the seconds chosen in "Suono". */
function OverlapButton() {
  const [playback, save] = usePlayback();
  const { overlap, fade } = playback;
  return (
    <ToolButton
      icon={<Blend />}
      label="Sovrapponi"
      aria-label="Sovrapponi i brani"
      on={overlap}
      aria-pressed={overlap}
      onClick={() => {
        void save({ ...playback, overlap: !overlap });
        toast.success(
          overlap ? "Sovrapposizione spenta" : `Sovrapposizione accesa: ${fade} secondi`,
          {
            id: "overlap",
          },
        );
      }}
    />
  );
}

function SleepTimerButton() {
  const { sleep, setSleep } = usePlayer();
  const [, tick] = useState(0);

  useEffect(() => {
    if (sleep?.kind !== "time") return;
    const timer = setInterval(() => tick((n) => n + 1), 15_000);
    return () => clearInterval(timer);
  }, [sleep]);

  const label =
    sleep === null
      ? "Timer"
      : sleep.kind === "track"
        ? "Fine brano"
        : `${Math.max(1, Math.ceil((sleep.endsAt - Date.now()) / 60_000))} min`;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <ToolButton
          icon={<Moon />}
          label={label}
          on={sleep !== null}
          aria-label={sleep ? `Timer: ${label}` : "Timer"}
        />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="center" className="w-56">
        {[15, 30, 45, 60].map((minutes) => (
          <DropdownMenuItem key={minutes} onSelect={() => setSleep(minutes)}>
            Ferma tra {minutes} minuti
          </DropdownMenuItem>
        ))}
        <DropdownMenuItem onSelect={() => setSleep("track")}>Ferma a fine brano</DropdownMenuItem>
        {sleep && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => setSleep(null)}>Spegni il timer</DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Full-screen view of the playing track and the queue. */
export function NowPlaying({ sheet }: { sheet: PlayerSheet }) {
  const { open, shown, setOpen } = sheet;
  const player = usePlayer();
  const actions = useLibraryActions();
  /** What stands in the middle of the player. */
  const [view, setView] = useState<"disc" | "queue" | "lyrics">("disc");
  /** On the screen of a computer the queue is always beside the turntable. */
  const large = useLargeScreen();
  const [scrub, setScrub] = useState<number | null>(null);
  const showQueue = view === "queue" && !large;
  /** The table the turntable stands on. */
  const room = large || view === "disc";
  const [soundOpen, setSoundOpen] = useState(false);
  const { current } = player;
  const tint = useCoverColor(current?.cover_id);
  const modes = useModeButtons({});
  const closeButton = useRef<HTMLButtonElement>(null);
  const onClose = useCallback(() => setOpen(false), [setOpen]);
  const headerPan = usePan({
    accepts: (axis, _, dy) => axis === "y" && dy > 0,
    onMove: ({ dy }) => sheet.drag(dy),
    onEnd: ({ dy, vy }, cancelled) => sheet.release(dy, vy, cancelled),
  });

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      // A menu or window opened from the player closes first.
      if (document.querySelector("[role='menu'], [role='dialog'][data-state='open']")) return;
      onClose();
    };
    window.addEventListener("keydown", onKey);
    const back = document.activeElement;
    closeButton.current?.focus({ preventScroll: true });
    // The page behind stops scrolling once it is covered, so the slide stays light.
    const previous = document.body.style.overflow;
    const covered = setTimeout(() => (document.body.style.overflow = "hidden"), 340);
    return () => {
      window.removeEventListener("keydown", onKey);
      clearTimeout(covered);
      document.body.style.overflow = previous;
      setSoundOpen(false);
      if (back instanceof HTMLElement) back.focus({ preventScroll: true });
    };
  }, [open, onClose]);

  useEffect(() => {
    if (!current && open) onClose();
  }, [current, open, onClose]);

  if (!current) return null;

  const controls = (
    <div className="grid gap-4 pt-4 pb-6">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
        <div className="min-w-0">
          <h2 className={large ? "player-room-title" : "truncate text-2xl font-bold"}>
            {current.title}
          </h2>
          <TrackPlaces track={current} onLeave={onClose} className="mt-1.5" />
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon-lg"
          aria-label={current.liked ? "Togli dai preferiti" : "Aggiungi ai preferiti"}
          aria-pressed={current.liked}
          onClick={() => void actions.toggleLike(current)}
          className={cn("rounded-full", current.liked ? "text-primary" : "text-muted-foreground")}
        >
          <Heart className={cn("size-6!", current.liked && "fill-current")} />
        </Button>
      </div>

      {shown ? <SeekBar scrub={scrub} /> : <div className="h-[42px]" />}

      <div className="mx-auto flex w-full max-w-md items-center justify-between">
        {modes.shuffle}
        <Button
          type="button"
          variant="ghost"
          aria-label="Brano precedente"
          onClick={() => player.prev()}
          className="size-14 rounded-full"
        >
          <SkipBack className="size-7! fill-current" />
        </Button>
        <PlayPause size="lg" />
        <Button
          type="button"
          variant="ghost"
          aria-label="Brano successivo"
          onClick={player.next}
          className="size-14 rounded-full"
        >
          <SkipForward className="size-7! fill-current" />
        </Button>
        {modes.repeat}
      </div>

      <div className="-mx-3 grid grid-cols-5">
        <ToolButton
          icon={<MicVocal />}
          label="Testo"
          on={view === "lyrics"}
          aria-pressed={view === "lyrics"}
          onClick={() => setView(view === "lyrics" ? "disc" : "lyrics")}
        />
        <ToolButton
          icon={<Radio />}
          label="Radio"
          aria-label="Radio da questo brano"
          onClick={() => player.startRadio(current)}
        />
        <OverlapButton />
        <SleepTimerButton />
        <ToolButton icon={<SlidersHorizontal />} label="Suono" onClick={() => setSoundOpen(true)} />
      </div>
    </div>
  );

  return (
    <div
      ref={sheet.ref}
      inert={!open}
      role="dialog"
      aria-modal="true"
      aria-label="In riproduzione"
      className="player-sheet fixed inset-0 z-50 flex flex-col overflow-hidden bg-background"
      style={{ "--cover": tint?.accent ?? "var(--primary)" } as CSSProperties}
    >
      {tint && (
        <div
          aria-hidden
          data-testid="player-tint"
          className="player-tint"
          data-room={room}
          style={{ backgroundImage: `url(${tint.blurred})` }}
        />
      )}
      <div aria-hidden className="player-veil" data-room={room} />
      {room && <div aria-hidden className="player-table" />}

      <div
        className={cn(
          "pt-safe pb-safe relative mx-auto flex size-full flex-col px-6",
          !large && "max-w-md",
        )}
      >
        <div
          className="grid touch-none grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 py-3"
          {...headerPan}
        >
          <Button
            ref={closeButton}
            type="button"
            variant="ghost"
            size="icon-lg"
            aria-label="Chiudi il lettore"
            onClick={onClose}
            className="-ml-2 rounded-full"
          >
            <ChevronDown className="size-6!" />
          </Button>
          <p className="truncate text-center text-sm font-medium text-foreground/85">
            {showQueue ? "Coda" : "In riproduzione"}
          </p>
          {large ? (
            <span className="size-10" />
          ) : (
            <Button
              type="button"
              variant="ghost"
              size="icon-lg"
              aria-label={showQueue ? "Nascondi la coda" : "Mostra la coda"}
              aria-pressed={showQueue}
              onClick={() => setView(showQueue ? "disc" : "queue")}
              className={cn("-mr-2 rounded-full", showQueue && "text-primary")}
            >
              <ListMusic className="size-5!" />
            </Button>
          )}
        </div>

        {large ? null : showQueue && shown ? (
          <QueueList />
        ) : view === "lyrics" && shown ? (
          <LyricsPanel />
        ) : (
          <DiscStrip sheet={sheet} onScrub={setScrub} />
        )}

        {large ? (
          <div className="player-room">
            <Turntable shown={shown} onScrub={setScrub} />
            <div className="flex h-full min-h-0 flex-col">
              {controls}
              <div className="player-room-list">
                <h3 className="text-lg font-bold">{view === "lyrics" ? "Testo" : "Coda"}</h3>
                {shown && (view === "lyrics" ? <LyricsPanel /> : <QueueList />)}
              </div>
            </div>
          </div>
        ) : (
          controls
        )}
      </div>

      <Dialog open={soundOpen} onOpenChange={setSoundOpen}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Suono</DialogTitle>
            <DialogDescription>
              Le regolazioni restano salvate su questo dispositivo.
            </DialogDescription>
          </DialogHeader>
          <SoundControls />
        </DialogContent>
      </Dialog>
    </div>
  );
}
