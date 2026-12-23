const MIME_BY_EXT: Record<string, string> = {
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  mp4: "audio/mp4",
  aac: "audio/aac",
  flac: "audio/flac",
  wav: "audio/wav",
  ogg: "audio/ogg",
  oga: "audio/ogg",
  opus: "audio/ogg",
  weba: "audio/webm",
  webm: "audio/webm",
};

function extensionOf(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot >= 0 ? name.slice(dot + 1).toLowerCase() : "";
}

export const hasAudioName = (name: string) => extensionOf(name) in MIME_BY_EXT;
/** What kind of sound a file holds, from its name. */
export const mimeOf = (name: string) => MIME_BY_EXT[extensionOf(name)] ?? "audio/mpeg";
