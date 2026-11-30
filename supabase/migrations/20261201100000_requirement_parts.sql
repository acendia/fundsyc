BEGIN;
SET LOCAL lock_timeout = '10s';
-- requirements follow the horizon europe proposal: part a forms, part b sections, annexes and submission checks

-- old categories move to the closest new one, a title starting with "Part B" is a part b section
ALTER TABLE requirements DROP CONSTRAINT requirements_category_check;
UPDATE requirements SET category = CASE
  WHEN title ILIKE 'part b%' THEN 'part_b'
  WHEN category = 'submission' THEN 'submission'
  ELSE 'part_a'
END;
ALTER TABLE requirements ADD CONSTRAINT requirements_category_check CHECK(category IN ('part_a','part_b','annexes','submission'));

-- consortium: one status for the whole proposal, as before
-- partner: the same checkpoint for every active partner, each with its own state in requirement_partners
ALTER TABLE requirements
 ADD COLUMN scope text NOT NULL DEFAULT 'consortium' CHECK(scope IN ('consortium','partner')),
 -- writing stage of a part b section, empty when the section is not tracked that way
 ADD COLUMN section_status text CHECK(section_status IN ('not_started','drafting','in_review','final')),
 -- the document holding the section or annex, its approved review can mark it final
 ADD COLUMN document_id uuid,
 ADD FOREIGN KEY(proposal_id,document_id) REFERENCES documents(proposal_id,id),
 ADD CHECK(section_status IS NULL OR (category='part_b' AND scope='consortium')),
 -- per partner checkpoints have no single owner, no manual tick and no document of their own
 ADD CHECK(scope='consortium' OR (partner_id IS NULL AND owner_user_id IS NULL AND NOT manual_completed AND document_id IS NULL));

-- one row per partner and checkpoint once someone sets it, a missing row means open
CREATE TABLE requirement_partners (
 id uuid PRIMARY KEY,
 proposal_id uuid NOT NULL,
 requirement_id uuid NOT NULL,
 partner_id uuid NOT NULL,
 state text NOT NULL CHECK(state IN ('open','done','not_applicable')),
 note text CHECK(note IS NULL OR (length(trim(note)) > 0 AND length(note) <= 1000)),
 updated_by_user_id uuid NOT NULL REFERENCES users,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(requirement_id,partner_id),
 FOREIGN KEY(proposal_id,requirement_id) REFERENCES requirements(proposal_id,id),
 FOREIGN KEY(proposal_id,partner_id) REFERENCES consortium_partners(proposal_id,id)
);
CREATE INDEX requirement_partners_proposal ON requirement_partners(proposal_id,requirement_id);

-- partners helping with a consortium requirement, next to its responsible partner
CREATE TABLE requirement_contributors (
 id uuid PRIMARY KEY,
 proposal_id uuid NOT NULL,
 requirement_id uuid NOT NULL,
 partner_id uuid NOT NULL,
 created_by_user_id uuid NOT NULL REFERENCES users,
 created_at timestamptz NOT NULL DEFAULT now(),
 status text NOT NULL DEFAULT 'active' CHECK(status IN ('active','removed')),
 removed_at timestamptz,
 removed_by_user_id uuid REFERENCES users,
 FOREIGN KEY(proposal_id,requirement_id) REFERENCES requirements(proposal_id,id),
 FOREIGN KEY(proposal_id,partner_id) REFERENCES consortium_partners(proposal_id,id),
 CHECK((status='active' AND removed_at IS NULL AND removed_by_user_id IS NULL)
    OR (status='removed' AND removed_at IS NOT NULL AND removed_by_user_id IS NOT NULL))
);
CREATE UNIQUE INDEX requirement_contributors_active ON requirement_contributors(requirement_id,partner_id) WHERE status='active';
CREATE INDEX requirement_contributors_proposal ON requirement_contributors(proposal_id,requirement_id) WHERE status='active';

-- requirement access goes through the api
ALTER TABLE requirement_partners ENABLE ROW LEVEL SECURITY;
ALTER TABLE requirement_contributors ENABLE ROW LEVEL SECURITY;
DO $$
DECLARE client_role text;
BEGIN
 FOR client_role IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated') LOOP
  EXECUTE format('REVOKE ALL ON TABLE requirement_partners, requirement_contributors FROM %I', client_role);
 END LOOP;
END;
$$;

-- a cell is only set on an active per partner checkpoint for an active partner, history stays when either leaves
CREATE FUNCTION check_requirement_partner() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
 IF NOT EXISTS (SELECT 1 FROM public.requirements WHERE id=NEW.requirement_id AND proposal_id=NEW.proposal_id AND status='active' AND scope='partner') THEN
  RAISE EXCEPTION 'Checkpoint must be an active per partner requirement of this proposal' USING ERRCODE='23514';
 END IF;
 IF NOT EXISTS (SELECT 1 FROM public.consortium_partners WHERE id=NEW.partner_id AND proposal_id=NEW.proposal_id AND status='active') THEN
  RAISE EXCEPTION 'Checkpoint partner must be active in this proposal' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END;
$$;
CREATE TRIGGER requirement_partner_check BEFORE INSERT OR UPDATE OF proposal_id,requirement_id,partner_id,state ON requirement_partners
FOR EACH ROW EXECUTE FUNCTION check_requirement_partner();

-- contributors only on active consortium requirements, and only active partners
CREATE FUNCTION check_requirement_contributor() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
 IF NEW.status<>'active' THEN
  RETURN NEW;
 END IF;
 IF NOT EXISTS (SELECT 1 FROM public.requirements WHERE id=NEW.requirement_id AND proposal_id=NEW.proposal_id AND status='active' AND scope='consortium') THEN
  RAISE EXCEPTION 'Contributors belong to an active consortium requirement of this proposal' USING ERRCODE='23514';
 END IF;
 IF NOT EXISTS (SELECT 1 FROM public.consortium_partners WHERE id=NEW.partner_id AND proposal_id=NEW.proposal_id AND status='active') THEN
  RAISE EXCEPTION 'Contributing partner must be active in this proposal' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END;
$$;
CREATE TRIGGER requirement_contributor_check BEFORE INSERT OR UPDATE OF proposal_id,requirement_id,partner_id,status ON requirement_contributors
FOR EACH ROW EXECUTE FUNCTION check_requirement_contributor();

-- linked tasks complete consortium requirements only, per partner ones are ticked per cell
CREATE OR REPLACE FUNCTION check_requirement_task() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
 IF NEW.status<>'active' THEN
  RETURN NEW;
 END IF;
 IF NOT EXISTS (SELECT 1 FROM public.requirements WHERE id=NEW.requirement_id AND proposal_id=NEW.proposal_id AND status='active' AND scope='consortium') THEN
  RAISE EXCEPTION 'Linked requirement must be an active consortium requirement in this proposal' USING ERRCODE='23514';
 END IF;
 IF NOT EXISTS (SELECT 1 FROM public.tasks WHERE id=NEW.task_id AND proposal_id=NEW.proposal_id AND status='active') THEN
  RAISE EXCEPTION 'Linked task must be active in this proposal' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END;
$$;
COMMIT;
