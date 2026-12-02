// Alumni (C3), step 1: one item per Google search Build Run Output planned (a company with a Tier A row this run). None = no item.
const B = $('Build Run Output').first().json;
return (B.alumni_searches || []).map(a => ({ json: { ...a, body: { q: a.q, gl: a.gl, num: a.num } } }));
