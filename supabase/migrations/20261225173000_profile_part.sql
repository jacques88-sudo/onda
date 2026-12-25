-- The picture of the listener travels with the rest.
alter table public.shared_parts drop constraint shared_parts_part_check;
alter table public.shared_parts add constraint shared_parts_part_check
  check (part in ('likes', 'playlists', 'artists', 'wanted', 'plays', 'profile'));
