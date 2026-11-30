// the signed-in user's own profile, nobody else's account is read or changed here
const profileSql = "select id,email,display_name,job_title,phone,bio,show_email,show_job_title,show_phone,show_bio,created_at from users where id=$1 and status='active'";
const membershipSql = `select m.proposal_id,p.title,p.acronym,p.status,o.legal_name as partner_name,m.access_role,m.joined_at
  from proposal_memberships m
  join proposals p on p.id=m.proposal_id
  join consortium_partners cp on cp.id=m.partner_id and cp.proposal_id=m.proposal_id
  join organizations o on o.id=cp.organization_id
  where m.user_id=$1 and m.status='active' and cp.status='active'
  order by p.title,p.id`;

// another member's profile, only to people who share the proposal, hidden fields never leave the server
const memberSql = `select m.user_id,u.display_name,u.email,u.job_title,u.phone,u.bio,u.show_email,u.show_job_title,u.show_phone,u.show_bio,o.legal_name as partner_name,m.access_role
  from proposal_memberships m
  join users u on u.id=m.user_id
  join consortium_partners cp on cp.id=m.partner_id and cp.proposal_id=m.proposal_id
  join organizations o on o.id=cp.organization_id
  where m.proposal_id=$1 and m.user_id=$2 and m.status='active' and u.status='active' and cp.status='active'`;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// keeps only what the member chose to share, a hidden field looks the same as an empty one
export function visibleProfile(row) {
  return {
    user_id: row.user_id, display_name: row.display_name, partner_name: row.partner_name, access_role: row.access_role,
    email: row.show_email ? row.email : null,
    job_title: row.show_job_title ? row.job_title : null,
    phone: row.show_phone ? row.phone : null,
    bio: row.show_bio ? row.bio : null,
  };
}

// body field -> column, the text limits match the database checks
const textFields = { displayName: ["display_name", 120], jobTitle: ["job_title", 120], phone: ["phone", 50], bio: ["bio", 500] };
const visibilityFields = { showEmail: "show_email", showJobTitle: "show_job_title", showPhone: "show_phone", showBio: "show_bio" };
const phonePattern = /^\+?[0-9][0-9 ()./-]*$/;

// checks a patch body and returns the columns to change, or the first problem found
export function cleanAccountUpdate(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return { error: "Send the profile fields to change." };
  const keys = Object.keys(body);
  if (!keys.length) return { error: "Send the profile fields to change." };
  const unknown = keys.find(key => !(key in textFields) && !(key in visibilityFields));
  if (unknown) return { error: `Unknown profile field: ${unknown}.` };
  const values = {};
  for (const [key, [column, max]] of Object.entries(textFields)) {
    if (!(key in body)) continue;
    const raw = body[key];
    if (raw !== null && typeof raw !== "string") return { error: "Profile fields must be text." };
    // blank means not set, counted in characters like the database
    const text = raw === null ? "" : raw.trim();
    if (key === "displayName" && !text) return { error: "Enter your name." };
    if ([...text].length > max) return { error: `Keep ${column.replace("_", " ")} to ${max} characters or fewer.` };
    if (key === "phone" && text && (!phonePattern.test(text) || text.replace(/\D/g, "").length < 6)) return { error: "Enter a valid phone number, for example +30 210 1234567." };
    values[column] = text || null;
  }
  for (const [key, column] of Object.entries(visibilityFields)) {
    if (!(key in body)) continue;
    if (typeof body[key] !== "boolean") return { error: "Visibility settings must be true or false." };
    values[column] = body[key];
  }
  return { values };
}

function shape(row, memberships) {
  return {
    id: row.id, email: row.email, display_name: row.display_name,
    job_title: row.job_title, phone: row.phone, bio: row.bio,
    visibility: { email: row.show_email, job_title: row.show_job_title, phone: row.show_phone, bio: row.show_bio },
    created_at: row.created_at, memberships,
  };
}

export function addAccountRoutes(app) {
  app.use("/api/account", (_req, res, next) => { res.set("Cache-Control", "private, no-store"); next(); });

  app.get("/api/proposals/:proposalId/members/:userId/profile", async (req, res) => {
    res.set("Cache-Control", "private, no-store");
    const { proposalId, userId } = req.params;
    if (!uuid.test(proposalId) || !uuid.test(userId)) return res.status(404).json({ error: "Member not found." });
    try {
      // the caller needs the same active membership any proposal page asks for
      const [caller, member] = await Promise.all([
        req.database.query(memberSql, [proposalId, req.userId]),
        req.database.query(memberSql, [proposalId, userId]),
      ]);
      if (!caller.rowCount) return res.status(403).json({ error: "You do not have access to this proposal." });
      if (!member.rowCount) return res.status(404).json({ error: "Member not found." });
      res.json(visibleProfile(member.rows[0]));
    } catch (error) {
      console.error("member profile read failed", error);
      res.status(500).json({ error: "Could not load this profile." });
    }
  });

  app.get("/api/account", async (req, res) => {
    try {
      const [profile, memberships] = await Promise.all([
        req.database.query(profileSql, [req.userId]),
        req.database.query(membershipSql, [req.userId]),
      ]);
      if (!profile.rowCount) return res.status(404).json({ error: "Account not found." });
      res.json(shape(profile.rows[0], memberships.rows));
    } catch (error) {
      console.error("account read failed", error);
      res.status(500).json({ error: "Could not load your account." });
    }
  });

  app.patch("/api/account", async (req, res) => {
    const { values, error } = cleanAccountUpdate(req.body);
    if (error) return res.status(400).json({ error });
    const columns = Object.keys(values);
    try {
      // column names only come from the fixed lists above, values are parameters
      const updated = await req.database.query(
        `update users set ${columns.map((column, index) => `${column}=$${index + 2}`).join(",")},updated_at=now() where id=$1 and status='active' returning id`,
        [req.userId, ...columns.map(column => values[column])],
      );
      if (!updated.rowCount) return res.status(404).json({ error: "Account not found." });
      const [profile, memberships] = await Promise.all([
        req.database.query(profileSql, [req.userId]),
        req.database.query(membershipSql, [req.userId]),
      ]);
      res.json(shape(profile.rows[0], memberships.rows));
    } catch (error) {
      if ((error.code ?? error.cause?.code) === "23514") return res.status(400).json({ error: "One of the profile fields is too long." });
      console.error("account update failed", error);
      res.status(500).json({ error: "Could not save your account." });
    }
  });
}
