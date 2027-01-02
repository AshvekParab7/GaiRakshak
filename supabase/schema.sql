create table if not exists reports (
  id uuid primary key default gen_random_uuid(),
  lat double precision not null, lng double precision not null,
  area text not null, photo_url text not null,
  reporter_id text,
  count int not null default 1 check (count > 0),
  confirmations int not null default 1,
  clear_votes int not null default 0,
  status text not null default 'active' check (status in ('active','cleared')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '3 hours'
);
alter table reports add column if not exists reporter_id text;
create index if not exists reports_recent on reports (created_at desc);
create index if not exists reports_reporter_recent on reports (reporter_id, created_at desc);

create table if not exists pending_reports (
  phone text primary key, photo_url text not null, count int not null,
  created_at timestamptz not null default now()
);
create table if not exists votes (
  report_id uuid references reports on delete cascade, voter text, action text,
  created_at timestamptz not null default now(),
  primary key (report_id, voter, action)
);
create table if not exists processed_messages (id text primary key, created_at timestamptz default now());
create table if not exists village_alert_logs (
  id uuid primary key default gen_random_uuid(),
  village_name text not null,
  recipient_email text not null,
  unique_reporters_at_alert int not null,
  sent_at timestamptz not null default now()
);
create index if not exists village_alert_logs_recent on village_alert_logs (village_name, sent_at desc);

-- The public can only read reports. All writes use the service role.
alter table reports enable row level security;
alter table pending_reports enable row level security;
alter table votes enable row level security;
alter table processed_messages enable row level security;
alter table village_alert_logs enable row level security;
drop policy if exists "public read reports" on reports;
create policy "public read reports" on reports for select to anon, authenticated using (true);

create or replace function vote_report(p_id uuid, p_action text, p_voter text)
returns text language plpgsql as $$
begin
  perform 1 from reports where id = p_id and status = 'active' and expires_at > now() for update;
  if not found then return 'gone'; end if;
  insert into votes as v (report_id, voter, action) values (p_id, p_voter, p_action)
  on conflict (report_id, voter, action) do update set created_at = now()
    where v.action = 'still_there' and v.created_at < now() - interval '1 hour';
  if not found then return 'duplicate'; end if;
  if p_action = 'still_there' then
    update reports set confirmations = confirmations + 1, expires_at = now() + interval '3 hours' where id = p_id;
  else
    update reports set clear_votes = clear_votes + 1,
      status = case when clear_votes + 1 >= 2 then 'cleared' else status end where id = p_id;
  end if;
  return 'ok';
end $$;
revoke execute on function vote_report from public, anon, authenticated;
grant execute on function vote_report to service_role;

insert into storage.buckets (id, name, public) values ('cattle-photos','cattle-photos',true) on conflict (id) do nothing;

do $$ begin
  alter publication supabase_realtime add table reports;
exception when duplicate_object then null; end $$;
