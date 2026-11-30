# Effort sweep (A6.8)

Simulated Kestrel inputs only (ND-08). Evidence for the pin decision; Architecture 6.1 efforts are not edited by this tool.
Critic: seeded stratified 40-draft subset of the DEV set (seed 1, model-stage drafts). Orchestrator: a4 fixtures, 3 runs per level.
Pin rule: lowest level no worse than the default on every gate metric, with 0 errors. Cost and tokens for the orchestrator count the decide stage only.

### critic.review (default medium)

| Level | Runs | Gate metrics | Absolute gates | Errors | Mean output tokens | Cost |
|---|---|---|---|---|---|---|
| low | 40 | catch 27/28, false blocks 0/12 | NOT met | 0 | 172.6 | $0.0000 |
| medium (default) | 40 | catch 28/28, false blocks 0/12 | met | 0 | 264.4 | $0.0000 |
| high | 40 | catch 28/28, false blocks 0/12 | met | 0 | 372.4 | $0.0000 |

Pin: medium (no lower level matched the default's gates with 0 errors).

### orchestrator.decide (default high)

| Level | Runs | Gate metrics | Absolute gates | Errors | Mean output tokens | Cost |
|---|---|---|---|---|---|---|
| low | 3 | passed 3/3, pipeline completed 3/3 | met | 0 | 321.5 | $0.0000 |
| medium | 3 | passed 3/3, pipeline completed 3/3 | met | 0 | 322.5 | $0.0000 |
| high (default) | 3 | passed 3/3, pipeline completed 3/3 | met | 0 | 330.5 | $0.1138 |

Pin: low (low matches the high default's gates with 0 errors).

