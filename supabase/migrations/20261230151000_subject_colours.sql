alter table public.user_preferences add column home_subject_order jsonb;
alter table public.user_subjects add column previous_names text[] not null default '{}';

-- Keep helper functions outside PostgREST. Points use the same hue and radial
-- strength as wheelPointFor / wheelPosition in src/lib/setup-colours.ts.
create schema if not exists examly_home;
revoke all on schema examly_home from public, anon, authenticated;
create function examly_home.wheel(hex text) returns point
language plpgsql immutable set search_path='' as $$
declare
  rgb bytea := decode(case when hex ~ '^#[a-fA-F0-9]{6}$' then substr(hex,2) else '3b82f6' end,'hex');
  r float := get_byte(rgb,0)/255.0; g float := get_byte(rgb,1)/255.0; b float := get_byte(rgb,2)/255.0;
  hi float := greatest(r,g,b); lo float := least(r,g,b); delta float := hi-lo;
  h float; strength float;
begin
  if delta=0 then return point(0,0); end if;
  h := radians(floor(0.5+60*(case when hi=r then (g-b)/delta when hi=g then (b-r)/delta+2 else (r-g)/delta+4 end)));
  strength := least(1,greatest(0,(delta/(1-abs(hi+lo-1))-0.2)/0.62));
  return point(sin(h)*strength,-cos(h)*strength);
end $$;

create function examly_home.pick(used point[], preferred text) returns text
language plpgsql immutable set search_path='' as $$
declare
  candidate text; option record; n int; k float; light float; amplitude float;
begin
  if preferred ~ '^#[a-fA-F0-9]{6}$' and not exists (
    select from unnest(used) p where (p <-> examly_home.wheel(preferred)) < 0.3
  ) then return preferred; end if;
  for option in
    select hue,0.82 strength,i from unnest(array[214,148,278,24,328,184,50,0,198,88,248,306]) with ordinality h(hue,i)
    union all select hue,strength,1000*i+hue from generate_series(0,350,10) hue
      cross join unnest(array[1,0.6,0.3,0]) with ordinality s(strength,i)
    order by 3
  loop
    candidate := '#';
    light := 0.49-0.08*greatest(0,cos(radians(option.hue-122)));
    amplitude := (0.2+option.strength*0.62)*least(light,1-light);
    foreach n in array array[0,8,4] loop
      k := mod(n+option.hue/30.0,12);
      candidate := candidate||lpad(to_hex(floor(255*(light-amplitude*greatest(-1,least(k-3,9-k,1)))+0.5)::int),2,'0');
    end loop;
    if not exists(select from unnest(used) p where (p <-> examly_home.wheel(candidate)) < 0.3)
      then return candidate; end if;
  end loop;
  return null;
end $$;

-- Keep the oldest colour on a clash. Reserve all other original colours
-- when picking replacements. Never update attempts, profiles or grades.
do $$
declare item record; replacement text;
begin
  for item in select * from public.user_subjects order by user_id,created_at,id loop
    if exists(select from public.user_subjects s where s.user_id=item.user_id
        and (s.created_at,s.id)<(item.created_at,item.id)
        and (examly_home.wheel(s.subject_color) <-> examly_home.wheel(item.subject_color))<0.3) then
      select examly_home.pick(array_agg(examly_home.wheel(subject_color)),null) into replacement
        from public.user_subjects where user_id=item.user_id;
      if replacement is not null then update public.user_subjects set subject_color=replacement where id=item.id; end if;
    end if;
  end loop;
end $$;

-- Check the final state so swapping two colours in one setup transaction works.
create function examly_home.check_colour() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if tg_op='UPDATE' and new.subject_color=old.subject_color then return null; end if;
  perform pg_advisory_xact_lock(hashtextextended(new.user_id::text,105));
  if exists(select from public.user_subjects a join public.user_subjects b
       on a.user_id=b.user_id and a.id<>b.id where a.id=new.id
       and (examly_home.wheel(a.subject_color) <-> examly_home.wheel(b.subject_color))<0.3)
    then raise exception 'Choose a colour further from your other subjects.'; end if;
  return null;
end $$;
create constraint trigger distinguish_subjects after insert or update on public.user_subjects
  deferrable initially deferred for each row execute function examly_home.check_colour();

-- Copy only the initial choice. There is no ongoing link to a teacher's colour.
create function examly_home.join_subjects() returns trigger
language plpgsql security definer set search_path='' as $$
declare
  grp public.student_groups%rowtype; entry jsonb; label text; catalogue uuid;
  preferred text; colour text; used point[]; entries jsonb;
begin
  if not new.is_active or (tg_op='UPDATE' and old.is_active) then return new; end if;
  select * into grp from public.student_groups where id=new.group_id;
  if not found or grp.tutor_id=new.student_id then return new; end if;
  perform pg_advisory_xact_lock(hashtextextended(new.student_id::text,105));
  entries := case when jsonb_typeof(grp.subjects_covered)='array' then grp.subjects_covered else '[]'::jsonb end;
  if jsonb_array_length(entries)=0 then entries:=jsonb_build_array(grp.settings->>'subject_name'); end if;
  for entry in select value from jsonb_array_elements(entries) loop
    label:=btrim(case jsonb_typeof(entry) when 'string' then entry#>>'{}' when 'object' then entry->>'name' end);
    if coalesce(label,'')='' then continue; end if;
    select id,name into catalogue,label from public.subjects where id::text=label or lower(name)=lower(label) limit 1;
    if not found then
      label:=btrim(coalesce(entry->>'name',entry#>>'{}'));
      if label ~* '^[0-9a-f-]{36}$' then continue; end if;
    end if;
    if exists(select from public.user_subjects s where user_id=new.student_id and
        (lower(subject_name)=lower(label) or subject_id=catalogue or label=any(s.previous_names))) then continue; end if;
    preferred:=coalesce(entry->>'color',grp.settings->>'subject_color',
      (select s.subject_color from public.user_subjects s where s.user_id=grp.tutor_id
         and (s.subject_id=catalogue or lower(s.subject_name)=lower(label)) order by s.created_at,s.id limit 1));
    select array_agg(examly_home.wheel(subject_color)) into used from public.user_subjects where user_id=new.student_id;
    colour:=examly_home.pick(used,preferred);
    if colour is null then raise exception 'No distinct subject colour is available.'; end if;
    insert into public.user_subjects(user_id,subject_id,subject_name,subject_color,is_custom,custom_name)
      values(new.student_id,catalogue,label,colour,catalogue is null,case when catalogue is null then label end);
  end loop;
  return new;
end $$;
create trigger class_subjects after insert or update of is_active on public.group_members
  for each row execute function examly_home.join_subjects();
