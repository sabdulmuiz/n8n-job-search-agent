// No email found (or enrichment off): skip the credit-spending enrichment call.
return [{ json: { _enrich_skipped: true } }];
