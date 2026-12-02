// One result per contact (drafted, or stopped before drafting). The contact loop collects these.
const j = $input.first().json || {};
if (j.row_result) return [{ json: j }];
return [{ json: { row_result: { outreach_row: null, holds: j.holds || [], llm_calls: 0,
  hunter_credits: j.hunter_credits || 0, hunter_lookup: !!j.hunter, sentinel: !!j.sentinel,
  job_link: j.job_link || '', no_draft: j.no_draft || (j.sentinel ? '' : 'not drafted'),
  contact: j.sentinel ? null : { name: j.contact_name, role: j.contact_role, linkedin_url: j.linkedin_url, email: j.email || '', email_status: j.email_status || '' } } } }];
