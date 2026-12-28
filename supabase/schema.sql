-- ============================================================
-- جرد المخزن والفروع — قاعدة البيانات على Supabase
-- شغّل الملف ده كله مرة واحدة من Supabase: SQL Editor ← New query ← Run.
-- آمن لو اتشغّل تاني (بيحدّث الدوال والسياسات من غير ما يمسح بيانات).
-- ============================================================

-- ---------- مين يدخل: قايمة الإيميلات المسموحة ----------
-- الدخول بجوجل أو بإيميل وباسورد (الحسابات دي بيعملها الأدمن من لوحة Supabase).
-- أي حد يدخل وإيميله مش في القايمة دي مبيشوفش أي بيانات.
-- admin: صاحب التطبيق · super: مشرف (يرفع كشف المخزن ويحدد المشاركين) · counter: موظف
create table if not exists public.allowed (
  email text primary key,
  role text not null default 'counter' check (role in ('admin','super','counter')),
  name text not null default '',
  added_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);

-- كل حساب دخل مرة (بجوجل أو باسورد) بيتعمله profile فيه اسمه وإيميله
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text,
  name text not null default '',
  created_at timestamptz not null default now()
);
alter table public.profiles drop column if exists role;
-- آخر مرة الحساب فتح التطبيق (بتتحدث كل 10 دقايق بالكتير)
alter table public.profiles add column if not exists seen_at timestamptz;

-- الحسابات اللي الأدمن رفضها (أو شالها): مبتظهرش في الطلبات، ومبتشوفش أي بيانات زي أي حد مش في القايمة المسموحة
create table if not exists public.rejected (
  email text primary key,
  at timestamptz not null default now(),
  by uuid default auth.uid()
);

create or replace function public.my_role() returns text
language sql stable security definer set search_path = public as
$$ select a.role from public.profiles p join public.allowed a on a.email = lower(p.email) where p.id = auth.uid() $$;

create or replace function public.is_active() returns boolean
language sql stable security definer set search_path = public as
$$ select public.my_role() is not null $$;

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as
$$ begin
  insert into public.profiles (id, email, name)
  values (new.id, lower(new.email), coalesce(
    nullif(trim((select a.name from public.allowed a where a.email = lower(new.email))), ''),
    nullif(trim(new.raw_user_meta_data->>'full_name'), ''),
    nullif(trim(new.raw_user_meta_data->>'name'), ''),
    split_part(new.email, '@', 1)))
  on conflict (id) do nothing;
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- الإيميل في الـ profile مبيتغيرش من التطبيق (الاسم بس)
create or replace function public.guard_profile() returns trigger
language plpgsql security definer set search_path = public as
$$ begin new.email := old.email; return new; end $$;
drop trigger if exists profiles_guard on public.profiles;
create trigger profiles_guard before update on public.profiles
  for each row execute function public.guard_profile();

-- الإيميلات بتتحفظ بحروف صغيرة، والأدمن ميقدرش يشيل نفسه أو ينزّل دوره بالغلط
create or replace function public.guard_allowed() returns trigger
language plpgsql security definer set search_path = public as
$$ declare me text := (select email from public.profiles where id = auth.uid());
begin
  if tg_op = 'DELETE' then
    if auth.uid() is not null and old.email = me then raise exception 'admin cannot remove own email'; end if;
    if auth.uid() is not null and old.role = 'admin' then
      perform 1 from public.allowed where role = 'admin' for update;
      if not exists (select 1 from public.allowed where role = 'admin' and email <> old.email) then raise exception 'last admin'; end if;
    end if;
    return old;
  end if;
  new.email := lower(trim(new.email));
  if new.email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'invalid email'; end if;
  if tg_op = 'UPDATE' and auth.uid() is not null and old.email = me and (new.role <> 'admin' or new.email <> old.email) then
    raise exception 'admin cannot change own role';
  end if;
  if tg_op = 'UPDATE' and auth.uid() is not null and old.role = 'admin' and new.role <> 'admin' then
    perform 1 from public.allowed where role = 'admin' for update;
    if not exists (select 1 from public.allowed where role = 'admin' and email <> old.email) then raise exception 'last admin'; end if;
  end if;
  return new;
end $$;
drop trigger if exists allowed_guard on public.allowed;
create trigger allowed_guard before insert or update or delete on public.allowed
  for each row execute function public.guard_allowed();

-- اللي بيتشال من القايمة وكان دخل قبل كده بيروح للمرفوضين (عشان ميرجعش يظهر كطلب جديد)، واللي بيتقبل بيخرج منهم.
-- جرده واسمه في السجل بيفضلوا زي ما هم
create or replace function public.allowed_moved() returns trigger
language plpgsql security definer set search_path = public as
$$ begin
  if tg_op = 'DELETE' then
    if exists (select 1 from public.profiles where lower(email) = old.email) then
      insert into public.rejected (email) values (old.email) on conflict (email) do update set at = now(), by = auth.uid();
      update public.sheets s set updated_at = now() where s.grp and s.approved_at is null and exists (
        select 1 from public.assign a join public.profiles p on p.id = a.user_id where a.sheet_id = s.id and a.active and lower(p.email) = old.email);
    end if;
  else delete from public.rejected where email = new.email; end if;
  return null;
end $$;
drop trigger if exists allowed_moved on public.allowed;
create trigger allowed_moved after insert or delete on public.allowed for each row execute function public.allowed_moved();

create or replace function public.guard_rejected() returns trigger
language plpgsql security definer set search_path = public as
$$ begin
  new.email := lower(trim(new.email));
  if exists (select 1 from public.allowed where email = new.email) then raise exception 'email is allowed'; end if;
  new.at := now(); new.by := auth.uid(); return new;
end $$;
drop trigger if exists rejected_guard on public.rejected;
create trigger rejected_guard before insert or update on public.rejected for each row execute function public.guard_rejected();

-- مين انا: بيرجّع الدور (null = مش مسموحله)، وبيسجّل آخر مرة فتح
create or replace function public.whoami() returns json
language plpgsql volatile security definer set search_path = public as
$$ begin
  update public.profiles set seen_at = now() where id = auth.uid() and (seen_at is null or seen_at < now() - interval '10 minutes');
  return (select json_build_object('id', p.id, 'email', p.email, 'name', p.name, 'role', a.role,
      'rejected', a.role is null and exists (select 1 from public.rejected r where r.email = lower(p.email)))
    from public.profiles p left join public.allowed a on a.email = lower(p.email) where p.id = auth.uid());
end $$;

-- آخر دخول لكل حساب (للأدمن بس)
create or replace function public.last_seen() returns json
language plpgsql stable security definer set search_path = public as
$$ begin
  if coalesce(public.my_role(), '') <> 'admin' then raise exception 'only admin'; end if;
  return (select coalesce(json_object_agg(p.id, greatest(p.seen_at, u.last_sign_in_at, p.created_at)), '{}'::json)
    from public.profiles p left join auth.users u on u.id = p.id);
end $$;

-- الناس اللي دخلوا ومسموحلهم (لاختيار المشاركين في جرد المخزن)
create or replace function public.members() returns json
language sql stable security definer set search_path = public as
$$ select case when public.is_active() then coalesce(json_agg(json_build_object('id', p.id, 'name', p.name, 'role', a.role) order by p.name), '[]'::json) end
   from public.profiles p join public.allowed a on a.email = lower(p.email) $$;
-- ---------- الجرد (شيت لكل جرد فرع أو جرد عدة أو جرد مخزن) ----------
-- kind: br جرد فرع · eq جرد عدة (الاتنين جرد فردي لصاحبه) · wh جرد مخزن (جماعي)
-- data: نفس شكل الجرد في التطبيق (الفرع، الشهر، الأصناف…)
-- parts: المشاركين في جرد المخزن (null = كل الموظفين المسموحلهم)
create table if not exists public.sheets (
  id text primary key,
  kind text not null check (kind in ('br','wh')),
  owner uuid not null default auth.uid() references public.profiles (id),
  data jsonb not null,
  parts uuid[],
  n_items int generated always as (coalesce(jsonb_array_length(data->'items'), 0)) stored,
  deleted boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- قفل الجرد والمسح (نسخة احتياطية). اللي اتمسح بيفضل 60 يوم، والمعتمد بيفضل 60 يوم من يوم الاعتماد، وبعدين بيتمسحوا لوحدهم
alter table public.sheets add column if not exists closed_at timestamptz;
alter table public.sheets add column if not exists deleted_at timestamptz;
-- اعتماد الأدمن: بعده الجرد بيتقفل خالص ومحدش يعدّل فيه
alter table public.sheets add column if not exists approved_at timestamptz;
-- جرد العدة (eq) نوع جديد: الجداول القديمة كان الشرط فيها br و wh بس
alter table public.sheets drop constraint if exists sheets_kind_check;
alter table public.sheets add constraint sheets_kind_check check (kind in ('br','wh','eq'));
-- جرد المخزن بالتوزيع (grp): كل موظف بيشتغل في المجموعات اللي اتوزعتله بس، والمجموعة اللي محدش عليها مقفولة.
-- جرود المخزن القديمة (grp = false) بتفضل بنظام المشاركين (parts) زي ما هي.
alter table public.sheets add column if not exists grp boolean not null default false;

-- توزيع المجموعات: صف لكل (جرد، مجموعة، موظف). الشيل بيبقى active = false عشان المزامنة تعرف، ومحدش بيمسح صفوف.
create table if not exists public.assign (
  sheet_id text not null references public.sheets (id) on delete cascade,
  g text not null,
  user_id uuid not null references public.profiles (id),
  active boolean not null default true,
  set_by uuid default auth.uid() references public.profiles (id),
  updated_at timestamptz not null default now(),
  primary key (sheet_id, g, user_id)
);
create index if not exists assign_sheet_upd on public.assign (sheet_id, updated_at);

-- "خلّصت": صف لكل (جرد، موقع أو مجموعة، موظف). at فاضي = الأدمن فتحه تاني. forced = الأدمن قفله بنفسه.
-- الموقع مقفول لما كل اللي متوزع عليهم يخلّصوا، أو لما الأدمن يقفله. والموقع اللي محدش عليه مفتوح لحد ما الأدمن يقفل الجرد كله.
-- الكتابة بالدوال بس (finish_unit / open_unit / close_units). القفل مبيمنعش التسجيل.
create table if not exists public.unit_done (
  sheet_id text not null references public.sheets (id) on delete cascade,
  g text not null,
  user_id uuid not null references public.profiles (id),
  at timestamptz,
  forced boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (sheet_id, g, user_id)
);

-- الموظف ده متوزعله أي مجموعة في الجرد ده؟
create or replace function public.has_asg(sid text) returns boolean
language sql stable security definer set search_path = public as
$$ select exists (select 1 from public.assign a where a.sheet_id = sid and a.user_id = auth.uid() and a.active) $$;

-- مين يشوف الشيت: صاحبه، الأدمن، والمشاركين في جرد المخزن
create or replace function public.can_read_sheet(sid text) returns boolean
language sql stable security definer set search_path = public as
$$ select exists (
  select 1 from public.sheets s
  where s.id = sid and public.is_active() and (
    s.owner = auth.uid()
    or public.my_role() = 'admin'
    or (s.kind = 'br' and not s.deleted and public.my_role() = 'super') -- المشرف بيشوف جرود كل الفروع (لملف ERP)، من غير كتابة
    or (s.kind = 'wh' and (public.my_role() = 'super'
        or (not s.grp and (s.parts is null or auth.uid() = any (s.parts)))
        or (s.grp and public.has_asg(s.id))))
  )) $$;

-- مين يسجّل فيه: جرد الفرع والعدة لصاحبه بس (ولا حتى الأدمن)، جرد المخزن للمشاركين والمشرفين والأدمن.
-- الجرد المقفول لسه بيتعدّل لحد ما الأدمن يعتمده
create or replace function public.can_write_sheet(sid text) returns boolean
language sql stable security definer set search_path = public as
$$ select exists (
  select 1 from public.sheets s
  where s.id = sid and not s.deleted and s.approved_at is null and public.is_active() and (
    (s.kind in ('br','eq') and s.owner = auth.uid())
    or (s.kind = 'wh' and (
      s.owner = auth.uid() or public.my_role() in ('admin','super')
      or (not s.grp and (s.parts is null or auth.uid() = any (s.parts)))
      or (s.grp and public.has_asg(s.id))))
  )) $$;

-- ---------- الإدخالات (كل إدخال صف لوحده عشان اتنين يسجلوا في نفس الوقت من غير ما حاجة تضيع) ----------
create table if not exists public.entries (
  id text primary key,
  sheet_id text not null references public.sheets (id) on delete cascade,
  k text not null,                 -- الصنف: كود|مخزن
  user_id uuid not null default auth.uid() references public.profiles (id),
  e text not null default '',      -- العملية زي 50*5
  v numeric not null default 0,    -- الناتج
  z boolean not null default false, -- لا يوجد
  t timestamptz not null default now(),
  deleted boolean not null default false,
  updated_at timestamptz not null default now()
);
create index if not exists entries_sheet_upd on public.entries (sheet_id, updated_at);

create table if not exists public.notes (
  sheet_id text not null references public.sheets (id) on delete cascade,
  k text not null,
  txt text not null default '',
  user_id uuid not null default auth.uid() references public.profiles (id),
  updated_at timestamptz not null default now(),
  primary key (sheet_id, k)
);
create index if not exists notes_sheet_upd on public.notes (sheet_id, updated_at);

-- أصناف اتضافت لجرد المخزن من الموظفين (جرد الفرع بيتحفظ في الشيت نفسه)
create table if not exists public.sheet_items (
  id text primary key,
  sheet_id text not null references public.sheets (id) on delete cascade,
  item jsonb not null,
  user_id uuid not null default auth.uid() references public.profiles (id),
  updated_at timestamptz not null default now()
);
create index if not exists sheet_items_sheet_upd on public.sheet_items (sheet_id, updated_at);

-- وحدة التوزيع للصنف (الصنف = كود|مخزن): المجموعة في جرد المخزن، والموقع (a) في جرد الأصول.
-- من أصناف الجرد، أو من الأصناف اللي الموظفين ضافوها.
-- اسم مسئول المجموعة بيتحفظ كملاحظة مفتاحها '@g|اسم المجموعة'، فبيتبع صلاحية المجموعة نفسها.
create or replace function public.item_group(sid text, key text) returns text
language sql stable security definer set search_path = public as
$$ select case when key like '@g|%' then substr(key, 4) else coalesce(
     (select coalesce(i->>'a', i->>'g') from public.sheets s, jsonb_array_elements(s.data->'items') i
       where s.id = sid and (i->>'c') || '|' || coalesce(i->>'w', '') = key limit 1),
     (select coalesce(si.item->>'a', si.item->>'g') from public.sheet_items si
       where si.sheet_id = sid and (si.item->>'c') || '|' || coalesce(si.item->>'w', '') = key limit 1)) end $$;

-- يسجّل في المجموعة دي؟ صاحب الجرد والمشرف والأدمن في كله، والموظف في المجموعات اللي اتوزعتله بس
create or replace function public.can_write_group(sid text, grp_name text) returns boolean
language sql stable security definer set search_path = public as
$$ select public.can_write_sheet(sid) and exists (
  select 1 from public.sheets s where s.id = sid and (
    not s.grp or s.owner = auth.uid() or public.my_role() in ('admin','super')
    or exists (select 1 from public.assign a where a.sheet_id = sid and a.user_id = auth.uid() and a.active and a.g = grp_name))) $$;

create or replace function public.can_write_item(sid text, key text) returns boolean
language sql stable security definer set search_path = public as
$$ select public.can_write_group(sid, public.item_group(sid, key)) $$;

-- مين يوزّع: صاحب الجرد والمشرف والأدمن، في جرد مخزن بالتوزيع لسه ماتعمدش
create or replace function public.can_assign(sid text) returns boolean
language sql stable security definer set search_path = public as
$$ select exists (
  select 1 from public.sheets s
  where s.id = sid and s.kind = 'wh' and s.grp and not s.deleted and s.approved_at is null and public.is_active()
    and (s.owner = auth.uid() or public.my_role() in ('admin','super'))) $$;

-- السجل: كل حركة صف (بيتضاف بس، مبيتعدّلش)
create table if not exists public.history (
  id text primary key,
  sheet_id text,
  user_id uuid not null default auth.uid() references public.profiles (id),
  ev jsonb not null,
  t timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create index if not exists history_sheet_created on public.history (sheet_id, created_at);

-- قوايم الأصناف بأرقام نسخها: branch أصناف الفروع · eq أصناف العدة
create table if not exists public.catalog (
  id text primary key default 'branch',
  v int not null,
  items jsonb not null,
  at timestamptz not null default now(),
  by text not null default ''
);

-- updated_at بيتحط من السيرفر عشان المزامنة تعرف الجديد
create or replace function public.touch() returns trigger
language plpgsql as $$ begin new.updated_at := now(); return new; end $$;
drop trigger if exists sheets_touch on public.sheets;
create trigger sheets_touch before insert or update on public.sheets for each row execute function public.touch();
drop trigger if exists entries_touch on public.entries;
create trigger entries_touch before insert or update on public.entries for each row execute function public.touch();
drop trigger if exists notes_touch on public.notes;
create trigger notes_touch before insert or update on public.notes for each row execute function public.touch();
create or replace function public.assign_touch() returns trigger
language plpgsql as $$ begin
  if tg_op = 'UPDATE' then new.sheet_id := old.sheet_id; new.g := old.g; new.user_id := old.user_id; end if;
  new.set_by := coalesce(auth.uid(), new.set_by); new.updated_at := now(); return new;
end $$;
drop trigger if exists assign_touch on public.assign;
create trigger assign_touch before insert or update on public.assign for each row execute function public.assign_touch();
drop trigger if exists sheet_items_touch on public.sheet_items;
create trigger sheet_items_touch before insert or update on public.sheet_items for each row execute function public.touch();
create or replace function public.history_stamp() returns trigger
language plpgsql as $$ begin new.created_at := now(); return new; end $$;
drop trigger if exists history_stamp on public.history;
create trigger history_stamp before insert on public.history for each row execute function public.history_stamp();

-- صنف ضافه موظف وبعدين حذفه: الصف بيفضل ومتعلّم عليه (del)، ومبيتحسبش إلا لو لسه عليه كمية متسجلة
create or replace function public.live_item(sid text, it jsonb) returns boolean
language sql stable security definer set search_path = public as
$$ select coalesce(it->>'del', '') = '' or exists (
  select 1 from public.entries e where e.sheet_id = sid and not e.deleted
    and e.k = (it->>'c') || '|' || coalesce(it->>'w', '') || coalesce('|' || nullif(it->>'k', ''), '')) $$;
revoke execute on function public.live_item(text, jsonb) from public, anon, authenticated;

-- مواقع (أو مجموعات) الجرد المتوزع وكل واحد اتقفل امتى. d = أصناف الجرد (عشان تتحسب وقت الحفظ نفسه)
create or replace function public.sheet_units(sid text, d jsonb) returns table (g text, closed_at timestamptz, forced boolean, free boolean)
language sql stable security definer set search_path = public as
$$ with gs as (
    select coalesce(i->>'a', i->>'g') as g from jsonb_array_elements(coalesce(d->'items', '[]'::jsonb)) i
    union select coalesce(si.item->>'a', si.item->>'g') from public.sheet_items si where si.sheet_id = sid and public.live_item(sid, si.item)),
  who as (
    select a.g, count(*) filter (where al.email is not null) as n,
      count(*) filter (where al.email is not null and ud.at is null) as waiting, max(ud.at) as at
    from public.assign a join public.profiles p on p.id = a.user_id
      left join public.allowed al on al.email = lower(p.email)
      left join public.unit_done ud on ud.sheet_id = a.sheet_id and ud.g = a.g and ud.user_id = a.user_id
    where a.sheet_id = sid and a.active group by a.g),
  f as (select ud.g, max(ud.at) as at from public.unit_done ud where ud.sheet_id = sid and ud.forced and ud.at is not null group by ud.g)
  select gs.g, coalesce(f.at, case when who.waiting = 0 then who.at end), f.at is not null, coalesce(who.n, 0) = 0
  from gs left join who on who.g = gs.g left join f on f.g = gs.g where gs.g is not null $$;

-- أي تغيير في "خلّصت" أو التوزيع بيعيد حساب قفل الجرد (الحساب نفسه في guard_sheet)
create or replace function public.units_changed() returns trigger
language plpgsql security definer set search_path = public as
$$ begin
  update public.sheets set updated_at = now() where id = new.sheet_id and grp and approved_at is null
    and (tg_table_name <> 'sheet_items' or closed_at is not null);
  return null;
end $$;
drop trigger if exists unit_done_touch on public.unit_done;
create trigger unit_done_touch before insert or update on public.unit_done for each row execute function public.touch();
drop trigger if exists unit_done_changed on public.unit_done;
create trigger unit_done_changed after insert or update on public.unit_done for each row execute function public.units_changed();
drop trigger if exists assign_changed on public.assign;
create trigger assign_changed after insert or update on public.assign for each row execute function public.units_changed();
drop trigger if exists sheet_items_changed on public.sheet_items;
create trigger sheet_items_changed after insert on public.sheet_items for each row execute function public.units_changed();

-- صاحب جرد الفرع أو العدة مبيتغيرش، ونوع الجرد مبيتغيرش
create or replace function public.guard_sheet() returns trigger
language plpgsql security definer set search_path = public as
$$ begin
  if new.kind <> old.kind then raise exception 'kind cannot change'; end if;
  new.grp := old.grp;
  if old.kind in ('br','eq') and new.owner <> old.owner then raise exception 'owner cannot change'; end if;
  new.created_at := old.created_at;
  -- الجرد اللي اتمسح يرجع بالأدمن بس (restore_sheet)؛ أي محاولة تانية بتتجاهل من غير ما توقف المزامنة
  if old.deleted and not new.deleted and coalesce(public.my_role(), '') <> 'admin' then new.deleted := true; end if;
  if new.deleted and not old.deleted then new.deleted_at := now(); end if;
  if not new.deleted then new.deleted_at := null; else new.deleted_at := coalesce(new.deleted_at, old.deleted_at, now()); end if;
  -- الجرد المتوزع: القفل بيتحسب من المواقع (أو المجموعات)، مش من التطبيق. غير كده القفل مبيتفكّش، ووقته من السيرفر
  if old.grp and old.approved_at is null then
    new.closed_at := (select case when count(*) > 0 and bool_and(u.closed_at is not null) then max(u.closed_at) end from public.sheet_units(old.id, new.data) u);
  elsif old.closed_at is not null then new.closed_at := old.closed_at;
  elsif new.closed_at is not null then new.closed_at := now(); end if;
  -- الجرد المقفول صاحبه مايقدرش يمسحه (الأدمن بس)
  if old.closed_at is not null and new.deleted and not old.deleted and coalesce(public.my_role(), '') <> 'admin' then
    new.deleted := false; new.deleted_at := null; end if;
  -- الاعتماد للأدمن بس، ومبيتلغيش، والجرد المعتمد مبيتغيرش
  if old.approved_at is not null then new.approved_at := old.approved_at;
    if coalesce(public.my_role(), '') <> 'admin' then new.data := old.data; new.parts := old.parts; end if;
  elsif new.approved_at is not null then
    if coalesce(public.my_role(), '') <> 'admin' or new.closed_at is null then new.approved_at := null; else new.approved_at := now(); end if;
  end if;
  return new;
end $$;
drop trigger if exists sheets_guard on public.sheets;
create trigger sheets_guard before update on public.sheets for each row execute function public.guard_sheet();
create or replace function public.stamp_sheet() returns trigger
language plpgsql as $$ begin
  if new.grp then new.closed_at := null; elsif new.closed_at is not null then new.closed_at := now(); end if;
  new.approved_at := null;
  if new.deleted then new.deleted_at := now(); else new.deleted_at := null; end if;
  return new;
end $$;
drop trigger if exists sheets_stamp on public.sheets;
create trigger sheets_stamp before insert on public.sheets for each row execute function public.stamp_sheet();
update public.sheets set deleted_at = updated_at where deleted and deleted_at is null;

-- اللي اتمسح من أكتر من 60 يوم، أو اتعمد من أكتر من 60 يوم، بيتمسح نهائي (مع إدخالاته).
-- المقفول اللي لسه ماتعمدش مبيتمسحش لوحده. بيشتغل لوحده مع أي حفظ للجرد
create or replace function public.purge_old() returns void
language sql security definer set search_path = public as
$$ delete from public.sheets
   where (deleted and deleted_at < now() - interval '60 days')
      or (approved_at < now() - interval '60 days') $$;
create or replace function public.purge_trg() returns trigger
language plpgsql security definer set search_path = public as $$ begin perform public.purge_old(); return null; end $$;
drop trigger if exists sheets_purge on public.sheets;
create trigger sheets_purge after insert or update on public.sheets for each statement execute function public.purge_trg();

-- الأدمن بيرجّع جرد اتمسح
create or replace function public.restore_sheet(sid text) returns void
language plpgsql security definer set search_path = public as
$$ begin
  if coalesce(public.my_role(), '') <> 'admin' then raise exception 'only admin can restore'; end if;
  update public.sheets set deleted = false where id = sid and deleted;
  if not found then raise exception 'الجرد ده مش في المحذوفات'; end if;
end $$;

-- الأدمن بيمسح جرد أي حد (اتفتح بالغلط مثلاً): بيروح المحذوفات 60 يوم وبيترجع بـ restore_sheet. المعتمد لأ
create or replace function public.delete_sheet(sid text) returns void
language plpgsql security definer set search_path = public as
$$ begin
  if coalesce(public.my_role(), '') <> 'admin' then raise exception 'only admin can delete'; end if;
  update public.sheets set deleted = true where id = sid and not deleted and approved_at is null;
  if not found then raise exception 'الجرد ده اتمسح أو اتعمد قبل كده'; end if;
end $$;

-- الأدمن بيعتمد جرد مقفول
create or replace function public.approve_sheet(sid text) returns void
language plpgsql security definer set search_path = public as
$$ begin
  if coalesce(public.my_role(), '') <> 'admin' then raise exception 'only admin can approve'; end if;
  update public.sheets set approved_at = now() where id = sid and not deleted and closed_at is not null and approved_at is null;
  if not found then raise exception 'الجرد ده لازم يتقفل الأول'; end if;
end $$;

-- الأدمن بيمسح نهائي قبل الـ 60 يوم (اللي اتمسح أو اتقفل بس، مش جرد شغال)
create or replace function public.purge_sheet(sid text) returns void
language plpgsql security definer set search_path = public as
$$ begin
  if coalesce(public.my_role(), '') <> 'admin' then raise exception 'only admin can delete permanently'; end if;
  delete from public.sheets where id = sid and (deleted or closed_at is not null);
  if not found then raise exception 'الجرد ده لازم يتقفل أو يتمسح الأول'; end if;
end $$;

-- الموظف خلّص موقعه (أو مجموعته): بيقفل اللي متوزع عليه هو بس
create or replace function public.finish_unit(sid text, unit text) returns void
language plpgsql security definer set search_path = public as
$$ begin
  if not public.can_write_sheet(sid) or not exists (select 1 from public.sheets where id = sid and grp) then raise exception 'not allowed'; end if;
  if not exists (select 1 from public.assign a where a.sheet_id = sid and a.g = unit and a.user_id = auth.uid() and a.active) then
    raise exception 'الموقع ده مش متوزع عليك'; end if;
  insert into public.unit_done (sheet_id, g, user_id, at) values (sid, unit, auth.uid(), now())
  on conflict (sheet_id, g, user_id) do update set at = now() where public.unit_done.at is null;
end $$;

-- الأدمن بيفتح موقع مقفول تاني (كل اللي عليه يرجعوا "لسه مخلصوش")
create or replace function public.open_unit(sid text, unit text) returns void
language plpgsql security definer set search_path = public as
$$ begin
  if coalesce(public.my_role(), '') <> 'admin' then raise exception 'only admin can reopen'; end if;
  if not exists (select 1 from public.sheets where id = sid and grp and not deleted and approved_at is null) then raise exception 'الجرد ده اتعمد أو اتمسح'; end if;
  update public.unit_done set at = null, forced = false where sheet_id = sid and g = unit and at is not null;
end $$;

-- الأدمن بيقفل الجرد كله: كل موقع لسه مفتوح بيتقفل باسمه
create or replace function public.close_units(sid text) returns void
language plpgsql security definer set search_path = public as
$$ begin
  if coalesce(public.my_role(), '') <> 'admin' then raise exception 'only admin can close it all'; end if;
  if not exists (select 1 from public.sheets where id = sid and grp and not deleted and approved_at is null) then raise exception 'الجرد ده اتعمد أو اتمسح'; end if;
  insert into public.unit_done (sheet_id, g, user_id, at, forced)
  select sid, u.g, auth.uid(), now(), true from public.sheets s, public.sheet_units(s.id, s.data) u where s.id = sid and u.closed_at is null
  on conflict (sheet_id, g, user_id) do update set at = now(), forced = true;
end $$;

-- أصناف الجرد (اللي في الشيت واللي اتضاف) ومعاها الموقع أو المجموعة، وهل اتجردت
create or replace function public.sheet_keys(sid text) returns table (k text, g text, done boolean)
language sql stable security definer set search_path = public as
$$ with it as (
    select i from public.sheets s, jsonb_array_elements(coalesce(s.data->'items', '[]'::jsonb)) i where s.id = sid
    union all select si.item from public.sheet_items si where si.sheet_id = sid and public.live_item(sid, si.item)),
  ks as (select (i->>'c') || '|' || coalesce(i->>'w', '') || coalesce('|' || nullif(i->>'k', ''), '') as k, min(coalesce(i->>'a', i->>'g')) as g from it group by 1),
  dn as (select distinct e.k from public.entries e where e.sheet_id = sid and not e.deleted)
  select ks.k, ks.g, dn.k is not null from ks left join dn on dn.k = ks.k $$;

-- تفاصيل المواقع للوحة الأدمن: مين عليها، اتجرد كام من كام، واتقفلت امتى
create or replace function public.units_of(sid text) returns json
language plpgsql stable security definer set search_path = public as
$$ begin
  if not public.can_read_sheet(sid) then raise exception 'not allowed'; end if;
  return (select coalesce(json_agg(json_build_object('g', u.g, 'n', coalesce(c.n, 0), 'done', coalesce(c.d, 0), 'closed', u.closed_at, 'forced', u.forced, 'free', u.free,
      'who', coalesce((select json_agg(json_build_object('id', p.id, 'name', p.name, 'at', ud.at) order by p.name)
        from public.assign a join public.profiles p on p.id = a.user_id
        left join public.unit_done ud on ud.sheet_id = sid and ud.g = a.g and ud.user_id = a.user_id
        where a.sheet_id = sid and a.g = u.g and a.active), '[]'::json)) order by u.g), '[]'::json)
    from public.sheets s cross join lateral public.sheet_units(s.id, s.data) u
      left join (select q.g, count(*) as n, count(*) filter (where q.done) as d from public.sheet_keys(sid) q group by q.g) c on c.g = u.g
    where s.id = sid);
end $$;

-- ملخص الجرد للوحة: عدد الأصناف، واللي لسه، والمواقع، واللي اتعدّل بعد القفل
create or replace function public.sheet_sum(sid text) returns json
language plpgsql stable security definer set search_path = public as
$$ declare s public.sheets%rowtype; r json; ed boolean := false;
begin
  if not public.can_read_sheet(sid) then return null; end if;
  select * into s from public.sheets where id = sid;
  if s.grp then
    select exists (
      select 1 from public.sheet_units(sid, s.data) u join public.sheet_keys(sid) q on q.g = u.g
        join public.entries e on e.sheet_id = sid and e.k = q.k where e.updated_at > u.closed_at
      union all select 1 from public.sheet_units(sid, s.data) u join public.sheet_keys(sid) q on q.g = u.g
        join public.notes n on n.sheet_id = sid and n.k = q.k where n.updated_at > u.closed_at) into ed;
    select json_build_object('n', count(*), 'closed', count(*) filter (where u.closed_at is not null), 'free', count(*) filter (where u.free and u.closed_at is null))
      into r from public.sheet_units(sid, s.data) u;
  elsif s.closed_at is not null then
    ed := exists (select 1 from public.entries e where e.sheet_id = sid and e.updated_at > s.closed_at)
       or exists (select 1 from public.notes n where n.sheet_id = sid and n.updated_at > s.closed_at);
  end if;
  return (select json_build_object('all', count(*), 'left', count(*) filter (where not q.done), 'units', r, 'edited', ed) from public.sheet_keys(sid) q);
end $$;

-- ---------- لوحة الأدمن ----------
create or replace view public.sheet_list with (security_invoker = on) as
select s.id, s.kind, s.owner, p.name as owner_name, s.parts, s.deleted, s.n_items,
       s.data->>'branch' as branch, s.data->>'month' as month, s.data->>'date' as date, s.data->>'by' as by,
       (select count(distinct e.k) from public.entries e where e.sheet_id = s.id and not e.deleted) as n_done,
       (select max(e.t) from public.entries e where e.sheet_id = s.id and not e.deleted) as last_entry,
       s.created_at, s.updated_at, s.closed_at, s.deleted_at, s.approved_at,
       (s.closed_at is not null and (
          exists (select 1 from public.entries e where e.sheet_id = s.id and e.updated_at > s.closed_at)
          or exists (select 1 from public.notes n where n.sheet_id = s.id and n.updated_at > s.closed_at))) as edited_after_close,
       s.grp,
       coalesce(s.data->>'as', '') = 'true' as assets,
       public.sheet_sum(s.id) as sum
from public.sheets s left join public.profiles p on p.id = s.owner;

-- نشر نسخة جديدة من قايمة الأصناف (الأدمن بس، ولازم تكون أحدث من الموجودة)
create or replace function public.publish_catalog(p_v int, p_items jsonb, p_by text) returns public.catalog
language plpgsql security definer set search_path = public as
$$ declare r public.catalog;
begin
  if coalesce(public.my_role(), '') <> 'admin' then raise exception 'only admin can publish the catalog'; end if;
  insert into public.catalog (id, v, items, at, by) values ('branch', p_v, p_items, now(), coalesce(p_by, ''))
  on conflict (id) do update set v = excluded.v, items = excluded.items, at = excluded.at, by = excluded.by
    where public.catalog.v < excluded.v;
  select * into r from public.catalog where id = 'branch';
  return r;
end $$;

-- نشر نسخة جديدة من أي قايمة (أصناف الفروع أو العدة)
create or replace function public.publish_list(p_id text, p_v int, p_items jsonb, p_by text) returns public.catalog
language plpgsql security definer set search_path = public as
$$ declare r public.catalog;
begin
  if coalesce(public.my_role(), '') <> 'admin' then raise exception 'only admin can publish the catalog'; end if;
  if p_id not in ('branch','eq') then raise exception 'unknown list'; end if;
  insert into public.catalog (id, v, items, at, by) values (p_id, p_v, p_items, now(), coalesce(p_by, ''))
  on conflict (id) do update set v = excluded.v, items = excluded.items, at = excluded.at, by = excluded.by
    where public.catalog.v < excluded.v;
  select * into r from public.catalog where id = p_id;
  return r;
end $$;

-- ---------- الصلاحيات (Row Level Security) ----------
alter table public.allowed enable row level security;
alter table public.profiles enable row level security;
alter table public.sheets enable row level security;
alter table public.entries enable row level security;
alter table public.notes enable row level security;
alter table public.sheet_items enable row level security;
alter table public.history enable row level security;
alter table public.catalog enable row level security;

drop policy if exists profiles_sel on public.profiles;
create policy profiles_sel on public.profiles for select to authenticated
  using (id = auth.uid() or public.is_active());
drop policy if exists profiles_upd on public.profiles;
create policy profiles_upd on public.profiles for update to authenticated
  using (id = auth.uid() or public.my_role() = 'admin')
  with check (id = auth.uid() or public.my_role() = 'admin');

-- قايمة الإيميلات المسموحة: الأدمن بس يشوفها ويعدّلها
drop policy if exists allowed_sel on public.allowed;
create policy allowed_sel on public.allowed for select to authenticated using (public.my_role() = 'admin');
drop policy if exists allowed_ins on public.allowed;
create policy allowed_ins on public.allowed for insert to authenticated with check (public.my_role() = 'admin');
drop policy if exists allowed_upd on public.allowed;
create policy allowed_upd on public.allowed for update to authenticated
  using (public.my_role() = 'admin') with check (public.my_role() = 'admin');
drop policy if exists allowed_del on public.allowed;
create policy allowed_del on public.allowed for delete to authenticated using (public.my_role() = 'admin');

alter table public.rejected enable row level security;
drop policy if exists rejected_all on public.rejected;
create policy rejected_all on public.rejected for all to authenticated
  using (public.my_role() = 'admin') with check (public.my_role() = 'admin');
grant select, insert, delete on public.rejected to authenticated;
revoke all on public.rejected from anon;
revoke execute on function public.last_seen() from public, anon;
grant execute on function public.last_seen() to authenticated;

alter table public.unit_done enable row level security;
drop policy if exists unit_done_sel on public.unit_done;
create policy unit_done_sel on public.unit_done for select to authenticated using (public.can_read_sheet(sheet_id));
revoke all on public.unit_done from anon, authenticated;
grant select on public.unit_done to authenticated;
revoke execute on function public.sheet_units(text, jsonb), public.sheet_keys(text) from public, anon, authenticated;
revoke execute on function public.finish_unit(text, text), public.open_unit(text, text), public.close_units(text), public.units_of(text), public.sheet_sum(text) from public, anon;
grant execute on function public.finish_unit(text, text), public.open_unit(text, text), public.close_units(text), public.units_of(text), public.sheet_sum(text) to authenticated;

drop policy if exists sheets_sel on public.sheets;
-- (بيشوف أعمدة الصف نفسه مش can_read_sheet: الـ upsert بيطبّق شرط القراءة على الصف الجديد قبل ما يتحفظ)
create policy sheets_sel on public.sheets for select to authenticated
  using (public.is_active() and (
    owner = auth.uid()
    or public.my_role() = 'admin'
    or (kind = 'br' and not deleted and public.my_role() = 'super')
    or (kind = 'wh' and (public.my_role() = 'super'
        or (not grp and (parts is null or auth.uid() = any (parts)))
        or (grp and public.has_asg(id))))));
drop policy if exists sheets_ins on public.sheets;
create policy sheets_ins on public.sheets for insert to authenticated
  with check (owner = auth.uid() and public.is_active() and (kind in ('br','eq') or public.my_role() in ('admin','super')));
drop policy if exists sheets_upd on public.sheets;
create policy sheets_upd on public.sheets for update to authenticated
  using (public.is_active() and (owner = auth.uid() or (kind = 'wh' and public.my_role() in ('admin','super'))))
  with check (public.is_active() and (owner = auth.uid() or (kind = 'wh' and public.my_role() in ('admin','super'))));

drop policy if exists entries_sel on public.entries;
create policy entries_sel on public.entries for select to authenticated using (public.can_read_sheet(sheet_id));
drop policy if exists entries_ins on public.entries;
create policy entries_ins on public.entries for insert to authenticated
  with check (user_id = auth.uid() and public.can_write_item(sheet_id, k));
drop policy if exists entries_upd on public.entries;
create policy entries_upd on public.entries for update to authenticated
  using (public.can_write_item(sheet_id, k)) with check (public.can_write_item(sheet_id, k));

drop policy if exists notes_sel on public.notes;
create policy notes_sel on public.notes for select to authenticated using (public.can_read_sheet(sheet_id));
drop policy if exists notes_ins on public.notes;
create policy notes_ins on public.notes for insert to authenticated
  with check (user_id = auth.uid() and public.can_write_item(sheet_id, k));
drop policy if exists notes_upd on public.notes;
create policy notes_upd on public.notes for update to authenticated
  using (public.can_write_item(sheet_id, k)) with check (user_id = auth.uid() and public.can_write_item(sheet_id, k));

drop policy if exists sheet_items_sel on public.sheet_items;
create policy sheet_items_sel on public.sheet_items for select to authenticated using (public.can_read_sheet(sheet_id));
drop policy if exists sheet_items_ins on public.sheet_items;
create policy sheet_items_ins on public.sheet_items for insert to authenticated
  with check (user_id = auth.uid() and public.can_write_group(sheet_id, coalesce(item->>'a', item->>'g')));
drop policy if exists sheet_items_upd on public.sheet_items;
-- اللي ضاف الصنف بس هو اللي يعدّل اسمه أو يحذفه
create policy sheet_items_upd on public.sheet_items for update to authenticated
  using (user_id = auth.uid() and public.can_write_group(sheet_id, coalesce(item->>'a', item->>'g'))) with check (user_id = auth.uid() and public.can_write_group(sheet_id, coalesce(item->>'a', item->>'g')));

alter table public.assign enable row level security;
drop policy if exists assign_sel on public.assign;
create policy assign_sel on public.assign for select to authenticated using (public.can_read_sheet(sheet_id));
drop policy if exists assign_ins on public.assign;
create policy assign_ins on public.assign for insert to authenticated with check (public.can_assign(sheet_id));
drop policy if exists assign_upd on public.assign;
create policy assign_upd on public.assign for update to authenticated
  using (public.can_assign(sheet_id)) with check (public.can_assign(sheet_id));

drop policy if exists history_sel on public.history;
create policy history_sel on public.history for select to authenticated
  using (user_id = auth.uid() or public.my_role() = 'admin' or (sheet_id is not null and public.can_read_sheet(sheet_id)));
drop policy if exists history_ins on public.history;
create policy history_ins on public.history for insert to authenticated
  with check (user_id = auth.uid() and public.is_active());

drop policy if exists catalog_sel on public.catalog;
create policy catalog_sel on public.catalog for select to authenticated using (public.is_active());

grant usage on schema public to authenticated;
grant select, update (name) on public.profiles to authenticated;
grant select, insert, update, delete on public.allowed to authenticated;
grant select, insert, update on public.sheets, public.entries, public.notes, public.sheet_items, public.assign to authenticated;
grant select, insert on public.history to authenticated;
grant select on public.catalog, public.sheet_list to authenticated;
grant execute on function public.publish_catalog(int, jsonb, text), public.publish_list(text, int, jsonb, text), public.my_role(), public.is_active(),
  public.can_read_sheet(text), public.can_write_sheet(text), public.whoami(), public.members(),
  public.restore_sheet(text), public.delete_sheet(text), public.purge_sheet(text), public.approve_sheet(text),
  public.has_asg(text), public.item_group(text, text), public.can_write_group(text, text), public.can_write_item(text, text), public.can_assign(text) to authenticated;
revoke execute on function public.publish_list(text, int, jsonb, text) from public, anon;
revoke execute on function public.purge_old(), public.restore_sheet(text), public.delete_sheet(text), public.purge_sheet(text), public.approve_sheet(text) from public, anon;
grant execute on function public.restore_sheet(text), public.delete_sheet(text), public.purge_sheet(text), public.approve_sheet(text) to authenticated;
revoke all on public.allowed, public.profiles, public.sheets, public.entries, public.notes, public.sheet_items, public.history, public.catalog, public.assign from anon;

-- ---------- الإمضاءات: الشيف أو مسئول الجروب بيمضي على الموبايل، والإمضاء بيظهر في آخر الجرد ----------
-- جرد الفرع والعدة: اللي يقدر يسجّل في الجرد. جرد المخزن: الإمضاء على جروب (place)، واللي يقدر يسجّل في الجروب ده بس.
-- جرد الأصول: الإمضاء على موقع (place = الموقع)، بنفس القاعدة. الإمضاء مايتعدّلش بعد ما يتحفظ (الصورة والاسم والوقت)، بيتحذف بس (deleted).
create table if not exists public.signs (
  id text primary key,
  sheet_id text not null references public.sheets (id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 80),
  place text check (place is null or length(place) <= 80),
  img text not null check (img like 'data:image/png;base64,%' and length(img) <= 400000),
  t timestamptz not null default now(),
  user_id uuid not null default auth.uid() references public.profiles (id),
  deleted boolean not null default false,
  updated_at timestamptz not null default now()
);
create index if not exists signs_sheet_upd on public.signs (sheet_id, updated_at);
alter table public.signs enable row level security;

create or replace function public.can_sign(sid text, plc text) returns boolean
language sql stable security definer set search_path = public as
$$ select public.can_write_sheet(sid) and exists (
  select 1 from public.sheets s where s.id = sid and (
    s.kind in ('br','eq')
    or (s.kind = 'wh' and plc is not null
        and public.can_write_group(sid, plc)
        and (exists (select 1 from jsonb_array_elements(coalesce(s.data->'items', '[]'::jsonb)) i where coalesce(i->>'a', i->>'g') = plc)
          or exists (select 1 from public.sheet_items si where si.sheet_id = sid and coalesce(si.item->>'a', si.item->>'g') = plc))))) $$;

-- بعد الحفظ: الحذف بس (deleted) بيتغير، وباقي الإمضاء بيفضل زي ما هو
create or replace function public.signs_guard() returns trigger
language plpgsql as $$ begin
  if tg_op = 'UPDATE' then
    new.id := old.id; new.sheet_id := old.sheet_id; new.name := old.name; new.place := old.place;
    new.img := old.img; new.t := old.t; new.user_id := old.user_id;
  end if;
  new.updated_at := now(); return new;
end $$;
drop trigger if exists signs_guard on public.signs;
create trigger signs_guard before insert or update on public.signs for each row execute function public.signs_guard();

drop policy if exists signs_sel on public.signs;
create policy signs_sel on public.signs for select to authenticated using (public.can_read_sheet(sheet_id));
drop policy if exists signs_ins on public.signs;
create policy signs_ins on public.signs for insert to authenticated
  with check (user_id = auth.uid() and public.can_sign(sheet_id, place));
drop policy if exists signs_upd on public.signs;
create policy signs_upd on public.signs for update to authenticated
  using (public.can_sign(sheet_id, place)) with check (public.can_sign(sheet_id, place));
grant select, insert, update on public.signs to authenticated;
revoke all on public.signs from anon;
revoke execute on function public.can_sign(text, text) from public, anon;
grant execute on function public.can_sign(text, text) to authenticated;

-- ---------- الصور: صورة على صنف (k) أو مرفق عام للجرد (k فاضي). الملف نفسه في Storage (photos/<sheet>/<id>.jpg) ----------
-- اللي يقدر يسجّل في الصنف يقدر يصوّره، والمرفق العام لأي حد يقدر يكتب في الجرد. والصورة بعد ما تترفع مابتتغيرش:
-- الوصف بس اللي يتعدّل، والحذف علامة (deleted) والملف بيفضل.
create table if not exists public.photos (
  id text primary key check (id ~ '^[a-z0-9]{6,40}$'),
  sheet_id text not null references public.sheets (id) on delete cascade,
  k text check (k is null or length(k) <= 300),
  cap text check (cap is null or length(cap) <= 200),
  path text not null,
  t timestamptz not null default now(),
  user_id uuid not null default auth.uid() references public.profiles (id),
  deleted boolean not null default false,
  updated_at timestamptz not null default now(),
  check (path = sheet_id || '/' || id || '.jpg')
);
create index if not exists photos_sheet_upd on public.photos (sheet_id, updated_at);
alter table public.photos enable row level security;

create or replace function public.can_photo(sid text, key text) returns boolean
language sql stable security definer set search_path = public as
$$ select case when key is null then public.can_write_sheet(sid) else public.can_write_item(sid, key) end $$;

create or replace function public.photos_guard() returns trigger
language plpgsql as $$ begin
  if tg_op = 'UPDATE' then
    new.id := old.id; new.sheet_id := old.sheet_id; new.k := old.k; new.path := old.path; new.t := old.t; new.user_id := old.user_id;
    if old.deleted then new.deleted := true; end if;
  end if;
  new.updated_at := now(); return new;
end $$;
drop trigger if exists photos_guard on public.photos;
create trigger photos_guard before insert or update on public.photos for each row execute function public.photos_guard();

drop policy if exists photos_sel on public.photos;
create policy photos_sel on public.photos for select to authenticated using (public.can_read_sheet(sheet_id));
drop policy if exists photos_ins on public.photos;
create policy photos_ins on public.photos for insert to authenticated
  with check (user_id = auth.uid() and public.can_photo(sheet_id, k));
drop policy if exists photos_upd on public.photos;
create policy photos_upd on public.photos for update to authenticated
  using (public.can_photo(sheet_id, k)) with check (public.can_photo(sheet_id, k));
grant select, insert, update on public.photos to authenticated;
revoke all on public.photos from anon;
revoke execute on function public.can_photo(text, text) from public, anon;
grant execute on function public.can_photo(text, text) to authenticated;

-- مكان الملفات: خاص (مش public)، JPEG بس، 3 ميجا للصورة. اللي يقرا الجرد يشوف صوره، واللي يكتب فيه يرفع، ومفيش مسح ولا تبديل
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('photos', 'photos', false, 3145728, array['image/jpeg'])
on conflict (id) do update set public = false, file_size_limit = 3145728, allowed_mime_types = array['image/jpeg'];
create table if not exists public.photo_trash (
  path text primary key,
  at timestamptz not null default now()
);
drop policy if exists jard_photos_read on storage.objects;
create policy jard_photos_read on storage.objects for select to authenticated
  using (bucket_id = 'photos' and (public.can_read_sheet((storage.foldername(name))[1])
    or (public.my_role() = 'admin' and exists (select 1 from public.photo_trash t where t.path = name))));
drop policy if exists jard_photos_add on storage.objects;
create policy jard_photos_add on storage.objects for insert to authenticated
  with check (bucket_id = 'photos' and public.can_write_sheet((storage.foldername(name))[1])
    and name ~ '^[^/]+/[a-z0-9]{6,40}\.jpg$');

-- ---------- ملفات الصور بعد ما الجرد يتمسح نهائي ----------
-- Supabase مابيسمحش بمسح الملفات من SQL، فلما صف صورة يتمسح (مع الجرد بعد الشهرين) مكانها بيتسجل هنا،
-- وتطبيق الأدمن بيمسح الملفات دي من Storage لما يفتح. ومفيش ملف يتمسح غير لو مكتوب هنا.
alter table public.photo_trash enable row level security;
create or replace function public.photos_gone() returns trigger
language plpgsql security definer set search_path = public as $$ begin
  insert into public.photo_trash (path) values (old.path) on conflict do nothing; return null;
end $$;
drop trigger if exists photos_gone on public.photos;
create trigger photos_gone after delete on public.photos for each row execute function public.photos_gone();
drop policy if exists photo_trash_admin on public.photo_trash;
create policy photo_trash_admin on public.photo_trash for all to authenticated
  using (public.my_role() = 'admin') with check (public.my_role() = 'admin');
grant select, delete on public.photo_trash to authenticated;
revoke all on public.photo_trash from anon;
drop policy if exists jard_photos_del on storage.objects;
create policy jard_photos_del on storage.objects for delete to authenticated
  using (bucket_id = 'photos' and public.my_role() = 'admin'
    and exists (select 1 from public.photo_trash t where t.path = name));

-- ---------- كود الطباعة: الجرد يتفتح على أي كمبيوتر (الفرع، مكتب المخزن) من غير حساب ----------
-- اللي يقدر يشوف الجرد بيعمل كود سري (8 حروف تتكتب بالإيد، زي K7PM-3XQA) بيعيش ساعة واحدة من وقت ما اتعمل.
-- 32 حرف ممكن في كل خانة = أكتر من تريليون احتمال، فتخمين كود شغال من بين الكام كود اللي شغالين مش عملي.
-- الكود بيفتح زي ما صاحبه شايف الجرد: في جرد المخزن والأصول المتقسم على الموظفين، كود الموظف بيفتح المجموعات أو المواقع
-- اللي متوزعة عليه بس (scope)، وكود الأدمن والمشرف وصاحب الجرد بيفتح الجرد كله (scope فاضي).
create table if not exists public.print_links (
  token text primary key,
  sheet_id text not null references public.sheets (id) on delete cascade,
  created_by uuid not null default auth.uid() references public.profiles (id),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
alter table public.print_links add column if not exists scope text[];
alter table public.print_links enable row level security;
create index if not exists print_links_sheet on public.print_links (sheet_id);

create or replace function public.make_print_link(sid text) returns json
language plpgsql security definer set search_path = public as
$$ declare t text; x timestamptz; b bytea; i int; sc text[]; s public.sheets%rowtype;
  abc constant text := '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
begin
  if not public.can_read_sheet(sid) then raise exception 'not allowed'; end if;
  select * into s from public.sheets where id = sid and not deleted;
  if not found then raise exception 'not allowed'; end if;
  if s.kind = 'wh' and s.grp and s.owner <> auth.uid() and coalesce(public.my_role(), '') not in ('admin','super') then
    select array_agg(a.g order by a.g) into sc from public.assign a where a.sheet_id = sid and a.user_id = auth.uid() and a.active;
    if sc is null then raise exception 'nothing is assigned to you in this count'; end if;
  end if;
  delete from public.print_links where expires_at < now();
  select l.token, l.expires_at into t, x from public.print_links l
    where l.sheet_id = sid and l.scope is not distinct from sc and l.expires_at > now() + interval '45 minutes'
    order by l.expires_at desc limit 1;
  if t is null then
    loop
      b := decode(replace(gen_random_uuid()::text, '-', ''), 'hex');
      t := '';
      foreach i in array array[0,1,2,3,4,5,10,11] loop t := t || substr(abc, 1 + get_byte(b, i) % 32, 1); end loop;
      exit when not exists (select 1 from public.print_links where token = t);
    end loop;
    x := now() + interval '1 hour';
    insert into public.print_links (token, sheet_id, expires_at, scope) values (t, sid, x, sc);
  end if;
  return json_build_object('token', t, 'expires_at', x, 'scope', sc);
end $$;

-- الأصناف اللي الكود بيفتحها: الوحدة اللي الصنف متوزع بيها هي الموقع (a) في الأصول، والمجموعة (g) في المخزن
create or replace function public.print_sheet(tok text) returns json
language sql stable security definer set search_path = public as
$$ with l as (
    select s.id, s.kind, s.data, s.closed_at, l.scope, l.expires_at
    from public.print_links l join public.sheets s on s.id = l.sheet_id
    where l.token = upper(regexp_replace(coalesce(tok, ''), '[^A-Za-z0-9]', '', 'g')) and l.expires_at > now() and not s.deleted),
  its as (
    select e.i, e.n from l, jsonb_array_elements(coalesce(l.data->'items', '[]'::jsonb)) with ordinality as e(i, n)
    where l.scope is null or coalesce(e.i->>'a', e.i->>'g') = any (l.scope)),
  ext as (
    select si.item, si.updated_at from l join public.sheet_items si on si.sheet_id = l.id
    where public.live_item(l.id, si.item) and (l.scope is null or coalesce(si.item->>'a', si.item->>'g') = any (l.scope))),
  ks as (
    select (i->>'c') || '|' || coalesce(i->>'w', '') as k from its
    union select (item->>'c') || '|' || coalesce(item->>'w', '') from ext)
  select json_build_object(
    'kind', l.kind,
    'data', case when l.scope is null then l.data
                 else jsonb_set(l.data, '{items}', coalesce((select jsonb_agg(i order by n) from its), '[]'::jsonb)) end,
    'scope', l.scope, 'expires_at', l.expires_at, 'closed', l.closed_at is not null,
    'extra', coalesce((select json_agg(item order by updated_at) from ext), '[]'::json),
    'entries', coalesce((select json_agg(json_build_object('k', e.k, 'e', e.e, 'v', e.v, 'z', e.z) order by e.t, e.id)
                         from public.entries e where e.sheet_id = l.id and not e.deleted
                           and (l.scope is null or e.k in (select k from ks))), '[]'::json),
    'signs', coalesce((select json_agg(json_build_object('name', g.name, 'place', g.place, 'img', g.img, 't', g.t) order by g.t)
                       from public.signs g where g.sheet_id = l.id and not g.deleted
                         and (l.scope is null or g.place = any (l.scope))), '[]'::json),
    'names', coalesce((select json_object_agg(n.k, n.txt) from public.notes n where n.sheet_id = l.id and n.k like '@g|%'
                         and (l.scope is null or substr(n.k, 4) = any (l.scope))), '{}'::json))
  from l $$;

revoke all on public.print_links from anon, authenticated;
revoke execute on function public.make_print_link(text) from public, anon;
grant execute on function public.make_print_link(text) to authenticated;
revoke execute on function public.print_sheet(text) from public;
grant execute on function public.print_sheet(text) to anon, authenticated;

-- ============================================================
-- أول أدمن (غيّر الإيميل لإيميلك وشغّل السطر ده مرة):
--   insert into public.allowed (email, role) values ('you@example.com', 'admin') on conflict (email) do update set role = 'admin';
-- وبعد كده الأدمن بيضيف ويشيل الإيميلات من التطبيق: الإعدادات ← لوحة الأدمن ← الحسابات.
-- ============================================================

-- ---------- مرة واحدة: القفل القديم كان على الجرد كله، بنحوّله لقفل المواقع ----------
-- قبل أي تعديل بتتاخد نسخة في schema لوحدها (jard_copy) محدش يوصلها من التطبيق. ومفيش أي كمية بتتلمس.
-- جرد أصول ديسمبر 2026: المقفول مواقع الموظف اللي قفل بس (من السجل). ولو مش مسجّل، أو مالوش مواقع، بيفضل مقفول زي ما هو.
-- أي جرد متوزع تاني كان مقفول بيفضل مقفول كله.
do $$ declare s record; w uuid; n int;
begin
  if not exists (select 1 from public.sheets s0 where s0.grp and s0.closed_at is not null and s0.approved_at is null
      and not exists (select 1 from public.unit_done d where d.sheet_id = s0.id)) then return; end if;
  create schema if not exists jard_copy;
  revoke all on schema jard_copy from public;
  if to_regclass('jard_copy.sheets') is null then
    create table jard_copy.sheets as select * from public.sheets;
    create table jard_copy.entries as select * from public.entries;
    create table jard_copy.notes as select * from public.notes;
    create table jard_copy.sheet_items as select * from public.sheet_items;
    create table jard_copy.assign as select * from public.assign;
    create table jard_copy.history as select * from public.history;
    alter table jard_copy.sheets enable row level security;
    alter table jard_copy.entries enable row level security;
    alter table jard_copy.notes enable row level security;
    alter table jard_copy.sheet_items enable row level security;
    alter table jard_copy.assign enable row level security;
    alter table jard_copy.history enable row level security;
  end if;
  for s in select * from public.sheets s0 where s0.grp and s0.closed_at is not null and s0.approved_at is null
      and not exists (select 1 from public.unit_done d where d.sheet_id = s0.id) loop
    n := 0;
    if s.data->>'as' = 'true' and left(coalesce(nullif(s.data->>'date', ''), s.id), 7) = '2026-12' then
      select h.user_id into w from public.history h where h.ev->>'k' = 'close' and (h.sheet_id = s.id or h.ev->>'m' = s.id) order by h.created_at limit 1;
      insert into public.unit_done (sheet_id, g, user_id, at)
        select a.sheet_id, a.g, a.user_id, s.closed_at from public.assign a where a.sheet_id = s.id and a.user_id = w and a.active;
      get diagnostics n = row_count;
    end if;
    if n = 0 then
      insert into public.unit_done (sheet_id, g, user_id, at, forced) select s.id, u.g, s.owner, s.closed_at, true from public.sheet_units(s.id, s.data) u;
    end if;
  end loop;
end $$;

-- النتيجة: حالة كل موقع في جرد أصول ديسمبر
select u.g as "الموقع", case when u.closed_at is null then 'مفتوح' else 'مقفول' end as "الحالة",
  coalesce((select string_agg(p.name, '، ') from public.assign a join public.profiles p on p.id = a.user_id where a.sheet_id = s.id and a.g = u.g and a.active), 'مش متوزع') as "الموظف"
from public.sheets s cross join lateral public.sheet_units(s.id, s.data) u
where s.grp and not s.deleted and s.data->>'as' = 'true' and left(coalesce(nullif(s.data->>'date', ''), s.id), 7) = '2026-12' order by 2 desc, 1;
