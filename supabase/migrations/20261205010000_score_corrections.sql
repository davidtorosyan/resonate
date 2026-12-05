-- Corrections (v161): bars an assistant corrected in a song, kept beside it — never in the stored
-- MusicXML (the owner, 2026-12-05). One row a song: data = { v: 1, items: [{ id, part, measure, xml
-- (the whole corrected <measure>), was (the bar as the assistant read it, null when its file isn't in
-- the cloud), why, by, at }] }. Written by the account's assistants (control_resonate correct_bars,
-- remove_correction, clear_corrections) and by the app (a deleted song's row goes); read by both. The
-- app is told at once over Realtime (the account's private topic, event "corrections").

create table public.score_corrections (
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  song       text not null check (char_length(song) between 1 and 100),
  data       jsonb not null check (pg_column_size(data) <= 1048576),
  updated_at timestamptz not null default now(),
  primary key (user_id, song)
);

alter table public.score_corrections enable row level security;
revoke all on public.score_corrections from anon, authenticated;
grant select, insert, update, delete on public.score_corrections to authenticated;

-- Own rows, approved accounts; assistants (a token with a client_id) may write here — that's the point.
create policy "own" on public.score_corrections for all to authenticated
  using (user_id = (select auth.uid()) and (select public.is_approved()))
  with check (user_id = (select auth.uid()) and (select public.is_approved()));

create or replace function private.score_corrections_send() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op <> 'DELETE' then new.updated_at := now(); end if;
  perform realtime.send(jsonb_build_object('song', coalesce(new.song, old.song)), 'corrections', 'user:' || coalesce(new.user_id, old.user_id)::text, true);
  return coalesce(new, old);
end $$;
revoke all on function private.score_corrections_send() from public, anon, authenticated;

create trigger score_corrections_stamp before insert or update on public.score_corrections
  for each row execute function private.score_corrections_send();
create trigger score_corrections_gone after delete on public.score_corrections
  for each row execute function private.score_corrections_send();
