// Expired (score-v12): the Shortlisted rows the board check found gone from their board; Batch C: rows already in Pipeline
// whose LinkedIn posting the job sources found (their LinkedIn URL cell). Nothing to do = no item.
const B = $('Build Run Output').first().json;
// Batch E: Pipeline rows already there whose daily-pick mark changes (Next Action, and a Pack line in Notes)
return B.write && ((B.expired || []).length || (B.li_links || []).length || (B.pick_updates || []).length || (B.posting_closed || []).length || (B.fit_updates || []).length)
  ? [{ json: { expired: B.expired || [], li_links: B.li_links || [], pick_updates: B.pick_updates || [], posting_closed: B.posting_closed || [], fit_updates: B.fit_updates || [] } }] : [];
