-- VIGI Cloud schema v2
-- Run once in Supabase Dashboard > SQL Editor > New query.
-- Safe design: no readable passwords, no service-role key in the browser.
create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text unique not null check (char_length(username) between 3 and 32),
  display_name text not null default '',
  avatar_url text,
  bio text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.posts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 2000),
  media_path text,
  visibility text not null default 'public' check (visibility in ('public','followers','private')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.stories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  media_path text not null,
  media_type text not null check (media_type in ('image','video')),
  caption text not null default '',
  expires_at timestamptz not null default (now() + interval '24 hours'),
  created_at timestamptz not null default now()
);
create table if not exists public.follows (
  follower_id uuid not null references auth.users(id) on delete cascade,
  followed_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (follower_id, followed_id),
  check (follower_id <> followed_id)
);
create table if not exists public.blocks (
  blocker_id uuid not null references auth.users(id) on delete cascade,
  blocked_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);
create table if not exists public.post_likes (
  user_id uuid not null references auth.users(id) on delete cascade,
  post_id uuid not null references public.posts(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, post_id)
);
create table if not exists public.comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 1000),
  created_at timestamptz not null default now()
);
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  recipient_id uuid not null references auth.users(id) on delete cascade,
  actor_id uuid references auth.users(id) on delete set null,
  kind text not null check (kind in ('follow','like','comment','mention','story','system')),
  entity_id uuid,
  message text not null default '',
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create table if not exists public.business_profiles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  business_name text not null,
  category text not null default '',
  stage text not null default '',
  location text not null default '',
  audience text not null default '',
  offer text not null default '',
  monthly_revenue numeric(14,2),
  monthly_expenses numeric(14,2),
  goals text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- Diary content is encrypted client-side before cloud upload; only ciphertext and IV belong here.
create table if not exists public.private_diary (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  ciphertext text not null,
  iv text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.user_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  language text not null default 'en',
  notifications_muted boolean not null default false,
  updated_at timestamptz not null default now()
);
create table if not exists public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references auth.users(id) on delete cascade,
  post_id uuid references public.posts(id) on delete cascade,
  reported_user_id uuid references auth.users(id) on delete cascade,
  reason text not null check (char_length(reason) between 3 and 500),
  status text not null default 'open' check (status in ('open','reviewing','closed')),
  created_at timestamptz not null default now()
);

create index if not exists posts_created_at_idx on public.posts(created_at desc);
create index if not exists stories_active_idx on public.stories(expires_at desc);
create index if not exists notifications_recipient_idx on public.notifications(recipient_id,created_at desc);
create index if not exists business_profiles_user_idx on public.business_profiles(user_id);
create index if not exists comments_post_idx on public.comments(post_id,created_at);
create index if not exists follows_followed_idx on public.follows(followed_id);

alter table public.profiles enable row level security;
alter table public.posts enable row level security;
alter table public.stories enable row level security;
alter table public.follows enable row level security;
alter table public.blocks enable row level security;
alter table public.post_likes enable row level security;
alter table public.comments enable row level security;
alter table public.notifications enable row level security;
alter table public.business_profiles enable row level security;
alter table public.private_diary enable row level security;
alter table public.user_preferences enable row level security;
alter table public.reports enable row level security;

drop policy if exists "profiles readable by authenticated" on public.profiles;
create policy "profiles readable by authenticated" on public.profiles for select to authenticated using (true);
drop policy if exists "users create own profile" on public.profiles;
create policy "users create own profile" on public.profiles for insert to authenticated with check (auth.uid()=id);
drop policy if exists "users update own profile" on public.profiles;
create policy "users update own profile" on public.profiles for update to authenticated using (auth.uid()=id) with check (auth.uid()=id);

drop policy if exists "members read visible posts" on public.posts;
create policy "members read visible posts" on public.posts for select to authenticated using (
  (visibility='public' or user_id=auth.uid() or
   (visibility='followers' and exists(select 1 from public.follows f where f.follower_id=auth.uid() and f.followed_id=posts.user_id)))
  and not exists(select 1 from public.blocks b where
    (b.blocker_id=auth.uid() and b.blocked_id=posts.user_id) or
    (b.blocker_id=posts.user_id and b.blocked_id=auth.uid()))
);
drop policy if exists "users create own posts" on public.posts;
create policy "users create own posts" on public.posts for insert to authenticated with check(user_id=auth.uid());
drop policy if exists "users update own posts" on public.posts;
create policy "users update own posts" on public.posts for update to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid());
drop policy if exists "users delete own posts" on public.posts;
create policy "users delete own posts" on public.posts for delete to authenticated using(user_id=auth.uid());

drop policy if exists "members read active stories" on public.stories;
create policy "members read active stories" on public.stories for select to authenticated using (
  expires_at>now() and not exists(select 1 from public.blocks b where
   (b.blocker_id=auth.uid() and b.blocked_id=stories.user_id) or
   (b.blocker_id=stories.user_id and b.blocked_id=auth.uid()))
);
drop policy if exists "users create own stories" on public.stories;
create policy "users create own stories" on public.stories for insert to authenticated with check(user_id=auth.uid());
drop policy if exists "users delete own stories" on public.stories;
create policy "users delete own stories" on public.stories for delete to authenticated using(user_id=auth.uid());

drop policy if exists "users manage own follows" on public.follows;
create policy "users manage own follows" on public.follows for all to authenticated using(follower_id=auth.uid()) with check(follower_id=auth.uid());
drop policy if exists "members view follows" on public.follows;
create policy "members view follows" on public.follows for select to authenticated using(true);

drop policy if exists "users manage own blocks" on public.blocks;
create policy "users manage own blocks" on public.blocks for all to authenticated using(blocker_id=auth.uid()) with check(blocker_id=auth.uid());

drop policy if exists "members read likes on visible posts" on public.post_likes;
create policy "members read likes on visible posts" on public.post_likes for select to authenticated using(exists(select 1 from public.posts p where p.id=post_id));
drop policy if exists "users add own likes" on public.post_likes;
create policy "users add own likes" on public.post_likes for insert to authenticated with check(user_id=auth.uid());
drop policy if exists "users remove own likes" on public.post_likes;
create policy "users remove own likes" on public.post_likes for delete to authenticated using(user_id=auth.uid());

drop policy if exists "members read comments on visible posts" on public.comments;
create policy "members read comments on visible posts" on public.comments for select to authenticated using(exists(select 1 from public.posts p where p.id=post_id));
drop policy if exists "users add own comments" on public.comments;
create policy "users add own comments" on public.comments for insert to authenticated with check(user_id=auth.uid());
drop policy if exists "authors delete own comments" on public.comments;
create policy "authors delete own comments" on public.comments for delete to authenticated using(user_id=auth.uid());

drop policy if exists "recipients read notifications" on public.notifications;
create policy "recipients read notifications" on public.notifications for select to authenticated using(recipient_id=auth.uid());
drop policy if exists "recipients update notifications" on public.notifications;
create policy "recipients update notifications" on public.notifications for update to authenticated using(recipient_id=auth.uid()) with check(recipient_id=auth.uid());

drop policy if exists "owners manage business profiles" on public.business_profiles;
create policy "owners manage business profiles" on public.business_profiles for all to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid());
drop policy if exists "owners manage encrypted diary" on public.private_diary;
create policy "owners manage encrypted diary" on public.private_diary for all to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid());
drop policy if exists "owners manage preferences" on public.user_preferences;
create policy "owners manage preferences" on public.user_preferences for all to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid());
drop policy if exists "users create reports" on public.reports;
create policy "users create reports" on public.reports for insert to authenticated with check(reporter_id=auth.uid());
drop policy if exists "users read own reports" on public.reports;
create policy "users read own reports" on public.reports for select to authenticated using(reporter_id=auth.uid());

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('vigi-media','vigi-media',false,10485760,array['image/jpeg','image/png','image/webp','image/gif','video/mp4','video/webm'])
on conflict(id) do update set public=false,file_size_limit=10485760,allowed_mime_types=excluded.allowed_mime_types;
drop policy if exists "users upload own media" on storage.objects;
create policy "users upload own media" on storage.objects for insert to authenticated with check(bucket_id='vigi-media' and (storage.foldername(name))[1]=auth.uid()::text);
drop policy if exists "users read own media" on storage.objects;
create policy "users read own media" on storage.objects for select to authenticated using(bucket_id='vigi-media' and (storage.foldername(name))[1]=auth.uid()::text);
drop policy if exists "users delete own media" on storage.objects;
create policy "users delete own media" on storage.objects for delete to authenticated using(bucket_id='vigi-media' and (storage.foldername(name))[1]=auth.uid()::text);

-- Passwords are managed only by Supabase Auth. Never store readable passwords in VIGI tables.
