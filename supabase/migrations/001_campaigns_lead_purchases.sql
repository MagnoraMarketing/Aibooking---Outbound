-- Campaigns and bought leads. Run after init.sql; safe to run again.

create table if not exists campaigns (
  id uuid primary key default uuid_generate_v4(),
  name text not null unique,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null
);

create table if not exists lead_purchases (
  id uuid primary key default uuid_generate_v4(),
  campaign_id uuid not null references campaigns(id) on delete restrict,
  quantity integer not null check (quantity between 100 and 10000),
  unit_price_ore integer not null check (unit_price_ore > 0),
  total_ore integer not null,
  billed_ore integer not null default 0,
  filters jsonb not null default '{}'::jsonb,
  roles text[] not null default array['ceo'],
  status text not null default 'pending' check (status in ('pending', 'fulfilling', 'completed', 'failed')),
  next_offset integer not null default 0,
  delivered integer not null default 0,
  skipped integer not null default 0,
  error text,
  lease_until timestamp with time zone,
  billing_month date not null default (date_trunc('month', timezone('Europe/Copenhagen', now())))::date,
  created_by uuid,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null,
  updated_at timestamp with time zone default timezone('utc'::text, now()) not null
);

drop trigger if exists update_lead_purchases_updated_at on lead_purchases;
create trigger update_lead_purchases_updated_at
  before update on lead_purchases
  for each row
  execute function update_updated_at_column();

alter table leads add column if not exists campaign_id uuid references campaigns(id) on delete set null;
alter table leads add column if not exists source text not null default 'import';
alter table leads add column if not exists cvr text;
alter table leads add column if not exists notes text;
alter table leads add column if not exists lead_purchase_id uuid references lead_purchases(id) on delete set null;

-- A company (CVR number) is only ever bought once.
create unique index if not exists idx_leads_cvr on leads(cvr);
create index if not exists idx_leads_campaign_id on leads(campaign_id);
create index if not exists idx_lead_purchases_billing_month on lead_purchases(billing_month);

alter table campaigns enable row level security;
alter table lead_purchases enable row level security;

drop policy if exists "Enable read access for authenticated users" on campaigns;
drop policy if exists "Enable insert access for authenticated users" on campaigns;
drop policy if exists "Enable read access for authenticated users" on lead_purchases;

create policy "Enable read access for authenticated users" on campaigns
  for select to authenticated using (true);
create policy "Enable insert access for authenticated users" on campaigns
  for insert to authenticated with check (true);

-- Purchases are created and delivered by the server (service role) only.
create policy "Enable read access for authenticated users" on lead_purchases
  for select to authenticated using (true);
