-- ClassSync Database Schema
-- Run this entire file in the Supabase SQL Editor on a fresh project.
-- It is fully idempotent and can be re-run safely.

--------------------------------------------------------------------------------
-- ONE-TIME BACKFILL (safe to run multiple times):
-- Inserts a public.users row for any auth.users row that is missing one.
-- Run this once manually AFTER creating the schema if you already had sign-ups
-- before the handle_new_user trigger was in place.
--
-- INSERT INTO public.users (id, name, email, is_anonymous)
-- SELECT
--     u.id,
--     COALESCE(
--         u.raw_user_meta_data->>'display_name',
--         u.raw_user_meta_data->>'name',
--         SPLIT_PART(u.email, '@', 1),
--         'Guest'
--     ),
--     u.email,
--     COALESCE((u.raw_app_meta_data->>'provider' = 'anonymous'), false)
-- FROM auth.users u
-- WHERE NOT EXISTS (SELECT 1 FROM public.users pu WHERE pu.id = u.id)
-- ON CONFLICT (id) DO NOTHING;
--------------------------------------------------------------------------------

-- 1. users table
CREATE TABLE IF NOT EXISTS public.users (
    id uuid REFERENCES auth.users(id) ON DELETE CASCADE PRIMARY KEY,
    name text NOT NULL,
    email text,
    is_anonymous boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

-- Enable RLS on users
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;

-- 2. rooms table
CREATE TABLE IF NOT EXISTS public.rooms (
    id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
    code text UNIQUE NOT NULL,
    host_id uuid REFERENCES public.users(id) ON DELETE CASCADE NOT NULL,
    status text CHECK (status IN ('active', 'ended')) DEFAULT 'active' NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

-- Enable RLS on rooms
ALTER TABLE public.rooms ENABLE ROW LEVEL SECURITY;

-- 3. participants table
CREATE TABLE IF NOT EXISTS public.participants (
    id              uuid    DEFAULT gen_random_uuid() PRIMARY KEY,
    room_id         uuid    REFERENCES public.rooms(id) ON DELETE CASCADE NOT NULL,
    user_id         uuid    REFERENCES public.users(id) ON DELETE CASCADE NOT NULL,
    role            text    CHECK (role IN ('host', 'co_host', 'participant')) DEFAULT 'participant' NOT NULL,
    can_edit        boolean DEFAULT false NOT NULL,
    joined_at       timestamp with time zone DEFAULT now() NOT NULL,
    left_at         timestamp with time zone,
    -- Presence heartbeat: updated by client every ~15 s; used by cron to detect disconnects
    last_seen_at    timestamp with time zone DEFAULT now() NOT NULL,
    -- Moderation: set true when a host/co-host forcibly removes this participant
    removed_by_host boolean DEFAULT false NOT NULL,
    CONSTRAINT unique_room_user UNIQUE (room_id, user_id)
);

-- Enable RLS on participants
ALTER TABLE public.participants ENABLE ROW LEVEL SECURITY;

-- 4. breakout_rooms table (Phase 5)
CREATE TABLE IF NOT EXISTS public.breakout_rooms (
    id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
    parent_room_id uuid REFERENCES public.rooms(id) ON DELETE CASCADE NOT NULL,
    label text NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    duration_minutes integer,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

-- Enable RLS on breakout_rooms
ALTER TABLE public.breakout_rooms ENABLE ROW LEVEL SECURITY;

-- 5. breakout_assignments table (Phase 5)
CREATE TABLE IF NOT EXISTS public.breakout_assignments (
    breakout_room_id uuid REFERENCES public.breakout_rooms(id) ON DELETE CASCADE NOT NULL,
    participant_id uuid REFERENCES public.participants(id) ON DELETE CASCADE NOT NULL,
    PRIMARY KEY (breakout_room_id, participant_id)
);

-- Enable RLS on breakout_assignments
ALTER TABLE public.breakout_assignments ENABLE ROW LEVEL SECURITY;

-- 6. board_snapshots table (Phase 2)
-- yjs_state stores the base64-encoded Y.encodeStateAsUpdate() result.
CREATE TABLE IF NOT EXISTS public.board_snapshots (
    id          uuid    DEFAULT gen_random_uuid() PRIMARY KEY,
    room_id     uuid    REFERENCES public.rooms(id) ON DELETE CASCADE NOT NULL,
    page_number integer DEFAULT 1 NOT NULL,
    yjs_state   text    NOT NULL,
    updated_at  timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT board_snapshots_room_page_unique UNIQUE (room_id, page_number)
);

-- Enable RLS on board_snapshots
ALTER TABLE public.board_snapshots ENABLE ROW LEVEL SECURITY;

-- 7. hand_raises table (Phase 4)
CREATE TABLE IF NOT EXISTS public.hand_raises (
    id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
    room_id uuid REFERENCES public.rooms(id) ON DELETE CASCADE NOT NULL,
    participant_id uuid REFERENCES public.participants(id) ON DELETE CASCADE NOT NULL,
    status text CHECK (status IN ('pending', 'approved', 'denied')) DEFAULT 'pending' NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

-- Enable RLS on hand_raises
ALTER TABLE public.hand_raises ENABLE ROW LEVEL SECURITY;

-- 8. room_bans table (Phase 1 moderation)
CREATE TABLE IF NOT EXISTS public.room_bans (
    id                   uuid DEFAULT gen_random_uuid() PRIMARY KEY,
    room_id              uuid REFERENCES public.rooms(id) ON DELETE CASCADE NOT NULL,
    user_id              uuid REFERENCES public.users(id) ON DELETE CASCADE,
    banned_display_name  text,
    created_at           timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT room_bans_room_user_unique        UNIQUE (room_id, user_id),
    CONSTRAINT room_bans_has_identifier          CHECK (user_id IS NOT NULL OR banned_display_name IS NOT NULL)
);

-- Expression-based unique index for case-insensitive guest display name bans
CREATE UNIQUE INDEX IF NOT EXISTS room_bans_room_name_unique
    ON public.room_bans (room_id, lower(banned_display_name));

-- Enable RLS on room_bans
ALTER TABLE public.room_bans ENABLE ROW LEVEL SECURITY;

-- 9. sessions table (Phase 6/7)
CREATE TABLE IF NOT EXISTS public.sessions (
    id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
    room_id uuid REFERENCES public.rooms(id) ON DELETE CASCADE NOT NULL,
    recording_url text,
    transcript text,
    summary text,
    quiz_json jsonb,
    status text CHECK (status IN ('pending', 'processing', 'complete', 'failed')) DEFAULT 'pending' NOT NULL,
    ended_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

-- Enable RLS on sessions
ALTER TABLE public.sessions ENABLE ROW LEVEL SECURITY;


--------------------------------------------------------------------------------
-- DATABASE FUNCTIONS & TRIGGERS
--------------------------------------------------------------------------------

-- Trigger to sync auth.users into public.users
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger AS $$
BEGIN
    INSERT INTO public.users (id, name, email, is_anonymous)
    VALUES (
        new.id,
        COALESCE(
            new.raw_user_meta_data->>'display_name', 
            new.raw_user_meta_data->>'name', 
            SPLIT_PART(new.email, '@', 1), 
            'Guest'
        ),
        new.email,
        COALESCE((new.raw_app_meta_data->>'provider' = 'anonymous'), false)
    );
    RETURN new;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
    AFTER INSERT ON auth.users
    FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();


-- Helper function to generate room code (XXX-XXX format)
CREATE OR REPLACE FUNCTION public.generate_room_code()
RETURNS text AS $$
DECLARE
    new_code text;
    done bool;
BEGIN
    done := false;
    WHILE NOT done LOOP
        new_code := upper(substring(md5(random()::text) from 1 for 6));
        new_code := substring(new_code from 1 for 3) || '-' || substring(new_code from 4 for 3);
        IF NOT EXISTS (SELECT 1 FROM public.rooms WHERE code = new_code) THEN
            done := true;
        END IF;
    END LOOP;
    RETURN new_code;
END;
$$ LANGUAGE plpgsql;


-- Security Helper: check if user is host or co_host in a given room
CREATE OR REPLACE FUNCTION public.is_host_or_co_host(room_uuid uuid, user_uuid uuid)
RETURNS boolean AS $$
BEGIN
    RETURN EXISTS (
        SELECT 1 FROM public.participants
        WHERE room_id = room_uuid
          AND user_id = user_uuid
          AND role IN ('host', 'co_host')
    );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;


-- Atomic function to create a room and automatically add the creator as the host participant.
-- Includes a defensive upsert of public.users so this function succeeds even if the
-- handle_new_user trigger was never created, ran before commit, or was re-enabled.
-- Inside a SECURITY DEFINER function, auth.jwt() returns the caller's JWT claims.
CREATE OR REPLACE FUNCTION public.create_room_and_join_host()
RETURNS text AS $$
DECLARE
    new_code text;
    new_room_id uuid;
    _jwt     jsonb;
    _name    text;
    _email   text;
    _is_anon boolean;
BEGIN
    -- 0. Defensive: ensure public.users row exists for this caller.
    --    auth.jwt() is available in SECURITY DEFINER functions and returns
    --    the verified JWT payload of the calling session.
    _jwt     := auth.jwt();
    _email   := _jwt->>'email';
    _is_anon := COALESCE((_jwt->'app_metadata'->>'provider') = 'anonymous', false);
    _name    := COALESCE(
                    _jwt->'user_metadata'->>'display_name',
                    _jwt->'user_metadata'->>'name',
                    SPLIT_PART(_email, '@', 1),
                    'Host'
                );

    INSERT INTO public.users (id, name, email, is_anonymous)
    VALUES (auth.uid(), _name, _email, _is_anon)
    ON CONFLICT (id) DO NOTHING;

    -- 1. Generate room code
    new_code := public.generate_room_code();

    -- 2. Create room
    INSERT INTO public.rooms (code, host_id, status)
    VALUES (new_code, auth.uid(), 'active')
    RETURNING id INTO new_room_id;

    -- 3. Add host to participants
    INSERT INTO public.participants (room_id, user_id, role, can_edit)
    VALUES (new_room_id, auth.uid(), 'host', true);

    RETURN new_code;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;


-- Host handoff trigger
CREATE OR REPLACE FUNCTION public.handle_participant_left()
RETURNS trigger AS $$
DECLARE
    co_host_id uuid;
BEGIN
    -- Recursion protection: skip if called by a trigger we already fired
    IF pg_trigger_depth() > 1 THEN
        RETURN NEW;
    END IF;

    -- Only act when left_at transitions from NULL to a timestamp
    IF OLD.left_at IS NULL AND NEW.left_at IS NOT NULL THEN

        -- Only act when the departing participant was the host
        IF OLD.role = 'host' THEN

            PERFORM 1 FROM public.rooms
            WHERE id = NEW.room_id
            FOR UPDATE;

            IF EXISTS (
                SELECT 1 FROM public.rooms
                WHERE id = NEW.room_id AND status = 'active'
            ) THEN

                -- Find earliest-joined active co-host
                SELECT user_id INTO co_host_id
                FROM public.participants
                WHERE room_id  = NEW.room_id
                  AND role     = 'co_host'
                  AND left_at  IS NULL
                ORDER BY joined_at ASC
                LIMIT 1;

                IF co_host_id IS NOT NULL THEN
                    -- Promote co-host → host
                    UPDATE public.participants
                    SET    role     = 'host',
                           can_edit = true
                    WHERE  room_id = NEW.room_id
                      AND  user_id = co_host_id;

                    UPDATE public.rooms
                    SET    host_id = co_host_id
                    WHERE  id = NEW.room_id;

                ELSE
                    -- No co-host: end the room
                    UPDATE public.rooms
                    SET    status = 'ended'
                    WHERE  id = NEW.room_id;

                    UPDATE public.participants
                    SET    left_at = now()
                    WHERE  room_id = NEW.room_id
                      AND  left_at IS NULL;
                END IF;

            END IF;
        END IF;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS on_participant_left ON public.participants;
CREATE TRIGGER on_participant_left
    AFTER UPDATE OF left_at ON public.participants
    FOR EACH ROW
    EXECUTE FUNCTION public.handle_participant_left();


-- Security Trigger: Server-side immutability of participant permissions for non-hosts
CREATE OR REPLACE FUNCTION public.protect_participant_fields()
RETURNS trigger AS $$
BEGIN
    -- Allow internal database triggers (e.g. handle_participant_left host handoff)
    IF pg_trigger_depth() > 0 THEN
        RETURN NEW;
    END IF;

    -- 1. NO ONE (including co-hosts) can modify the host's participant record,
    --    except the host themselves updating presence or voluntary exit.
    IF OLD.role = 'host' THEN
        IF auth.uid() != OLD.user_id THEN
            RAISE EXCEPTION 'Unauthorized: Co-hosts cannot kick, demote, or modify the room host.';
        END IF;
        IF NEW.role != 'host' AND NEW.left_at IS NULL THEN
            NEW.role := 'host';
        END IF;
        RETURN NEW;
    END IF;

    -- 2. ONLY the actual room host (rooms.host_id) can change a role to host/co_host
    IF NEW.role IS DISTINCT FROM OLD.role AND NEW.role IN ('host', 'co_host') THEN
        IF NOT EXISTS (
            SELECT 1 FROM public.rooms WHERE id = OLD.room_id AND host_id = auth.uid()
        ) THEN
            RAISE EXCEPTION 'Unauthorized: Only the room host can assign host or co-host roles.';
        END IF;
    END IF;

    -- 3. If updater is not a host or co-host, prevent modifying administrative fields
    IF NOT public.is_host_or_co_host(OLD.room_id, auth.uid()) THEN
        NEW.role := OLD.role;
        NEW.can_edit := OLD.can_edit;
        NEW.room_id := OLD.room_id;
        NEW.user_id := OLD.user_id;
        NEW.removed_by_host := OLD.removed_by_host;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS protect_participant_fields_trigger ON public.participants;
CREATE TRIGGER protect_participant_fields_trigger
    BEFORE UPDATE ON public.participants
    FOR EACH ROW
    EXECUTE FUNCTION public.protect_participant_fields();


-- Presence heartbeat function
CREATE OR REPLACE FUNCTION public.update_presence(room_uuid uuid)
RETURNS void AS $$
BEGIN
    -- Refresh caller's own heartbeat
    UPDATE public.participants
    SET    last_seen_at = now()
    WHERE  room_id  = room_uuid
      AND  user_id  = auth.uid()
      AND  left_at  IS NULL;

    -- Mark silent participants as left
    UPDATE public.participants
    SET    left_at = now()
    WHERE  room_id      = room_uuid
      AND  left_at      IS NULL
      AND  last_seen_at < now() - INTERVAL '45 seconds';
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;


-- Anonymous user retention cleanup
CREATE OR REPLACE FUNCTION public.cleanup_old_anonymous_users()
RETURNS void AS $$
BEGIN
    DELETE FROM auth.users u
    WHERE  EXISTS (
               SELECT 1 FROM public.users pu
               WHERE pu.id = u.id AND pu.is_anonymous = true
           )
      AND  NOT EXISTS (
               -- Has an active or recent participant record (within 7 days)
               SELECT 1 FROM public.participants p
               WHERE  p.user_id = u.id
                 AND  (p.left_at IS NULL
                       OR p.left_at > now() - INTERVAL '7 days')
           );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;


--------------------------------------------------------------------------------
-- ROW LEVEL SECURITY (RLS) POLICIES
--------------------------------------------------------------------------------

-- users policies
DROP POLICY IF EXISTS "Allow public read access to users" ON public.users;
CREATE POLICY "Allow public read access to users" ON public.users
    FOR SELECT TO authenticated, anon USING (true);

DROP POLICY IF EXISTS "Allow users to update their own profile" ON public.users;
CREATE POLICY "Allow users to update their own profile" ON public.users
    FOR UPDATE TO authenticated USING (auth.uid() = id);

-- rooms policies
DROP POLICY IF EXISTS "Allow authenticated users to read active rooms" ON public.rooms;
CREATE POLICY "Allow authenticated users to read active rooms" ON public.rooms
    FOR SELECT TO authenticated
    USING (
        NOT EXISTS (
            SELECT 1 FROM public.participants p
            WHERE p.room_id = rooms.id
              AND p.user_id = auth.uid()
              AND p.removed_by_host = true
        )
    );

DROP POLICY IF EXISTS "Allow authenticated users to create rooms" ON public.rooms;
CREATE POLICY "Allow authenticated users to create rooms" ON public.rooms
    FOR INSERT TO authenticated WITH CHECK (auth.uid() = host_id);

DROP POLICY IF EXISTS "Allow hosts to update their own rooms" ON public.rooms;
CREATE POLICY "Allow hosts to update their own rooms" ON public.rooms
    FOR UPDATE TO authenticated USING (auth.uid() = host_id);

-- participants policies
DROP POLICY IF EXISTS "Allow authenticated users to view participants" ON public.participants;
CREATE POLICY "Allow authenticated users to view participants" ON public.participants
    FOR SELECT TO authenticated
    USING (
        removed_by_host = false OR user_id != auth.uid()
    );

DROP POLICY IF EXISTS "Allow authenticated users to join rooms" ON public.participants;
CREATE POLICY "Allow authenticated users to join rooms" ON public.participants
    FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Allow participants to update their own status" ON public.participants;
CREATE POLICY "Allow participants to update their own status" ON public.participants
    FOR UPDATE TO authenticated
    USING (
        auth.uid() = user_id
        AND removed_by_host = false
    )
    WITH CHECK (
        auth.uid() = user_id
        AND removed_by_host = false
    );

DROP POLICY IF EXISTS "Allow hosts/co-hosts to modify permissions/roles" ON public.participants;
CREATE POLICY "Allow hosts/co-hosts to modify permissions/roles" ON public.participants
    FOR UPDATE TO authenticated
    USING (
        public.is_host_or_co_host(room_id, auth.uid())
        AND (removed_by_host = false OR auth.uid() = user_id)
    );

-- breakout_rooms policies
DROP POLICY IF EXISTS "Allow participants to read breakout rooms" ON public.breakout_rooms;
CREATE POLICY "Allow participants to read breakout rooms" ON public.breakout_rooms
    FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "Allow hosts/co-hosts to manage breakout rooms" ON public.breakout_rooms;
CREATE POLICY "Allow hosts/co-hosts to manage breakout rooms" ON public.breakout_rooms
    FOR ALL TO authenticated USING (
        public.is_host_or_co_host(parent_room_id, auth.uid())
    );

-- breakout_assignments policies
DROP POLICY IF EXISTS "Allow participants to read assignments" ON public.breakout_assignments;
CREATE POLICY "Allow participants to read assignments" ON public.breakout_assignments
    FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "Allow hosts/co-hosts to manage assignments" ON public.breakout_assignments;
CREATE POLICY "Allow hosts/co-hosts to manage assignments" ON public.breakout_assignments
    FOR ALL TO authenticated USING (
        EXISTS (
            SELECT 1 FROM public.breakout_rooms r
            WHERE r.id = breakout_room_id
              AND public.is_host_or_co_host(r.parent_room_id, auth.uid())
        )
    );

-- board_snapshots policies
DROP POLICY IF EXISTS "Allow participants to read board snapshots" ON public.board_snapshots;
CREATE POLICY "Allow participants to read board snapshots" ON public.board_snapshots
    FOR SELECT TO authenticated
    USING (
        NOT EXISTS (
            SELECT 1 FROM public.participants p
            WHERE p.room_id = board_snapshots.room_id
              AND p.user_id = auth.uid()
              AND p.removed_by_host = true
        )
    );

DROP POLICY IF EXISTS "Allow hosts/co-hosts to save snapshots" ON public.board_snapshots;
CREATE POLICY "Allow hosts/co-hosts to save snapshots" ON public.board_snapshots
    FOR INSERT TO authenticated WITH CHECK (
        public.is_host_or_co_host(room_id, auth.uid())
    );

-- hand_raises policies
DROP POLICY IF EXISTS "Allow participants to read hand raises" ON public.hand_raises;
CREATE POLICY "Allow participants to read hand raises" ON public.hand_raises
    FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "Allow participants to raise hand" ON public.hand_raises;
CREATE POLICY "Allow participants to raise hand" ON public.hand_raises
    FOR INSERT TO authenticated WITH CHECK (
        EXISTS (
            SELECT 1 FROM public.participants p
            WHERE p.id = participant_id AND p.user_id = auth.uid()
        )
    );

DROP POLICY IF EXISTS "Allow users to cancel their hand raise or host/co-host to resolve" ON public.hand_raises;
CREATE POLICY "Allow users to cancel their hand raise or host/co-host to resolve" ON public.hand_raises
    FOR UPDATE TO authenticated USING (
        EXISTS (
            SELECT 1 FROM public.participants p
            WHERE p.id = participant_id AND p.user_id = auth.uid()
        ) OR public.is_host_or_co_host(room_id, auth.uid())
    );

-- sessions policies
DROP POLICY IF EXISTS "Allow participants to read sessions" ON public.sessions;
CREATE POLICY "Allow participants to read sessions" ON public.sessions
    FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "Allow hosts/co-hosts to manage sessions" ON public.sessions;
CREATE POLICY "Allow hosts/co-hosts to manage sessions" ON public.sessions
    FOR ALL TO authenticated USING (
        public.is_host_or_co_host(room_id, auth.uid())
    );

-- room_bans policies
DROP POLICY IF EXISTS "Allow hosts/co-hosts to manage bans" ON public.room_bans;
CREATE POLICY "Allow hosts/co-hosts to manage bans" ON public.room_bans
    FOR ALL TO authenticated
    USING (
        public.is_host_or_co_host(room_id, auth.uid())
    )
    WITH CHECK (
        public.is_host_or_co_host(room_id, auth.uid())
    );

DROP POLICY IF EXISTS "Allow users to read their own ban" ON public.room_bans;
CREATE POLICY "Allow users to read their own ban" ON public.room_bans
    FOR SELECT TO authenticated
    USING (user_id = auth.uid());

--------------------------------------------------------------------------------
-- STORAGE POLICIES (Issue 2 fix)
-- The presentations bucket must exist first.  Create it manually in:
--   Supabase Dashboard → Storage → New Bucket → Name: presentations → Public: ON
-- Then run these policies.
--------------------------------------------------------------------------------

DROP POLICY IF EXISTS "Allow authenticated uploads to presentations" ON storage.objects;
CREATE POLICY "Allow authenticated uploads to presentations" ON storage.objects
    FOR INSERT TO authenticated
    WITH CHECK (bucket_id = 'presentations');

DROP POLICY IF EXISTS "Allow authenticated reads from presentations" ON storage.objects;
CREATE POLICY "Allow authenticated reads from presentations" ON storage.objects
    FOR SELECT TO authenticated
    USING (bucket_id = 'presentations');

DROP POLICY IF EXISTS "Allow authenticated deletes from presentations" ON storage.objects;
CREATE POLICY "Allow authenticated deletes from presentations" ON storage.objects
    FOR DELETE TO authenticated
    USING (bucket_id = 'presentations' AND auth.uid()::text = (storage.foldername(name))[1]);

--------------------------------------------------------------------------------
-- ROOM JOIN RPC (Issue 3 fix)
--
-- Problem: The rooms SELECT RLS policy requires authenticated, but a guest user
-- who hasn't signed in yet cannot see the rooms table at all, making any valid
-- room code look like "not found."
--
-- Fix: Two SECURITY DEFINER functions:
--
--   get_room_by_code  — used by the room/[code] page (host already authenticated)
--                       to look up a room by code safely.
--
--   join_room_by_code — atomic: validates the room, checks bans, upserts the
--                       participant row, and returns a typed result so the
--                       frontend can distinguish "ended" vs "not found" vs "banned".
--                       Called AFTER anonymous sign-in so auth.uid() is available.
--------------------------------------------------------------------------------

-- Lightweight lookup used by the room page (user is already a participant)
CREATE OR REPLACE FUNCTION public.get_room_by_code(p_code text)
RETURNS TABLE (id uuid, code text, host_id uuid, status text)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT id, code, host_id, status
    FROM public.rooms
    WHERE public.rooms.code = p_code;
$$;

-- Full atomic join flow: call this after signInAnonymously on the home page.
-- Returns JSON: { ok: bool, room_id, room_code, error_code }
-- error_code values: 'not_found' | 'ended' | 'banned'
CREATE OR REPLACE FUNCTION public.join_room_by_code(
    p_code        text,
    p_display_name text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_room       public.rooms%ROWTYPE;
    v_jwt        jsonb;
    v_name       text;
    v_email      text;
    v_is_anon    boolean;
BEGIN
    -- 1. Find the room (SECURITY DEFINER bypasses the authenticated-only RLS)
    SELECT * INTO v_room FROM public.rooms WHERE code = p_code;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'error_code', 'not_found');
    END IF;
    IF v_room.status = 'ended' THEN
        RETURN jsonb_build_object('ok', false, 'error_code', 'ended');
    END IF;

    -- 2. Check user_id ban (covers same anonymous session re-joining)
    IF EXISTS (
        SELECT 1 FROM public.room_bans
        WHERE room_id = v_room.id
          AND user_id = auth.uid()
    ) THEN
        RETURN jsonb_build_object('ok', false, 'error_code', 'banned');
    END IF;

    -- 3. Check display-name ban
    IF p_display_name IS NOT NULL AND EXISTS (
        SELECT 1 FROM public.room_bans
        WHERE room_id = v_room.id
          AND lower(banned_display_name) = lower(p_display_name)
    ) THEN
        RETURN jsonb_build_object('ok', false, 'error_code', 'banned');
    END IF;

    -- 4. Defensive: ensure public.users row exists for this caller
    v_jwt     := auth.jwt();
    v_email   := v_jwt->>'email';
    v_is_anon := COALESCE((v_jwt->'app_metadata'->>'provider') = 'anonymous', false);
    v_name    := COALESCE(
                    p_display_name,
                    v_jwt->'user_metadata'->>'display_name',
                    v_jwt->'user_metadata'->>'name',
                    SPLIT_PART(v_email, '@', 1),
                    'Guest'
                 );

    INSERT INTO public.users (id, name, email, is_anonymous)
    VALUES (auth.uid(), v_name, v_email, v_is_anon)
    ON CONFLICT (id) DO NOTHING;

    -- 5. Upsert participant row
    INSERT INTO public.participants (room_id, user_id, role, can_edit, left_at, last_seen_at)
    VALUES (v_room.id, auth.uid(), 'participant', false, NULL, now())
    ON CONFLICT (room_id, user_id) DO UPDATE
        SET left_at       = NULL,
            last_seen_at  = now();

    RETURN jsonb_build_object(
        'ok',        true,
        'room_id',   v_room.id,
        'room_code', v_room.code
    );
END;
$$;