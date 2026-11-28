# Hackathon Sprint

Time is the main constraint. Optimise for a working live demo, not a perfect product.

## Planning (first 15 minutes)
- Restate the problem, the user and what "done" means in 3 bullets.
- Propose the smallest end-to-end slice: input -> processing -> human approval -> saved output.
- List must-haves vs nice-to-haves. Cut nice-to-haves unless time remains.
- Pick one simple stack and do not change it. Prefer SQLite, FastAPI and plain HTML or Streamlit unless told otherwise.

## Building
- Get the thinnest working flow first, then improve.
- Do not add features that were not asked for.
- Make small commits with clear messages, and push to GitHub regularly (not only at the end).
- Add at least one test per core feature and run tests before saying something is done.
- Never hardcode secrets. Use environment variables.

## AI features
- Return structured JSON from AI steps and validate it.
- On invalid or uncertain output, fall back safely and flag for human review.
- Keep a human approval step before any outbound action.
- Log AI and human decisions with timestamps.

## Final 30 minutes
- Stop adding features. Fix bugs, run tests, write a short README (setup, how it works, how AI was used).
- Push to GitHub before the lock time and confirm the push succeeded.
- Prepare 3 demo inputs: one normal, one messy or incomplete, one urgent or edge case.

## Explain decisions
After important choices, give a one or two line reason so the user can defend it to judges.