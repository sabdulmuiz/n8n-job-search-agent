// Target Companies rows to update (each sent in full, matched on Company).
const B = $('Build Run Output').first().json;
return B.write ? B.targets_update.map(r => ({ json: r })) : [];
