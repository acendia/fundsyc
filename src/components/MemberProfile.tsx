import { useEffect, useState } from "react";
import type { ApiFetch, MemberProfile } from "../api-types";
import { Modal } from "./Modal";

type Props = { proposalId: string; member: { userId: string; name: string } | null; apiFetch: ApiFetch; onClose: () => void };

const roleLabels: Record<string, string> = { coordinator_manager: "Coordinator", partner_admin: "Partner admin", contributor: "Contributor", viewer: "Viewer" };
const initials = (name: string) => name.trim().split(/\s+/).slice(0, 2).map(word => word[0] ?? "").join("").toUpperCase();

// a member's profile card, the server only sends what they chose to share
export function MemberProfileCard({ proposalId, member, apiFetch, onClose }: Props) {
  const [profile, setProfile] = useState<MemberProfile | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    setProfile(null); setError("");
    if (!member) return;
    const controller = new AbortController();
    apiFetch(`/api/proposals/${proposalId}/members/${member.userId}/profile`, { signal: controller.signal }).then(async response => {
      if (!response.headers.get("content-type")?.includes("application/json")) throw new Error("The profile could not be loaded. Restart the local app and try again.");
      const result = await response.json();
      if (controller.signal.aborted) return;
      if (!response.ok) throw new Error(result.error || "Could not load this profile.");
      setProfile(result);
    }).catch(failure => { if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : "Could not load this profile."); });
    return () => controller.abort();
  }, [proposalId, member, apiFetch]);

  const name = profile?.display_name ?? member?.name ?? "";
  const details = profile ? [
    ["Email", profile.email && <a href={`mailto:${profile.email}`}>{profile.email}</a>],
    ["Phone", profile.phone && <a href={`tel:${profile.phone.replace(/[^+\d]/g, "")}`}>{profile.phone}</a>],
    ["About", profile.bio],
  ].filter(([, value]) => value) : [];
  return <Modal open={Boolean(member)} onClose={onClose} labelledBy="member-profile-heading" className="member-profile-modal">
    <section className="member-profile">
      <div className="member-profile-identity">
        <span aria-hidden="true">{initials(name) || "?"}</span>
        <div>
          <h2 id="member-profile-heading">{name}</h2>
          {profile && <p>{[profile.job_title, profile.partner_name].filter(Boolean).join(" · ")}</p>}
        </div>
      </div>
      {!profile && !error && <p role="status">Loading profile…</p>}
      {error && <p role="alert">{error}</p>}
      {profile && <>
        <p className="member-profile-role">{roleLabels[profile.access_role] ?? profile.access_role}</p>
        {details.length ? <dl>{details.map(([label, value]) => <div key={label as string}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
          : <p className="member-profile-muted">{name.split(" ")[0]} has not shared any other details.</p>}
      </>}
    </section>
  </Modal>;
}
