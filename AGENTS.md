# Onda

Static single-page app (Vite, React, TanStack Router). No server of its own, no secrets.

## Project rules

- Playlists, likes, covers, corrections and artist info live on the device in IndexedDB (`src/lib/db.ts`). Never commit the owner's music or track list.
- The network is used only for public catalogues, straight from the browser (`src/lib/catalogue.ts`, `lookup.ts`, `discover.ts`). Only artist, album or song names go out; audio and the list of tracks never leave the device.
- The account is optional (`src/lib/account.ts`, `sync.ts`): it shares playlists, likes, hearted artists, "Da avere" and listens between the devices of one person through a Supabase table, one row per part. Each device merges against what was last agreed (`base`), so removals travel and nothing is lost offline. Songs are named between devices by `sync-songs.ts`, never by track id or path; songs a device lacks must stay in what it sends back. Files, pictures and corrections are not shared. Address and publishable key are public; rows are protected by `supabase/migrations`, and emails allowed to register are never committed.
- Offline support uses `vite-plugin-pwa` (generateSW) registered only from `src/lib/pwa.ts`, which refuses previews and dev: never register a service worker elsewhere.
- Listener choices, the last listening session and play counts also live in IndexedDB (`settings`, `plays` and `history` stores), read through `src/hooks/use-settings.ts`: backups must carry everything a new device needs.
- The music folder (`src/lib/folder.ts`, `folder-sync.ts`) is read in place, never copied and never written to. Tracks with a `path` belong to it. Nothing is removed from the library unless the whole folder was read; above 10% the listener is asked. Fields in `edited` are never overwritten by the file.
- Albums are told apart with `albumIdOf`, not by name: same title by different artists means different albums, except Disney films.
- `npm run test:pages` (`e2e/pages.mjs`) opens every page of the build at phone size, with an invented library, and fails on script errors, content cut off by the screen and WCAG AA problems; GitHub runs it before publishing. A new page or panel goes in its list.
- Looks (`src/lib/look.ts`, `src/themes.css`): a theme only sets tint, main colour and section colours; light or dark follows the device. Colours in components come from the variables, never written by hand. The first look, "onda", stays in `src/styles.css`.
- The equalizer graph (`src/lib/audio-graph.ts`) is created only once the listener turns it on: routing audio through Web Audio can stop background playback on iOS.
- The clock (`src/routes/clock.tsx`, `use-clock.ts`) plays short pieces with an audio element of its own, never through the queue, and never over music being heard. On a phone it opens from the top bar, and the app keeps the screen on (`awake`). Its songs (`src/lib/clock-songs.ts`) are a general list with the length of the recording the seconds refer to; which ones the listener has is only worked out on the device. The same songs fill the silent clocks, which show the song being heard while Onda plays: the widget of the phone (`use-clock-widget.ts`, `ClockWidget.java`, which chooses the song as `songAt` and `nextSong` do) and the little window above the others on a computer (`ClockWindow.tsx`, `clock-window.ts`).
