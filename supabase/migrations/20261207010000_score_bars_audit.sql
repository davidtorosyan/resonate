-- Auditing a song without a device (v188, the owner 2026-12-07: "an AI could offline inspect it… even
-- if I don't have the app open").
--
-- score_bars: the song's original PDF cut into its systems, each labelled with the bars it holds (the
-- PDF map Play's 📄 uses: pdfmap.js), as JPEG — one row a PDF page. Written by the app (public/barshare.js)
-- on a device that has the song's PDF, once an assistant has connected to the account; `sha` = the
-- stored MusicXML it was mapped from (sync's sha: a Reconvert makes it stale until the device cuts it
-- again). Read by read_resonate bars. Deleted with the song (forget.js).
--
-- score_audit: an assistant's progress auditing a song against its PDF — the bars checked, the ones
-- left unsure — so an interrupted audit picks up where it left off (control_resonate audit_mark,
-- read_resonate audit). Assistants write it; nothing in the app reads it. Its own table: a change to
-- score_corrections reopens the song on the devices.

create table public.score_bars (
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  song       text not null check (char_length(song) between 1 and 100),
  page       integer not null check (page between 1 and 500),     -- the PDF page (1-based)
  sha        text,                                                  -- the stored MusicXML it was mapped from
  measures   text[] not null default '{}',                          -- every bar number on the page, in order
  data       jsonb not null check (pg_column_size(data) <= 2097152), -- { v, systems: [{ measures, img }] }
  updated_at timestamptz not null default now(),
  primary key (user_id, song, page)
);
alter table public.score_bars enable row level security;
revoke all on public.score_bars from anon, authenticated;
grant select, insert, update, delete on public.score_bars to authenticated;
create policy "read own" on public.score_bars for select to authenticated
  using (user_id = (select auth.uid()) and (select public.is_approved()));
create policy "app writes own" on public.score_bars for all to authenticated
  using (user_id = (select auth.uid()) and (select public.is_approved()) and (select public.is_app_session()))
  with check (user_id = (select auth.uid()) and (select public.is_approved()) and (select public.is_app_session()));

create table public.score_audit (
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  song       text not null check (char_length(song) between 1 and 100),
  data       jsonb not null check (pg_column_size(data) <= 262144), -- { v, checked: [bar], unsure: [{ measure, part, note }], notes }
  updated_at timestamptz not null default now(),
  primary key (user_id, song)
);
alter table public.score_audit enable row level security;
revoke all on public.score_audit from anon, authenticated;
grant select, insert, update, delete on public.score_audit to authenticated;
create policy "own" on public.score_audit for all to authenticated
  using (user_id = (select auth.uid()) and (select public.is_approved()))
  with check (user_id = (select auth.uid()) and (select public.is_approved()));
