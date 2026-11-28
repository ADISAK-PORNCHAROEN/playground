# Project-local pstack model preferences
# budget: mixed (requested per role)
# Codex exposes model and reasoning effort as separate fields. These preferences require an agent to read this file; upstream pstack normally reads the global ~/.agents/pstack-models.md instead.
feature, refactoring: gpt-6-luna xhigh
bug-fix: gpt-6-luna xhigh
perf-issue: gpt-6-luna xhigh
hillclimb: gpt-6-luna max
judgment and prose: gpt-6.1-sol medium
hardest tasks: gpt-6-luna max
how explorer: gpt-6-luna xhigh
how explainer: gpt-6.1-sol medium
why investigators: gpt-6-luna xhigh
why synthesizer: gpt-6.1-sol medium
reflect tooling: gpt-6-luna xhigh
reflect judgment, divergent, synthesizer: gpt-6-luna max
arena runners: gpt-6-luna max, gpt-6.1-sol medium
arena cross-judge pool: gpt-6-luna max, gpt-6.1-sol medium
swarm workers: gpt-6-luna xhigh
architect runners: gpt-6-luna max, gpt-6.1-sol medium
interrogate reviewers: gpt-6-luna max, gpt-6.1-sol medium
