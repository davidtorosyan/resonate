-- Songs written in Resonate (the editor: a song row whose data.source is 'compose') get their own
-- limit, 100, beside the 20 for every other song (imported MusicXML, PDFs) — the owner, v229: a
-- written song is a few KB of MusicXML, no PDF. public/sync.js SONG_LIMIT 20 / WRITTEN_LIMIT 100.
-- Files: 60 → 180 (a written song has one file, its .xml.gz). Rows: 400 → 1000 (100 more songs
-- and their settings). Profiles (20), 3 MB a document and 10 MB a file are unchanged.
-- create or replace keeps the trigger's binding and grants (as 20261120010000_sync_limits_20.sql).

create or replace function private.sync_song_count(uid uuid, written boolean, eid text) returns integer
  language sql stable security definer set search_path = '' as $$
  select count(*)::int from public.sync_items
  where user_id = uid and not deleted and kind = 'song' and id <> eid
    and (coalesce(data->>'source', '') = 'compose') = written
$$;
revoke all on function private.sync_song_count(uuid, boolean, text) from public, anon, authenticated;
grant execute on function private.sync_song_count(uuid, boolean, text) to authenticated;

create or replace function private.sync_items_write() returns trigger
  language plpgsql set search_path = '' as $$
declare
  written boolean;
begin
  if tg_op = 'UPDATE' then
    if new.modified_at <= old.modified_at then
      return null; -- last writer wins: the stored row is newer (or the same change again)
    end if;
    new.user_id := old.user_id;
  end if;
  new.updated_at := now();
  if new.deleted then
    new.data := null;
  elsif tg_op = 'INSERT' or old.deleted then -- a row that starts to count (not counting itself)
    written := coalesce(new.data->>'source', '') = 'compose';
    if new.kind = 'song' and written and private.sync_song_count(new.user_id, true, new.id) >= 100 then
      raise exception 'written song limit reached (100)' using errcode = 'P0001', hint = 'resonate:limit:song';
    elsif new.kind = 'song' and not written and private.sync_song_count(new.user_id, false, new.id) >= 20 then
      raise exception 'song limit reached (20)' using errcode = 'P0001', hint = 'resonate:limit:song';
    elsif new.kind = 'profile' and private.sync_count(new.user_id, 'profile', new.kind, new.id) >= 20 then
      raise exception 'profile limit reached (20)' using errcode = 'P0001', hint = 'resonate:limit:profile';
    elsif private.sync_count(new.user_id, null, new.kind, new.id) >= 1000 then
      raise exception 'item limit reached (1000)' using errcode = 'P0001', hint = 'resonate:limit:items';
    end if;
  end if;
  return new;
end $$;
revoke all on function private.sync_items_write() from public, anon, authenticated;

alter policy "songs: approved users add files" on storage.objects
  with check (bucket_id = 'songs' and (storage.foldername(name))[1] = (select auth.uid())::text
              and (select public.is_approved())
              and private.song_file_count((select auth.uid())) < 180);
