/** An invented library, with the awkward cases a real one has. Never the owner's music. */

const ARTISTS = [
  "Aurora Bassi",
  "Banda del Molo",
  "Cinque Fari",
  "Delta Kids",
  "Elio Sabbia",
  "Farfalle",
  "Gli Ultimi Treni",
  "Holly Grey",
  "Isola Nord",
  "Jet Lag",
  "Kite & The Winds",
  "Lena Moro",
  "Mare Mosso",
  "Nora Quay",
  "Orchestra Pigra",
  "Pietra",
  "Quasar",
  "Rosa Vento",
  "Sasso",
  "The Lanterns",
  "Uma",
  "Vera Luce",
  "Wax",
  "Yuri",
  "Zeno",
  "99 Lune",
  "AC/DB",
];
const GENRES = ["Pop", "Rock", "Cantautorato", "Rap", "Dance", "Natale", "Bambini", "Disney"];
const WORDS = [
  "Sale",
  "Notte",
  "Strada",
  "Vetro",
  "Luna",
  "Porto",
  "Fuoco",
  "Neve",
  "Radio",
  "Settembre",
];
const DAY = 86_400_000;

const suggestion = (id, artist) => ({
  id,
  title: `${WORDS[id % 10]} d'inverno`,
  artist,
  album: "Un altro disco",
  cover: "",
  seconds: 200,
  because: ARTISTS[id % ARTISTS.length],
  fresh: id % 3 > 0,
  looked: true,
});

export function library(now) {
  const tracks = [];
  ARTISTS.forEach((artist, a) => {
    for (let b = 0; b <= a % 3; b++) {
      for (let c = 0; c < 4; c++) {
        const id = `t${tracks.length}`;
        tracks.push({
          id,
          // The first ones are kept in the app, so they can be played.
          ...(tracks.length < 12
            ? {}
            : { path: `${a % 2 ? "Italiani" : "Stranieri"}/${artist}/${id}.mp3` }),
          title: `${WORDS[(a + b + c) % 10]} ${WORDS[(a * 3 + c) % 10].toLowerCase()}`,
          artist,
          album: `${WORDS[(a + b * 4) % 10]} ${1970 + a + b}`,
          genres: [GENRES[(a + b) % GENRES.length]],
          duration_seconds: 150 + ((a * 37 + c * 11) % 200),
          // As in a record of which only some songs are there; nobody knows the number of the last.
          track_no: [3, 7, 11, null][c],
          year: 1970 + a + b * 9,
          cover_id: (a + b) % 4 === 0 ? null : `c${(a + b) % 6}`,
          cover_checked: true,
          mime_type: "audio/wav",
          size_bytes: 5_000_000,
          liked: (a + c) % 7 === 0,
          created_at: now - (a * 3 + b) * DAY,
        });
      }
    }
  });
  Object.assign(tracks[0], {
    title:
      "Una canzone dal titolo lunghissimo che non sta mai in una riga sola (feat. Orchestra Pigra)",
    artist: "Associazione Musicale dei Suonatori di Fisarmonica della Valle",
    album: "Raccolta completa delle esibizioni in piazza, parte seconda",
  });
  Object.assign(tracks[1], { artist: "", album: "", year: null, genres: [], track_no: null });
  Object.assign(tracks[2], {
    title: "Precipitevolissimevolmentesenzaspazidasolitutta",
    genres: ["Rock"],
  });
  const ids = tracks.map((t) => t.id);
  return {
    tracks,
    playlists: [
      { id: "p1", name: "In macchina", created_at: now, trackIds: ids.slice(0, 30) },
      {
        id: "p2",
        name: "Una playlist con un nome davvero molto lungo da leggere",
        created_at: now,
        trackIds: ids.slice(5, 9),
      },
      { id: "p3", name: "Vuota", created_at: now, trackIds: [] },
    ],
    plays: ids.slice(0, 40).map((id, i) => ({ id, count: 40 - i, last_played: now - i * DAY })),
    history: ids.slice(0, 40).map((track_id, i) => ({ track_id, at: now - i * DAY })),
    // The list of "Scopri" and the songs to have. Made long ago, it stays as no network answers.
    discover: {
      week: "2020-01-06",
      songs: ARTISTS.map((artist, i) => suggestion(i + 1, `${artist} Junior`)),
      saved: ARTISTS.slice(0, 5).map((artist, i) => suggestion(i + 101, `${artist} Senior`)),
      proposed: [],
      recentSeeds: [],
    },
  };
}

/** Runs in the page: fills the storage the app has just created. */
export async function fill({ tracks, playlists, plays, history, discover, look }) {
  const db = await new Promise((resolve, reject) => {
    const ask = indexedDB.open("onda");
    ask.onsuccess = () => resolve(ask.result);
    ask.onerror = () => reject(ask.error);
  });
  const covers = [];
  for (let i = 0; i < 6; i++) {
    const canvas = Object.assign(document.createElement("canvas"), { width: 300, height: 300 });
    const pen = canvas.getContext("2d");
    pen.fillStyle = `hsl(${i * 60} 55% 45%)`;
    pen.fillRect(0, 0, 300, 300);
    pen.fillStyle = "#fff";
    pen.fillRect(40 + i * 20, 60, 90, 180);
    covers.push(await new Promise((done) => canvas.toBlob(done, "image/png")));
  }
  // Thirty seconds of silence.
  const rate = 8000;
  const wav = new DataView(new ArrayBuffer(44 + rate * 30));
  const text = (at, value) => [...value].forEach((c, i) => wav.setUint8(at + i, c.charCodeAt(0)));
  text(0, "RIFF");
  wav.setUint32(4, 36 + rate * 30, true);
  text(8, "WAVEfmt ");
  wav.setUint32(16, 16, true);
  wav.setUint16(20, 1, true);
  wav.setUint16(22, 1, true);
  wav.setUint32(24, rate, true);
  wav.setUint32(28, rate, true);
  wav.setUint16(32, 1, true);
  wav.setUint16(34, 8, true);
  text(36, "data");
  wav.setUint32(40, rate * 30, true);
  new Uint8Array(wav.buffer).fill(128, 44);
  const song = new Blob([wav], { type: "audio/wav" });

  const tx = db.transaction(
    ["tracks", "files", "covers", "playlists", "plays", "history", "settings"],
    "readwrite",
  );
  tracks.forEach((t) => tx.objectStore("tracks").put(t));
  tracks.slice(0, 12).forEach((t) => tx.objectStore("files").put(song, t.id));
  covers.forEach((cover, i) => tx.objectStore("covers").put(cover, `c${i}`));
  playlists.forEach((p) => tx.objectStore("playlists").put(p));
  plays.forEach((p) => tx.objectStore("plays").put(p));
  history.forEach((h) => tx.objectStore("history").add(h));
  tx.objectStore("settings").put(discover, "discover");
  if (look) tx.objectStore("settings").put(look, "look");
  tx.objectStore("settings").put(
    [{ id: "f1", name: "Per i viaggi in macchina", playlists: ["p2"] }],
    "playlist-folders",
  );
  await new Promise((resolve, reject) => {
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}
