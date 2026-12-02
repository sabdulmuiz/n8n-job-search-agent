// Loads careersPlatform from src/nodes/_helpers.js (the agent's own copy), for tools outside n8n.
import fs from 'node:fs';
const read = f => fs.readFileSync(new URL('../src/nodes/' + f, import.meta.url), 'utf8');
const one = j => ({ first: () => ({ json: j }), all: () => [{ json: j }] });
const C = new Function('$input', '$execution', '$now', '$', 'Date', read('config.js'))(one({ mode: 'live' }), { mode: 'test' }, { toFormat: () => '2026-11-15', toMillis: () => Date.now(), toISO: () => new Date().toISOString() }, () => one({}), Date)[0].json;
const H = new Function('$', read('_helpers.js') + '\nreturn { careersPlatform, PLATFORM_RULES };')(n => one(n === 'Config' ? C : {}));
export const detectPlatform = H.careersPlatform;
export const PLATFORM_HOSTS = ['greenhouse.io', 'lever.co', 'ashbyhq.com', 'workable.com', 'smartrecruiters.com', 'pinpointhq.com', 'myworkdayjobs.com', 'oraclecloud', 'successfactors', 'icims.com', 'taleo.net', 'talentera.com', 'avature.net', 'teamtailor.com', 'eightfold.ai', 'recruitee.com', 'personio', 'bamboohr.com', 'breezy.hr', 'jobvite.com', 'zohorecruit', 'applytojob.com', 'csod.com', 'amazon.jobs', 'radancy', 'talentbrew', 'recsolu.com'];
