-- Resonate's approvals move to Passport (schema `passport`, owned by the Passport repo, in the
-- shared Supabase project Ensemble). Who may use Resonate's cloud is now
-- passport.is_member('resonate'); admins are Passport's admins.
--
-- What Resonate's code calls stays as it was, so nothing else changes:
--   • public.is_approved() / public.is_admin() — every row policy, the realtime and storage
--     policies — now ask Passport;
--   • public.accounts — was a table, now a view of the signed-in person's own row, same columns
--     (the app, older app versions still on phones, and the mcp Edge Function read it);
--   • admin_accounts() / admin_set_approved() — the admin page — read and write Passport's
--     memberships (so an approval made here is in Passport's audit log too).
-- The table's rows were copied into Passport when it was created (passport:20261213000002).

-- ---------------------------------------------------------------- the table goes

drop trigger if exists on_auth_user_saved on auth.users;
drop function if exists private.sync_account();
drop table public.accounts; -- (its policy, trigger accounts_stamp_approval and constraints with it)
drop function if exists private.stamp_approval();

-- ---------------------------------------------------------------- the checks

create or replace function public.is_approved() returns boolean
  language sql stable security invoker set search_path = '' as $$
  select passport.is_member('resonate')
$$;

create or replace function public.is_admin() returns boolean
  language sql stable security definer set search_path = '' as $$
  select passport.is_admin()
$$;

-- ---------------------------------------------------------------- public.accounts, as a view

-- The signed-in person's row (none signed out). security definer: Passport's tables have no grants.
create function public.my_account()
  returns table (user_id uuid, email text, approved boolean, admin boolean, approved_at timestamptz, created_at timestamptz)
  language sql stable security definer set search_path = '' as $$
  select a.user_id, a.email, passport.is_member('resonate'), a.admin and not a.suspended,
    case when m.status = 'approved' then m.decided_at end, a.created_at
  from passport.accounts a
  left join passport.memberships m on m.user_id = a.user_id and m.app_id = 'resonate'
  where a.user_id = (select auth.uid())
$$;
revoke all on function public.my_account() from public, anon;
grant execute on function public.my_account() to authenticated;

create view public.accounts with (security_invoker = true) as select * from public.my_account();
comment on view public.accounts is
  'The signed-in person''s account as Resonate sees it, from Passport (approved = may use Resonate''s cloud). Approve in Passport''s admin page.';
revoke all on public.accounts from anon, authenticated;
grant select on public.accounts to authenticated;

-- ---------------------------------------------------------------- the admin page

create or replace function public.admin_accounts()
  returns table (user_id uuid, email text, approved boolean, admin boolean, created_at timestamptz,
                 approved_at timestamptz, last_sign_in_at timestamptz, songs int, last_sync timestamptz)
  language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.admin_check();
  return query
    select a.user_id, a.email, coalesce(m.status = 'approved' and not a.suspended, false), a.admin, a.created_at,
      case when m.status = 'approved' then m.decided_at end, u.last_sign_in_at,
      (select count(*)::int from public.sync_items s where s.user_id = a.user_id and s.kind = 'song' and not s.deleted),
      (select max(s.updated_at) from public.sync_items s where s.user_id = a.user_id)
    from passport.accounts a
    left join passport.memberships m on m.user_id = a.user_id and m.app_id = 'resonate'
    left join auth.users u on u.id = a.user_id
    -- (everyone who asked for Resonate or has data in it — not every Passport account)
    where m.user_id is not null or exists (select 1 from public.sync_items s where s.user_id = a.user_id)
    order by a.created_at desc;
end $$;

-- Approve, or take back: Passport's membership (approved / denied if never approved / revoked).
create or replace function public.admin_set_approved(target uuid, on_ boolean) returns void
  language plpgsql security definer set search_path = '' as $$
declare st text;
begin
  perform private.admin_check();
  if target = (select auth.uid()) and not on_ then raise exception 'not your own account' using errcode = '42501'; end if;
  select m.status into st from passport.memberships m where m.user_id = target and m.app_id = 'resonate';
  perform passport.admin_set_membership(target, 'resonate',
    case when on_ then 'approved' when st = 'approved' then 'revoked' else 'denied' end);
end $$;
