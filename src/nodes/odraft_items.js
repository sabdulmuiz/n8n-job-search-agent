// OUTLOOK DRAFTS, step 2 (Batch E4): one item per draft to create (live runs with outlook_drafts.write only)
return (($input.first().json || {}).create || []).map(d => ({ json: d }));
