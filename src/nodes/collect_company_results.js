// The company loop is done: gather every company result into one item.
return [{ json: { results: $input.all().map(i => (i.json || {}).company_result).filter(Boolean) } }];
