import { useEffect, useState, type FormEvent } from "react";
import type { AccountRecord, ApiFetch } from "../api-types";
import "./AccountPage.css";

type Props = { refreshKey: number; apiFetch: ApiFetch; onBusyChange: (busy: boolean) => void };
type Draft = { displayName: string; jobTitle: string; phone: string; bio: string; showEmail: boolean; showJobTitle: boolean; showPhone: boolean; showBio: boolean };

const roleLabels: Record<string, string> = { coordinator_manager: "Coordinator", partner_admin: "Partner admin", contributor: "Contributor", viewer: "Viewer" };
const dayFormat = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", year: "numeric" });
const day = (value: string) => dayFormat.format(new Date(value));
const statusLabel = (status: string) => status.charAt(0).toUpperCase() + status.slice(1).replace(/_/g, " ");
const initials = (name: string) => name.trim().split(/\s+/).slice(0, 2).map(word => word[0] ?? "").join("").toUpperCase() || "?";
// counted in characters like the server and the database
const length = (text: string) => [...text].length;

// the profile fields people can choose to share, the name is always shown
const sharedFields: { key: keyof AccountRecord["visibility"]; draft: "showEmail" | "showJobTitle" | "showPhone" | "showBio"; label: string }[] = [
  { key: "email", draft: "showEmail", label: "Email" }, { key: "job_title", draft: "showJobTitle", label: "Job title" },
  { key: "phone", draft: "showPhone", label: "Phone" }, { key: "bio", draft: "showBio", label: "About" },
];

function toDraft(account: AccountRecord): Draft {
  return {
    displayName: account.display_name, jobTitle: account.job_title ?? "", phone: account.phone ?? "", bio: account.bio ?? "",
    showEmail: account.visibility.email, showJobTitle: account.visibility.job_title, showPhone: account.visibility.phone, showBio: account.visibility.bio,
  };
}

// what members of a shared proposal see, built from the saved values or the form being edited
function Preview({ draft, email }: { draft: Draft; email: string }) {
  const rows = [
    draft.showEmail ? ["Email", email] : null,
    draft.showPhone && draft.phone.trim() ? ["Phone", draft.phone.trim()] : null,
    draft.showBio && draft.bio.trim() ? ["About", draft.bio.trim()] : null,
  ].filter((row): row is string[] => Boolean(row));
  const title = draft.showJobTitle && draft.jobTitle.trim() ? draft.jobTitle.trim() : "";
  return <div className="account-preview">
    <div className="account-identity">
      <span className="account-avatar account-avatar-small" aria-hidden="true">{initials(draft.displayName)}</span>
      <div><strong>{draft.displayName.trim() || "Your name"}</strong>{title && <p>{title}</p>}</div>
    </div>
    {rows.length ? <dl>{rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
      : <p className="account-muted">Only your name is shared.</p>}
  </div>;
}

export function AccountPage({ refreshKey, apiFetch, onBusyChange }: Props) {
  const [account, setAccount] = useState<AccountRecord | null>(null);
  const [error, setError] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [formError, setFormError] = useState("");
  useEffect(() => { onBusyChange(busy); }, [busy, onBusyChange]);
  useEffect(() => {
    const controller = new AbortController();
    apiFetch("/api/account", { signal: controller.signal }).then(async response => {
      if (!response.headers.get("content-type")?.includes("application/json")) throw new Error("The Account API is unavailable. Restart the local app and try again.");
      const result = await response.json();
      if (controller.signal.aborted) return;
      if (!response.ok) throw new Error(result.error || "Could not load your account.");
      setAccount(result); setError("");
    }).catch(failure => { if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : "Could not load your account."); });
    return () => controller.abort();
  }, [refreshKey, apiFetch]);

  function startEditing() { if (account) { setDraft(toDraft(account)); setMessage(""); setFormError(""); } }
  function cancel() { setDraft(null); setFormError(""); }
  const change = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft(current => current && { ...current, [key]: value });

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft) return;
    setBusy(true); setFormError(""); setMessage("");
    try {
      const response = await apiFetch("/api/account", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(draft) });
      if (!response.headers.get("content-type")?.includes("application/json")) throw new Error("The Account API is unavailable. Restart the local app and try again.");
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not save your account.");
      setAccount(result); setDraft(null); setMessage("Profile saved.");
    } catch (failure) { setFormError(failure instanceof Error ? failure.message : "Could not save your account."); }
    finally { setBusy(false); }
  }

  const shown = draft ?? (account ? toDraft(account) : null);
  return <main className="proposal-overview account-page">
    <header className="overview-heading overview-heading-row account-heading">
      <div>
        <h1>Account</h1>
        <p>Your profile and what other members of your proposals can see.</p>
      </div>
      {account && !draft && <button type="button" className="account-primary" onClick={startEditing}>Edit profile</button>}
    </header>
    {message && <p className="account-feedback" role="status">{message}</p>}
    {error && <p className="account-feedback" role="alert">{error}</p>}
    {!account && !error && <p role="status">Loading your account…</p>}
    {account && shown && <form className="account-layout" onSubmit={save}>
      <fieldset className="account-fieldset" disabled={busy}>
        <section className="account-panel account-profile" aria-labelledby="account-profile-heading">
          {draft ? <>
            <h2 id="account-profile-heading" className="account-form-title">Edit profile</h2>
            {formError && <p className="account-feedback" role="alert">{formError}</p>}
            <div className="account-form">
              <label className="account-wide"><span>Name <small>Always visible</small></span>
                <input value={draft.displayName} required maxLength={120} autoComplete="name" onChange={event => change("displayName", event.target.value)} /></label>
              <label><span>Job title <small>Optional</small></span>
                <input value={draft.jobTitle} maxLength={120} autoComplete="organization-title" placeholder="e.g. Energy researcher" onChange={event => change("jobTitle", event.target.value)} /></label>
              <label><span>Phone <small>Optional</small></span>
                <input type="tel" value={draft.phone} maxLength={50} autoComplete="tel" placeholder="+30 210 1234567" onChange={event => change("phone", event.target.value)} /></label>
              <label className="account-wide"><span>About <small>Optional · {length(draft.bio)}/500</small></span>
                <textarea value={draft.bio} maxLength={500} rows={4} placeholder="Your expertise or role in the consortium" onChange={event => change("bio", event.target.value)} /></label>
              <p className="account-wide account-muted">Your email ({account.email}) is used to sign in and cannot be changed here.</p>
            </div>
          </> : <>
            <div className="account-identity">
              <span className="account-avatar" aria-hidden="true">{initials(account.display_name)}</span>
              <div>
                <h2 id="account-profile-heading">{account.display_name}</h2>
                <p>{account.job_title || <span className="account-muted">No job title</span>}</p>
              </div>
            </div>
            <dl className="account-facts">
              <div><dt>Email</dt><dd>{account.email}<small>Used to sign in</small></dd></div>
              <div><dt>Phone</dt><dd>{account.phone || <span className="account-muted">Not set</span>}</dd></div>
              <div className="account-wide"><dt>About</dt><dd className="account-bio">{account.bio || <span className="account-muted">Not set</span>}</dd></div>
              <div><dt>Member since</dt><dd>{day(account.created_at)}</dd></div>
            </dl>
          </>}
        </section>

        <div className="account-side">
          <section className="account-panel" aria-labelledby="account-visibility-heading">
            <div className="account-panel-heading">
              <h2 id="account-visibility-heading">What others can see</h2>
              <p>Only members of proposals you share. Your name is always visible.</p>
            </div>
            <ul className="account-visibility">
              <li><span>Name</span><span className="account-badge" data-visible="true">Always visible</span></li>
              {sharedFields.map(field => <li key={field.key}>
                {draft ? <label className="account-switch">
                  <span>{field.label}</span>
                  <input type="checkbox" role="switch" checked={draft[field.draft]} onChange={event => change(field.draft, event.target.checked)} />
                  <span className="account-badge" data-visible={draft[field.draft]} aria-hidden="true">{draft[field.draft] ? "Visible" : "Hidden"}</span>
                </label> : <>
                  <span>{field.label}</span>
                  <span className="account-badge" data-visible={account.visibility[field.key]}>{account.visibility[field.key] ? "Visible" : "Hidden"}</span>
                </>}
              </li>)}
            </ul>
          </section>
          <section className="account-panel" aria-labelledby="account-preview-heading">
            <div className="account-panel-heading">
              <h2 id="account-preview-heading">Preview</h2>
              <p>{draft ? "How others will see you after saving." : "How other members see you."}</p>
            </div>
            <Preview draft={shown} email={account.email} />
          </section>
        </div>

        {draft && <div className="account-actions account-wide">
          <button type="submit" className="account-primary">{busy ? "Saving…" : "Save changes"}</button>
          <button type="button" className="account-button" onClick={cancel}>Cancel</button>
        </div>}
      </fieldset>
    </form>}

    {account && <section className="account-panel account-memberships" aria-labelledby="account-memberships-heading">
      <div className="account-panel-heading">
        <h2 id="account-memberships-heading">Your proposals</h2>
        <p>{account.memberships.length} active {account.memberships.length === 1 ? "membership" : "memberships"}</p>
      </div>
      {account.memberships.length === 0 ? <p className="account-empty">You are not a member of a proposal yet.</p> : <div className="account-table-scroll" tabIndex={0} role="region" aria-label="Your proposals">
        <table>
          <thead><tr>{["Proposal", "Organisation", "Role", "Status", "Joined"].map(heading => <th key={heading} scope="col">{heading}</th>)}</tr></thead>
          <tbody>{account.memberships.map(membership => <tr key={membership.proposal_id}>
            <th scope="row">{membership.acronym || membership.title}{membership.acronym && <small>{membership.title}</small>}</th>
            <td>{membership.partner_name}</td>
            <td>{roleLabels[membership.access_role] ?? membership.access_role}</td>
            <td>{statusLabel(membership.status)}</td>
            <td>{day(membership.joined_at)}</td>
          </tr>)}</tbody>
        </table>
      </div>}
    </section>}
  </main>;
}
