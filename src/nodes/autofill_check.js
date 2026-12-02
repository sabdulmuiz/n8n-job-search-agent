// AUTO-FILL, step 1: a company picked by Intake (empty Domain or Careers Page, never searched before) gets
// one Google search for its official site and careers page. Every other company passes straight through.
//@helpers
const c = $('Loop Companies').first().json;
if (!c.autofill) return [{ json: { ...c, autofill_q: '' } }];
const gl = (CFG.markets[c.market] || {}).gl || 'us';
return [{ json: { ...c, autofill_q: `"${c.company}" official website careers jobs`, autofill_gl: gl } }];
