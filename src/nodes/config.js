// ==========================================================================
// CONFIG: edit the values below. Every other node reads them from here.
// Regular expressions are written as strings (case-insensitive).
// ==========================================================================
const mode = String(($input.first() && $input.first().json && $input.first().json.mode) || 'live');

const C = {
  // --- Your Job Search Tracker: an Excel workbook on OneDrive, prepared with tools/upgrade_tracker.py.
  //     The workbook ID is the part after resid= in the file's OneDrive link (e.g. 8F2A1B3C4D5E6F70!123).
  excel_workbook_id: '',
  // A second workbook for dry runs, made from sample-data/job_search_tracker_template.xlsx. Dry runs read
  // your workbook and write only here. Blank = dry runs write nothing (results stay in the n8n execution).
  test_workbook_id: '',
  workbook: {                     // tab and table names, as tools/upgrade_tracker.py makes them
    targets:     { sheet: 'Target Companies', table: 'TargetsTbl' },
    pipeline:    { sheet: 'Pipeline', table: 'PipelineTbl' },
    outreach:    { sheet: 'Outreach', table: 'OutreachTbl' },
    holds:       { sheet: 'Holds', table: 'HoldsTbl' },
    runs:        { sheet: 'Runs', table: 'RunsTbl' },
    suppression: { sheet: 'Suppression', table: 'SuppressionTbl' },
    control:     { sheet: 'Dashboard', table: 'ControlTbl' }   // Agent On / Paused (the Run and Pause buttons)
  },

  // --- Run mode. The active workflow's daily schedule, the catch-up job and the "Run agent now" link run
  //     live. Any run started in the editor ("Execute workflow", from either trigger) is a dry run (no Hunter
  //     calls; writes to the test workbook) unless manual_runs_live is true.
  manual_runs_live: false,
  // The "Run agent now" link and the catch-up job send a private token; only its SHA-256 is kept here
  // (private/configure_workflow.mjs fills it). Blank = the link and the catch-up job are refused.
  run_link: { token_sha256: '' },
  run_guard: { runs_timeout_s: 60,
    light_after_hours: 6 },   // 27 Nov 2026 pm: a scheduled or catch-up run starting less than this many hours after a full live run finished is a light run (no alerts, Apify, JSearch, LinkedIn search, discovery, company research or alumni searches; inbox, open check and picks still run). 0 = off   // 27 Nov 2026: the Runs table read gives up after this many seconds (3 tries); the run then stops cleanly

  // --- Models. Two provider slots, each with its own n8n credential ("Gemini" and "Groq").
  //     Any OpenAI-compatible endpoint can sit in either slot: change base_url + model and the
  //     key in that slot's credential. Examples:
  //       Gemini:  https://generativelanguage.googleapis.com/v1beta/openai   gemini-3.8-flash / gemini-3.1-flash-lite
  //       Groq:    https://api.groq.com/openai/v1                           openai/gpt-oss-120b
  //       OpenAI:  https://api.openai.com/v1                                (current mini model)
  //       Claude:  https://api.anthropic.com/v1                             claude-haiku-5-5
  //     Check each provider's current model list; free-tier limits are shown in AI Studio / the Groq console.
  llm: {
    providers: {
      // C3 (17 Nov 2026): free tier about 20 requests a day; its replies were cut short because its thinking shares the answer
      // budget, so it gets a larger budget and low thinking, and daily_requests leaves it out once today's requests reach 18
      gemini: { base_url: 'https://generativelanguage.googleapis.com/v1beta/openai', model: 'gemini-3.8-flash', json_mode: true, seed: false, extra: { reasoning_effort: 'low' }, max_tokens: 12000, daily_requests: 18,
        quota_tz: 'America/Los_Angeles', quota_utc_offset_min: -480 },   // its free quota resets at midnight Pacific time (13:00 PKT in winter, 12:00 in summer); the 18 count from then
      // tpm: the free tier's tokens a minute (gpt-oss-120b: 8,000); each call waits its own estimated tokens' share of a
      // minute at pace (85%) of it, so a run stays under the limit (score-v10). 0 = no pacing.
      groq:   { base_url: 'https://api.groq.com/openai/v1', model: 'openai/gpt-oss-120b', json_mode: true, seed: true, extra: { reasoning_effort: 'low' }, tpm: 8000, pace: 0.85 }
    },
    // score-v25: Groq's free daily allowance (about 200,000 tokens a day for gpt-oss-120b; check the Groq console's limits page).
    // Groq's limits are per model and its day is the UTC day (00:00 UTC = 05:00 PKT): the count is the main model's (this slot's)
    // tokens from each reply's usage (this run) plus the UTC day's earlier Runs rows (groq_tokens). Once the day's use
    // passes stop_scoring_at, no new company is scored: its roles wait in Holds as "Not scored today: model limit" and come
    // back next run; drafts for roles already scored still run (the reserve). The Dashboard warns past warn_share of allowance.
    daily_budget: { slot: 'groq', allowance: 200000, stop_scoring_at: 170000, warn_share: 0.5,
      company_reserve: 30000 },   // 2 Dec 2026 (C1): no new company is scored once the day's tokens reach stop_scoring_at minus this (room for pick re-scoring); deferred_by_budget
    // a 429 (rate limit) or an "overloaded" / 503 reply is retried on the same model after these waits (seconds), then the next model is tried
    retry_waits: [15, 30, 60],
    // Which slot each step uses, in order: the first is tried; on an error or invalid JSON the next one is tried.
    // Use a single slot (e.g. ['gemini']) to turn the fallback off.
    // C3: Gemini's few free requests are kept for drafts; scoring and discovery use Groq only (a second Groq model is proposed)
    score: ['groq'],              // LLM call 1: rubric scores + contact pick (rule-following, structured JSON)
    draft: ['groq', 'gemini'],    // LLM call 2: LinkedIn note + email (B5: Groq first; Gemini is the fallback)
    fallback_timeout_s: 25,       // the draft step's Gemini call gives up after this many seconds, with no retry (a hang costs under a minute)
    discover: ['groq'],           // discovery only: one call a day that turns Google results into title / company / location
    temperature_score: 0,         // scoring: no randomness, so the same posting gets the same points
    seed_score: 7,                // fixed seed for scoring, sent to slots with seed: true (Groq honours it on a best-effort basis)
    temperature_draft: 0.4,
    max_tokens_score: 4000,
    score_desc_chars: 6000,       // score-v23: characters of each description sent for scoring (responsibilities and requirements: usefulText)
    max_tokens_draft: 1400
  },
  prompt_versions: { score: 'score-v42', outreach: 'outreach-v18' },  // bump when you edit a prompt or the scoring rules

  // --- Caps (bounded daily batches, best candidates first)
  caps: {
    daily_company_cap: 20,        // companies researched per run (the daily schedule, the catch-up and the evening backlog run; 12 until 2 Dec 2026)
    run_now_company_cap: 20,      // B6: the cap for a run you start with the Run button (Run ID "...-link")
    max_postings_per_company: 3,  // freshest matching postings scored per company (your Job Links always count)
    hunter_daily_cap: 2,          // unique contacts looked up in Hunter per run (free plan = 50 credits a month)
    hunter_tiers: ['A'],          // tiers that get a Hunter lookup
    hunter_enrich: true,          // also run Hunter person enrichment (location check + phone, ~0.2 credit)
    hunter_enrich_without_email: true, // no email found: still enrich by LinkedIn handle to look for a phone number
    max_search_results: 20,       // LinkedIn results passed to the model
    pause_seconds: 8              // wait between companies (free-tier rate limits)
  },

  freshness_days: 7,              // a posting must be dated within this many days of the day it is added (your own Job Links excepted)
  new_posting_hours: 24,          // a posting this new gets "New (24h)" in Notes and ranks first in its tier
  // Daily board check: every run reads the public job boards of your companies (free, no Google search). A company with a new
  // matching role (within freshness_days) is researched in full that run, ahead of the queue and inside daily_company_cap.
  // A Shortlisted Pipeline row whose job ID its board no longer lists becomes Expired (the only status the agent changes).
  board_check: {
    enabled: true,
    boards: ['greenhouse', 'ashby', 'lever', 'workable', 'pinpoint', 'smartrecruiters'],   // boards read every run (others stay on the normal research cycle).
    careers_sites: true,          // score-v20: also read every company's own careers site (careers_sites readers)
    careers_parallel: 4,          // careers sites read at a time (each site is still paced on its own)
    careers_time_s: 200,          // no new careers site is started after this many seconds (n8n stops a Code node at 300 s)
    // Pinpoint (B7) gives no posting date: a posting is new on the day a check first sees it, and the first check of a board only records
    batch_size: 5,                // boards read at a time
    mark_expired: true,           // false = list expired rows in Holds only, never change Status
    // B4: a company is researched for its new roles only when at least one could become a Pipeline row. Not usable: a title
    // asking for a language you don't speak, a senior title (senior, lead, head, ...), one of these words, or a US time
    // zone or region; and nothing at all when the company already has its active roles (one, or two for a dream target).
    unusable_title_words: ['enterprise', 'strategic accounts'],
    // ...except in a junior title: "Enterprise SDR", "Enterprise BDR" or "Enterprise Sales Development" stays usable
    junior_title_words: ['sdr', 'bdr', 'sales development', 'business development representative', 'business development associate', 'junior', 'graduate', 'associate', 'entry level', 'trainee'],
    us_time_words: ['amer', 'americas', 'north america', 'est', 'pst', 'cst', 'mst', 'eastern time', 'pacific time', 'central time', 'us time zone', 'us time zones', 'us hours']
  },
  // --- Netherlands sponsor check (score-v42, 3 Dec 2026, approved by Muiz). Every run reads the IND "Public register regular
  //     labour and highly skilled migrants" (one page, updated monthly) and keeps the last good copy in sponsor_check.files_dir
  //     (saved only when the page's date changed). A Netherlands role at an employer not on the register is held ("NL: employer
  //     not an IND recognised sponsor"); unclear or not checked = fit_adjust.nl_unchecked. Names match like the UK check.
  nl_sponsor: {
    enabled: true,
    market: 'Netherlands',
    min_rows: 5000,               // a page with fewer rows is not trusted (the saved copy is used)
    max_age_days: 7,              // the saved copy is stale after this (Holds line, Runs nl_register, Dashboard warning)
    confirmed: {}                 // brand -> register name ('' = not a sponsor): private/nl_sponsor_confirmed.json (filled by private/configure_workflow.mjs)
  },
  // --- UK sponsor check (sponsor-v1). Every run downloads the GOV.UK Register of Licensed Sponsors (Workers) and keeps the last
  //     good copy in files_dir. A company counts as a sponsor ("Yes") when it is on the register for the Skilled Worker route
  //     with an A rating (A Premium and A SME+ count; B-rated sponsors cannot take on new hires) and Companies House shows it
  //     active. A UK role at a "No" company is held ("UK: not a licensed sponsor"); at a "Check" company it is held until you
  //     confirm its register name ("UK: sponsor unclear, confirm"). A posting that says it cannot sponsor is held too.
  sponsor_check: {
    enabled: true,
    markets: ['UK'],              // markets the check applies to
    files_dir: '',                // where the register copy and caches are kept: a folder under ~/.n8n-files (private/configure_workflow.mjs fills it). Blank = nothing saved
    max_age_days: 7,              // a register copy older than this is flagged in Holds, Runs and the Dashboard
    min_rows: 50000,              // a download with fewer rows is not trusted (the saved copy is used)
    confirmed: {},                // your confirmed names: brand -> register name ('' = not a sponsor). private/configure_workflow.mjs fills it
    ch_names: {},                 // register name -> its name on Companies House, when they differ ("Bluecore UK Ltd" is "Bluecore United Kingdom Limited"). Filled the same way
    use_shortlist: true,          // sponsor_shortlist.json in files_dir: your Tier A names (confirmed) and its Companies House results (Step 4)
    // a posting that says it cannot sponsor (held: "UK: no sponsorship")
    no_sponsorship_patterns: [
      '(no|not|unable\\s+to|cannot|can\'t|do\\s+not|don\'t|will\\s+not|won\'t|are\\s+not\\s+able\\s+to)\\s+(currently\\s+)?(offer\\s+|provide\\s+|support\\s+|consider\\s+)?(visa\\s+|work\\s+permit\\s+)?sponsor',
      'without\\s+(the\\s+need\\s+for\\s+)?(visa\\s+|current\\s+or\\s+future\\s+)?sponsorship',
      'sponsorship\\s+(is\\s+)?not\\s+(available|offered|provided|possible)',
      'not\\s+(in\\s+a\\s+position|able)\\s+to\\s+sponsor'
    ],
    // a posting that asks for the right to work in the UK: kept, with this line in Notes (private/configure_workflow.mjs
    // puts your own wording here from private/sponsor_right_to_work_note.txt)
    right_to_work_patterns: ['right\\s+to\\s+work\\s+in\\s+the\\s+(uk|united\\s+kingdom)', '(existing|valid|current|full)\\s+(uk\\s+)?right\\s+to\\s+work', 'must\\s+(already\\s+)?(have|hold)\\s+(the\\s+|a\\s+)?(full\\s+)?(right|authori[sz]ation|permit)\\s+to\\s+work'],
    right_to_work_note: 'Asks for the right to work in the UK: check you will have it by the start date.',
    // Companies House (free API key, a "Basic Auth" credential named "Companies House": the key as User, Password empty).
    // Off until the key is set up: then company status comes from your shortlist's Step 4 where it has one, else "Check".
    companies_house: { enabled: false, max_lookups: 60, recheck_days: 30, not_found_days: 7, pace_ms: 600 },   // C3: a name not found is tried again after 7 days
    // pm3 (27 Nov 2026): a UK company not on the register by its brand gets one free read of its own home page (honest user
    // agent, the careers reader's polite rules, stopped at the first block) for the legal name in its footer ("registered in
    // England and Wales as X Ltd", "(c) X Limited"); the register is matched again by that name. Kept in sponsor_ch_cache.json
    // (legal); private/configure_workflow.mjs copies the finds into private/sponsor_confirmed.json with their source.
    legal_lookup: { enabled: true, max_per_run: 10, recheck_days: 180 }
  },
  recheck_after_days: 14,         // Researched / Contacted / Applied companies are researched again after this many days
  blocked_recheck_days: 7,        // score-v31 (8c): a Google only target whose site blocks the agent (Careers Board says blocked, bot check, 403 or sign-in) is searched again after this many days
  // score-v23: which companies the recheck skips. board_quiet_skip: a target whose board or careers site the daily check read
  // today is researched only when it finds a new matching role. source_rows_recheck: false = a company the job sources added
  // ("Added by the agent from job sources" in Notes) is rechecked only once it has a Tier A Pipeline row.
  research_load: { board_quiet_skip: true, source_rows_recheck: false },
  max_years_required: 3,          // postings asking for more years are skipped (playbook: apply to 1 to 3 years)
  senior_no_years_points: 10,     // seniority points (of 25) for a senior title when the posting states no years (and Tier B at most)
  product_no_years_points: 10,    // seniority points for a plain "product manager" title when the posting states no years
  // tech companies first: a Target Companies Sector with any of these words puts the company's roles ahead of
  // others in the same tier (priority order, contact drafts, Hunter budget). Fit scores do not change.
  // score-v18: tools a posting names, listed in the Pipeline row's Notes ("Tools named: ..."); between roles with the same fit,
  // the one naming more of them ranks first. Fit scores do not change.
  tool_tags: ['Salesforce', 'HubSpot', 'Databricks', 'Snowflake', 'Clay', 'n8n', 'SQL', 'Python', 'Power BI', 'Tableau'],
  favoured_sectors: ['SaaS', 'fintech', 'payments', 'AI', 'data', 'tech', 'e-commerce', 'marketplace', 'proptech', 'HR tech'],
  // Sector for a company discovery adds (score-v10): the label whose words appear most in the board's description of the
  // company or its posting ("agent: check" is added). None found = "Unknown (agent: check)".
  sector_words: [
    ['Fintech', ['fintech', 'payments', 'payment', 'banking', 'lending', 'neobank', 'crypto', 'fx', 'remittance', 'insurtech', 'wealthtech', 'financial technology']],
    ['AI', ['ai-powered', 'ai-native', 'artificial intelligence', 'machine learning', 'generative ai', 'genai', 'llm', 'llms', 'ai platform']],
    ['Data', ['data platform', 'analytics platform', 'data infrastructure', 'business intelligence', 'data cloud']],
    ['SaaS', ['saas', 'software-as-a-service', 'b2b software', 'cloud software', 'software platform', 'subscription software']],
    ['E-commerce', ['e-commerce', 'ecommerce', 'online retail', 'retail technology']],
    ['Marketplace', ['marketplace', 'marketplaces']],
    ['Proptech', ['proptech', 'real estate technology']],
    ['HR tech', ['hr tech', 'hrtech', 'payroll software', 'recruiting software', 'hr software']],
    ['Legal tech', ['legal tech', 'legaltech', 'legal technology', 'law firms', 'legal services']],
    ['Cybersecurity', ['cybersecurity', 'cyber security', 'threat intelligence', 'security platform']],
    ['Developer tools', ['developer tools', 'developer platform', 'devops', 'feature management']],
    ['EdTech', ['edtech', 'education technology', 'higher education', 'k-12']],
    ['Travel tech', ['travel tech', 'business travel', 'travel management']],
    ['Communications', ['cloud telephony', 'contact center', 'contact centre', 'call center', 'voip', 'cpaas']],
    ['Sales tech', ['sales tech', 'revenue intelligence', 'sales commissions', 'sales engagement', 'martech', 'marketing technology']],
    ['IT services', ['it services', 'managed services', 'managed cloud', 'systems integrator', 'it consulting']],
    ['Tech', ['technology company', 'tech company', 'software company', 'software', 'tech']]
  ],
  languages_spoken: ['English', 'Urdu', 'Hindi'],  // a posting that requires another language is held (add any others you speak)
  // languages the agent looks for in a posting: required = held (the reason names it); "preferred", "a plus" or
  // "nice to have" = kept, with "<Language> preferred, not required" in Notes, after English-only roles of its tier
  languages_watch: ['Arabic', 'French', 'German', 'Dutch', 'Spanish', 'Italian', 'Portuguese', 'Turkish', 'Russian', 'Ukrainian', 'Polish', 'Greek',
                    'Swedish', 'Danish', 'Norwegian', 'Finnish', 'Czech', 'Romanian', 'Hungarian', 'Hebrew', 'Farsi', 'Persian', 'Kurdish', 'Hindi',
                    'Bengali', 'Punjabi', 'Tamil', 'Mandarin', 'Chinese', 'Cantonese', 'Japanese', 'Korean', 'Malay', 'Indonesian', 'Thai', 'Vietnamese', 'Tagalog'],
  // C3: a requirement written in the language itself ("vloeiend Nederlands", "Goede beheersing van zowel Nederlands als Engels"):
  // names = the language's own name for itself; require / prefer = its words for required and preferred (whole words)
  languages_native: {
    Dutch: { names: ['nederlands', 'nederlandse'], require: ['vloeiend', 'beheersing', 'vereist', 'spreekt', 'schrijft', 'spreek', 'moedertaal', 'kennis van', 'uitstekend', 'uitstekende', 'goede', 'goed', 'perfect', 'noodzakelijk', 'verplicht'],
      prefer: ['pré', 'pluspunt', 'een plus', 'bij voorkeur', 'is een voordeel', 'strekt tot aanbeveling'] },
    German: { names: ['deutsch', 'deutschkenntnisse'], require: ['fließend', 'fliessend', 'verhandlungssicher', 'sehr gute', 'gute', 'muttersprache', 'zwingend', 'erforderlich', 'vorausgesetzt'],
      prefer: ['von vorteil', 'wünschenswert', 'ein plus'] },
    French: { names: ['français', 'francais', 'française'], require: ['courant', 'maîtrise', 'maitrise', 'obligatoire', 'exigé', 'exige', 'bilingue', 'langue maternelle'],
      prefer: ['un plus', 'un atout', 'souhaité', 'souhaitable'] }
  },
  // score-v30: a posting written in one of these languages (its common words outnumber English ones: at least min_hits, and
  // ratio x the English count) is held as that language required, whatever it says about languages (AZL, 19 Nov 2026)
  languages_written: {
    min_hits: 12, ratio: 2,
    english: ['the', 'and', 'you', 'with', 'for', 'our', 'will', 'your', 'are', 'this', 'that', 'have', 'from', 'what', 'who', 'work', 'team', 'about'],
    Dutch: ['de', 'het', 'een', 'en', 'van', 'je', 'jij', 'wij', 'voor', 'met', 'naar', 'zijn', 'wordt', 'ook', 'bij', 'ons', 'onze', 'jouw', 'als', 'niet', 'dat', 'wat', 'heb', 'hebt', 'werk', 'medewerker', 'functie'],
    German: ['der', 'die', 'das', 'und', 'mit', 'für', 'wir', 'sie', 'ihre', 'unsere', 'eine', 'einen', 'ist', 'bei', 'zu', 'von', 'auf', 'dich', 'du', 'deine', 'werden', 'oder'],
    French: ['le', 'la', 'les', 'et', 'des', 'une', 'pour', 'vous', 'nous', 'avec', 'dans', 'sur', 'votre', 'notre', 'est', 'au', 'aux', 'du', 'poste', 'vos', 'nos']
  },
  trust_updated_dates: false,     // ATS "updated" dates are not posting dates: hold as date unknown
  trust_first_seen_dates: false,  // boards with no posting date (Pinpoint): "first seen by the agent" is not a posting date, so the role is held as date unknown
  trust_search_result_dates: true,// Google result dates (Serper fallback) count as posting dates
  max_verification_age_days: 180, // Hunter verification older than this = not verified
  // score-v42 (3 Dec 2026, approved by Muiz): fit adjustments in code after the model's score (fitAdjust; no extra tokens).
  // Written as "Fit Adjust: ..." in Fit Reason. A held role goes to Holds with the reason instead.
  fit_adjust: {
    enabled: true,
    tier_a_min: 85,               // an adjusted fit under this is Tier B at most
    not_pick_below: 75,           // a Shortlisted row adjusted under this gets "Not a pick <date>: fit adjusted (...)"
    nl_unchecked: -15,            // Netherlands: the employer's IND sponsor status not known (register unreachable) or unclear
    ie_floor_eur: 40904,          // Ireland: Critical Skills minimum a year; a stated salary under it is held
    ie_no_salary: -5,             // Ireland: no salary stated
    senior: -15,                  // a senior word in the title, or 5+ years asked
    years4: -8,                   // 4 years asked
    senior_words: ['senior', 'lead', 'manager', 'head', 'principal'],   // Sr, Snr and Mgr are read as these (expandAbbr)
    junior_manager: ['account manager', 'key account manager', 'national account manager', 'corporate account manager', 'assistant manager', 'associate product manager', 'junior product manager', 'associate manager'],   // not a senior manager title
    gap: -10, gap_max: -20,       // each core requirement he lacks (answer bank 12b), at most -20 in all
    gaps: {
      'Jira/Agile/UAT': ['jira', 'agile', 'scrum', 'uat', 'user acceptance testing', 'user stories', 'confluence', 'visio'],
      'CRM admin': ['salesforce administrator', 'salesforce admin', 'hubspot administrator', 'hubspot admin', 'crm administrator', 'crm admin', 'crm administration', 'administration of hubspot', 'administration of salesforce', 'administration, governance and optimisation of hubspot'],
      'Alteryx': ['alteryx'],
      'technology roadmap': ['technology roadmap', 'it strategy', 'it roadmap'],
      'budgeting': ['budget owner', 'budget ownership', 'budget holder', 'own the budget', 'owning the budget', 'manage the budget', 'manage budgets', 'managing budgets', 'budget management'],   // owning a budget; supporting budgeting is not a gap
      'CPQ': ['cpq'],
      'Databricks/PySpark': ['databricks', 'pyspark'],
      'Looker': ['looker'],
      'Marketo': ['marketo'],
      'Microsoft Dynamics': ['dynamics 365', 'microsoft dynamics', 'dynamics crm']
    },
    eng: -20,                     // a pure software or data engineering role whose main stack he lacks
    eng_titles: ['software engineer', 'software developer', 'data engineer', 'backend engineer', 'frontend engineer', 'full stack', 'fullstack', 'platform engineer', 'machine learning engineer', 'ml engineer', 'devops', 'site reliability'],
    eng_stack: ['spark', 'scala', 'kubernetes', 'docker', 'terraform', 'java', 'golang', 'kafka', 'airflow', 'c#', '.net', 'rust', 'hadoop']
  },
  tiers: { A: 70, B: 60 },        // fit >= A -> Tier A; >= B -> Tier B; else Skip (playbook: under 60 = Skip)
  // and the model's skills + domain points (out of 45) must reach these too: below B is held at the fit gate,
  // below A is Tier B at most. Track and seniority (decided in code) alone cannot carry a role.
  model_min: { A: 30, B: 20 },

  // --- Target Companies: which rows a run takes, by Status
  targets: {
    first: ['To research', ''],                       // researched first (a blank Status counts as To research)
    recheck: ['Researched', 'Contacted', 'Applied'],  // again once Last Researched is older than recheck_after_days
    never: ['Parked', 'Not a fit'],                   // 27 Nov 2026: Not a fit (agencies and the like) is never researched
    after_research: 'Researched',                     // what a To research row becomes after the agent researched it
    add_discovered: true,                             // companies found by discovery are added as new rows
    max_added_per_run: 10                             // new rows per run (the rest are listed in Holds)
  },
  // A Pipeline row in one of these statuses keeps its company out of research for skip_company_days ([] = off)
  skip_company_statuses: ['Rejected', 'Withdrawn'],
  skip_company_days: 90,
  // One active role per company: a Pipeline row in any other Status is active. A company with an active row gets
  // no new role: its other matching roles go to Holds ("Another role at <company> is active"), with no draft or
  // Hunter lookup. Once the active row closes, the next research brings the held roles back and keeps the best.
  closed_statuses: ['Rejected', 'Ghosted', 'Withdrawn', 'Expired', 'Not accepting applications'],   // score-v32: the agent writes only Expired now; 'Not accepting applications' stays so old values still count as closed
  active_roles_per_company: 1,
  // score-v23: other names a job source may use for one of your Target Companies (any case): alias -> the name in Target
  // Companies. A name that is a target's name plus a place or region ("BDO UK", "Amazon UAE") is matched without a line here.
  company_aliases: { 'amazon web services': 'Amazon', 'aws': 'Amazon', 'amazon web services aws': 'Amazon' },
  company_place_words: ['uk', 'united kingdom', 'ireland', 'uae', 'ksa', 'saudi arabia', 'qatar', 'oman', 'netherlands', 'nl', 'mena', 'middle east', 'emea', 'gcc',
                        'europe', 'international', 'global', 'llp', 'ltd', 'limited', 'plc', 'inc', 'group'],
  dream_targets: [],              // companies that may have dream_active_roles (private/configure_workflow.mjs fills it)
  dream_active_roles: 2,

  // --- How the agent fills your Pipeline and Outreach columns
  pipeline_values: {
    status: 'Shortlisted',
    cv_version: { A: 'Tailored', B: 'track' },         // 'track' = the master CV of the role's track (BA, GTM, STRAT, SALES, PRODUCT; a product analyst uses BA: cv_master_by_title)
    markets: ['UAE', 'Saudi Arabia', 'Qatar', 'Oman', 'Remote', 'Netherlands', 'Ireland', 'UK', 'Pakistan', 'Hong Kong'],   // anything else = Other
    // Source: the first entry found in the job link's web address. ATS and company pages = Company site; anything else = Other.
    sources: [['linkedin.com', 'LinkedIn'], ['bayt.com', 'Bayt'], ['gulftalent.com', 'GulfTalent'], ['naukrigulf.com', 'Naukrigulf'],
      ['gtmepulse.com', 'Startup board'], ['getcargo.ai', 'Startup board'], ['welcometothejungle.com', 'Startup board'], ['otta.com', 'Startup board'],
      ['wellfound.com', 'Startup board'], ['workatastartup.com', 'Startup board']],
    next_action: {
      A: 'Apply with a tailored CV, then send the note in Outreach',
      A_no_draft: 'Apply with a tailored CV',
      B: 'Apply with the {cv} master CV (tweak the summary)'
    }
  },
  // --- Daily picks (Batch E, apply-v1): each run marks the best Shortlisted, not-applied Pipeline rows in Next Action as
  //     "APPLY TODAY (n): <what it said before>" (no new column). At most picks + backups rows carry a mark at any time; a
  //     row that drops out of the top, is applied, moves on or passes max_age_days gets its old Next Action back
  daily_picks: {
    enabled: true,
    gulf_sales_share: 0.33,       // score-v42 (Part 4): about 1 in 3 UAE, Saudi Arabia and Qatar candidates are AM / KAM / AE / BD roles (never SDR/BDR) when enough qualify
    abroad_boost: 3,              // score-v42: ranking points (never the Fit Score) for a Gulf employer that clearly hires from abroad (relocation, visa, multinational, group, VC-backed)
    // 2 Dec 2026 (C2): the Daily applications target on the Dashboard (Daily Applications Target, 1-30) replaces 8 picks + 2 backups.
    // The run ranks a candidate list of target x (1 + candidate_extra) roles and marks the first target as provisional picks
    // ("PICK (n)"); the planner's review (planner_review.json) decides the final list, and the 10:11 fix task sets APPLY TODAY.
    target: 15,                   // used when the Dashboard cell is blank or not a whole number from 1 to 30
    candidate_extra: 0.5,         // candidates = target + 50% (23 for 15)
    provisional_prefix: 'PICK',   // the run's mark until the planner's review; the fix task turns final ones into APPLY TODAY
    tailor_top_n: 10,             // the first 10 of the planner's final list get a tailored CV; ranks 11+ the master send copy (approved 2 Dec)
    picks: 15,                    // kept for older readers: the target when nothing else is known
    backups: 0,                   // 2 Dec 2026: no backups any more (the candidate list covers them)
    pack_ranks: 0,                // 2 Dec 2026: the run writes no Pack lines; the pack task builds packs for the planner's final list only
    company_limit: { max: 2, days: 30 },   // C9 (2 Dec 2026): at most 2 applications to one company in 30 days (Applied Date + today's list); dream targets exempt
    fresh_bands: [2, 4, 7],       // C9: within tier and fit band, posted 0-2 days first, then 3-4, then 5-7
    fill_min_fit: 80,             // fewer than picks + backups rows at min_fit: the rest come from Tier A rows at fit fill_min_fit..min_fit-1, same order
    // CV: a pick whose CV Version says Tailored gets a tailored CV whatever its rank; every other pick uses the master CV the row names (tailor in picks_<date>.json)
    tier: 'A',                    // only this tier
    min_fit: 85,                  // Fit Score at least this
    high_fit: 90,                 // fit 90+ ranks before 85-89
    max_age_days: 7,              // posted (Posted Date, else Date Added) within this many days
    first_tracks: ['GTM', 'BA'],  // these before STRAT and PRODUCT; SALES (the last track_priority entry) always last
    uk_sponsor_yes: true,         // a UK role only when its Target Companies row says Hires Expats / Sponsors? = Yes
    prefix: 'APPLY TODAY',        // the conditional formatting looks for this
    pack_root: 'private/Applications',   // Notes line "Pack: <pack_root>/<date>/<Company>_<Role>/"
    jd_chars: 20000,              // job text kept for the pack task (picks_<date>.json in files_dir, live runs only)
    need_text: true,              // 20 Nov 2026: a row whose job text the agent never had (not scored this run, not in pick_texts.json) is not marked
    jd_min_chars: 600,            // a pick's text shorter than this is marked jd_short: the pack task reads the job page again
    jd_keep_days: 30,             // pick_texts.json in files_dir keeps each pick's job text this long (picks carried over from earlier runs)
    // 27 Nov 2026: a candidate with no saved text has its posting read (never LinkedIn) and is scored again from that text (Groq, inside
    // stop_scoring_at) before it can be marked; a failed fetch or a score below the pick rules skips it for the day
    rescore: { enabled: true, max: 4, retry_days: 3 }
  },
  // --- Top-up (2 Dec 2026, C3): when the carry-over pool and this run's expected new candidates fall short of the candidate list,
  //     the run takes more companies (the next deferred ones of the focus market, or the markets in priority order) and scores more
  //     waiting source roles, in rounds. Every filter, hold, sponsor check and the Groq budget guard still apply.
  topup: {
    enabled: true,
    rounds: 2, rounds_big: 3,     // at most 2 rounds (3 when the target is 20 or more)
    minutes: 30, minutes_big: 45, // top-up companies are left for the next run once the run has gone normal_minutes + this
    normal_minutes: 50,           // how long a normal run takes before the top-up companies start (07:43 -> about 08:35)
    companies_per_round: 8,       // deferred companies added per round
    roles_per_round: 6,           // extra waiting source roles scored per round
    yield_per_company: 0.3,       // expected new candidates per researched company (for deciding the rounds)
    yield_per_role: 0.4           // expected new candidates per scored source role
  },
  // --- Evening backlog run (2 Dec 2026, Part G): 20:13 PKT through the Run link with kind=backlog, for 7 days. Target Companies
  //     research only (never researched first, then the oldest overdue), up to daily_company_cap; no alert mail, Apify, JSearch,
  //     LinkedIn search, discovery, top-up, open check, picks, inbox or summary email. Runs row mode "backlog". It stops once
  //     backlog_never is 0 and backlog_overdue is under overdue_below, or after `until`.
  backlog_run: { until: '2026-12-09', overdue_below: 20 },
  backlog_warn_days: 5,           // E (2 Dec 2026): the summary warns when backlog_never stays above 0 this many runs in a row
  // --- Open check (score-v30, 19 Nov 2026): before picks, each run re-reads the postings of open Pipeline rows: APPLY TODAY rows
  //     first, then rows that could be picked, then other Shortlisted rows, then Applied and later rows; the oldest check first.
  //     LinkedIn job pages are read logged out inside the LinkedIn job-page budget (sources.linkedin.job_pages) with the same
  //     stop-at-the-first-wall rule; company and job-system pages once each, politely. A closed Shortlisted row becomes
  //     Expired (score-v32: LinkedIn's "No longer accepting applications", a page gone or closed wording alike), with a Notes line, and the
  //     next pick moves up; an Applied or later row keeps its Status and gets "Posting closed <date>" in Notes once. A page that
  //     can't be read (blocked, sign-in, error) is "not checked", never closed. Last check dates: sources_state.json (open_checked)
  open_check: {
    enabled: true,
    max_linkedin: 10,             // LinkedIn job pages per run for this check (counted in the day's job_pages)
    skip_li_after_block: true,    // 29 Nov 2026: a day after LinkedIn blocked its first request, no LinkedIn job pages here (company pages only)
    max_pages: 12,                // company or job-system pages per run (picks and pick candidates only)
    fallback_pages: 20,           // score-v32: once LinkedIn stops at a wall, up to this many more rows are checked on the company's own posting
    pause_ms: 1500,               // between two company pages
    time_s: 210,                  // the whole check stops after this many seconds (210 since 20 Nov 2026, for linkedin_gap_s)
    linkedin_gap_s: 12,           // 20 Nov 2026: at least this many seconds between two LinkedIn job pages in this check (it runs after the daily search)
    linkedin_phrases: ['No longer accepting applications'],   // on a LinkedIn job page: Expired (score-v32)
    closed_phrases: ['no longer accepting applications', 'position has been filled', 'this position is no longer available', 'job is closed',
      'this job has expired', 'job has expired', 'job is no longer available', 'this job is no longer open', 'posting has closed', 'vacancy has closed',
      'no longer accepting candidates', 'this role is no longer open', 'this job posting is no longer active']
  },
  // --- Inbox tracking (Batch E3, apply-v1): every Outlook folder, read only (nothing is moved, marked or deleted). Mail from a
  //     tracked company's domain, an application system, or an Outreach contact is sorted by the phrases below (code decides;
  //     no model) and matched to one open Pipeline row. write: false = preview: the planned changes go to inbox_<date>.json in
  //     files_dir and nothing is written to the workbook
  inbox: {
    enabled: true,
    write: true,                  // on since 18 Nov 2026 (Muiz saw the 14-day preview); false = preview only (also for the Outreach sync below)
    days: 2,                      // mail received in the last N days (each change is made once; repeats are skipped)
    catchup_max_days: 14,         // 27 Nov 2026: after a pause or failed runs, read back to the last live run, at most this many days
    max_list: 250,                // messages listed per run
    max_read: 40,                 // candidate messages read in full per run
    skip_senders: ['jobalert', 'alert', 'newsletter', 'digest', 'jobs-listings', 'jobs-noreply@linkedin', 'messages-noreply@linkedin', 'notifications-noreply@linkedin',
      'invitations@', 'login@', 'register', 'candidatesupport@', 'notify@bayt', 'jobs@gulftalent'],   // job alert and digest senders are never read here
    park_days: 90,                // a rejection parks the company this long, then it goes back to To research
    // 19 Nov 2026: LinkedIn Easy Apply confirmations ("Abdul, your application was sent to <Company>") count as confirmations;
    // the company comes from the subject only (the body lists other jobs)
    easy_apply: { senders: ['jobs-noreply@linkedin.com'], subject: 'your application was sent to',
      update_subject: 'your application to' },   // 2 Dec 2026 (F): LinkedIn's "Your application to <Role> at <Company>" updates (a rejection) are read too
    // 19 Nov 2026 (Muiz): a row you set to one of these with no Applied Date gets one: the confirmation email's date, else the
    // day the change happened (the previous run's date on a morning run, else today), with "Applied Date filled by agent <date>: check"
    fill_applied_statuses: ['Applied', 'Screening', 'Interview 1', 'Interview 2+', 'Case / Task', 'Offer'],
    ats_domains: ['greenhouse.io', 'greenhouse-mail.io', 'lever.co', 'hire.lever.co', 'ashbyhq.com', 'workable.com', 'workablemail.com',
      'myworkday.com', 'myworkdayjobs.com', 'smartrecruiters.com', 'smartrecruiters.net', 'pinpointhq.com', 'teamtailor.com', 'teamtailor-mail.com',
      'recruitee.com', 'bamboohr.com', 'icims.com', 'jobvite.com', 'successfactors.com', 'successfactors.eu', 'oraclecloud.com', 'taleo.net',
      'eightfold.ai', 'personio.de', 'personio.com', 'breezy.hr', 'rippling.com', 'dover.com', 'linkedin.com', 'bayt.com', 'gulftalent.com', 'indeed.com', 'workday.com'],
    phrases: {                    // checked in this order on the subject and text; the first that matches decides
      offer: ['offer letter', 'pleased to offer you', 'delighted to offer you', 'formal offer', 'extend an offer'],
      rejection: ['unfortunately', 'not to move forward', 'not be moving forward', 'not moving forward with your', 'decided to pursue other candidates',
        'move forward with other candidates', 'will not be progressing', 'not been successful', 'were unsuccessful', 'regret to inform', 'position has been filled',
        'decided not to proceed', 'not been selected', 'no longer under consideration', 'chosen to move forward with',
        // 2 Dec 2026 (F3): "don't have any relevant opportunities", "decided not to move forward" and the planner's list (missed on 30 Nov and 2 Dec)
        'not be proceeding', 'not proceeding with your', 'no relevant opportunities', 'any relevant opportunities that fit', 'not progressed', 'not be progressed',
        'decided to pursue other', 'pursue other candidates', 'proceed with other candidates', 'progress with other candidates', 'selected other candidates',
        'chosen other candidates', 'other candidates whose', 'other candidates who more closely'],
      rejection_patterns: ['\\bnot\\b[^.!?]{0,40}\\bmove forward\\b'],   // 2 Dec 2026 (F3): "not ... move forward" in one sentence
      interview: ['invite you to an interview', 'invite you to interview', 'invitation to interview', 'interview invitation', 'schedule an interview',
        'schedule a call', 'book a time', 'calendly.com/', 'phone screen', 'like to speak with you', 'like to invite you', 'availability for an interview', 'first round interview', 'first-round interview'],
      assessment: ['complete the assessment', 'complete an assessment', 'complete our assessment', 'invite you to complete', 'case study', 'take-home', 'take home assignment',
        'coding challenge', 'hackerrank.com/', 'codility.com/', 'testgorilla.com/'],
      confirmation: ['thank you for applying', 'thanks for applying', 'received your application', 'application has been received', 'application was received',
        'your application was sent to', 'thank you for your application', 'we have your application', 'application submitted']
    }
  },
  // --- Outlook drafts (Batch E4, apply-v1): an Outreach row with a verified email (Email Status valid), Channel Email, an email
  //     draft and no Date Sent gets that draft in your Outlook Drafts folder (recipient, subject, body), once; its Notes get
  //     "In Outlook drafts <date>". Never sent: the agent only creates drafts (POST /me/messages), never calls send.
  //     write: false = preview: the drafts it would make go to drafts_<date>.json in files_dir
  outlook_drafts: {
    enabled: true,
    write: true,                  // on since 18 Nov 2026 (Muiz saw the preview); false = preview only
    max_per_run: 10,              // drafts created per run at most
    draft_statuses: ['Shortlisted', 'Applied'],   // only when the linked Pipeline row has one of these Statuses (not Expired, Withdrawn, Rejected, Ghosted)
    mark: 'In Outlook drafts'     // the Notes line (with the date); a row with it is never drafted again
  },
  // --- Morning summary email (Batch E5, apply-v1): one email after each live run (a short one if the run fails), from your
  //     Outlook to your own address only. Hard check before sending: exactly one recipient, no Cc, Bcc or Reply-To, and it
  //     must equal both `to` and the signed-in mailbox's own address (Graph /me). `to` is filled privately
  //     (private/summary_email.json through private/configure_workflow.mjs); it needs Mail.Send on the Outlook credential
  summary_email: {
    enabled: false,               // on once Mail.Send is added and Muiz says so
    to: '',                       // your own address (private; never in the repo)
    max_new_rows: 15              // new Pipeline rows listed in full
  },
  // Outreach sync (4c): Date Sent -> Pipeline Outreach Date (earliest) and Status Outreach Sent; Replied? Yes -> Replied;
  // Outcome "Call booked" -> Screening; other outcomes -> a Notes line. Forward only; closed rows untouched. Writes follow inbox.write
  outreach_sync: { enabled: true },
  draft_tiers: ['A'],             // tiers that get an outreach draft (playbook: Tier A = CV + message; add 'B' to draft for both)

  // --- Markets: priority order, location words, Serper country code, sponsorship need
  //     (each inner list is one rank; markets in the same list count as equal)
  // 29 Nov 2026: Senior/Manager titles with pay far below the market: a Notes line "Check level and pay" and never a daily pick
  // (no hold). usual_usd_year: a rough usual yearly figure in US dollars for such a title per market; usd_per: rough rates used
  // only for this check (nothing is converted in any cell or draft). Edit the figures if they look wrong.
  low_pay: { enabled: true, share: 0.5,
    usual_usd_year: { 'UAE': 60000, 'Saudi Arabia': 60000, 'Qatar': 55000, 'Oman': 45000, 'UK': 60000, 'Ireland': 60000, 'Netherlands': 60000, 'Pakistan': 15000, 'Hong Kong': 60000, 'Remote': 40000, 'Other': 40000 },
    usd_per: { USD: 1, EUR: 1.08, GBP: 1.27, AED: 0.272, SAR: 0.267, QAR: 0.275, OMR: 2.6, BHD: 2.65, KWD: 3.25, PKR: 0.0036, INR: 0.012, CAD: 0.73, AUD: 0.65, CHF: 1.12, EGP: 0.02, JOD: 1.41 } },
  market_priority: [['UAE'], ['Saudi Arabia'], ['UK'], ['Ireland'], ['Qatar'], ['Oman'], ['Netherlands'], ['Pakistan'], ['Remote'], ['Other']],   // Other: a remote role limited to a place outside these (kept, last)
  markets: {
    'UAE':          { aliases: ['united arab emirates', 'uae', 'u.a.e', 'dubai', 'abu dhabi', 'sharjah', 'ajman', 'ras al khaimah'], gl: 'ae', search_name: 'United Arab Emirates', needs_sponsorship: true },
    'Saudi Arabia': { aliases: ['saudi arabia', 'saudi', 'ksa', 'riyadh', 'jeddah', 'dammam', 'khobar', 'neom'], gl: 'sa', search_name: 'Saudi Arabia', needs_sponsorship: true },
    'Remote':       { aliases: ['remote', 'anywhere', 'work from home', 'fully distributed'], gl: 'us', search_name: '', needs_sponsorship: false },
    'Qatar':        { aliases: ['qatar', 'doha'], gl: 'qa', search_name: 'Qatar', needs_sponsorship: true },
    'Oman':         { aliases: ['oman', 'muscat', 'sohar', 'salalah', 'duqm', 'nizwa'], gl: 'om', search_name: 'Oman', needs_sponsorship: true },   // score-v18
    'Netherlands':  { aliases: ['netherlands', 'amsterdam', 'rotterdam', 'utrecht', 'the hague', 'eindhoven', 'den haag', 'hoofddorp', 'haarlem', 'amstelveen', 'schiphol', 'leiden', 'delft', 'groningen'], gl: 'nl', search_name: 'Netherlands', needs_sponsorship: true },
    'Ireland':      { aliases: ['ireland', 'dublin', 'cork', 'galway', 'limerick'], gl: 'ie', search_name: 'Ireland', needs_sponsorship: true },
    'UK':           { aliases: ['united kingdom', 'uk', 'england', 'scotland', 'wales', 'london', 'manchester', 'edinburgh', 'birmingham', 'leeds', 'bristol', 'glasgow', 'cambridge'], gl: 'gb', search_name: 'United Kingdom', needs_sponsorship: true },
    'Pakistan':     { aliases: ['pakistan', 'karachi', 'lahore', 'islamabad'], gl: 'pk', search_name: 'Pakistan', needs_sponsorship: false }
  },
  // --- Remote (score-v10): Remote means a role you can do from home_country: remote from anywhere, EMEA or your region.
  //     A remote role limited to a place outside your markets is kept with Market "Other" and a note in Notes (never held);
  //     Other comes after every market for Hunter lookups and drafts.
  home_country: 'Pakistan',
  time_zone: 'Asia/Karachi',   // the workflow's time zone (n8n settings): Runs dates are written in it
  remote_ok_words: ['anywhere', 'worldwide', 'global', 'globally', 'emea', 'mena', 'meta', 'middle east', 'gcc', 'gulf', 'south asia', 'asia', 'gmt+5', 'pkt', 'international'],
  // limits named in a remote role's location: [label, words (whole words), note]. Anything else named next to "remote" that is
  // not one of your markets or an OK word also makes it Other ("Limited to <places>: check you can work from <home_country>").
  remote_limited: [
    ['US', ['us', 'usa', 'u.s.', 'u.s', 'united states', 'us-based', 'us only'], 'US only: needs US work authorisation'],
    ['US time zones', ['amer', 'est', 'pst', 'cst', 'mst'], 'US time zones: check you can work those hours from {home}'],
    ['Canada', ['canada', 'canadian'], 'Canada only: needs Canadian work authorisation'],
    ['the Americas', ['north america', 'americas', 'latam', 'latin america', 'south america'], 'Americas only: check you can work from {home}'],
    ['Australia', ['australia', 'au', 'anz', 'sydney', 'melbourne', 'brisbane', 'perth'], 'Australia only: needs Australian work authorisation'],
    ['New Zealand', ['new zealand', 'nz', 'auckland', 'wellington'], 'New Zealand only: needs NZ work authorisation'],
    ['Europe', ['europe', 'eu', 'european union', 'eea'], 'Europe only: usually needs EU work authorisation'],
    ['APAC', ['apac', 'asia pacific', 'apac only'], 'APAC only: check you can work from {home}']
  ],
  // score-v11: a remote role limited to one of these counts as Remote, unless the posting's own text asks for that country's
  // work authorisation, address or residence (work_auth_patterns): then it is held as "Needs US work authorisation".
  // The location alone ("Remote - US") never decides it.
  remote_ok_limits: ['US time zones'],
  // score-v17: a remote role limited to the US, a US state ("Remote-California") or US places (Seattle, Denver) is held as
  // "Needs US residence"; so is any Remote or Other role whose text asks for US residence or US work authorisation
  // (work_auth_patterns.US, the sponsorship line aside). Your own Job Links are kept with a note.
  us_place_words: ['alabama', 'alaska', 'arizona', 'arkansas', 'california', 'colorado', 'connecticut', 'delaware', 'florida', 'hawaii', 'idaho', 'illinois', 'indiana', 'iowa',
    'kansas', 'kentucky', 'louisiana', 'maine', 'maryland', 'massachusetts', 'michigan', 'minnesota', 'mississippi', 'missouri', 'montana', 'nebraska', 'nevada', 'new hampshire',
    'new jersey', 'new mexico', 'new york', 'north carolina', 'north dakota', 'ohio', 'oklahoma', 'oregon', 'pennsylvania', 'rhode island', 'south carolina', 'south dakota',
    'tennessee', 'texas', 'utah', 'vermont', 'virginia', 'washington', 'west virginia', 'wisconsin', 'wyoming', 'district of columbia', 'washington dc',
    'san francisco', 'bay area', 'los angeles', 'san diego', 'san jose', 'seattle', 'portland', 'denver', 'boulder', 'salt lake city', 'austin', 'dallas', 'houston', 'chicago',
    'boston', 'nyc', 'atlanta', 'miami', 'phoenix', 'philadelphia', 'pittsburgh', 'minneapolis', 'detroit', 'nashville', 'raleigh', 'charlotte', 'las vegas', 'sacramento'],
  // score-v24: security clearance, checked in code before scoring (clearanceNeeded). A UK role whose text asks for SC, DV,
  // BPSS plus SC, "security clearance", "eligible for clearance" or similar is held as "Needs UK security clearance"; a role
  // in another market keeps a Notes line ("Mentions security clearance"). Your own Job Links are kept with a note. Wording such
  // as "no security clearance needed" does not count (clearance_negations, within the 40 characters before the match).
  // 18 Nov 2026: a V.I.E. posting (Volontariat International en Entreprise: a French scheme, usually for EU citizens) is held in
  // every market, title or text; your own Job Links are kept with a note. [pattern, flags]: "VIE" counts only in capitals
  // (the French word "vie" does not)
  vie_patterns: [['\\bV\\.\\s?I\\.\\s?E\\b\\.?', 'i'], ['(?<![A-Za-z])VIE(?![A-Za-z])', ''], ['\\bvolontariat\\s+international', 'i']],
  vie_reason: 'V.I.E.: usually EU citizens only',
  clearance_patterns: [
    '\\bsecurity[- ]clear(?:ance|ed)\\b',
    '\\b(?:sc|dv|ctc|nsv|npps?v\\s*\\d?)[- ]?(?:clearance|cleared|vetting|vetted|level|clearance level)\\b',
    '\\b(?:sc|dv)\\s*(?:\\/|or|and)\\s*(?:sc|dv)\\b',
    '\\bbpss\\s*(?:\\+|and|plus|\\/|,|with)\\s*(?:sc|ctc|dv)\\b',
    '\\b(?:developed|enhanced)\\s+vetting\\b',
    '\\bnational\\s+security\\s+vetting\\b',
    '\\b(?:eligible|eligibility|able|willing)\\s+(?:for|to\\s+(?:obtain|gain|achieve|hold|undergo))\\s+(?:\\w+\\s+){0,4}?(?:clearance|vetting)\\b',
    '\\b(?:active|current)\\s+(?:ts|top\\s+secret|secret)(?:\\s*\\/\\s*sci)?\\b',
    '\\bts\\s*\\/\\s*sci\\b',
    '\\bclearance\\s+(?:is\\s+)?(?:required|essential|mandatory)\\b'
  ],
  clearance_negations: '\\b(?:no|not|without|never|nor)\\b[^.;]{0,40}$',
  // 20 Nov 2026: residence or work permit in any market you need a visa for (needs_sponsorship; the UK keeps its own sponsor
  // rules): "must reside in the Netherlands", "currently based in the UAE", "valid UAE residence visa", "EU citizens only" or
  // "no visa sponsorship" in the posting's text is held as "Needs <country> residence or work permit". Your own Job Links are kept with a note.
  residence_check: {
    enabled: true,
    skip_markets: ['UK', 'Remote', 'Other'],
    eu_markets: ['Netherlands', 'Ireland'],   // "EU citizens only" also counts in every other market
  },
  // 28 Nov 2026: postings that read like a paid job-assistance service or a home-based "task" job are held "Check yourself"
  // (never a pick). A strong phrase alone counts; a weak one only with a second phrase from either list.
  task_job: {
    enabled: true,
    strong: ['\\bjob\\s+assistance(?:\\s+service)?\\b', '\\bhome[- ]based\\s+(?:\\w+\\s+)?tasks?\\b', '\\bregistration\\s+fees?\\b', '\\bprocessing\\s+fees?\\b',
      '\\b(?:pay|paid)\\s+per\\s+task\\b', '\\bvisa\\s+(?:assistance|processing)\\s+(?:service|fee)s?\\b'],
    weak: ['\\bnever\\s+(?:be\\s+asked\\s+to\\s+)?pay\\s+(?:a|any)\\s+fees?\\b', '\\bwork\\s+from\\s+home\\s+tasks?\\b', '\\bonline\\s+tasks?\\b',
      '\\breliable\\s+computer\\b', '\\bno\\s+experience\\s+(?:needed|required)\\b', '\\bweekly\\s+pay(?:out|ments?)\\b', '\\brelocation\\s+assistance\\s+\\(where\\s+applicable\\)'],
    reason: 'Check yourself: reads like a paid job-assistance service or a home-based task job',
  },
  // 20 Nov 2026: the posting's own text names an on-site or office place outside your markets ("on-site in Alexandria, Egypt",
  // "Location: Cairo"): held as "On-site in <place> (the posting's text): outside your markets", whatever the source's location
  other_places: ['egypt', 'cairo', 'alexandria', 'giza', 'jordan', 'amman', 'lebanon', 'beirut', 'kuwait', 'bahrain', 'manama', 'iraq', 'baghdad', 'erbil',
    'turkey', 'istanbul', 'ankara', 'india', 'bangalore', 'bengaluru', 'mumbai', 'new delhi', 'delhi', 'gurgaon', 'gurugram', 'noida', 'hyderabad', 'pune', 'chennai', 'kolkata',
    'sri lanka', 'colombo', 'bangladesh', 'dhaka', 'morocco', 'casablanca', 'tunisia', 'tunis', 'algeria', 'nigeria', 'lagos', 'kenya', 'nairobi', 'south africa',
    'johannesburg', 'cape town', 'germany', 'berlin', 'munich', 'hamburg', 'frankfurt', 'france', 'paris', 'spain', 'madrid', 'barcelona', 'portugal', 'lisbon',
    'italy', 'milan', 'rome', 'poland', 'warsaw', 'krakow', 'romania', 'bucharest', 'greece', 'athens', 'cyprus', 'limassol', 'nicosia', 'belgium', 'brussels',
    'switzerland', 'zurich', 'geneva', 'austria', 'vienna', 'sweden', 'stockholm', 'denmark', 'copenhagen', 'norway', 'oslo', 'finland', 'helsinki',
    'czech republic', 'prague', 'hungary', 'budapest', 'bulgaria', 'sofia', 'serbia', 'belgrade', 'ukraine', 'kyiv', 'estonia', 'tallinn', 'lithuania', 'vilnius',
    'luxembourg', 'israel', 'tel aviv', 'singapore', 'malaysia', 'kuala lumpur', 'philippines', 'manila', 'indonesia', 'jakarta', 'vietnam', 'thailand', 'bangkok',
    'japan', 'tokyo', 'china', 'shanghai', 'beijing', 'hong kong', 'australia', 'sydney', 'melbourne', 'new zealand', 'canada', 'toronto', 'vancouver', 'montreal',
    'united states', 'usa', 'new york', 'san francisco', 'mexico', 'brazil', 'sao paulo', 'argentina', 'buenos aires', 'colombia', 'bogota', 'chile', 'santiago'],
  work_auth_patterns: {
    US: [
      '(authori[sz]ed|authori[sz]ation|eligible|eligibility|right)\\s+to\\s+work\\s+(?:\\w+\\s+){0,3}?(?:in\\s+)?(?:the\\s+)?(us|u\\.s\\.?|usa|united states)\\b',
      '\\b(us|u\\.s\\.?|usa|united states)\\s+work\\s+(authori[sz]ation|permit|eligibility)',
      '\\b(us|u\\.s\\.?)\\s+(citizen(ship)?|person|permanent resident)s?\\b|green\\s+card',
      '\\b(must|need to|required to|should)\\s+(?:\\w+\\s+){0,2}?(reside|live|be located|be based|be living|have an? (?:permanent |physical |residential )?address)\\s+(?:\\w+\\s+){0,3}?in\\s+(?:the\\s+|one of the\\s+)?(us|u\\.s\\.?|usa|united states|contiguous|continental|lower 48|following (?:us )?states)',
      '\\b(us|u\\.s\\.?|united states)[- ](based|resident|residents|residence|address)\\s+(only|required|candidates)',
      '\\b(must|need to|required to)\\s+(?:\\w+\\s+){0,2}?(be located|reside|be based|work)\\s+(?:\\w+\\s+){0,2}?in\\s+(?:the\\s+)?(eastern|central|pacific|mountain|est|cst|pst|mst)\\b',
      '(no|not|unable to|cannot|can\'t|do not|don\'t|will not|won\'t)\\s+(offer\\s+|provide\\s+|support\\s+)?(visa\\s+|employment\\s+)?sponsor'
    ]
  },
  // words that are not a place, ignored when looking for a place next to "remote"
  remote_filler_words: ['remote', 'remotely', 'fully', 'full', 'time', 'part', 'first', 'friendly', 'hybrid', 'flexible', 'optional', 'home', 'from', 'work', 'based', 'only',
                        'or', 'and', 'in', 'the', 'any', 'location', 'locations', 'multiple', 'office', 'distributed', 'contract', 'permanent', 'role', 'position', 'opportunity'],

  // --- Tracks: a posting title must contain one of these words (whole words; the code decides the track)
  tracks: {
    BA:    ['business analyst', 'data analyst', 'analytics', 'business intelligence', 'bi analyst', 'insights analyst', 'product analyst', 'reporting analyst', 'commercial analyst',
            'risk analyst', 'marketing analyst', 'pricing analyst', 'pricing manager', 'pricing associate', 'commercial finance', 'business systems analyst', 'financial analyst',
            'data associate', 'data consultant', 'technology consultant', 'technology analyst', 'risk advisory', 'junior data engineer', 'associate data engineer', 'ai analyst'],
    GTM:   ['gtm engineer', 'go-to-market', 'go to market', 'gtm', 'revops', 'revenue operations', 'sales operations', 'sales ops', 'growth operations', 'marketing operations', 'crm analyst', 'sales analyst',
            'gtm operations', 'commercial operations', 'partnerships associate', 'crm operations', 'hubspot operations', 'salesforce operations',
            'revenue analyst', 'sales strategy', 'deal desk',
            'gtm systems', 'revenue systems', 'sales systems', 'marketing automation', 'growth analyst', 'associate solutions engineer', 'associate solutions consultant',
            'crm consultant', 'hubspot consultant', 'salesforce consultant', 'salesforce functional consultant', 'crm functional consultant', 'revops consultant',
            'ai automation', 'ai operations', 'ai implementation', 'ai solutions', 'ai agent', 'ai agents', 'agentic', 'workflow automation', 'ai deployment', 'ai adoption',
            'ai enablement', 'partnerships executive'],
    STRAT: ['strategy associate', 'strategy analyst', 'strategy & operations', 'strategy and operations', "founder's office", 'founders office', 'business operations', 'bizops', 'corporate development',
            'strategy and program', 'strategy & program', 'product operations',
            'associate consultant', 'consulting analyst', 'consulting associate', 'business consultant', 'management consultant', 'strategy consultant', 'transformation analyst',
            'advisory analyst', 'advisory associate', 'deals analyst', 'ai strategy', 'ai transformation'],
    PRODUCT: ['associate product manager', 'apm', 'junior product manager', 'product manager', 'product analyst', 'product associate', 'product operations', 'ai product'],
    // score-v18: exactly these SALES titles (SDR, BDR, inside sales and sales representative titles are held: sdr_bdr_words)
    SALES: ['account manager', 'key account manager', 'corporate account manager', 'account management specialist', 'account executive', 'business development manager',
            'saas sales', 'tech sales']
  },
  // score-v18: at a company whose Sector names consulting, a plain "consultant", "analyst" or "associate" title counts too. Its
  // track comes from the words around it (first match); otherwise STRAT. Titles with these senior words are not taken this way
  // (the senior and years rules apply to the rest: "Senior Consultant" goes through the years rule).
  consulting_titles: {
    sector_words: ['consulting', 'consultancy'],
    titles: ['consultant', 'analyst', 'associate'],
    not_words: ['manager', 'director', 'partner', 'principal', 'head', 'lead', 'vp', 'vice president', 'chief'],
    by_words: [['BA', ['technology', 'tech', 'data', 'risk']], ['GTM', ['crm', 'salesforce', 'hubspot', 'revops']]],
    otherwise: 'STRAT'
  },
  // a title with one of these phrases gets this track, whatever else it matches ("Sales Strategy Analyst" also matches
  // STRAT's "strategy analyst") (score-v17)
  // 18 Nov 2026: an Account Executive title is SALES even when it also has STRAT or GTM words ("Founding Account Executive (AI Transformation)")
  title_track_first: [['sales strategy', 'GTM'], ['business systems analyst', 'BA'], ['account executive', 'SALES']],
  // score-v16 (14 Nov): the order the tracks are ranked in: which roles are scored first at a company, which role a
  // company keeps, which reach Pipeline first, and who gets Hunter credits and drafts first. score-v17: the last track
  // here (SALES) comes after every other track whatever the tier; the others go by tier, then this order, then fit.
  track_priority: ['GTM', 'BA', 'STRAT', 'PRODUCT', 'SALES'],
  // SDR and BDR titles are held in every market (Holds: "SDR/BDR excluded"). Business Development Manager, Account
  // Executive and Account Manager titles are not. Your own Job Links are not held.
  sdr_bdr_words: ['sales development', 'business development representative', 'business development rep', 'business development associate', 'sdr', 'sdrs', 'bdr', 'bdrs',
                  'sales representative', 'sales rep', 'inside sales'],
  // SALES cap: at most one in one_in of a run's new Pipeline rows is SALES (rounded down, at least min). The others go to
  // Holds ("SALES cap: wait for next run") and come back on a later run while they are within freshness_days.
  sales_cap: { one_in: 3, min: 1 },
  // Track keywords match whole words, ignoring case, brackets and punctuation ("&" counts as "and"): "Risk (Data) Analyst"
  // matches both "risk data analyst" and "risk analyst".
  // Titles held before scoring (a Holds row with the reason): a senior word together with one of the subjects, at a
  // company whose Track Fit covers the track. Associate, junior and analyst product titles (junior_product_titles) are never held.
  senior_holds: [
    { track: 'PRODUCT', words: ['senior', 'sr', 'lead', 'principal', 'staff', 'head of', 'director', 'group', 'vp', 'vice president', 'chief'],
      subjects: ['product manager', 'product management', 'product lead', 'product owner', 'product operations', 'head of product', 'director of product', 'product director'],
      reason: 'Senior product title: you target 0-3 years' },
    { track: 'SALES', words: ['lead'], subjects: ['account manager'], reason: 'Lead account manager title: you target 0-3 years' }   // score-v18: senior and sr go through the years rule
  ],
  junior_product_titles: ['associate product manager', 'apm', 'junior product manager', 'product associate', 'product analyst'],
  // SALES roles are looked for at companies whose Track Fit is GTM, SALES or Multiple
  track_fit_adds: { GTM: ['SALES'] },
  // CV Version for Tier B: every track has its own master CV (BA, GTM, STRAT, SALES, PRODUCT); a word in the title
  // can point to another track's master (a product analyst uses the BA CV)
  cv_master_by_title: { PRODUCT: { 'product analyst': 'BA' } },
  // a track without its own proof point in fallback_proof uses another's (outreach-v7: every track has its own)
  proof_track: {},
  // words in a contact's LinkedIn headline that put them in the role's own function (preferred over a more senior
  // person in a neighbouring team or another country)
  contact_functions: {
    BA:    ['risk', 'analytics', 'data science', 'data scientist', 'insights', 'business intelligence', 'bi', 'reporting', 'fraud', 'credit'],
    GTM:   ['sales operations', 'sales ops', 'revops', 'revenue operations', 'growth', 'gtm', 'go-to-market', 'marketing operations'],
    STRAT: ['strategy', "founder's office", 'founders office', 'chief of staff', 'business operations', 'bizops', 'corporate development'],
    SALES: ['sales', 'account management', 'business development', 'partnerships', 'commercial'],
    PRODUCT: ['product', 'product management', 'product manager', 'product analytics', 'product operations']
  },
  // Contact choice (score-v10): a contact the agent finds must be in the role's own team and region. The team comes from
  // the role title (first match below, else the track); a contact whose headline names another team, or a region that
  // does not cover the role's market, is not used. No good match = no contact (look on LinkedIn yourself).
  contact_teams: {
    sales_development: ['sales development', 'business development representative', 'sdr', 'bdr', 'inside sales', 'lead generation', 'pipeline generation'],
    new_business: ['account executive', 'new business', 'sales manager', 'sales director', 'head of sales', 'vp sales', 'vice president of sales', 'regional vice president', 'rvp',
                   'managing director', 'country manager', 'general manager', 'commercial director', 'enterprise sales', 'mid market', 'mid-market', 'smb sales', 'business development manager'],
    account_management: ['account management', 'account manager', 'key account', 'key accounts', 'customer growth', 'customer success', 'client success', 'client services', 'partner manager'],
    revops: ['revenue operations', 'revops', 'sales operations', 'sales ops', 'gtm operations', 'go-to-market operations', 'commercial operations', 'gtm engineer'],
    strategy: ['strategy', 'business operations', 'bizops', 'chief of staff', "founder's office", 'corporate development'],
    analytics: ['analytics', 'business intelligence', 'bi', 'insights', 'data science', 'reporting', 'business analyst', 'commercial analyst', 'commercial finance', 'pricing',
                'head of data', 'data and analytics', 'data & analytics', 'data analyst', 'data analysis', 'chief data officer', 'finance', 'fp&a', 'financial planning', 'transformation', 'change'],
    product: ['product manager', 'product management', 'head of product', 'product lead', 'product director', 'product operations'],
    marketing: ['marketing', 'brand', 'growth marketing', 'demand generation', 'communications'],
    technical: ['solutions engineer', 'sales engineer', 'solutions consultant', 'technical account', 'engineering', 'software engineer', 'support']
  },
  // C3: recruitment agencies (the employer is not named). UK: held "Recruitment agency: employer unknown"; elsewhere Tier B at most
  agencies: {
    names: ['Michael Page', 'Page Personnel', 'PageGroup', 'Hays', 'Robert Half', 'Robert Walters', 'Reed', 'Randstad', 'Adecco', 'Manpower', 'ManpowerGroup', 'Harvey Nash',
      'La Fosse', 'Jumpstart', 'Hudson', 'Morgan McKinley', 'Frank Recruitment Group', 'Nigel Frank', 'Tenth Revolution Group', 'Tiger Recruitment', 'Cooper Fitch', 'BAC Middle East',
      'Charterhouse', 'Hanson Search', 'Oliver James', 'Sanderson', 'Spencer Ogden', 'Gattaca', 'SThree', 'Huxley', 'Computer Futures', 'Harnham', 'Venquis', 'Salt', 'Investigo',
      'Goodman Masson', 'Finstorm Placement Services', 'MaxAd Fixed Fee Recruitment', 'Search Recruitment', 'Kforce', 'Korn Ferry', 'Heidrick & Struggles', 'Antal', 'Lucas Group',
      'Talent International', 'Xpertise Recruitment', 'Hydrogen Group', 'Nicholson Glover', 'Pure Search', 'Stott and May', 'Burns Sheehan', 'Understanding Recruitment',
      'Akkodis', 'Advanced Resource Managers', 'DSJ Global',
      'eir business talent', 'eir evo talent', 'itContracting', 'HR Ways', 'TALENTMATE', 'Connexus Recruit',
      'Swisslinx', 'Infinity Quest', 'Wave Visas'],   // 28 Nov 2026: Swisslinx (all regions), Infinity Quest, Wave Visas (immigration go-betweens)
   // 27 Nov 2026 pm: TALENTMATE (job board posting for Veremark), Connexus Recruit   // 27 Nov 2026: HR Ways (Pakistan); Jumpstart is a graduate marketplace (employer named later)   // 19 Nov 2026: eir's IT recruitment arm (ads say "with our client")
    name_words: ['recruitment', 'recruiting', 'recruiters', 'staffing', 'search', 'resourcing', 'headhunting', 'headhunters', 'talent solutions', 'personnel', 'placement', 'placements', 'executive search',
      'immigration', 'visa', 'visas'],   // 28 Nov 2026: immigration and visa go-betweens
    name_patterns: ['\\bconsultants?\\s+in\\s+[A-Za-z]'],   // 28 Nov 2026: "... Consultants in Delhi"
    not_names: ['Visa'],   // 28 Nov 2026: Visa the payments company (alone, or with company or place words only) is never an agency

    title_patterns: ['\\b(?:at|for|with|join)\\s+(?:a|an)\\s+(?:(?:vc|pe)[- ])?(?:backed|funded|leading|fast[- ]growing|growing|global|top|well[- ]funded|series\\s+[a-e]|award[- ]winning|high[- ]growth|innovative|established)\\b[^,(]*',
      '\\bat\\s+(?:(?:vc|pe)[- ])?(?:backed|funded)\\b[^,(]*', '\\b(?:for|with)\\s+(?:our|a|an)\\s+client\\b'],
    text_patterns: ['\\b(?:our|my)\\s+client(?:\\s+is|\\s+are|,|\\s+(?:is\\s+)?(?:looking|seeking|hiring|searching|based))\\b', '\\bon\\s+behalf\\s+of\\s+(?:our|a|an|one of our)\\s+(?:\\w+\\s+){0,3}clients?\\b',
      '\\bwe\\s+are\\s+(?:exclusively\\s+)?(?:partnering|partnered|working)\\s+with\\s+(?:a|an)\\s+(?:\\w+\\s+){0,4}(?:company|business|scale-?up|start-?up|firm|organisation|organization|brand)\\b',
      '\\bwe\\s+are\\s+recruiting\\s+(?:for|on behalf of)\\s+(?:a|an|our)\\b']
  },
  // C3: never a contact (retail floor and store titles), and titles that pass for any role (a founder hires for everything)
  // 19 Nov 2026: a contact's LinkedIn subtitle with none of these words is a tagline, not a job title ("Let's talk about AI in
  // recruiting"): the role-first picker skips such a person, and a contact kept anyway gets Contact Check "Check: no job title shown"
  contact_title_words: ['analyst', 'manager', 'head', 'director', 'lead', 'leader', 'recruiter', 'sourcer', 'partner', 'founder', 'co-founder', 'ceo', 'cfo', 'coo', 'cto', 'cro', 'cmo',
    'vp', 'vice president', 'president', 'chief', 'officer', 'engineer', 'specialist', 'executive', 'coordinator', 'associate', 'consultant', 'owner', 'principal',
    'advisor', 'adviser', 'administrator', 'architect', 'scientist', 'developer', 'designer', 'strategist', 'controller', 'accountant', 'hrbp', 'generalist',
    'representative', 'supervisor', 'intern', 'evp', 'svp', 'avp', 'gm', 'md', 'managing', 'acquisition', 'talent', 'operations', 'ops', 'programme', 'program'],
  contact_exclude_titles: ['sales associate', 'boutique', 'store', 'stores', 'cashier', 'retail associate', 'shop', 'client advisor', 'sales advisor', 'floor manager', 'visual merchandiser'],
  contact_any_team: ['founder', 'co-founder', 'cofounder', 'ceo', 'chief executive'],
  // teams a role's contact may come from: the role's own team, plus these (sales leaders hire SDRs)
  contact_team_ok: { sales_development: ['new_business'], account_management: ['new_business'], analytics: ['strategy', 'revops'], revops: ['strategy'], strategy: ['analytics'] },
  // the team when the title names none: by track
  contact_team_by_track: { BA: 'analytics', GTM: 'revops', STRAT: 'strategy', SALES: 'new_business', PRODUCT: 'product' },
  // regions a contact's headline may name, and the markets each covers (Other roles: the label from remote_limited)
  contact_regions: [
    [['emea'], ['UAE', 'Saudi Arabia', 'Qatar', 'Oman', 'UK', 'Ireland', 'Netherlands', 'Pakistan', 'Remote']],
    [['mena', 'middle east', 'gcc', 'gulf', 'gcc region'], ['UAE', 'Saudi Arabia', 'Qatar', 'Oman', 'Pakistan', 'Remote']],
    [['europe', 'uk&i', 'uki', 'northern europe', 'north europe'], ['UK', 'Ireland', 'Netherlands', 'Remote']],
    [['benelux'], ['Netherlands']],
    [['dach', 'nordics', 'southern europe', 'south europe', 'iberia', 'france', 'italy', 'germany', 'cee'], []],
    [['amer', 'americas', 'north america', 'latam', 'na'], ['US', 'Canada', 'the Americas']],
    [['apac', 'asia pacific', 'anz', 'japan', 'apj'], ['Australia', 'New Zealand', 'APAC']]
  ],
  track_names: { BA: 'Business Analyst', GTM: 'GTM Engineer / RevOps', STRAT: 'Strategy & Operations', SALES: 'Sales / Account Management', PRODUCT: 'Product Management' },   // used in drafts
  // a title with any of these (whole words) is dropped from every track
  exclude_title_keywords: ['intern', 'internship', 'trainee', 'graduate program', 'graduate programme', 'graduate scheme', 'builders program', 'werkstudent',
                           'graduate training', 'graduate development', 'rotational program', 'rotational programme',
                           'vice president', 'vp', 'director', 'head of', 'principal', 'senior manager',
                           'customer success',   // customer success roles are not targeted (score-v10)
                           'forward deployed', 'deployment strategist', 'recruiter', 'talent acquisition', 'talent partner',   // score-v19
                           'grad', 'architect',   // score-v23: "Grad" = graduate programme; architect titles are not targeted
                           'leader', 'leaders'],   // score-v30: business development leader, team leader, practice leader: like head and director
  // score-v23: a title with "engineer" is dropped unless it is one of these (whole words, brackets and punctuation ignored)
  engineer_titles_ok: ['gtm engineer', 'go to market engineer', 'go to market gtm engineer', 'gtm go to market engineer', 'revops engineer', 'revenue operations engineer',
                       'associate solutions engineer', 'junior data engineer', 'associate data engineer', 'analytics engineer'],
  // score-v23: at a target whose Sector says consulting, tax, audit and assurance titles are not taken (off-track);
  // score-v28 (18 Nov pm): SAP, SOC, cyber/security and compliance/AML/KYC/regulatory titles too
  consulting_skip_words: ['tax', 'audit', 'assurance', 'sap', 'soc', 'cyber', 'cybersecurity', 'security', 'compliance', 'aml', 'kyc', 'regulatory', 'grc', 'governance, risk', 'risk and compliance'],   // 27 Nov pm2: GRC titles
  // score-v19: a title with "product" never takes GTM through these AI words alone; it goes to PRODUCT or nothing
  gtm_ai_words: ['ai automation', 'ai operations', 'ai implementation', 'ai solutions', 'ai agent', 'ai agents', 'agentic', 'workflow automation', 'ai deployment', 'ai adoption', 'ai enablement'],
  // Google results that are a search or listing page, not one posting: ignored (title or link)
  listing_page_patterns: ['\\bjobs\\s+(in|at|for|near)\\b', '\\bjobs\\s*(\\(|$)', '^\\s*careers?\\s*(at\\b|[|–-]|$)', '\\bcareers\\s*(page)?\\s*$', '^\\s*\\d[\\d,]*\\+?\\s.*\\b(jobs|vacancies|openings)\\b',
                          '\\b\\d+\\s+(vacancies|openings|open positions)\\b', '\\bjob vacancies\\b', '\\bjobs and careers\\b'],
  listing_link_patterns: ['/q-[^/]*-jobs\\.html', '-jobs-in-', '/jobs-in/', '/jobs/search', '/jobs\\?', '/search\\?', '/browse'],
  // ...but a link with a job ID in it is one posting (NaukriGulf's "...-jobs-in-dubai-...-jid-123456")
  listing_link_job_id: '(jid-|[-_/=])\\d{5,}',
  // ...unless the title also has one of these (APM programmes are kept even when called a program or programme)
  exclude_title_exceptions: ['associate product manager', 'apm'],

  // --- Eligibility blockers (keyword rules; these skip without an LLM call)
  eligibility_rules: {
    nationals_only: [
      '(uae|emirati|saudi|qatari|kuwaiti|omani|bahraini)\\s+nationals?\\s+only',
      'only\\s+(open\\s+to\\s+)?(uae|emirati|saudi|qatari)\\s+nationals?',
      '(emirati|saudi|qatari|omani)\\s+national(s|ity)?\\s+(is\\s+)?(required|mandatory)',
      'only\\s+(open\\s+to\\s+)?omani\\s+nationals?',
      '(emiratisation|emiratization|saudization|saudisation|qatarization|qatarisation|omanisation|omanization)\\s+(role|position|programme|program|opportunity)',
      'nationals\\s+only',
      // C3: a title that names the nationality ("Assistant Manager (UAE National)", "SQL Analyst (Saudi National)")
      '\\(\\s*(uae|emirati|saudi|qatari|kuwaiti|omani|bahraini)\\s+nationals?\\s*\\)',
      '\\bfor\\s+(uae|emirati|saudi|qatari|omani)\\s+nationals\\b'
    ],
    no_sponsorship: [
      '(no|not|unable\\s+to|cannot|can\'t|do\\s+not|don\'t|will\\s+not|won\'t)\\s+(offer\\s+|provide\\s+|support\\s+)?(visa\\s+)?sponsor',
      'without\\s+(the\\s+need\\s+for\\s+)?(visa\\s+)?sponsorship',
      'must\\s+(already\\s+)?(have|hold)\\s+(the\\s+|a\\s+)?(full\\s+)?(right|authori[sz]ation|permit)\\s+to\\s+work',
      '(existing|valid|current)\\s+right\\s+to\\s+work'
    ]
  },

  // --- Fit rubric (the model gives points per criterion; code sums them). track_match and seniority_fit are
  //     decided in code (score-v6): the title's track keywords above, and the title level or the years asked.
  //     skills_overlap and domain_relevance are the model's, guided per track by track_scoring below (score-v7).
  rubric: [
    { key: 'track_match',      max: 30, guide: 'The role is one of the target tracks (Business Analyst; GTM Engineer / RevOps / Sales Ops; Strategy & Operations / Founder\'s Office; Sales / Account Management; Product Management) and its stated core work matches.' },
    { key: 'seniority_fit',    max: 25, guide: 'Stated years or title level fits about 3 years of experience plus a 2026 MSc. Full points if the stated requirement is 1 to 3 years, or no years are stated and the title is analyst, associate, executive, specialist, representative, a sales title or an associate or junior product title. 10 for a senior title, or a product manager title, with no years stated. Zero if neither years nor level is stated.' },
    { key: 'skills_overlap',   max: 25, guide: 'Share of the skills the posting asks for that the candidate profile shows. Count the stated requirements and the skills its main duties call for (for example negotiation, account planning or stakeholder work), not only a list of tools. Use the TRACK GUIDANCE for which profile facts count for this posting\'s track. Pro-rate. Zero only if the posting states neither requirements nor duties.' },
    { key: 'domain_relevance', max: 20, guide: 'The posting states a business context that fits the candidate\'s background for its track (see the TRACK GUIDANCE).' }
  ],
  // which parts of the profile count as matching skills and domain, per track (shown to the model per posting).
  // Name kinds of experience, not facts: the facts come only from the profile.
  track_scoring: {
    BA:      { skills: 'SQL, Python, Power BI, Tableau, advanced Excel, forecasting and pipeline reporting, requirements gathering, process mapping, stakeholder management', domain: 'B2B, SaaS, fintech, data or analytics' },
    GTM:     { skills: 'CRM work (HubSpot, Salesforce), pipeline reporting and forecasting, lead generation, sales and workflow automation (n8n, LLM APIs, Hunter, Serper), the full SaaS sales cycle', domain: 'B2B SaaS, revenue or sales operations, go-to-market' },
    STRAT:   { skills: 'market sizing, competitor and market analysis, ROI-led proposals, process mapping, stakeholder and C-suite work, building and running the n8n agent', domain: 'tech, start-up or scale-up, B2B' },
    SALES:   { skills: 'B2B account management, the full sales cycle, new business won, CRM (HubSpot, Salesforce), C-suite and senior client work, revenue and conversion results, pipeline management and forecasting, relationship management and negotiation', domain: 'B2B sales, SaaS or tech, fintech, marketplaces, merchant or partner accounts' },
    PRODUCT: { skills: 'data analysis (SQL, Python, Power BI), requirements gathering, process mapping, market sizing, stakeholder work, building and shipping the n8n agent, customer and market insight from sales work', domain: 'tech products, SaaS, fintech, marketplaces or data' }
  },

  // --- Persona ladder: who to look for, per track, in order
  persona_ladder: {
    BA:    { hiring_manager: ['Head of Analytics', 'Analytics Manager', 'Head of Data', 'BI Manager', 'Insights Manager'], team_lead: ['Analytics Lead', 'Lead Data Analyst', 'BI Lead'], recruiter: ['Talent Acquisition', 'Recruiter', 'Talent Partner'] },
    GTM:   { hiring_manager: ['Head of Revenue Operations', 'RevOps Manager', 'Head of Sales Operations', 'Head of Growth'], team_lead: ['RevOps Lead', 'Sales Operations Lead', 'GTM Lead'], recruiter: ['Talent Acquisition', 'Recruiter', 'Talent Partner'] },
    STRAT: { hiring_manager: ['Chief of Staff', 'Head of Strategy', 'Head of Business Operations', 'COO'], team_lead: ['Strategy Lead', 'Business Operations Lead', 'Strategy Manager'], recruiter: ['Talent Acquisition', 'Recruiter', 'Talent Partner'] },
    PRODUCT: { hiring_manager: ['Head of Product', 'Group Product Manager', 'Director of Product', 'VP Product'], team_lead: ['Senior Product Manager', 'Lead Product Manager', 'Product Lead'], recruiter: ['Talent Acquisition', 'Recruiter', 'Talent Partner'] },
    SALES: { hiring_manager: ['Head of Sales', 'Sales Manager', 'Head of Account Management', 'Head of Business Development'], team_lead: ['Sales Team Lead', 'Account Management Lead', 'SDR Manager'], recruiter: ['Talent Acquisition', 'Recruiter', 'Talent Partner'] },
    founder: ['Founder', 'Co-Founder', 'CEO']   // used only for Target Companies rows with Startup = Y
  },
  // Search 1 covers the first group; only if it finds nobody plausible, search 2 runs once.
  ladder_search_groups: [['hiring_manager', 'team_lead'], ['recruiter', 'founder']],
  contact_check_pass: ['Verified', 'Likely'],  // contact_check prefixes that allow the email channel

  // --- People named in the posting ("Your recruiter: Jane Doe", or a linkedin.com/in link in the text)
  //     are searched and checked like a Contact's LinkedIn you paste yourself.
  read_posting_contacts: true,
  // Read LinkedIn job pages logged out (no account, no cookies): full description, posting age and the
  // "job poster" box. A few pages a day. If LinkedIn shows a sign-in wall, Google's copy is used instead.
  read_linkedin_pages: true,
  posting_contact_patterns: [
    '(?:your|the|our)?\\s*(?:recruiter|recruiting partner|talent (?:acquisition )?(?:partner|specialist|lead|manager|advisor)|hiring manager|point of contact|contact person)\\s*(?:for this role)?\\s*(?:is|:|-|–)\\s*([A-Z][\\p{L}\\u0027\\u2019-]+(?:\\s+[A-Z][\\p{L}\\u0027\\u2019-]+){1,2})',
    '(?:reach out to|questions\\?? contact|please contact|report(?:s|ing)? (?:directly )?to)\\s+([A-Z][\\p{L}\\u0027\\u2019-]+\\s+[A-Z][\\p{L}\\u0027\\u2019-]+(?:\\s+[A-Z][\\p{L}\\u0027\\u2019-]+)?)'
  ],
  posting_contact_stopwords: ['us', 'our team', 'human resources', 'talent acquisition', 'the team', 'hr team', 'people team', 'head of', 'the hiring', 'chief', 'vice president', 'director', 'manager', 'team', 'department'],

  // --- Hunter fallback: a Tier A role where Google found nobody. Free Email Count first; only if Hunter
  //     knows people in the right departments, a Domain Search (about 1 credit per person returned).
  //     Tier A contact lookups come first: it runs only if 2 credits of today's Hunter budget are left after them.
  //     Each person is then checked on Google like any other contact.
  hunter_domain_search: {
    enabled: true,
    daily_cap: 1,                 // roles per run
    limit: 2,                     // people per search (credits)
    departments: { BA: 'hr,it,finance,operations,management', GTM: 'hr,sales,operations,marketing,management', STRAT: 'hr,executive,management,operations', SALES: 'hr,sales,management', PRODUCT: 'hr,management,it,executive' }
  },

  // --- Discovery: a daily keyword search per market across job boards (through Google, via Serper).
  //     New roles go through the same filters and gates as your Target Companies. Serper's free allowance is
  //     a one-time 2,500 searches; these use about 10 a day.
  discovery: {
    enabled: true,
    max_companies_per_run: 3,     // new companies taken from discovery each run (within daily_company_cap; your own companies come first on a tie)
    recency: 'qdr:m',             // Google results from the past month; the board's own posting date then decides freshness (freshness_days)
    results_per_search: 10,
    // score-v10: code decides what is one posting. A board link with a job ID is one; so is a link matching one of these
    // (other job sites). For any other link, the model's answer decides.
    posting_link_patterns: ['naukrigulf\\.com/.*-jid-\\d+', 'gulftalent\\.com/.*/jobs/[a-z0-9-]+-\\d+', 'bayt\\.com/.*/job/[a-z0-9-]+-\\d+', 'indeed\\.com/(viewjob|rc/clk)|[?&]jk=',
                            'welcometothejungle\\.com/.+/jobs/[a-z0-9_-]+', 'otta\\.com/jobs/[a-z0-9-]+', 'gtmepulse\\.com/jobs/[a-z0-9-]+', 'getcargo\\.ai/jobs/[a-z0-9-]+'],
    // names job sites show for a hidden employer: such a result is not added (Holds say so)
    placeholder_companies: ['global corporation', 'confidential', 'confidential company', 'leading company', 'a leading company', 'reputable company', 'well known company',
                            'top company', 'our client', 'a client', 'mnc', 'multinational company', 'private company', 'undisclosed', 'hiring company', 'company confidential', 'anonymous'],
    // score-v23: job aggregators and staffing feeds are not employers: their roles are not added (discovery and job sources)
    aggregators: ['jobgether', 'jooble', 'lensa', 'jobleads', 'talent.com', 'ziprecruiter', 'careerjet', 'jobs via dice', 'dice', 'hiring cafe', 'hiringcafe',
                  'remote rocketship', 'jobright', 'jobright.ai', 'efinancialcareers', 'whatjobs', 'adzuna', 'simplyhired', 'glassdoor', 'indeed', 'bayt', 'gulftalent', 'naukrigulf'],
    // tilt each search towards tech companies (same number of searches): these words are added as one OR group,
    // as many as fit within Google's 32-word query limit. [] turns it off.
    tech_tilt_words: ['AI-native', 'SaaS', 'fintech', 'tech', 'AI', 'payments'],   // score-v18: AI-native first
    // the public job boards the agent reads: a role found there is read again from the board itself (date, text)
    ats_sites: ['job-boards.greenhouse.io', 'boards.greenhouse.io', 'jobs.ashbyhq.com', 'jobs.lever.co', 'apply.workable.com'],
    // boards: 'ATS' = the ats_sites above. LinkedIn is not searched; LinkedIn job pages are read only from your own Job Links.
    // score-v16 (14 Nov): GTM titles first (GTM Engineer, RevOps, Sales Ops), then BA (with Data Analyst) and Strategy.
    // Still 9 searches (one per board group); every query stays within Google's 32 words.
    // score-v17: when a query is over max_query_words, titles are cut in this order (a title that starts with each);
    // GTM Engineer and Revenue Operations are never cut. Then the tech words are added where they fit.
    cut_order: ['Data Analyst', 'Strategy', 'Business Analyst'],
    // score-v23: a search's board groups run on weekly_day only (0 = Sunday ... 1 = Monday), except the groups listed in its
    // `daily` (their positions in `boards`, from 0), which run every day: the Gulf boards, the GTM boards and Oman
    weekly_day: 1,
    searches: [
      { market: 'UAE', location: 'Dubai OR "Abu Dhabi" OR UAE', keywords: ['GTM Engineer', 'Revenue Operations', 'Sales Operations', 'Business Analyst', 'Data Analyst', 'Strategy Associate'],
        boards: ['ATS', ['bayt.com', 'gulftalent.com', 'naukrigulf.com', 'ae.indeed.com']], daily: [1] },
      { market: 'Saudi Arabia', location: 'Riyadh OR "Saudi Arabia"', keywords: ['GTM Engineer', 'Revenue Operations', 'Sales Operations', 'Business Analyst', 'Data Analyst', 'Strategy Associate'],
        boards: ['ATS', ['bayt.com', 'gulftalent.com', 'naukrigulf.com']], daily: [1] },
      { market: 'Remote', location: 'remote', keywords: ['GTM Engineer', 'Go-to-Market Engineer', 'RevOps Analyst', 'Revenue Operations', 'Sales Operations', 'Business Analyst', 'Data Analyst'],
        boards: ['ATS', ['gtmepulse.com/jobs', 'getcargo.ai/jobs']], daily: [1] },
      { market: 'Ireland', location: 'Ireland OR Dublin OR Netherlands OR Amsterdam', keywords: ['GTM Engineer', 'Revenue Operations', 'Sales Operations', 'Business Analyst', 'Data Analyst'],
        boards: ['ATS'] },
      { market: 'Qatar', location: 'Doha OR Qatar', keywords: ['GTM Engineer', 'Revenue Operations', 'Sales Operations', 'Business Analyst', 'Data Analyst'],
        boards: ['ATS'] },
      // score-v18: Oman, one search over the job boards plus Bayt and GulfTalent (both list Oman roles)
      { market: 'Oman', location: 'Muscat OR Oman', keywords: ['GTM Engineer', 'Revenue Operations', 'Sales Operations', 'Business Analyst', 'Data Analyst', 'Strategy Associate'],
        boards: [['job-boards.greenhouse.io', 'boards.greenhouse.io', 'jobs.ashbyhq.com', 'jobs.lever.co', 'apply.workable.com', 'bayt.com', 'gulftalent.com']], daily: [0] },
      { market: 'UK', location: 'London OR "United Kingdom" OR UK', keywords: ['GTM Engineer', 'Go-to-Market Engineer', 'Revenue Operations', 'Sales Operations', 'Business Analyst', 'Data Analyst'],
        boards: ['ATS'] },
      { market: 'UK', location: 'London OR "United Kingdom" OR UK', keywords: ['GTM Engineer', 'Revenue Operations', 'Business Analyst', 'Data Analyst', 'Strategy Associate', 'Strategy & Operations'],
        boards: [['welcometothejungle.com', 'app.otta.com']] },
      // score-v17: entry-level product roles in the UK, the UAE and remote
      { market: 'UK', location: 'London OR UK OR Dubai OR UAE OR remote', keywords: ['Associate Product Manager', 'Product Analyst', 'APM'],
        boards: ['ATS'] }
    ]
  },

  // --- More job sources (Batch C, score-v21). Each run, before discovery: your job-alert emails (Outlook), Apify's LinkedIn and
  //     Indeed scrapers (Free plan, with a hard monthly stop), JSearch (two requests a day at most) and LinkedIn's public job
  //     search, read logged out. Every role found goes through the same rules as discovery: tracks, markets, freshness, the
  //     UK sponsor check and the company caps. Counters and the emails already used live in sources_state.json (files_dir).
  sources: {
    enabled: true,
    max_postings: 80,             // roles passed on to Intake per run after every filter, newest first
    waiting_max: 300,             // C3: roles kept in the waiting list (not scored today, or past max_postings); each comes back while within freshness_days
    // Role-first (score-v22): each role is checked on its own (track, title rules, SDR/BDR, senior, market, freshness, US
    // residence, the UK sponsor check, the company's active role), ranked like Pipeline rows, and the best max_scored are scored
    // from their own text (no board or Google job search). New companies are added as Researched, outside the discovery cap.
    // The rest wait in Holds ("Not scored today") and come back on later runs while within freshness_days.
    // Contacts: the LinkedIn job poster first (free); a Tier A role with no poster gets one Google (Serper) contact search, at
    // most contact_serper_cap a run; Tier B roles get no contact search (and no Hunter lookup).
    // reserve (score-v23): the next roles with their text, scored in place of a chosen role that drops out before scoring
    // recruiter_fallback (score-v23): the contact search also asks for recruiters; one is the contact only when no one in the team qualifies
    role_first: { enabled: true, max_scored: 18, contact_serper_cap: 10, reserve: 5, recruiter_fallback: true },
    alerts: {
      enabled: true,
      folder_id: '',              // your Outlook "Job Alerts" folder (private/configure_workflow.mjs fills it); the search covers every folder too
      days: 3,                    // emails read back this many days; each email is used once (its ID is kept for 14 days)
      max_emails: 60,             // emails read per run, newest first
      // each site's alert sender and the shape of its job links. from_domain (score-v23): any sender at that domain counts
      // (Bayt sends from several addresses); it is searched with Outlook's search instead of an exact sender
      senders: [
        { name: 'LinkedIn', from: 'jobalerts-noreply@linkedin.com', link: 'linkedin\\.com/(?:comm/)?jobs/view/(?:[^/?#]*-)?\\d{6,}' },
        { name: 'Indeed', from: 'donotreply@jobalert.indeed.com', link: 'indeed\\.com/(?:rc/clk|viewjob|pagead/clk)[^"\\s]*[?&]jk=[a-f0-9]{8,}' },
        { name: 'GulfTalent', from: 'jobs@gulftalent.com', link: 'gulftalent\\.com/[a-z-]+/jobs/[a-z0-9-]+-\\d{4,}' },
        { name: 'Naukrigulf', from: 'info@naukrigulf.com', link: 'naukrigulf\\.com/[^"\\s]*-jid-\\d+' },
        { name: 'Bayt', from: '', from_domain: 'bayt.com', link: 'bayt\\.com/[a-z-]+/(?:[a-z-]+/)?jobs?/[a-z0-9-]+-\\d{5,}' }
      ],
      max_pages: 30,              // job pages read per run on Bayt, Naukrigulf, GulfTalent and Indeed (a block stops that site for the run)
    },
    // LinkedIn read logged out: public pages only, an honest User-Agent, irregular pauses, never a sign-in or a cookie. The first
    // sign-in wall, CAPTCHA or error stops LinkedIn for the day, with no retry.
    linkedin: {
      search: true,               // the daily public job search (past 24 hours, top titles per market)
      search_pages: 12,           // search page loads a day
      min_gap_min: 15,            // 21 Nov 2026: no LinkedIn page within this many minutes of this Mac's last LinkedIn request (a Run Now soon after the morning run skips LinkedIn)
      skip_search_apify: 100,     // 28 Nov 2026: no LinkedIn search on a run where Apify's LinkedIn search already returned this many roles (0 = off)
      block_days: 2,              // 28 Nov 2026: no LinkedIn search on a day after LinkedIn blocked its first request this many days running (0 = off)
      job_pages: 20,              // job pages read a day (roles no source has a description for), best-ranked roles first
      pause_s: [4, 11],           // a random pause between two LinkedIn pages
      searches: [
        { market: 'UAE', location: 'United Arab Emirates', titles: ['GTM Engineer', 'Revenue Operations', 'Sales Operations', 'Business Analyst', 'Strategy Analyst', 'Account Manager'] },
        { market: 'Saudi Arabia', location: 'Saudi Arabia', titles: ['GTM Engineer', 'Revenue Operations', 'Sales Operations', 'Business Analyst', 'Strategy Analyst', 'Account Manager'] },
        { market: 'UK', location: 'United Kingdom', titles: ['GTM Engineer', 'Revenue Operations', 'Business Analyst', 'Strategy Analyst', 'Account Executive'] },
        { market: 'Ireland', location: 'Ireland', titles: ['GTM Engineer', 'Revenue Operations', 'Business Analyst', 'Data Analyst'] },
        { market: 'Qatar', location: 'Qatar', titles: ['Revenue Operations', 'Sales Operations', 'Business Analyst', 'Data Analyst'] },
        { market: 'Oman', location: 'Oman', titles: ['Sales Operations', 'Business Analyst', 'Data Analyst'] },
        { market: 'Netherlands', location: 'Netherlands', titles: ['GTM Engineer', 'Revenue Operations', 'Business Analyst'] },
        { market: 'Pakistan', location: 'Pakistan', titles: ['GTM Engineer', 'Revenue Operations', 'Business Analyst', 'Data Analyst'] }
      ]
    },
    // Apify (Free plan: $5 a month, no card; the month runs from the 15th). The month's usage is read from Apify before each run.
    apify: {
      enabled: true,
      stop_usd: 4.50,             // every Apify run stops when the month's usage reaches this
      // spend a month per job, spread evenly over the month (a day may use what earlier days left)
      // linkedin_details $1.50 (16 Nov 2026): about 10 chosen roles a day at $0.004; stop_usd still caps the month's total
      // score-v31 (19 Nov 2026, approved by Muiz 18 Nov): company_search $0.80 taken from linkedin_details' unused share (it used
      // $0.09 in the cycle's first 5 days, about $0.55 a month); linkedin_search and indeed unchanged
      budgets: { linkedin_search: 2.50, linkedin_details: 0.70, company_search: 0.80, indeed: 1.00 },
      // LinkedIn company search (8b, trial): one alfalfa run a day over your "Google only" targets (Careers Platform), the company
      // names as keywords per market, past 24 hours, titles on your tracks; only roles whose company is one of those targets are kept.
      // Its spend is counted from the jobs it returns (est_usd_per_job), so it never comes out of linkedin_search's share.
      // score-v32 (19 Nov eve): also targets whose last careers check failed; dream and Tier A targets first, at most max_names
      company_search: { enabled: true, max_jobs: 60, hours: 24, names_per_url: 10, max_names: 60 },
      // LinkedIn search (alfalfa; curious_coder when alfalfa fails twice in a row): your 20 alerts, past 24 hours, titles on your tracks
      linkedin: { actor: 'alfalfa~linkedin-jobs-scraper', actor_id: 'e98XAu5rphu6by5Kh', max_jobs: 250, hours: 24, est_usd_per_job: 0.0003,
        fallback: 'curious_coder~linkedin-jobs-scraper', fallback_id: 'hKByXkMQaC5Qt9UMN', fallback_max: 100, fallback_usd_per_job: 0.002 },
      // LinkedIn job details: only for the roles chosen for scoring (role_first) that still have no description
      details: { actor: 'blueskyscraper~linkedin-job-details-scraper', actor_id: 'qpRFnUn4i1fZdbWpe', max_per_run: 10, est_usd_per_job: 0.004 },
      // Indeed (blackfalcondata): 3 days back, only postings it has not returned before (incremental), one country a run in turn
      // C3 (17 Nov 2026): a run really costs about $0.033 (16 Nov: $0.030-0.036), so $1.00 a month pays for about one a day;
      // UK, UAE and Saudi Arabia in turn, each covered every day by the 3-day window
      indeed: { actor: 'blackfalcondata~indeed-scraper', actor_id: 'CKxgUm9mncVkLYoP7', countries_per_run: 1, days: 3, max_results: 60, est_usd_per_run: 0.033,
        countries: { UK: 'UK', UAE: 'AE', 'Saudi Arabia': 'SA' },
        queries: ['revenue operations', 'sales operations', 'crm analyst', 'business analyst', 'data analyst', 'strategy analyst', 'account manager', 'account executive'],
        // misceres, for the UK and the UAE only, when blackfalcondata returns nothing there two runs in a row (Dashboard says so)
        fallback: 'misceres~indeed-scraper', fallback_id: 'hMvNSpz3JnHgl5jkh', fallback_countries: { UK: 'GB', UAE: 'AE' }, fallback_max_day: 10, fallback_usd_per_job: 0.006 },
      // your 20 LinkedIn job alerts. f_E: 2 = Entry level, 4 = Mid-Senior level
      searches: [
        { name: 'G13', markets: ['UAE', 'Saudi Arabia', 'UK'], f_E: [2, 4], titles: ['GTM Engineer', 'Revenue Operations', 'RevOps', 'Sales Operations', 'CRM Analyst', 'Deal Desk', 'Revenue Analyst',
          'Marketing Operations', 'AI Automation', 'AI Operations', 'Workflow Automation', 'GTM Systems', 'Revenue Systems'] },
        { name: 'G9', markets: ['European Union', 'Qatar', 'Netherlands', 'Oman', 'Pakistan', 'Ireland'], f_E: [2, 4], titles: ['GTM Engineer', 'Revenue Operations', 'RevOps', 'Sales Operations',
          'CRM Analyst', 'Deal Desk', 'Revenue Analyst', 'Marketing Operations', 'AI Automation'] },
        { name: 'B15', markets: ['UAE', 'Saudi Arabia', 'UK'], f_E: [2], titles: ['Business Analyst', 'Data Analyst', 'Commercial Analyst', 'Pricing Analyst', 'Strategy Analyst', 'Strategy Associate',
          'Business Operations', 'Associate Consultant', 'Product Analyst', 'Associate Product Manager', 'Consulting Analyst', 'Advisory Analyst', 'Transformation Analyst',
          'Business Systems Analyst', 'Financial Analyst'] },
        { name: 'B10', markets: ['Ireland', 'Qatar', 'Oman', 'Netherlands', 'Pakistan'], f_E: [2], titles: ['Business Analyst', 'Data Analyst', 'Commercial Analyst', 'Pricing Analyst',
          'Strategy Analyst', 'Strategy Associate', 'Business Operations', 'Associate Consultant', 'Product Analyst', 'Associate Product Manager'] },
        { name: 'Sales4', markets: ['UAE', 'Saudi Arabia'], f_E: [2, 4], titles: ['Account Manager', 'Account Executive', 'Key Account Manager', 'Business Development Manager'] },
        { name: 'Sales2', markets: ['UK'], f_E: [2, 4], titles: ['Account Executive', 'Account Manager'] }
      ],
      // LinkedIn's names for your markets in a search link
      locations: { UAE: 'United Arab Emirates', 'Saudi Arabia': 'Saudi Arabia', UK: 'United Kingdom', Ireland: 'Ireland', Qatar: 'Qatar', Oman: 'Oman', Netherlands: 'Netherlands',
        Pakistan: 'Pakistan', 'European Union': 'European Union' }
    },
    // JSearch (RapidAPI Basic plan: 200 requests a month, a hard limit; it resets on reset_day). Its dates are never trusted:
    // each role's own page is read for its posting date.
    jsearch: {
      enabled: true,
      per_day: 2,                 // one UK search and one Gulf search a day
      month_cap: 190,             // no request once this many were made this month (a margin under 200)
      reset_day: 15,
      searches: [
        { market: 'UK', country: 'gb', titles: ['revenue operations', 'business analyst', 'gtm engineer', 'sales operations', 'strategy analyst', 'crm analyst'] },
        { market: 'Gulf', country: ['ae', 'sa', 'qa'], titles: ['revenue operations', 'business analyst', 'sales operations', 'data analyst', 'strategy analyst', 'account manager'] }
      ]
    },
    // "source broken: <name>" (Holds and the Dashboard) when a source that normally finds roles returns none this many runs in a row
    health: { zero_runs: 2, busy_min: 3, weekly: ['Naukrigulf alerts'], weekly_days: 8 }   // weekly sources: broken only after weekly_days with no roles (19 Nov 2026)
  },

  // --- Outreach templates (your playbook): the model follows the one for the contact's type and replaces the
  //     bracketed parts using only the profile and the posting. Rules: one specific line about them, one proof
  //     point, one small ask. The ask comes from the A/B test below.
  outreach_templates: {
    hiring_manager: "Hi [Name], I've applied for the [Role] on your team. I spent 3 years on B2B sales analysis at Example Data Co, where my forecasts supported 25% revenue growth, and I built an n8n research agent. [Ask]",
    recruiter: "Hi [Name], I'm looking at [Track] roles in [Market]. Background: 3 years B2B sales and pipeline analytics, MSc Business Analytics, SQL, Power BI, HubSpot, n8n. Available to start immediately. [Ask]"
  },
  // --- Template fallback: when the model's note stays over the limit, code writes it as
  //     "Hi [Name], I applied for the [Role] role at [Company]." + the model's personal line (dropped if it does not fit) +
  //     the proof point for the role's track + the ask. Write each proof point in your profile's own words and
  //     keep its numbers exactly as in the profile, in digits or words ("three" counts as 3); a number
  //     not in the profile stops the configure step and the tests. Each track has its own (take them from its master CV).
  fallback_proof: {
    BA: 'At Example Data Co my forecasts supported 1,000+ leads.',
    GTM: 'At Example Data Co I contributed to 25% revenue growth in B2B sales.',
    STRAT: 'I built an open-source n8n research and outreach agent.',
    SALES: 'At Example Exports I brought in $100k revenue across 200+ clients.',
    PRODUCT: 'I built an open-source n8n research and outreach agent from a manual research process.'
  },
  // --- Holds archive (score-v23). Once a week, on live runs, at the end of the run: Holds rows older than keep_days are saved to
  //     holds_archive_<date>_<run>.csv in sponsor_check.files_dir, then removed from the Holds table (nothing is removed if the
  //     file could not be saved). Kept whatever their age: the keep_stages rows (the agent reads them) and alumni rows up to
  //     alumni_days. weekly_day: 0 = Sunday ... 6 = Saturday (1 = Monday). One Holds row "(holds archive)" says what moved.
  holds_archive: { enabled: true, weekly_day: 1, keep_days: 14, alumni_days: 30, keep_stages: ['auto-fill', 'runs'], max_rows: 1000 },
  // --- Follow-up drafts (C1). A sent Outreach row that is not finished gets a follow-up draft in Follow-up (draft), after_days
  //     after Date Sent, once. Finished: Replied? Yes, any Outcome, Notes saying "Not sending", or its Pipeline row closed.
  //     Code fills [Name], [Role], [Proof] (the role's track proof point) and [Ask]; nothing is ever sent.
  follow_up: {
    enabled: true,
    after_days: 7,
    template: "Hi [Name], following up on my note about the [Role] role. [Proof] [Ask]",
    template_no_role: "Hi [Name], following up on my earlier note. [Proof] [Ask]",   // a row with no Linked Pipeline ID
    ask: 'Would a short call next week work for you?'
  },
  // --- Alumni contacts (C3). For a company with a Tier A role this run, one Google search (Serper) for people from your
  //     university at that company: at most max_per_run searches a run, and once per company every every_days. A person
  //     counts only when the result names one of the role's schools AND the company, and shows them in the role's market
  //     (Remote and Other are not checked). The note is written from template (Type = Alumni); nothing is ever sent. A search
  //     that finds no one goes to Holds (stage "alumni") with a link to the school's LinkedIn alumni page, and the LinkedIn
  //     Queue lists it under "Find alumni" so you can look yourself. Uses no Hunter credits.
  alumni: {
    enabled: true,
    // One entry per school. name: used in the note. match: the names a search result may use. not: other universities
    // with a similar name, which never count. markets: the role markets the school is searched for ([] = every market).
    // alumni_page: the school's LinkedIn alumni page ('' if you don't have it). All of a market's schools share one search.
    schools: [
      { name: 'Example University', match: ['Example University', 'University of Example'], not: ['Example Metropolitan University'], markets: [],
        alumni_page: 'https://www.linkedin.com/school/example-university/people/' },
      { name: 'Example Business School', match: ['Example Business School', 'EBS'], not: [], markets: ['UAE', 'Saudi Arabia', 'Qatar', 'Oman', 'Pakistan'], alumni_page: '' }
    ],
    max_per_run: 2,
    every_days: 30,
    template: "Hi [Name], I'm a fellow [School] graduate and I've applied for the [Role] role at [Company]. [Proof] Would you be open to a short chat about the team?",
    template_short: "Hi [Name], I'm a fellow [School] graduate and I've applied for the [Role] role at [Company]. Would you be open to a short chat about the team?"
  },
  // --- A/B test of the ask, per template (the variant is fixed per company for the whole round).
  //     1 = the playbook's ask; 2 = the alternative being tested (written to Outreach as Ask Variant 1 or 2).
  //     Change test_round when you change an ask.
  ab_test: {
    test_round: '2026-11-r1',
    asks: {
      hiring_manager: { 1: 'Would you be open to a 10-minute call this week?', 2: 'Could I send you my CV directly?' },
      recruiter: { 1: "Happy to send a CV if you're working on anything similar.", 2: 'Are you working on any roles like this that I could be considered for?' }
    }
  },
  // LinkedIn allows 300 characters in a note; the model is asked for 270 so it lands under 300 the first time.
  // Still over: up to shorten_requests requests to shorten it; still over after those: built from the template.
  limits: { linkedin_note_max_chars: 300, linkedin_note_target_chars: 270, shorten_requests: 2, email_max_words: 120 },
  // Auto-fill: one Google search per company with an empty Website Domain or Careers Page (researched this run,
  // once per company). Confirmed values are written with "filled by agent: check" in Notes; the rest go to Holds.
  autofill: { enabled: true, max_per_run: 5 },
  // InMail: for these tiers, when there is no verified email, a short InMail is drafted into Email / InMail (draft) too
  inmail: { tiers: ['A'], subject_max_chars: 200, body_words: 120, body_max_chars: 1900, body_target_chars: 1700 },
  // Money in drafts (outreach-v16, 18 Nov 2026): the role's market currency, by fixed figures only. `currency` names each
  // market's currency; `currency_figures` gives, for each US-dollar figure in your profile, its fixed figure in each currency
  // (filled from your private profile by private/configure_workflow.mjs; the one below is an example). Any other figure,
  // and Remote, Other or unlisted markets, stay in US dollars. Nothing is converted at a rate.
  currency: { 'UAE': 'AED', 'Qatar': 'QAR', 'Saudi Arabia': 'SAR', 'Oman': 'OMR', 'UK': 'GBP', 'Ireland': 'EUR', 'Netherlands': 'EUR', 'Pakistan': 'PKR' },
  currency_figures: {
    '$100k': { AED: 'AED 367k', QAR: 'QAR 364k', SAR: 'SAR 375k', OMR: 'OMR 38k', GBP: '£76k', EUR: '€91k', PKR: 'PKR 28M' }
  },

  // --- Your profile. Scoring and drafts may use ONLY these facts.
  //     The shipped text is a fictional example: replace it with your own.
  profile: [
    'MSc Business Analytics, Example University (Distinction, 2026).',
    '3 years B2B sales and account management: Example Data Co (25% revenue growth; supported 1,000+ leads with forecasts), Example Exports ($100k revenue, 200+ clients).',
    'Skills: SQL, Python, Power BI, Tableau, Excel, HubSpot, n8n, LLM APIs.',
    'Built an open-source n8n research and outreach agent.',
    'Based in Example City; open to relocating to the UAE or Saudi Arabia, or working remotely. Available to start immediately.'
  ].join('\n'),
  sender_first_name: 'Alex',
  // outreach-v17: employer and school names a draft may use, spelt as in the profile (a near miss is put right). Filled privately.
  profile_names: ['Example Corp', 'Example University'],
  // outreach-v7: drafts mention relocation only for roles in these markets (the profile line that says so is left out
  // of every other draft); a draft names the market like this ("roles in the Netherlands")
  relocation_markets: ['UAE', 'Saudi Arabia'],
  market_phrases: { Oman: 'Oman', UAE: 'the UAE', UK: 'the UK', Netherlands: 'the Netherlands', Remote: 'remote roles', Other: 'remote roles' },

  // --- Careers sites (score-v20): company job systems read directly, free, with no login, key or bot-check workaround.
  // Target Companies' Careers Platform and Careers Board columns name the system (Careers Platform "Google only" = searched
  // through Google as before). A site that blocks the agent or shows a bot check is left for that run, with a Holds note.
  careers_sites: {
    enabled: true,
    page_size: 20,        // postings per request (small pages)
    max_pages: 5,         // requests per country per site, per check
    max_details: 10,      // job pages read per company in research (titles on your tracks first)
    list_pages: 15,          // a listing page of a group site (Careers Board with a path): pages read at most
    first_seen_keep_days: 90, // a careers site with no posting dates: how long the daily check remembers the day it first saw each posting
    board_check_details: 4,   // job pages read per site in the daily board check (new titles on your tracks with no date in the list)
    own_site_links: 400,  // job links taken from an own site's sitemap or careers page
    pause_ms: 800,        // between two requests to the same site
    timeout_s: 20,
    user_agent: 'Mozilla/5.0 (compatible; job-search-agent/1.0; personal job search, reads public careers pages)',
    // country names and codes the sites use for your markets
    countries: { UAE: ['United Arab Emirates', 'UAE'], 'Saudi Arabia': ['Saudi Arabia', 'KSA'], UK: ['United Kingdom', 'UK', 'Great Britain'], Ireland: ['Ireland'],
      Qatar: ['Qatar'], Oman: ['Oman'], Netherlands: ['Netherlands', 'The Netherlands'], Pakistan: ['Pakistan'] },
    iso2: { UAE: 'AE', 'Saudi Arabia': 'SA', UK: 'GB', Ireland: 'IE', Qatar: 'QA', Oman: 'OM', Netherlands: 'NL', Pakistan: 'PK' },
    iso3: { UAE: 'ARE', 'Saudi Arabia': 'SAU', UK: 'GBR', Ireland: 'IRL', Qatar: 'QAT', Oman: 'OMN', Netherlands: 'NLD', Pakistan: 'PAK' },
    proxy: ''             // tests only: every careers-site request goes to <proxy>/<host>/<path>
  },
  // score-v29 (Batch F): careers sites that build their job list in the browser (Careers Platform "Browser", Careers Board =
  // the job list's address without https://). tools/browser_reader.mjs opens them in a headless browser before the run
  // (LaunchAgent, 07:31) and saves browser_jobs.json in sponsor_check.files_dir; the daily check reads that file. Each live
  // run saves the list of Browser sites (browser_sites.json) for the next morning. A challenge, sign-in or bot check stops a
  // site (Target Companies: Google only), never worked around.
  browser_reader: {
    enabled: true,
    max_age_hours: 20,    // browser_jobs.json older than this is not used (the sites count as not read that day)
    pause_ms: 2500,       // between two pages (plus a random part up to the same again)
    site_timeout_s: 60,   // one site's list page
    total_time_s: 600,    // the whole browser run; sites left after this are read the next day
    details: 4            // job pages opened per site (titles on your tracks, in your markets)
  },

  // --- Endpoints (change only for testing against a mock server)
  endpoints: {
    graph: 'https://graph.microsoft.com/v1.0',   // Microsoft Graph: the control table on the Dashboard
    n8n_api: 'http://localhost:5678/api/v1',   // this n8n's own API: the run guard asks it which runs are going
    sponsor_register: 'https://www.gov.uk/api/content/government/publications/register-of-licensed-sponsors-workers',   // the page's data: its CSV link and date
    nl_register: 'https://ind.nl/en/public-register-recognised-sponsors/public-register-regular-labour-and-highly-skilled-migrants',   // score-v42: the IND register page (a table of names and KVK numbers)
    companies_house: 'https://api.company-information.service.gov.uk',
    greenhouse: 'https://boards-api.greenhouse.io/v1/boards',
    lever: 'https://api.lever.co/v0/postings',
    ashby: 'https://api.ashbyhq.com/posting-api/job-board',
    serper: 'https://google.serper.dev',
    hunter: 'https://api.hunter.io/v2',
    workable: 'https://apply.workable.com/api/v1/widget/accounts',
    linkedin_jobs: 'https://www.linkedin.com/jobs/view',
    smartrecruiters: 'https://api.smartrecruiters.com/v1/companies',
    pinpoint: 'https://{slug}.pinpointhq.com/postings.json',   // {slug} = the board name, e.g. kestrelpay
    apify: 'https://api.apify.com/v2',   // Batch C: Apify (LinkedIn and Indeed scrapers)
    jsearch: 'https://jsearch.p.rapidapi.com',   // Batch C: JSearch (RapidAPI)
    linkedin_search: 'https://www.linkedin.com/jobs/search'   // Batch C: LinkedIn's public job search (logged out)
  },
  ats_guess_slugs: true,          // try public job boards with a slug guessed from the domain
  ats_guess_boards: ['greenhouse', 'lever', 'ashby', 'workable', 'smartrecruiters', 'pinpoint'],
};

// ---------------- derived values (no need to edit) ----------------
const now = Date.now();
// Live needs the Daily Schedule path (Mode: Live) and a run not started in the editor
// ($execution.mode is 'test' for editor runs, 'production' for the active schedule).
const editorRun = String(($execution && $execution.mode) || 'test') === 'test';
const req = ($input.first() && $input.first().json) || {};
C.trigger = editorRun ? 'editor' : String(req.trigger || 'schedule');   // schedule, catchup, button, pause, backlog or editor
C.link_token = String(req.link_token || '');
C.pause_until = String(req.pause_until || '');   // kind=pause: YYYY-MM-DD, or empty (paused until you press Run)
C.power = String(req.power || '');   // A3 (2 Dec 2026): the catch-up says whether the Mac was on battery when it started the run
C.market_param = C.trigger === 'button' ? String(req.market || '') : '';   // B4 (2 Dec 2026): the Run link's &market=UK (Run button only; the Dashboard cell is not changed)
const scheduled = mode === 'live' && !editorRun;
C.mode = (scheduled || C.manual_runs_live) ? 'live' : 'dry_run';
C.dry_run = C.mode === 'dry_run';
C.run_id = $now.toFormat("yyyyMMdd'T'HHmm") + '-' + (C.dry_run ? 'dry' : C.trigger === 'button' ? 'link' : C.trigger === 'backlog' ? 'backlog' : 'live');   // "link": started by Run agent now
// B6: a run started with the Run button researches up to run_now_company_cap companies; scheduled and catch-up runs keep daily_company_cap
if (C.trigger === 'button' && C.caps.run_now_company_cap) C.caps = { ...C.caps, daily_company_cap: C.caps.run_now_company_cap };
C.started_ms = now;
C.today = $now.toFormat('yyyy-MM-dd');   // in the workflow's time zone
C.started = $now.toFormat('yyyy-MM-dd HH:mm');   // the run's start time: the Runs row's date carries it
C.write_workbook_id = C.dry_run ? C.test_workbook_id : C.excel_workbook_id;   // dry runs read your workbook, write the test copy
C.write_enabled = !!C.write_workbook_id;
C.prompt_version = C.prompt_versions.score + '/' + C.prompt_versions.outreach;
return [{ json: C }];
