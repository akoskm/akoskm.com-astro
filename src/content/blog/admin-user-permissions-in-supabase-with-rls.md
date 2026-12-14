---
title: "Admin-user permissions in Supabase with RLS"
publishedAt: "2022-12-17T11:16:14.212Z"
updatedAt: "2026-12-14T12:00:00.000Z"
description: "Promote a Supabase user to admin with an admins table and private.is_admin(), a security definer function. Policies use auth.uid(), not uid(). Keep the secret key off the client."
brief: "A signed-in admin reads every row when their id is in the admins table and the select policy calls private.is_admin(). Everyone else reads only the rows they created, with created_by compared to auth.uid(). The function is security definer, and the secret key stays on the server."
subtitle: "How to promote a Supabase user to an in-app admin user"
readTimeInMinutes: 11
coverImage: "../../assets/posts/admin-user-permissions-in-supabase-with-rls/cover.png"
tags:
  - name: "Web Development"
    slug: "web-development"
  - name: "SQL"
    slug: "sql"
  - name: "supabase"
    slug: "supabase"
  - name: "SaaS"
    slug: "saas"
  - name: "Beginner Developers"
    slug: "beginners"
series: null
draft: false
faq:
  - question: "Why does is_admin() return false when the user is in the admins table?"
    answer: "The function ran as the caller, and Row Level Security hid the admins row, so exists() was false. Define private.is_admin() as security definer with search_path set to empty, and do not add a select policy on admins."
  - question: "Can a Supabase RLS policy call uid()?"
    answer: "No. The helper is auth.uid(). Write created_by = (select auth.uid()). The select wrapper lets Postgres evaluate it once per query."
  - question: "Can I put an is_admin flag in user_metadata?"
    answer: "No. A signed-in user can change their user_metadata. Store the admin id in a table the user cannot write, or copy that table into the JWT with a Custom Access Token Auth Hook."
  - question: "Does this select policy let an admin update every row?"
    answer: "No. The admin check in this post is on the select policy. An admin can read every cv row and can write only the rows where created_by is their id, unless you add that check to the update policy too."
---

A signed-in user reads every row when their id is in an `admins` table and the select policy calls `private.is_admin()`. Everyone else reads and writes only the rows they created, with `created_by = (select auth.uid())`. The function is `security definer` with an empty `search_path`, so it can read `admins` while that table stays closed to the client. The secret key stays on the server.

I struggled to find a simple and working implementation for this use case in Supabase:

You have a table with some user-generated data.

Users can add data to this table and read and write only the data they added.

Admin users (who are some of the registered users) can read all data.

We won't be using the secret key for this. That key bypasses Row Level Security. The current key is `sb_secret_...`. The legacy JWT is `service_role`. Supabase is deprecating `anon` and `service_role` in early 2027. Both still bypass RLS, and neither belongs in the browser.

<div class="hn-embed-widget" id="substack"></div>

# A simple Employee Directory app {#heading-a-simple-employee-directory-app}

We recently started working on an in-house application to store some data about our employees.

We wanted the system to be autonomous, meaning that employees sign up for an account and fill out a form themselves.

Later the employee can sign in and see and update the form they've filled out.

Restricting those writes to the rows a particular user added is a policy on the table. The check is [`auth.uid()`](https://supabase.com/docs/guides/database/postgres/row-level-security), not `uid()`:

```sql
created_by = (select auth.uid())
```

`(select auth.uid())` is the form from the current RLS guide. Postgres can evaluate it once per query instead of once per row. `auth.uid()` returns null when the JWT has no user id, which includes every `anon` request, so that comparison does not match.

As our next feature, we started thinking about adding an administrator user.

A user that could see its own data as well as the data added by other users.

We wanted to be able to promote one or more of the signed-up users to be administrators.

* * *

At this point, we already have some user registration, and some users have already logged in and filled in their first and last names and some other data.

Since Supabase already supplies the Users table as a built-in feature, we only created a single table called `cv` where we store our employee data:

![Supabase table editor showing the cv table, with id, first name, last name, and created_at.](../../assets/posts/admin-user-permissions-in-supabase-with-rls/yzvU519_C.png)

Here are some of the solutions we considered for creating an administrator user:

## The built-in service_role {#heading-the-built-in-servicerole}

Supabase has a key that skips the RLS checks, so a client using it can read and update any record in our table.

The docs put it this way: a secret key bypasses Row Level Security, so it must never leave the server. The Dashboard copy I quoted in 2022 said the same thing about `service_role`: never share it publicly.

And because we planned to have no backend for this application, we had no idea where we would put this key where it can't be abused.

Or if we were to create a serverless function and expose an endpoint for the admins they can use to list all employees, how would we restrict other clients not calling the endpoint?

Use the publishable key (`sb_publishable_...`) in the browser. A signed-in user still goes through RLS as `authenticated`.

## Stored procedures {#heading-stored-procedures}

The only thing that kept me going and looking for a solution was that, on a DB level, this problem is trivial to solve.

You have an incoming network request. You know the user's ID who made the HTTP request in your SQL queries.

Technically all you need to do is an `admins` table where you store all user IDs that you promoted to be admins:

```plaintext
+---------------+---------------+-------------+
| id            | user_id       | created_at  |
+───────────────+───────────────+─────────────+
| 1ede56ae-...  | e38da700-...  | 2022-12-15  |
+───────────────+───────────────+─────────────+
```

Where the columns are as follows:

*   `id` is an autogenerated ID for this row

*   `user_id` is an ID from Supabase's built-in Users table

*   `created_at` - when the entry was created, it defaults to `now()`.

With a table such as this in place, we should be able to create a function that checks if the user making the current request exists in the above table.

More precisely, we want to find out if the id from `auth.uid()` is in that table:

```sql
select exists(
  select 1 from public.admins where user_id = (select auth.uid())
)
```

# Supabase setup {#heading-supabase-setup}

Run this in the SQL Editor: Dashboard → SQL Editor → New query → Run. The function dialog in the screenshots is the 2022 UI. It asked for the body, and the return type and advanced settings could not be edited after you saved. Create the function in the SQL Editor.

## Stored procedure {#heading-stored-procedure}

The old screen was Database → Functions:

![The 2022 Supabase Database menu opened on Functions, with is_admin listed under the public schema.](../../assets/posts/admin-user-permissions-in-supabase-with-rls/FIKXth00h.png)

And the form only took the `BEGIN` / `END` body:

![The 2022 Add a new function dialog for is_admin, return type bool, with only the plpgsql body filled in.](../../assets/posts/admin-user-permissions-in-supabase-with-rls/ktOs-w4gy.png)

That body is a `security invoker` function in `public`. It runs as the signed-in user, so RLS on `admins` applies to it. It is also callable through the Data API. Don't ship that version.

The function has to live in a schema that is not in Exposed schemas (Project Settings → Data API). The RLS guide uses `private`. It runs as the owner (`security definer`), which on the SQL Editor is `postgres` and bypasses RLS. `search_path` is empty so a caller cannot point an unqualified name at their own object.

```sql
create schema if not exists private;

create or replace function private.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.admins
    where user_id = (select auth.uid())
  );
$$;

revoke all on function private.is_admin() from public;
revoke all on function private.is_admin() from anon;
grant usage on schema private to authenticated;
grant execute on function private.is_admin() to authenticated;

drop function if exists public.is_admin();
```

`public.is_admin()` is the function from the old dialog. Drop it so a policy cannot keep calling the invoker version. `authenticated` needs `execute` because the policy runs as that role. The function only answers whether the caller is an admin, and `private` stays off the Data API's exposed schemas. A later function in `private` is executable by `public` until you revoke that, same as above. Don't leave a `security definer` function that way.

## RLS {#heading-rls}

### admins table {#heading-admins-table}

The next and equally important step is setting up RLS for the `admins` table.

First, I made a mistake by not setting up RLS for the `admins` table at all.

This resulted in `is_admin()` returning false, even when I knew the user who made the request was in the `admins` table.

The function ran as the caller. The row was there, and the caller was not allowed to see it.

*Users can't read the table if you turn on RLS for a table but set up no RLS rules.*

If RLS is off, the default grants on a new `public` table still let `anon` and `authenticated` read and write every row. Turn RLS on, then revoke those grants. Adding a policy does not revoke them.

The policy I added in 2022 was the wrong fix. I let the caller read the admin row they "created", and I copied `user_id` into `created_by` so the check would pass:

![The 2022 policy editor on public.admins, target role authenticated, USING expression created_by = uid().](../../assets/posts/admin-user-permissions-in-supabase-with-rls/gcGYs4fxM.png)

![An admins row where user_id and created_by hold the same uuid.](../../assets/posts/admin-user-permissions-in-supabase-with-rls/8qluMH2o2.png)

`uid()` is not a Supabase function, so that expression does not run. A `true` policy, which I also considered, lets every signed-in user read the whole admin list. Worse: if `authenticated` still has `insert` on `admins`, someone can insert their own id and become an admin.

Don't add a policy for `anon` or `authenticated` on `admins`. Promote a user from the SQL Editor, which runs as the owner and bypasses RLS. Copy the id from Authentication → Users.

```sql
create table if not exists public.admins (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

alter table public.admins enable row level security;

revoke all on table public.admins from anon, authenticated;

drop policy if exists "Enable read access for admin users" on public.admins;

insert into public.admins (user_id)
values ('00000000-0000-0000-0000-000000000000');
```

Replace the uuid with the user's id before you run the insert. The foreign key rejects an id that is not in `auth.users`. There is no `created_by` column. That column only existed so the old policy could see the row.

### cv table {#heading-cv-table}

Finally, add policies for `cv`. This is the select policy I wanted, with the function and the helper corrected:

```sql
(select private.is_admin()) or created_by = (select auth.uid())
```

The 2022 editor had the old expression, `is_admin()` and `uid()`:

![The 2022 policy editor on public.cv, USING expression (is_admin() OR (created_by = uid())).](../../assets/posts/admin-user-permissions-in-supabase-with-rls/HmmY7zz9g.png)

The full statements, including the writes the employee form needs. Admins can read every row. They do not write every row unless you add that to the update policy.

```sql
alter table public.cv enable row level security;

revoke all on table public.cv from anon;
grant select, insert, update, delete on table public.cv to authenticated;

drop policy if exists "Enable read access for user uploaded CVs" on public.cv;
drop policy if exists "Users read their own cv rows, admins read all" on public.cv;
drop policy if exists "Users insert their own cv rows" on public.cv;
drop policy if exists "Users update their own cv rows" on public.cv;
drop policy if exists "Users delete their own cv rows" on public.cv;

create policy "Users read their own cv rows, admins read all"
on public.cv
for select
to authenticated
using (
  (select private.is_admin())
  or created_by = (select auth.uid())
);

create policy "Users insert their own cv rows"
on public.cv
for insert
to authenticated
with check (created_by = (select auth.uid()));

create policy "Users update their own cv rows"
on public.cv
for update
to authenticated
using (created_by = (select auth.uid()))
with check (created_by = (select auth.uid()));

create policy "Users delete their own cv rows"
on public.cv
for delete
to authenticated
using (created_by = (select auth.uid()));
```

`to authenticated` keeps `anon` out. A policy with no `to` applies to `public`, which includes signed-out requests.

If you're new to RLS, the [Row Level Security guide](https://supabase.com/docs/guides/database/postgres/row-level-security) is the one that matches this SQL. The old `/docs/guides/auth/row-level-security` URL now redirects there. Functions are in the [database functions guide](https://supabase.com/docs/guides/database/functions).

# Conclusion {#heading-conclusion}

Here's a summary of what we needed to promote some of our existing Supabase users to admin users:

*   `admins` table to keep track of user IDs that belong to users we want to have admin rights, with RLS on and no policies for `anon` or `authenticated`

*   `private.is_admin()`, `security definer`, empty `search_path`

*   a select policy on `cv` that allows the row when that function is true or `created_by` is `auth.uid()`

*   separate insert, update, and delete policies so an employee can still write the row they created

*   the secret key kept on the server

Need help with configuring your Supabase setup, reach out to me on X [@akoskm](https://x.com/akoskm).

## FAQ {#heading-faq}

### Why does is_admin() return false when the user is in the admins table?

The function ran as the caller, and Row Level Security hid the admins row, so exists() was false. Define private.is_admin() as security definer with search_path set to empty, and do not add a select policy on admins.

### Can a Supabase RLS policy call uid()?

No. The helper is auth.uid(). Write created_by = (select auth.uid()). The select wrapper lets Postgres evaluate it once per query.

### Can I put an is_admin flag in user_metadata?

No. A signed-in user can change their user_metadata. Store the admin id in a table the user cannot write, or copy that table into the JWT with a Custom Access Token Auth Hook.

### Does this select policy let an admin update every row?

No. The admin check in this post is on the select policy. An admin can read every cv row and can write only the rows where created_by is their id, unless you add that check to the update policy too.
