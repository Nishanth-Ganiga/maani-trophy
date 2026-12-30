-- =====================================================================
--  LIVE AUCTION  (run this whole file once in Supabase -> SQL Editor)
--  Safe to run more than once.
--  Rules: every team has 100 points, must buy exactly 8 players (+1 icon player = 9),
--         base price 1 point, every bid is +1, only the admin can change anything.
-- =====================================================================

-- 1. Auction fields on players -----------------------------------------
alter table public.players add column if not exists auction_status text not null default 'pending';
alter table public.players drop constraint if exists players_auction_status_check;
alter table public.players add constraint players_auction_status_check
  check (auction_status in ('pending','sold','unsold','unsold_final','absent'));
alter table public.players add column if not exists sold_team_id uuid references public.teams(id) on delete set null;
alter table public.players add column if not exists sold_price int;
alter table public.players add column if not exists decided_at timestamptz;
alter table public.players add column if not exists decided_round smallint;
-- small copy of the photo for the public website (the original stays for the PDF)
alter table public.players add column if not exists thumb_url text;

-- Public visitors may only insert the registration columns (they can never set auction fields)
revoke insert on public.players from anon, authenticated;
grant insert (full_name, phone, photo_url, thumb_url, role, jersey_name, jersey_size) on public.players to anon, authenticated;

-- 2. Live auction state (one row) -----------------------------------------
create table if not exists public.auction_state (
  id int primary key default 1 check (id = 1),
  status text not null default 'not_started' check (status in ('not_started','live','ended')),
  round smallint not null default 1,
  current_player_id uuid references public.players(id) on delete set null,
  current_bid int not null default 1,
  current_team_id uuid references public.teams(id) on delete set null,
  draw_no int not null default 0,
  updated_at timestamptz not null default now()
);
insert into public.auction_state (id) values (1) on conflict do nothing;
-- break state + a message shown to everyone
alter table public.auction_state add column if not exists note text;
-- every bid of the current player (so the admin can undo bids one by one)
alter table public.auction_state add column if not exists bid_history jsonb not null default '[]'::jsonb;
alter table public.auction_state drop constraint if exists auction_state_status_check;
alter table public.auction_state add constraint auction_state_status_check
  check (status in ('not_started','live','break','ended'));
alter table public.auction_state enable row level security;
drop policy if exists "anyone reads auction" on public.auction_state;
create policy "anyone reads auction" on public.auction_state for select to anon, authenticated using (true);
grant select on public.auction_state to anon, authenticated;

-- live updates for the public page
do $$ begin
  alter publication supabase_realtime add table public.auction_state;
exception when others then null; end $$;

create or replace function public.auction_is_admin() returns boolean
  language sql security definer stable set search_path = public
  as $$ select exists (select 1 from public.admins where user_id = auth.uid()) $$;

-- 3. Public views (NO phone numbers, NO jersey details) -----------------------
-- The players list becomes public from 3 Jan 2027, 7:00 AM IST, or as soon as the admin starts the auction (admins always see it)
create or replace view public.auction_players as
  select id, row_number() over (order by created_at) as no, full_name, photo_url, role,
         auction_status, sold_team_id, sold_price, decided_at, decided_round, thumb_url
  from public.players
  where now() >= timestamptz '2027-01-03 07:00:00+05:30'
     or (select status from public.auction_state where id = 1) <> 'not_started'   -- once the auction is started, everyone sees it
     or public.auction_is_admin();
create or replace view public.auction_teams as
  select id, slot, team_name, logo_url, icon_player, icon_photo_url
  from public.teams where slot is not null;
grant select on public.auction_players, public.auction_teams to anon, authenticated;

-- 4. Admin-only actions -------------------------------------------------
create or replace function public.auction_set_status(new_status text) returns void
  language plpgsql security definer set search_path = public as $$
begin
  if not auction_is_admin() then raise exception 'Not allowed'; end if;
  if new_status not in ('not_started','live','break','ended') then raise exception 'Bad status'; end if;
  update auction_state set status = new_status, updated_at = now() where id = 1;
end $$;

-- Message shown to everyone (break message / announcement). Empty text clears it.
create or replace function public.auction_set_note(msg text) returns void
  language plpgsql security definer set search_path = public as $$
begin
  if not auction_is_admin() then raise exception 'Not allowed'; end if;
  update auction_state set note = nullif(trim(msg), ''), updated_at = now() where id = 1;
end $$;

-- Set the bid straight to a price (instead of tapping +1 many times). It must be higher than the current bid.
create or replace function public.auction_set_bid(team uuid, price int) returns void
  language plpgsql security definer set search_path = public as $$
declare s auction_state;
begin
  if not auction_is_admin() then raise exception 'Not allowed'; end if;
  select * into s from auction_state where id = 1 for update;
  if s.status <> 'live' or s.current_player_id is null then raise exception 'No player is being auctioned'; end if;
  if s.current_team_id is not null and price <= s.current_bid then
    raise exception 'The new bid must be higher than the current bid (%)', s.current_bid;
  end if;
  perform auction_check_team(team, price, null);
  update auction_state set bid_history = bid_history || jsonb_build_array(jsonb_build_object('team', s.current_team_id, 'bid', s.current_bid)), current_bid = price, current_team_id = team, updated_at = now() where id = 1;
end $$;

create or replace function public.auction_start_round2() returns void
  language plpgsql security definer set search_path = public as $$
declare s auction_state;
begin
  if not auction_is_admin() then raise exception 'Not allowed'; end if;
  select * into s from auction_state where id = 1 for update;
  if s.current_player_id is not null then raise exception 'Finish the current player first'; end if;
  if exists (select 1 from players where auction_status = 'pending') then raise exception 'Round 1 still has players waiting'; end if;
  update auction_state set round = 2, status = 'live', updated_at = now() where id = 1;
end $$;

-- Round 1: truly random pick. Round 2: unsold players one by one in list order.
create or replace function public.auction_draw() returns void
  language plpgsql security definer set search_path = public as $$
declare s auction_state; pid uuid;
begin
  if not auction_is_admin() then raise exception 'Not allowed'; end if;
  select * into s from auction_state where id = 1 for update;
  if s.status <> 'live' then raise exception 'Auction is not live'; end if;
  if s.current_player_id is not null then raise exception 'Finish the current player first'; end if;
  if s.round = 1 then
    select id into pid from players where auction_status = 'pending' order by random() limit 1;
  else
    select id into pid from players where auction_status = 'unsold' order by created_at limit 1;
  end if;
  if pid is null then raise exception 'No players left in this round'; end if;
  update auction_state set current_player_id = pid, current_bid = 1, current_team_id = null, bid_history = '[]'::jsonb,
         draw_no = draw_no + 1, updated_at = now() where id = 1;
end $$;

-- A team bids: first bid = base price (1), then +1 each time.
create or replace function public.auction_bid(team uuid) returns void
  language plpgsql security definer set search_path = public as $$
declare s auction_state; spent int; cnt int; newbid int;
begin
  if not auction_is_admin() then raise exception 'Not allowed'; end if;
  select * into s from auction_state where id = 1 for update;
  if s.status <> 'live' or s.current_player_id is null then raise exception 'No player is being auctioned'; end if;
  if s.current_team_id = team then raise exception 'This team already holds the highest bid'; end if;
  select coalesce(sum(sold_price), 0), count(*) into spent, cnt
    from players where sold_team_id = team and auction_status = 'sold';
  if cnt >= 8 then raise exception 'This team already has 8 players'; end if;
  newbid := case when s.current_team_id is null then 1 else s.current_bid + 1 end;
  if 100 - spent - newbid < (8 - cnt - 1) then
    raise exception 'This team cannot go that high: it must keep 1 point for each player it still needs';
  end if;
  update auction_state set bid_history = bid_history || jsonb_build_array(jsonb_build_object('team', s.current_team_id, 'bid', s.current_bid)), current_bid = newbid, current_team_id = team, updated_at = now() where id = 1;
end $$;

create or replace function public.auction_clear_bid() returns void
  language plpgsql security definer set search_path = public as $$
begin
  if not auction_is_admin() then raise exception 'Not allowed'; end if;
  update auction_state set current_bid = 1, current_team_id = null, bid_history = '[]'::jsonb, updated_at = now() where id = 1;
end $$;

-- Undo the last bid: go back to the bid (and team) before it
create or replace function public.auction_undo_bid() returns void
  language plpgsql security definer set search_path = public as $$
declare s auction_state; n int; prev jsonb;
begin
  if not auction_is_admin() then raise exception 'Not allowed'; end if;
  select * into s from auction_state where id = 1 for update;
  n := jsonb_array_length(s.bid_history);
  if s.current_player_id is null or n = 0 then raise exception 'There is no bid to undo'; end if;
  prev := s.bid_history -> (n - 1);
  update auction_state set current_team_id = nullif(prev ->> 'team', '')::uuid,
         current_bid = coalesce((prev ->> 'bid')::int, 1),
         bid_history = s.bid_history - (n - 1), updated_at = now() where id = 1;
end $$;

create or replace function public.auction_sold() returns void
  language plpgsql security definer set search_path = public as $$
declare s auction_state;
begin
  if not auction_is_admin() then raise exception 'Not allowed'; end if;
  select * into s from auction_state where id = 1 for update;
  if s.current_player_id is null or s.current_team_id is null then raise exception 'There is no winning bid yet'; end if;
  update players set auction_status = 'sold', sold_team_id = s.current_team_id, sold_price = s.current_bid,
         decided_at = now(), decided_round = s.round where id = s.current_player_id;
  update auction_state set current_player_id = null, current_bid = 1, current_team_id = null, bid_history = '[]'::jsonb, updated_at = now() where id = 1;
end $$;

create or replace function public.auction_unsold() returns void
  language plpgsql security definer set search_path = public as $$
declare s auction_state;
begin
  if not auction_is_admin() then raise exception 'Not allowed'; end if;
  select * into s from auction_state where id = 1 for update;
  if s.current_player_id is null then raise exception 'No player is being auctioned'; end if;
  if s.current_team_id is not null then raise exception 'A team has bid - clear the bid first or mark as Sold'; end if;
  update players set auction_status = case when s.round = 1 then 'unsold' else 'unsold_final' end,
         decided_at = now(), decided_round = s.round where id = s.current_player_id;
  update auction_state set current_player_id = null, current_bid = 1, current_team_id = null, bid_history = '[]'::jsonb, updated_at = now() where id = 1;
end $$;

-- Undo the last Sold / Unsold: the player comes back as the current player (no new random draw)
create or replace function public.auction_undo_last() returns void
  language plpgsql security definer set search_path = public as $$
declare s auction_state; p players;
begin
  if not auction_is_admin() then raise exception 'Not allowed'; end if;
  select * into s from auction_state where id = 1 for update;
  if s.current_player_id is not null then raise exception 'Finish the current player first'; end if;
  select * into p from players where decided_at is not null order by decided_at desc limit 1;
  if p.id is null then raise exception 'Nothing to undo'; end if;
  if p.decided_round <> s.round then raise exception 'Undo works only inside the same round'; end if;
  update players set auction_status = case when p.decided_round = 1 then 'pending' else 'unsold' end,
         sold_team_id = null, sold_price = null, decided_at = null, decided_round = null where id = p.id;
  update auction_state set current_player_id = p.id, current_bid = 1, current_team_id = null, bid_history = '[]'::jsonb,
         status = 'live', updated_at = now() where id = 1;
end $$;

-- Mark a player absent (never drawn) / bring back
create or replace function public.auction_set_absent(pid uuid, absent boolean) returns void
  language plpgsql security definer set search_path = public as $$
declare s auction_state;
begin
  if not auction_is_admin() then raise exception 'Not allowed'; end if;
  select * into s from auction_state where id = 1;
  if s.current_player_id = pid then raise exception 'This player is being auctioned right now'; end if;
  if absent then
    update players set auction_status = 'absent' where id = pid and auction_status in ('pending','unsold');
  else
    update players set auction_status = case when s.round = 2 then 'unsold' else 'pending' end
      where id = pid and auction_status = 'absent';
  end if;
  update auction_state set updated_at = now() where id = 1;
end $$;

-- Wipe all auction results (use after a practice run with dummy data)
create or replace function public.auction_reset() returns void
  language plpgsql security definer set search_path = public as $$
begin
  if not auction_is_admin() then raise exception 'Not allowed'; end if;
  update players set auction_status = case when auction_status = 'absent' then 'absent' else 'pending' end,
         sold_team_id = null, sold_price = null, decided_at = null, decided_round = null
    where id is not null;  -- Supabase refuses an UPDATE without WHERE
  update auction_state set status = 'not_started', round = 1, current_player_id = null, current_bid = 1,
         current_team_id = null, bid_history = '[]'::jsonb, draw_no = 0, note = null, updated_at = now() where id = 1;
end $$;

-- Shared checks: 100 points, at most 8 players, and 1 point kept for every player still to buy
create or replace function public.auction_check_team(team uuid, price int, exclude_pid uuid) returns void
  language plpgsql security definer set search_path = public as $$
declare spent int; cnt int;
begin
  if price is null or price < 1 then raise exception 'Price must be at least 1'; end if;
  if team is null then raise exception 'Choose a team'; end if;
  select coalesce(sum(sold_price), 0), count(*) into spent, cnt from players
    where sold_team_id = team and auction_status = 'sold' and (exclude_pid is null or id <> exclude_pid);
  if cnt >= 8 then raise exception 'This team already has 8 players'; end if;
  if 100 - spent - price < (8 - cnt - 1) then
    raise exception 'Not enough points: the team would not be able to afford its remaining players (1 point each)';
  end if;
end $$;
revoke all on function public.auction_check_team(uuid, int, uuid) from public, anon, authenticated;

-- Correct an earlier sale: change the team and/or the price
create or replace function public.auction_edit_sale(pid uuid, team uuid, price int) returns void
  language plpgsql security definer set search_path = public as $$
begin
  if not auction_is_admin() then raise exception 'Not allowed'; end if;
  if not exists (select 1 from players where id = pid and auction_status = 'sold') then raise exception 'This player is not sold'; end if;
  perform auction_check_team(team, price, pid);
  update players set sold_team_id = team, sold_price = price where id = pid;
  update auction_state set updated_at = now() where id = 1;
end $$;

-- Give a player back to the draw (cancel a sale)
create or replace function public.auction_return_to_pool(pid uuid) returns void
  language plpgsql security definer set search_path = public as $$
begin
  if not auction_is_admin() then raise exception 'Not allowed'; end if;
  update players set auction_status = case when decided_round = 1 then 'pending' else 'unsold' end,
         sold_team_id = null, sold_price = null, decided_at = null, decided_round = null
    where id = pid and auction_status = 'sold';
  update auction_state set updated_at = now() where id = 1;
end $$;

-- Manually give a waiting / unsold player to a team (for example to fill a short squad at the end)
create or replace function public.auction_assign(pid uuid, team uuid, price int) returns void
  language plpgsql security definer set search_path = public as $$
declare s auction_state;
begin
  if not auction_is_admin() then raise exception 'Not allowed'; end if;
  select * into s from auction_state where id = 1 for update;
  if s.current_player_id = pid then raise exception 'This player is being auctioned right now'; end if;
  if not exists (select 1 from players where id = pid and auction_status in ('pending','unsold','unsold_final')) then
    raise exception 'This player is not available (already sold or absent)';
  end if;
  perform auction_check_team(team, price, null);
  update players set auction_status = 'sold', sold_team_id = team, sold_price = price,
         decided_at = now(), decided_round = s.round where id = pid;
  update auction_state set updated_at = now() where id = 1;
end $$;

-- 5. Safety net -------------------------------------------------------
-- (a) Permanent activity log: every sale / unsold / correction is written here automatically.
create table if not exists public.auction_log (
  id bigserial primary key,
  at timestamptz not null default now(),
  player_id uuid, player_name text,
  old_status text, new_status text,
  team_id uuid, team_name text, price int, round smallint
);
alter table public.auction_log enable row level security;
drop policy if exists "admin reads auction log" on public.auction_log;
create policy "admin reads auction log" on public.auction_log for select to authenticated using (public.auction_is_admin());
grant select on public.auction_log to authenticated;

create or replace function public.auction_log_change() returns trigger
  language plpgsql security definer set search_path = public as $$
begin
  if old.auction_status is distinct from new.auction_status
     or old.sold_team_id is distinct from new.sold_team_id
     or old.sold_price is distinct from new.sold_price then
    insert into auction_log (player_id, player_name, old_status, new_status, team_id, team_name, price, round)
    values (new.id, new.full_name, old.auction_status, new.auction_status, new.sold_team_id,
            (select team_name from teams where id = new.sold_team_id), new.sold_price, new.decided_round);
  end if;
  return new;
end $$;
drop trigger if exists trg_auction_log on public.players;
create trigger trg_auction_log after update on public.players for each row execute function public.auction_log_change();

-- (b) Protection against accidents: a sold / current player or a team that has bought players cannot be deleted by mistake.
create or replace function public.auction_guard_player_delete() returns trigger
  language plpgsql security definer set search_path = public as $$
begin
  if old.auction_status = 'sold' then
    raise exception 'This player is already sold in the auction. Use "Return to draw" first if you really want to delete.';
  end if;
  if exists (select 1 from auction_state where current_player_id = old.id) then
    raise exception 'This player is being auctioned right now.';
  end if;
  return old;
end $$;
drop trigger if exists trg_guard_player_delete on public.players;
create trigger trg_guard_player_delete before delete on public.players for each row execute function public.auction_guard_player_delete();

create or replace function public.auction_guard_team_delete() returns trigger
  language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from players where sold_team_id = old.id and auction_status = 'sold') then
    raise exception 'This team has players bought in the auction, so it cannot be removed.';
  end if;
  return old;
end $$;
drop trigger if exists trg_guard_team_delete on public.teams;
create trigger trg_guard_team_delete before delete on public.teams for each row execute function public.auction_guard_team_delete();

do $$
declare f text;
begin
  foreach f in array array[
    'auction_set_status(text)','auction_start_round2()','auction_draw()','auction_bid(uuid)',
    'auction_clear_bid()','auction_sold()','auction_unsold()','auction_undo_last()',
    'auction_set_absent(uuid,boolean)','auction_reset()','auction_is_admin()',
    'auction_set_note(text)','auction_undo_bid()','auction_set_bid(uuid,int)','auction_edit_sale(uuid,uuid,int)','auction_return_to_pool(uuid)','auction_assign(uuid,uuid,int)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- The public views call this function, and Postgres checks function permission as the person reading the view,
-- so visitors (anon) must be allowed to run it. It only answers true/false for the logged-in user (always false for visitors).
grant execute on function public.auction_is_admin() to anon, authenticated;
