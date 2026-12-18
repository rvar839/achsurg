# Absite: notes for Claude sessions

## Commits

Author every commit as the repo owner so it counts on his GitHub contribution graph.
Before the first commit in a session, run:

```sh
git config user.name "Rahul Varman"
git config user.email "273508223+rvar839@users.noreply.github.com"
```

Commit real work only, straight to `main` (contributions count only on the default branch).
Do not create empty or filler commits to pad the graph.

## Project

- `web/` is the live web app at https://absite.vibgen.com (GitHub Pages deploys it on push).
  Bump the `?v=` number in `web/index.html` whenever `app.js`, `core.js` or `app.css` change.
- `Absite/` is the SwiftUI iPhone app, generated with XcodeGen from `project.yml`.
  It cannot be built in a Linux session; the `iOS` GitHub Action builds and tests it.
- Content lives in `tools/questions.py` and `tools/cards.py`. After editing, run
  `python3 tools/build_content.py` to regenerate the JSON for both apps.
- The web app gives each user a focus exam (`USERS` and `EXAMS` in `web/app.js`): ABSITE or CDIP.
  CDIP content lives in `tools/cdip_questions.py` and `tools/cdip_cards.py` and is built for the web app only.
  CDIP flashcards are key-term cards (`TERMS`: term, two bullets): the term is the hidden cloze and the bullets
  stay visible as clues, so a bullet must never name its term. New CDIP questions use the short `s()` helper.
  The bulk CDIP question bank is plain text in `tools/cdip_bank/d1.txt` to `d5.txt` (one file per domain,
  format in `load_bank()` in `tools/cdip_questions.py`). Append blocks only; keep answer choices similar in length.
  Focus exams, exam domains and the rate-of-improvement analytics are not in the iPhone app yet.
- A user with `layout: 'qst'` in `USERS` gets the Qstream tests demo instead of the study tabs: a sidebar with
  Qstream (sources and test generation), Current (unfinished tests) and Completed (scores and review).
  It lives in `web/qst.js`, is web only, and saves tests in the browser under `absite.qst.<user>`.
- Scoring, scheduling and analytics exist twice and must stay in step:
  `web/core.js` and `Absite/Core/*.swift`.
- Never put a plain-text passcode in the repo. Users are stored as SHA-256 of `absite.v1:` + passcode.
