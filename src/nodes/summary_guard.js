// SUMMARY EMAIL, step 2 (Batch E5): the hard check (summaryBlock): one recipient, no Cc, Bcc or Reply-To, and it must be
// both summary_email.to and the signed-in mailbox (Mailbox Me, Graph /me). Passes = the send request; fails = nothing sent
// (the reason is in this node's output).
//@helpers
//@inbox
const S = $('Summary Build').first().json || {};
const me = ($input.first() || {}).json || {};
const why = summaryBlock(S.message, (CFG.summary_email || {}).to, me);
if (why) return [{ json: { blocked: why } }];
return [{ json: { url: `${CFG.endpoints.graph}/me/sendMail`, request: { message: S.message, saveToSentItems: true } } }];
