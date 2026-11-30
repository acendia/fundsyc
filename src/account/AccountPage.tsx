import { useEffect, useState } from "react";
import type { AccountRecord, ApiFetch } from "../api-types";
import "./AccountPage.css";

type Props = { refreshKey: number; apiFetch: ApiFetch };

const roleLabels: Record<string, string> = { coordinator_manager: "Coordinator", partner_admin: "Partner admin", contributor: "Contributor", viewer: "Viewer" };
const dayFormat = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", year: "numeric" });
const day = (value: string) => dayFormat.format(new Date(value));
const statusLabel = (status: string) => status.charAt(0).toUpperCase() + status.slice(1).replace(/_/g, " ");
const initials = (name: string) => name.trim().split(/\s+/).slice(0, 2).map(word => word[0]).join("").toUpperCase();

// the profile fields people can choose to share, the name is always shown
const sharedFields: { key: keyof AccountRecord["visibility"]; label: string }[] = [
  { key: "email", label: "Email" }, { key: "job_title", label: "Job title" }, { key: "phone", label: "Phone" }, { key: "bio", label: "About" },
];

export function AccountPage({ refreshKey, apiFetch }: Props) {
  const [account, setAccount] = useState<AccountRecord | null>(null);
  const [error, setError] = useState("");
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

  return <main className="proposal-overview account-page">
    <header className="overview-heading">
      <h1>Account</h1>
      <p>Your profile and what other members of your proposals can see.</p>
    </header>
    {error && <p className="account-feedback" role="alert">{error}</p>}
    {!account && !error && <p role="status">Loading your account…</p>}
    {account && <div className="account-layout">
      <section className="account-panel account-profile" aria-labelledby="account-profile-heading">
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
      </section>

      <section className="account-panel" aria-labelledby="account-visibility-heading">
        <div className="account-panel-heading">
          <h2 id="account-visibility-heading">What others can see</h2>
          <p>Only members of proposals you share. Your name is always visible.</p>
        </div>
        <ul className="account-visibility">
          <li><span>Name</span><span className="account-badge" data-visible="true">Always visible</span></li>
          {sharedFields.map(field => <li key={field.key}>
            <span>{field.label}</span>
            <span className="account-badge" data-visible={account.visibility[field.key]}>{account.visibility[field.key] ? "Visible" : "Hidden"}</span>
          </li>)}
        </ul>
      </section>

      <section className="account-panel account-wide" aria-labelledby="account-memberships-heading">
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
      </section>
    </div>}
  </main>;
}
