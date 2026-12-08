-- Sharing (v198; the owner: share links anyone can open without an account, live, a day / a week /
-- no end, turned off at will, the viewer able to copy the song; and a better conversion — or the fixes
-- made on it — of the same PDF offered to everyone who has that PDF).

-- --- Share links ------------------------------------------------------------------------------------
-- One row a link. The owner's app session makes, lists, turns off and deletes its own links; anyone with
-- the token (anon too) reads the song through share_open() and its files through the storage policy
-- below — only while the link is on and not expired, and only that song's two files.
create table if not exists public.share_links (
  token text primary key check (token ~ '^[A-Za-z0-9_-]{16,40}$'),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  song text not null check (length(song) between 1 and 80),
  title text not null default '' check (length(title) <= 300),
  created_at timestamptz not null default now(),
  expires_at timestamptz,
  disabled boolean not null default false
);
create index if not exists share_links_user on public.share_links (user_id, song);
alter table public.share_links enable row level security;
drop policy if exists "own links" on public.share_links;
create policy "own links" on public.share_links for all to authenticated
  using (user_id = (select auth.uid()) and (select public.is_approved()) and (select public.is_app_session()))
  with check (user_id = (select auth.uid()) and (select public.is_approved()) and (select public.is_app_session()));
grant select, insert, update, delete on public.share_links to authenticated;

-- The song behind an active link: its title, files, sha, source, engine, the owner's corrections, when
-- the link ends and whether the caller owns it. null: no such link, off, or expired.
create or replace function public.share_open(p_token text) returns jsonb
  language plpgsql stable security definer set search_path = '' as $$
declare l public.share_links; s public.sync_items; c jsonb;
begin
  select * into l from public.share_links where token = p_token;
  if not found or l.disabled or (l.expires_at is not null and l.expires_at < now()) then return null; end if;
  select * into s from public.sync_items where user_id = l.user_id and kind = 'song' and id = l.song and not deleted;
  if not found then return null; end if;
  select data into c from public.score_corrections where user_id = l.user_id and song = l.song;
  return jsonb_build_object(
    'song', l.song, 'title', coalesce(nullif(s.data->>'title', ''), l.title),
    'xml', s.data->'xml'->>'path', 'pdf', s.data->'pdf'->>'path', 'pdf_name', s.data->'pdf'->>'name',
    'sha', s.data->>'sha', 'source', s.data->>'source', 'engine', s.data->'engine',
    'expires_at', l.expires_at, 'mine', l.user_id = auth.uid(),
    'corrections', coalesce(c->'items', '[]'::jsonb), 'modified_at', s.modified_at);
end $$;
revoke all on function public.share_open(text) from public;
grant execute on function public.share_open(text) to anon, authenticated;

-- A file of the songs bucket an active link shares (its owner's folder, the linked song's .xml.gz / .pdf).
create or replace function public.shared_file(p_name text) returns boolean
  language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.share_links l
    where not l.disabled and (l.expires_at is null or l.expires_at > now())
      and p_name in (l.user_id::text || '/' || l.song || '.xml.gz', l.user_id::text || '/' || l.song || '.pdf'))
$$;
revoke all on function public.shared_file(text) from public;
grant execute on function public.shared_file(text) to anon, authenticated;

drop policy if exists "songs: shared by link" on storage.objects;
create policy "songs: shared by link" on storage.objects for select to anon, authenticated
  using (bucket_id = 'songs' and public.shared_file(name));

-- --- Shared conversions -------------------------------------------------------------------------------
-- One row a PDF (its sha256): the best conversion of it anyone approved has made — the newest engine
-- (n.m) wins; on the same notes, the copy with more corrections. Read only by someone who sends the same
-- PDF's sha (they hold the PDF), only through the functions below; no table grants.
create table if not exists public.shared_conversions (
  pdf_sha text primary key check (pdf_sha ~ '^[0-9a-f]{64}$'),
  xml_sha text not null,
  n int not null default 0,
  m int not null default 0,
  xml text not null check (octet_length(xml) <= 8000000),
  corr jsonb not null default '[]'::jsonb check (jsonb_typeof(corr) = 'array'),
  corr_n int not null default 0,
  title text not null default '',
  by_user uuid not null,
  at timestamptz not null default now(),
  corr_at timestamptz
);
alter table public.shared_conversions enable row level security;
revoke all on public.shared_conversions from public, anon, authenticated;

create or replace function private.share_check() returns void
  language plpgsql stable security definer set search_path = '' as $$
begin
  if not (public.is_approved() and public.is_app_session()) then
    raise exception 'approved accounts only' using errcode = '42501';
  end if;
end $$;
revoke all on function private.share_check() from public, anon, authenticated;

-- What's offered for a PDF: engine, xml_sha, corrections' count, whether it's the caller's own. No XML.
create or replace function public.conversion_offer(p_pdf_sha text) returns jsonb
  language plpgsql stable security definer set search_path = '' as $$
declare r public.shared_conversions;
begin
  perform private.share_check();
  select * into r from public.shared_conversions where pdf_sha = p_pdf_sha;
  if not found then return null; end if;
  return jsonb_build_object('xml_sha', r.xml_sha, 'n', r.n, 'm', r.m, 'corr_n', r.corr_n, 'at', r.at,
    'corr_at', r.corr_at, 'mine', r.by_user = auth.uid());
end $$;
revoke all on function public.conversion_offer(text) from public, anon;
grant execute on function public.conversion_offer(text) to authenticated;

-- The conversion itself (XML + corrections).
create or replace function public.conversion_get(p_pdf_sha text) returns jsonb
  language plpgsql stable security definer set search_path = '' as $$
declare r public.shared_conversions;
begin
  perform private.share_check();
  select * into r from public.shared_conversions where pdf_sha = p_pdf_sha;
  if not found then return null; end if;
  return jsonb_build_object('xml', r.xml, 'xml_sha', r.xml_sha, 'n', r.n, 'm', r.m, 'corr', r.corr, 'title', r.title);
end $$;
revoke all on function public.conversion_get(text) from public, anon;
grant execute on function public.conversion_get(text) to authenticated;

-- Offer my conversion of a PDF: kept when there's none, when its engine is newer, or on the same notes
-- with more corrections. → 'kept' | 'older' (nothing changed).
create or replace function public.conversion_share(p_pdf_sha text, p_xml text, p_n int, p_m int, p_corr jsonb, p_title text)
  returns text language plpgsql security definer set search_path = '' as $$
declare r public.shared_conversions; x text; cn int;
begin
  perform private.share_check();
  if p_pdf_sha !~ '^[0-9a-f]{64}$' or p_xml is null or octet_length(p_xml) > 8000000 then
    raise exception 'bad conversion' using errcode = '22023';
  end if;
  x := encode(sha256(convert_to(p_xml, 'UTF8')), 'hex');
  p_corr := case when jsonb_typeof(p_corr) = 'array' then p_corr else '[]'::jsonb end;
  cn := jsonb_array_length(p_corr);
  select * into r from public.shared_conversions where pdf_sha = p_pdf_sha for update;
  if not found then
    insert into public.shared_conversions (pdf_sha, xml_sha, n, m, xml, corr, corr_n, title, by_user, corr_at)
      values (p_pdf_sha, x, p_n, p_m, p_xml, p_corr, cn, left(coalesce(p_title, ''), 300), auth.uid(), case when cn > 0 then now() end);
    return 'kept';
  end if;
  if (p_n, p_m) > (r.n, r.m) then
    update public.shared_conversions set xml_sha = x, n = p_n, m = p_m, xml = p_xml, corr = p_corr, corr_n = cn,
      title = left(coalesce(p_title, ''), 300), by_user = auth.uid(), at = now(), corr_at = case when cn > 0 then now() end
      where pdf_sha = p_pdf_sha;
    return 'kept';
  end if;
  if x = r.xml_sha and (cn > r.corr_n or (r.by_user = auth.uid() and p_corr is distinct from r.corr)) then
    update public.shared_conversions set corr = p_corr, corr_n = cn, corr_at = now(), by_user = auth.uid() where pdf_sha = p_pdf_sha;
    return 'kept';
  end if;
  return 'older';
end $$;
revoke all on function public.conversion_share(text, text, int, int, jsonb, text) from public, anon;
grant execute on function public.conversion_share(text, text, int, int, jsonb, text) to authenticated;
