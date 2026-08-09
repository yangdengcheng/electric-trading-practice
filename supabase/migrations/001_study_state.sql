create table public.study_states (
  sync_code text primary key check (sync_code = 'YDC'),
  state jsonb not null,
  version bigint not null default 1,
  updated_at timestamptz not null default now()
);

alter table public.study_states enable row level security;

revoke all on table public.study_states from anon;
grant select on table public.study_states to anon;

create policy "anon reads YDC"
on public.study_states
for select
to anon
using (sync_code = 'YDC');

create or replace function public.save_study_state(
  expected_version bigint,
  next_state jsonb
)
returns table (
  state jsonb,
  version bigint,
  updated_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_row public.study_states%rowtype;
begin
  if expected_version is null or expected_version < 0 then
    raise exception using
      errcode = '22023',
      message = 'INVALID_EXPECTED_VERSION';
  end if;

  if pg_catalog.jsonb_typeof(next_state) is distinct from 'object'
     or (next_state -> 'schemaVersion') is distinct from '1'::pg_catalog.jsonb then
    raise exception using
      errcode = '22023',
      message = 'INVALID_STUDY_STATE';
  end if;

  select study_states.*
  into current_row
  from public.study_states as study_states
  where study_states.sync_code = 'YDC'
  for update;

  if not found then
    if expected_version <> 0 then
      raise exception using
        errcode = '40001',
        message = 'VERSION_CONFLICT';
    end if;

    begin
      insert into public.study_states (sync_code, state, version)
      values ('YDC', next_state, 1)
      returning public.study_states.* into current_row;
    exception
      when unique_violation then
        raise exception using
          errcode = '40001',
          message = 'VERSION_CONFLICT';
    end;
  elsif current_row.version <> expected_version then
    raise exception using
      errcode = '40001',
      message = 'VERSION_CONFLICT';
  else
    update public.study_states as study_states
    set state = next_state,
        version = study_states.version + 1,
        updated_at = now()
    where study_states.sync_code = 'YDC'
    returning study_states.* into current_row;
  end if;

  return query
  select current_row.state, current_row.version, current_row.updated_at;
end;
$$;

revoke all on function public.save_study_state(bigint, jsonb) from public;
grant execute on function public.save_study_state(bigint, jsonb) to anon;
