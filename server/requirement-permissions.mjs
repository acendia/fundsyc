const roles = ["coordinator_manager", "partner_admin", "contributor", "viewer"];

// read current membership, account and partner state from the database
export async function loadRequirementPermissionContext(database, proposalId, userId) {
  // one round trip for both rows, a missing row comes back as null
  const [row] = (await database.query(`select
    (select row_to_json(p) from (select id,status,coordinator_partner_id from proposals where id=$1) p) as proposal,
    (select row_to_json(a) from (select m.proposal_id,m.user_id,m.partner_id,m.access_role,m.status as membership_status,u.status as user_status,cp.status as partner_status from proposal_memberships m join users u on u.id=m.user_id join consortium_partners cp on cp.id=m.partner_id and cp.proposal_id=m.proposal_id where m.proposal_id=$1 and m.user_id=$2) a) as actor`, [proposalId, userId])).rows;
  return { proposal: row?.proposal ?? null, actor: row?.actor ?? null };
}

// every active member can read, viewers included
export function canReadRequirements(actor, proposal) {
  return Boolean(actor && proposal && actor.proposal_id === proposal.id
    && actor.membership_status === "active" && actor.user_status === "active"
    && actor.partner_status === "active" && roles.includes(actor.access_role));
}

// only the coordinator of the coordinating partner changes requirements, and only while the proposal is editable
export function canManageRequirements(actor, proposal) {
  return canReadRequirements(actor, proposal) && ["draft", "in_preparation"].includes(proposal.status)
    && actor.access_role === "coordinator_manager" && actor.partner_id === proposal.coordinator_partner_id;
}

// partners tick their own checkpoints, the coordinator can tick any, viewers only read
// marking a checkpoint not applicable decides scope, so it stays with the coordinator
export function canSetRequirementCell(actor, proposal, partnerId, state) {
  if (!canReadRequirements(actor, proposal) || !["draft", "in_preparation"].includes(proposal.status)) return false;
  const coordinator = actor.access_role === "coordinator_manager" && actor.partner_id === proposal.coordinator_partner_id;
  if (coordinator) return true;
  if (state === "not_applicable") return false;
  return ["partner_admin", "contributor"].includes(actor.access_role) && actor.partner_id === partnerId;
}

// the partners whose checkpoints this member may tick, used to show the right controls
export function cellPartnerIds(actor, proposal, partnerIds) {
  return partnerIds.filter(id => canSetRequirementCell(actor, proposal, id, "done"));
}
