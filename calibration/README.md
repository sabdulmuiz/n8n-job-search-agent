# Calibration set

The calibration set measures how well a model's scores, after the workflow's gates, agree with your own judgement. The format follows Tim Scheuer's `examples/score_company_icp.json` and `score_company_icp.expected.json`.

**`*_inputs.json`**: one entry per company.

| Field | Meaning |
| --- | --- |
| `example_id` | Stable id, e.g. `company-0` |
| `company_evidence` | `company`, `domain`, `market`, `track`, `startup` |
| `postings` | `job_id`, `title`, `location`, `job_market`, `posted_date`, `date_source`, `description` (the text the model sees) |
| `search_results` | LinkedIn results as Google returns them: `title`, `snippet`, `link` |

**`*_expected.json`**: one entry per role.

| Field | Meaning |
| --- | --- |
| `example_id`, `job_id` | Which role |
| `expected_tier` | `A`, `B` or `Skip` (a role with a blocker is `Skip`) |
| `expected_disqualified` | `true` when the posting has a requirement you cannot meet |
| `expected_contact` | Number of the search result you would contact, or `null` |

The synthetic set in this folder uses fictional companies and the fictional example profile from Config. Its blockers (residency permit, native Dutch, eight years written as a word, security clearance) are worded so that the keyword rules miss them, which makes the model's eligibility flags measurable.

Keep your real set out of the repository. Name it `private_*.json`, which `.gitignore` excludes.
