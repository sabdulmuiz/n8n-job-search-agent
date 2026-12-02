// OUTLOOK DRAFTS, step 0 (Batch E4): on when outlook_drafts.enabled (off = no item, nothing read)
//@helpers
return (CFG.outlook_drafts || {}).enabled && !backlogRun() ? [{ json: { go: true } }] : [];
