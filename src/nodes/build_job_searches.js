// One item per Google (Serper) search: LinkedIn Job Links and/or the no-board fallback.
const s = $input.first().json;
return s.job_searches.map((q, i) => ({ json: { ...q, i } }));
