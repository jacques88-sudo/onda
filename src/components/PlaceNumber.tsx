import { placeOnRecord, type Track } from "@/lib/music";

/** The number of the song on its record; a dash when nobody knows it. */
export function PlaceNumber({ track }: { track: Track }) {
  const { no, disc } = placeOnRecord(track);
  if (no === null)
    return (
      <span role="img" aria-label="Numero della traccia sconosciuto">
        –
      </span>
    );
  return (
    <span aria-label={disc > 1 ? `Traccia ${no} del disco ${disc}` : `Traccia ${no}`}>
      {no}
      {disc > 1 && (
        <span className="block text-center text-[9px]/3 whitespace-nowrap">CD {disc}</span>
      )}
    </span>
  );
}
