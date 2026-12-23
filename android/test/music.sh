#!/bin/bash
# A small music library for the tests: 8 albums of 5 short songs, each with its own cover.
set -e
root=$1
n=0
for album in 1 2 3 4 5 6 7 8; do
  dir="$root/Stranieri/A/Artista $album/Album è $album?"
  dir="${dir//\?/_}"
  mkdir -p "$dir"
  ffmpeg -v error -y -f lavfi -i "color=s=500x500:c=0x$((album + 1))0$((9 - album))0a0" -frames:v 1 "/tmp/cover$album.jpg"
  for song in 1 2 3 4 5; do
    n=$((n + 1))
    ext=mp3
    [ $song = 5 ] && ext=flac
    ffmpeg -v error -y -f lavfi -i "sine=frequency=$((200 + n * 15)):duration=$((20 + song))" -i "/tmp/cover$album.jpg" \
      -map 0 -map 1 -c:v copy -disposition:v attached_pic \
      -metadata title="Brano $album.$song #100% & più" -metadata artist="Artista $album" \
      -metadata album="Album è $album" -metadata genre=$([ $album = 1 ] && echo Natale || echo Pop) \
      -metadata date=$((1980 + album)) -metadata track=$song \
      "$dir/0$song Brano $album.$song #100% & più.$ext"
  done
done
echo "not music" > "$root/leggimi.txt"
