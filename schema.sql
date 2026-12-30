-- Run once in the Supabase SQL editor.

create table public.translations (
  id uuid primary key default gen_random_uuid(),
  "timestamp" timestamptz not null default now(),
  source_language text not null,
  target_language text not null,
  source_text text not null,
  translation text not null,
  source_example text not null default '',
  translated_example text not null default '',
  number_tests integer not null default 0,
  number_tests_succeeded integer not null default 0,
  last_tested timestamptz,
  -- null until first tested, so untested cards sort first
  success_rate real generated always as
    (number_tests_succeeded::real / nullif(number_tests, 0)) stored
);

-- Row level security with no policies: only the server's secret key can access the data.
alter table public.translations enable row level security;
grant select, insert, update, delete on public.translations to service_role;
