// Follow-ups, step 1 (C1): the Outreach rows Build Run Output drafted a follow-up for. Nothing to do = no item.
const B = $('Build Run Output').first().json;
return B.write && (B.followups || []).length ? [{ json: { followups: B.followups } }] : [];
