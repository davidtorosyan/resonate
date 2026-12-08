-- How many people opened a share link: one row a viewer (a random id each browser keeps), counted on
-- share_links.opens. The owner's own opens don't count. Read by the owner with the link's row.
alter table public.share_links add column if not exists opens int not null default 0;
create table if not exists public.share_opens (
  token text not null references public.share_links(token) on delete cascade,
  viewer text not null check (viewer ~ '^[A-Za-z0-9_-]{8,40}$'),
  at timestamptz not null default now(),
  primary key (token, viewer)
);
alter table public.share_opens enable row level security;
revoke all on public.share_opens from public, anon, authenticated;

drop function if exists public.share_open(text);
create or replace function public.share_open(p_token text, p_viewer text default null) returns jsonb
  language plpgsql volatile security definer set search_path = '' as $$
declare l public.share_links; s public.sync_items; c jsonb; n int;
begin
  select * into l from public.share_links where token = p_token;
  if not found or l.disabled or (l.expires_at is not null and l.expires_at < now()) then return null; end if;
  select * into s from public.sync_items where user_id = l.user_id and kind = 'song' and id = l.song and not deleted;
  if not found then return null; end if;
  if p_viewer ~ '^[A-Za-z0-9_-]{8,40}$' and l.user_id is distinct from auth.uid() then
    insert into public.share_opens (token, viewer) values (l.token, p_viewer) on conflict do nothing;
    get diagnostics n = row_count;
    if n > 0 then update public.share_links set opens = opens + 1 where token = l.token; end if;
  end if;
  select data into c from public.score_corrections where user_id = l.user_id and song = l.song;
  return jsonb_build_object(
    'song', l.song, 'title', coalesce(nullif(s.data->>'title', ''), l.title),
    'xml', s.data->'xml'->>'path', 'pdf', s.data->'pdf'->>'path', 'pdf_name', s.data->'pdf'->>'name',
    'sha', s.data->>'sha', 'source', s.data->>'source', 'engine', s.data->'engine',
    'expires_at', l.expires_at, 'mine', l.user_id = auth.uid(),
    'corrections', coalesce(c->'items', '[]'::jsonb), 'modified_at', s.modified_at);
end $$;
revoke all on function public.share_open(text, text) from public;
grant execute on function public.share_open(text, text) to anon, authenticated;
