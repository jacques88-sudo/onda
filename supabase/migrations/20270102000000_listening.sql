-- The song being heard, so that another device can go on from there: see src/lib/listening.ts.
alter table public.shared_parts drop constraint shared_parts_part_check;
alter table public.shared_parts add constraint shared_parts_part_check
  check (part in ('likes', 'playlists', 'artists', 'wanted', 'plays', 'profile', 'listening'));
