-- Admin accounts (v194; the owner: "admin accounts to have a view … to see other accounts, their approval
-- status, their songs … approve accounts from there … copy their song to my account, its pdf as well as
-- current conversion").
--
-- public.accounts.admin: set only with SQL (no API can change an accounts row). What an admin sees of
-- other accounts goes through security-definer functions that check public.is_admin() and an app session
-- (an assistant's token — with a client_id — never gets them), so no table's row policies widen: the
-- sync, which reads sync_items by RLS alone, still sees only its own rows. The one widening: an admin's
-- app session may READ other accounts' files in the songs bucket (the copy downloads them); nothing in the
-- app lists that bucket, and writes / deletes stay one's own folder.

alter table public.accounts add column if not exists admin boolean not null default false;
comment on column public.accounts.admin is 'An admin sees every account, approves accounts and copies their songs (admin.html). Set with SQL only.';

-- Is the signed-in user an admin? (security definer: the policies below call it on storage.objects)
create or replace function public.is_admin() returns boolean
  language sql stable security definer set search_path = '' as $$
  select coalesce((select a.admin from public.accounts a where a.user_id = (select auth.uid())), false)
$$;
revoke all on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;

create or replace function private.admin_check() returns void
  language plpgsql stable security definer set search_path = '' as $$
begin
  if not (public.is_admin() and public.is_app_session()) then
    raise exception 'admins only' using errcode = '42501';
  end if;
end $$;
revoke all on function private.admin_check() from public, anon, authenticated;

-- Every account: who, approved, admin, when made / approved / last signed in, its songs in the cloud
-- and when it last synced anything.
create or replace function public.admin_accounts()
  returns table (user_id uuid, email text, approved boolean, admin boolean, created_at timestamptz,
                 approved_at timestamptz, last_sign_in_at timestamptz, songs int, last_sync timestamptz)
  language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.admin_check();
  return query
    select a.user_id, a.email, a.approved, a.admin, a.created_at, a.approved_at, u.last_sign_in_at,
      (select count(*)::int from public.sync_items s where s.user_id = a.user_id and s.kind = 'song' and not s.deleted),
      (select max(s.updated_at) from public.sync_items s where s.user_id = a.user_id)
    from public.accounts a left join auth.users u on u.id = a.user_id
    order by a.created_at desc;
end $$;
revoke all on function public.admin_accounts() from public, anon;
grant execute on function public.admin_accounts() to authenticated;

-- Approve (or un-approve) an account. An admin can't un-approve itself here.
create or replace function public.admin_set_approved(target uuid, on_ boolean) returns void
  language plpgsql security definer set search_path = '' as $$
begin
  perform private.admin_check();
  if target = (select auth.uid()) and not on_ then raise exception 'not your own account' using errcode = '42501'; end if;
  update public.accounts set approved = on_ where user_id = target;
end $$;
revoke all on function public.admin_set_approved(uuid, boolean) from public, anon;
grant execute on function public.admin_set_approved(uuid, boolean) to authenticated;

-- An account's songs as its sync rows (title, files' paths, sha, engine, added…).
create or replace function public.admin_songs(target uuid)
  returns table (id text, data jsonb, modified_at timestamptz, updated_at timestamptz)
  language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.admin_check();
  return query
    select s.id, s.data, s.modified_at, s.updated_at from public.sync_items s
    where s.user_id = target and s.kind = 'song' and not s.deleted
    order by s.modified_at desc;
end $$;
revoke all on function public.admin_songs(uuid) from public, anon;
grant execute on function public.admin_songs(uuid) to authenticated;

-- A song's corrections (score_corrections' data), copied with the song.
create or replace function public.admin_corrections(target uuid, song_id text) returns jsonb
  language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.admin_check();
  return (select c.data from public.score_corrections c where c.user_id = target and c.song = song_id);
end $$;
revoke all on function public.admin_corrections(uuid, text) from public, anon;
grant execute on function public.admin_corrections(uuid, text) to authenticated;

-- An admin's app session reads any account's song files (MusicXML, PDF).
create policy "songs: admins read any file" on storage.objects for select to authenticated
  using (bucket_id = 'songs' and (select public.is_admin()) and (select public.is_app_session()));
