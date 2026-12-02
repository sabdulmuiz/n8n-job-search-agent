// INBOX, step 4 (Batch E3): one item per cell to write (live runs with inbox.write only)
return (($input.first().json || {}).cells || []).map(c => ({ json: c }));
