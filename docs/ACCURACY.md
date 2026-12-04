# Engine accuracy loop (roadmap D)

The owner (2026-11-20): compare every converted song with its PDF, look for discrepancies, reproduce them natively,
patch the engine, bump the engine version — repeat until there are none.

## The pipeline (all owner material stays outside the repo)
1. **PDFs:** the Resonate connector's `get_score_pdf`, page by page, joined with `pdfunite` →
   `/home/user/sitetest/<slug>.pdf` (killing, stumblin, gybr, songbird, pianoman, longesttime, toosweet, wichita,
   yellowsub — 73 pages).
2. **Native conversion** with the site's engine: the browser's TIFF (`tools/mktiff.cjs`) → native Audiveris built from
   omr-build (JDK 25 at /home/user/jdk, `build.sh` steps; the clone + install dirs in the session scratchpad), the web's
   constants (`indentations=false`, `useParallelism=false`: `tools/accuracy/constants.sh`, checked against the worker by
   the fast tier). Script: `tools/accuracy/acc-native.sh` (SP=, JDK=, INST=, OUT=; `acc-trace.sh` the same with the
   0009 trace; `ab.sh` an install against another; `env.sh` says where things are).
3. **Pairs:** `tools/accuracy/pairs.cjs <slug>` — the song stored in a fresh local profile with its PDF and pages, Play
   opened (Full score, names off), and per PDF system: Resonate's drawing (`scoreCrop`), the same bars on the PDF
   (`pdfCrop`) and the notes as text (`focusData`). 246 systems over the 9 songs; Piano Man's 5 boxed fills have no
   score picture (the clean-ups drop them on purpose).
4. **Comparison:** a workflow, one vision agent per 4 systems, structured findings (bar, staff, kind, PDF vs Resonate,
   plays wrong?, confidence; never lyric text) → a triage agent groups them into patterns (`triage.md` in the
   scratchpad's `acc/`).
5. **Fix:** per pattern, root-cause natively (trace / .omr / logs), patch (omr-build/patches/00NN) or a clean-up
   (public/omr/fixscore.js), A/B on all 9 songs (every changed bar checked against the PDF; rerun the base when a
   difference looks random — the engine varies a dot between runs), then build the jars, bump `ENGINE` and `ENGINE_N`,
   ship, and the owner reconverts ("Reconvert all").

## Round 1 (2026-11-20, engine v10)
The comparison is done: 489 findings (365 play wrong) in 35 patterns. Triage with every finding's list:
scratchpad `acc/triage.md` (tools: `tools/accuracy/triage/`; the bar tools `cmp.py`, `bar.py`, `short.py`,
`voicecheck.py` beside them). It is not in the repo: it names bars of the owner's songs.
Its P1 patterns and where each stands:
- 1 + 4, phantom / merged hollow heads (HEADS, `evalBlackAsVoid`?), 146 findings: an engine agent, own worktree
  `audiveris-heads` (branch heads-void, from keys-heads-ledgers).
- 2 + 3, ties lost across breaks and barlines, 70 findings: an engine agent, `audiveris` (branch tie-0014).
- 5 + 6 + 16 + 17, restoreTies / markUnmarkedTuplets / playprep, 30 findings: a web agent, in the repo.
- 7 + 9 (+ 10), whole notes, half-note chords on ledgers, gybr / Wichita keys: patches 0011–0013 (committed,
  not built). The Stumblin' In duet (cue-size second voice) is not fixable without cue heads.
Next, once those land: one engine release. Renumber the patches, run a combined A/B on all 9 songs, build.sh, bump `ENGINE` +
`ENGINE_N`, run the browser e2e, one review, deploy. Then the owner runs Reconvert all, and round 2 (the triage's P2
patterns: 8 small notes, 11 navigation marks, 12 dots, 13 flags, 14 melisma syllables) runs on the new conversions.

### Round 1 as built (2026-11-21)
- Engine 15 = patches 0011–0015 (keys, whole notes, ledgers, ties, phantom heads), built by build.sh
  (ENGINE 816cc6c-ffd097d7-cj4.2, ENGINE_N 15). The combined native run (scratchpad `acc/r15/`) equals the sum of the
  patches' own runs: n14→r15 matches b13→heads3, and heads3→r15 matches b13→n14 (bar counts, a dot of noise).
- Clean-ups (de820b7): restoreTies pairs notes and carries accidentals, the tuplet run skips a tied-in note, a duet
  partner's own staff in the Full score.
- Left for round 2: pattern 4 (cue-size second voices: Stumblin' In's duet, Too Sweet's thirds — needs cue-head
  detection), the P2/P3 patterns. Round 2 starts from the owner's songs reconverted with engine 15.

## Round 2 (2026-11-21, engine 15)
- Pairs: scratchpad `acc/pairs15/` (from the native engine-15 exports `acc/r15/`; script `pairs15.sh`, now `tools/accuracy/pairs-run.sh <slug>…` with RUN=r15 PAIRS=pairs15; 246 systems; the
  clean-ups as of de820b7).
- Comparison + triage against round 1: workflow script `accuracy-review-r2.js` (session workflows folder;
  a copy in the repo, `tools/accuracy/review-workflow.js`, takes the pairs folder as `args.dir`), run wf_a9cfed85-67b. Resume it with `resumeFromRunId` and the same args if it's stopped. The triage goes to `acc/triage15.md`.

### Round 2 results (2026-11-21)
- **Counts:** 328 findings (211 play wrong), against round 1's 489 (365). 193 of round 1's are fixed: every phantom head, key miss and tie-as-slur, most whole notes and page-turn ties. The patches caused no regression.
- **Flaky dots:** 5 bars that got worse are chord dots the engine assigns differently from run to run (9 bars flip across 14 builds).
- **Triage:** scratchpad `acc/triage15.md` (with `triage15/` tools).
- **Round 2's P1 patterns, in progress:**
  - 1. stacked chord dots lost, nondeterministically (20 findings): **done** — patches 0016 (a chord's dots checked top down; the engine's exports are now the same run to run) and 0018 (a chord dotted on half its heads is dotted), committed (d91b1df), not built. 20 → 1 left (Songbird 121) + 1 new (Songbird 43's G2). Branch `r2-dots-half` in `aud-dots`, install `inst-dots-half`, run `acc/h1` = the base for what follows.
  - 2. ties still lost, mostly within a system (56): **done** — patch 0017 (ties lying along a staff line rebuilt on the tie, not the line; two ties on the same two heads split; e5a5694, not built) and two restoreTies rules (b691b74: a tune note held over an inner voice; a later ending carries the tie-in's accidental). 56 → 28: within a system 38 → 12, accidentals 4 → 2; across breaks (8) and into/out of endings (6) unchanged. Left: side distance just over the limit (LT 54, Piano Man 219–220, YS 11), a tie end merged into a long staff-line arc (gybr 34, YS 31 — the next engine target: the linking reach for such a curve), no curve at any step (Wichita 19 RH, Songbird 47 / 76–77, gybr 96–97, Piano Man's accordion 164–167). Work files: scratchpad `r2t/`, `acc/ties1`, `acc/fix11`.
  - 3. cue-size heads (66) + 8 grace notes: **done** — the `smallHeads` switch alone is far worse (692 bars changed, 286 quarter rests lost; `crossHeads` / `implicitTuplets` too: don't use them); patch 0019 instead (a cue head kept only as a standard head's partner on its stem, exported `<cue/>`; aa08522, not built): 66 → 13 (merged heads 52 → 3, missing cue notes 14 → 10: cue notes in a voice of their own — The Longest Time, Wichita — still dropped), 7 songs byte-identical. Side effect: Stumblin' In's verse 1 loses its words in bars 36 and 40 (8 syllables). Pattern 8 (grace notes) unchanged. Work: `aud-cue` (branch r2-cue), `inst-cue6`, runs `acc/c1`–`c8`, tools `cue/`.
- **Engine 19: shipped in v94 (2026-11-21)** — the four patches built together (`rel19/`), the combined native run `acc/r19` (= the parts; `r19b`: deterministic), a real browser conversion (`e2e19/full`). Next: the owner's Reconvert all, then **round 3**: the comparison on the engine-19 conversions (`tools/accuracy/pairs-run.sh` with `RUN=r19`, `review-workflow.js`), triage, the next patterns (the tie-linking reach for a curve merged into a staff line — gybr 34, YS 31; cue notes in a voice of their own; grace notes; the P2s).
- **Later:** the P2s (flags, Piano Man's LH octaves, navigation marks, melisma syllables, grace notes).

## Round 3 (2026-11-21, engine 19)
- Pairs: scratchpad `acc/pairs19/` from the native engine-19 exports `acc/r19/` (`RUN=r19 PAIRS=pairs19 tools/accuracy/pairs-run.sh <the 9 slugs>`; 246 systems, Piano Man's 5 boxed fills without a score picture as before; the clean-ups as of v94).
- Comparison + triage against round 2: `tools/accuracy/review-workflow.js` (now takes `round`, `engine`, `prev`, `out`, `counts`, `noScore` as args), run wf_9513a8b6-0df — resume it with `resumeFromRunId` and the same args (in the run's journal) if it stops. The triage goes to `acc/triage19.md`.
- **Parked (2026-11-21, the owner: "aggressively put the accuracy checks on the back burner … ship what you have … continue with the other work").** Engine 19 is live (v94); round 3 only measured. The comparison stopped at 129 of 246 systems (32 of 64 batches, cached in run wf_9513a8b6-0df; the 116 findings so far in scratchpad `acc/r3-partial-findings.json`): 48 play wrong, ~0.37 a system against round 2's 0.86 (211 / 246). Nothing new looked critical: the largest left is round 2's pattern 5 (Piano Man's LH octaves below the staff, bars 40–49 empty), then ties over breaks and into endings, cue notes in a voice of their own, Piano Man's navigation marks (segno, To Coda II, D.S.S.), grace notes. To pick it up: resume the run (same args), read `acc/triage19.md`, then the next patterns (docs above).

## Killing Me Softly, the owner's 14 bars (2026-12-03, clean-ups v151)

The owner's phone conversion (engine 19, Nov 22) against the PDF: 14 bars of the piano part off. Two of the 14 were not errors: bar 42's G4 is a whole note over half-note chords, and bars 40–41 carry the G♯ held into the 2nd ending. The engine is pixel-sensitive on this song, so the loop used 16 renderings of the PDF: pdftoppm / pdftocairo at half-pixel offsets, binarization cuts 140–240, and Chromium's and WebKitGTK's pdf.js TIFFs (tools/mktiffwk.mjs). Each was run through native engine 19 and scored bar by bar against a ground truth checked on the PDF, as sets of (staff, onset, pitch, duration), voices ignored.

Results, wrong bars across the 16 renderings:
- Engine 19 with the clean-ups before v151: 132.
- After v151's five rhythm clean-ups and restoreTies rule 5 (CLAUDE.md "Rhythm misreads in a piano part"): 22.
- Chromium, WebKitGTK and a real in-browser CheerpJ conversion: 0.
- The owner's stored copy, cleaned again (at load in v151; through Reconvert since v152): 14 → 2 (bar 20, a triplet misread; bar 46, a lost head).

What's left, per rendering:
- Bar 7: an A4 head beside G4 (a second) removed at REDUCTION.
- Bar 46: a chord head lost.
- Bar 30: a dot missed.
- Bars 10, 32, 34, 42, 44: one each.

The Java patch (a rest drawn over a stem-linked flag goes; SigReducer `checkRestsOnFlags` in AdapterForLinks) fixed the rest but left the flag an eighth, and the clean-up covers both. It changed nothing in the other 8 songs, and it is not in the build.

### Engine 21: the flags counted in the image (2026-12-04, patch 0020, v153)

The owner's rule (CLAUDE.md "Conversion fixes go in the engine"): the misread itself goes into the engine. Most of v151's misreads were 16ths whose two flags, drawn inside the staff, are left in pieces once the staff lines go. The classifier reads them as one flag, as two competing flags (FLAG_1 and FLAG_2 on one stem), as a thin quarter rest against the stem, or as nothing. Patch 0020's `FlagCounter` (after SYMBOLS' symbols, per system) counts the flags on vertical lines right of every beam-less stem of black heads (CLAUDE.md "In-browser OMR", 0020).

Wrong bars over the 16 renderings, the engine alone:
- Engine 19: 174.
- Engine 21: 84. No bar newly wrong, and the other 8 songs are unchanged bar for bar (`cmp.py` against `acc/r19`).

With the clean-ups on top: 22 → 16. Of v151's clean-ups, `doubleDotFigures` now fires on 3 renderings instead of about 60.

Still the clean-ups' (to be moved into the engine):
- `sharedHeadOverruns` (bars 37 and 67: an up-stem eighth's flag lost on heads shared with a down stem).
- `orphanBeamEnds` (bar 6).
- `doubleDotFigures`'s remainder.

The engine's tries on the way:
- Counting one flag: a quarter beside other ink read as an eighth.
- Tie arcs beside an eighth's flag read as a second flag. Two flags must now be an interline apart and parallel near the stem.
- A flag starting on a staff line was missed: the first flag may begin 2.2 interlines from the stem's end.
- A kept low-grade flag was lost at export: a kept flag is graded 0.7 at least.


### Engine 26: the Russian romance (2026-12-04, patches 0021–0026, v154)

The owner's father reported bar 7 of "Белой акации" (a five-page scan, voice + piano): the voice's two eighths F♯3 and G3, two and three ledgers below the staff, missing with their words. The whole song was catalogued against the scan (native runs, overlays of every head, rest, flag, accidental, dot, beam and stem on the pages) and the misreads grouped by cause:

| cause | bars | patch |
| --- | --- | --- |
| a ledger refused for its distance to the line before it (σ window too narrow on an even page) | RH 10, 12, LH 10 | 0021 |
| a ledger broken in the print (a dash, a gap at the stem): the notes beyond never looked for | voice 7 | 0022 |
| a stem-down eighth's flag curl inside the staff kept as a cue head (0019): a quarter + a phantom D4 / F4 | voice 16, 17, 24–27, 40, 41, 43, 49 | 0023 |
| a sharp read as the first letter of the syllable beside it ("#ny") | voice 7, 31 | 0024 |
| a natural's right stroke read as a stem with a weak void head over the real one: a phantom C3, a quarter rest, the bar overfull, the right hand's bar dropped | LH 7, 9, 13, 21, 18, 19; RH 7, 13; RH 1 (the phantom only) | 0025 |
| (from 0021, on Songbird) a 2-px stem doubled a head | Songbird 119 | 0026 |

23 bars better, none worse. The 9 songs (`cmp.py` against `acc/fg`, engine 21): unchanged bar for bar.

Left as found: chords above the staff whose ledgers fuse with the heads into one thick stick (bar 25; `LedgersPostAnalysis`' height filter — a wider one recovers part of the chords and adds a wrong note elsewhere); a natural read as a sharp (bar 5) or lost (bar 1); the left hand's octave in bar 12 (its ledger pieces are shorter than a section core); a treble clef change read as a chord (bar 2); the voice's D♮5–C5 eighths in bars 19 and 51 (a chord, or one lost).

### Engine 28: the romance's tail, Piano Man (2026-12-04, patches 0027–0028, v155)

The owner (Dec 4): finish the romance if the last bars aren't an insane amount of effort, then work song by song.

**The romance's last 8 bars.** Bar 16 is fixed: the quarter rest was the "ц" of "ци" (0028 drops a rest inside a lyric syllable). The rest stay as found, each a scan-level misread with no general cure found:
- Bars 19 and 51 (the voice's D♮5–C5 eighths): the natural is printed fused with the top staff line and matches the void template as two hollow heads, with its right stroke as their stem. The D5's own stem is broken for ~0.9 interline under its head (the print), so the black head (graded 0.725) links only the flag's right arc, a stem on the wrong side, and loses. Raising the stem gap allowed (`StemChecker.gapHigh_p1` / `_p2`) changed nothing.
- Bars 1 and 5: the naturals are inked into blobs with the staff lines. The classifier misses one and reads another as a sharp. In the scan their strokes can't be told apart reliably.
- Bar 2: a third of hollow heads (B♮3 + D4) matched as one C4 head between them. The small treble clef change at the bar's end is read as three heads on a stem.
- Bars 12 and 25: ledger pieces too short or fused with the heads (engine 26's notes).

**Piano Man** (round 3's 24 findings that play wrong, on engine 19):
- Bars 40–49, the left hand, are fixed. The low octaves are printed cue-size ("Add cues 2nd time") an octave under the main note on one stem; 0019 kept a cue head only 2–5 steps from its partner, so the cue went and the main note with it. 0027 allows an octave, and a small head at the stem's far end counts as a flag's curl only when it lies right of the stem.
- Bar 203 is fixed: the slide from C5 to A4 was read as a half and a whole rest, and the A4 was dropped as overfull. 0028 drops a half or whole rest with an inner column under 60% ink.
- The navigation marks (bars 25, 127, 167, 184) are written since v144 from the PDF's text (extras.js).
- Left: bar 2's cadenza (grace notes); missing verse-2 syllables (51–52, 71, 118, 119, 122, 166); ties over page turns, system breaks and the boxed fill (132→135, 164–165, 167, 202→203, 219→220); bar 191's x-headed notes; bar 192's grace note; bar 200's 8vb (Audiveris has no octave lines).

A/B: the 8 other songs are unchanged bar for bar (`cmp.py` against `acc/fg`, engine 21). Half and whole rests' inner-column ink on the 9 songs: real ones 0.82–1.00; the slur and slide pieces 0.00–0.38 in Piano Man, Songbird and Stumblin' In. Yellow Submarine's two slur pieces read as half rests sit at 0.78–0.80, so they are kept, and they change no bar.

### Engine 30: the romance's naturals and broken ledgers (2026-12-04, patches 0029–0030, v156)

The owner (Dec 4): finish the romance before moving on.

- **0029, naturals in a key that alters the step** (bars 1 and 5). An accidental-sized glyph just left of a head, within 0.6 step of it, on a staff whose key alters that step: the natural is preferred to its rival (a sharp in a flat key, a flat in a sharp key), and when the classifier offers nothing it is re-evaluated down to 0.1 and a natural on top is taken at 0.5 (`SymbolsBuilder.keyedNatural`). Bar 1's B♮4 is no longer a B♭4 and bar 5's B♮4 no longer a B♯4.
- **0030, ledgers broken by the print** (bar 12). A core section is accepted from 0.85 interline (was 1), so the stem's two half-ledgers become candidates. When no ledger sits at the next one's middle, `LedgersPostAnalysis` takes the one it overlaps most, by half the shorter width, but only for lines at most 3 interlines wide. Without that limit, Wichita's B♭maj7 chord diagram chained onto a sliver and came out as an E7 in the voice. 0022's lenient length now applies only to a piece on its line where no ledger of normal length lies over it: the 0.85 core had let a void head's edge and a 1-px sliver push bar 46's real ledger out, losing its C2.
- Romance: bars 1, 5 and 12 now as printed; bar 47's right hand now E♮ (the C7 bar), as printed. Bar 25's right hand gains part of its second chord, still wrong.
- 9 songs: unchanged bar for bar (`cmp.py` against `acc/e4`, engine 28). During the work, Stumblin' In bar 20's last chord came out A3–C4–E4, as printed (was B3–E4). The 3-interline limit took that back: its ledger is 3.9 interlines wide.

That count was wrong: bars 26–56 hadn't been checked bar by bar. Checked against the PDF, 16 of 56 bars were still wrong after engine 30 (Engine 31 below).

### Engine 31: dots and naturals the worn print glued to lines (2026-12-04, patch 0031, v157)

- **Dots touching a staff line** (bars 29, 39, 41). The worn line's ragged edge stays in the dot's glyph once the lines are removed: 10×16 px, DOT 0.2, too weak to hold. `SymbolsBuilder.dotOffLine`: a small glyph (≤ 0.6 interline wide, ≥ 1.3× as tall as wide, ≤ 1 interline tall) whose best reading is a dot under 0.5, its top or bottom within half a line's thickness + 1 of a staff line, is tried without that line's rows; the off-line glyph is kept when it reads as a dot at ≥ 0.5. Bar 29's right-hand E♭ chord, bar 39's G2 and bar 41's C5 are dotted again.
- **A natural glued to a ledger stub** (bar 29's B♮1, two ledgers under the staff). The ledger's stub between the natural and the head stays in the glyph: 33 px wide, read as a weak sharp. `naturalOffLedger`: a glyph 1–1.8 interline wide, 2–4 tall, just left of a head (within 1.5 steps) whose step the key alters, tried at its left 0.9 interline; kept when it reads more as a natural (0.13 → 0.98), and 0029 then weighs it against its rival.
- 9 songs: unchanged bar for bar (`cmp.py` against `acc/g1`).
- Tried and dropped: `gapHigh` 1.5 for stems (bars 17, 45, 49's broken stems) broke Killing bars 6, 7 and 52.

Still wrong in the romance, 13 of 56 bars (77% right):
- Bar 2: the clef change is read as a chord.
- Bars 17 and 45, the left hand's low notes (E♮1 + E♮2, B♮1): the first ledger under the staff is worn to a 10–15 px stub, shorter than any ledger candidate, and the next fuses with the hollow head, so the chain and the heads are never built.
- Bars 17, 19, 49, 51: stems broken by gaps wider than a staff space (bar 17's G4, bar 49's D♭5, the D♮5 eighths).
- Bars 25, 48, 49: the right hand's chords above the staff; the ledgers fuse into the heads.
- Bar 27: a half-note chord F4 A♭4 C5 F5, four hollow heads fused into one column, read as F4 D5 F5.
- Bar 55: a beam lying on a staff line is missed and its end read as a head (a phantom A♭4 with the G3).
- Bars 46, 48, 52, 56: the right hand's eighths in bar 46, bar 48's left-hand rhythm, bar 52's first chord and an extra voice, bar 56's 8va bassa line.

### Engine 32: lyrics — low hyphens, dropped syllables (2026-12-04, patch 0032, v158)

Reported by the owner's father with photos of the romance's page 2 (bars 12–14): "и мол" / "э тих" and "ли" missing, every syllable on its own.

- **Hyphens drawn low.** The print's hyphens are short dashes on the baseline; Tesseract returns them as "_" (13 on page 2, none as "-") and the engine filed them as extenders, so no word was joined — and it returned only some of them. On a sheet with no mid-height "-" and ≥ 3 short "_", a short "_" is a hyphen, and a dash in the image between two syllables (or after a line's last) counts too. A first version applied the "_" rule everywhere and turned English extenders into hyphens ("hearts-", "in.-") on Stumblin' In, Piano Man, The Longest Time: hence the sheet test.
- **Dropped syllables.** Ink of a letter's size on a lyric line that no word covers is OCR'd again with its neighbouring words (a lone "я" read as nothing alone, "гроздь _ я" whole). Romance: 14 words back. The 9 songs: 13 bars gain words that had been lost, all checked on the page (The Longest Time, Stumblin' In, Piano Man); a tuplet's "3" read as a syllable lost Wichita bar 16's triplet until digits were kept only on Cyrillic lines; two overlapping lines read the same hole twice until a word may not overlap any other.
- **Measured.** Notes: the 9 songs unchanged but The Longest Time bar 62 (a quarter rest that was the word "so"); the romance unchanged. Browser (tesseract.js) vs native OCR on the same page: the browser reads worse ("ли" not returned, "э" → "3"), so the second reading matters most there.


### Engine 33: one hole for a syllable printed apart (2026-12-04, patch 0032 amended, v159)

In the browser the romance's bar-13 "ли" (verse 1) stayed lost: its binarization left 5 px between л and и, two clusters, and the word the OCR read over both ("пи", centre between them) belonged to neither. Neighbouring letter-sized clusters ≤ ½ interline apart are now one hole. Native: the 9 songs' notes and lyrics unchanged; the romance's notes unchanged, bars 23–25's lyrics only ("Толь" → "Толь-").

### Engine 34: the LSTM's spelling for books not in English (2026-12-04, OCR only, v160)

The legacy Tesseract engine (Audiveris needs it for font attributes) reads the romance's worn "л" as "п": "бе-пой", "пет", "ча-пи", "па". Tesseract's LSTM engine (OEM 1, in the same rus.traineddata) reads those letters right but has no font attributes, so it only spells: `ocr-engine.js` `spellFromLstm` reads the same image with it and gives a legacy word the LSTM word's letters where the boxes overlap (IoU ≥ 0.5), the letters between the marks are as many (≥ 2) and only letters differ, never into an "ё" the legacy didn't read. Only for a book whose language isn't English (on The Longest Time it changed mostly chord-name text: "El;" → "Eb;", and a few doubtful ones). The romance in the browser, against engine 33: right now — лой ×2, лет ×2, ла, нас, на ×3, ве, как, та; still wrong — "чая" → "чел" (printed "чал"); refused by the rules — вал → вёл, да → дё ×3, та → тё, и → м, Ь → В.

Worn pages: Audiveris's `InputQuality.Poor` (its gap-tolerant profile) on the romance — bars 49 (P1) and 27 (P2) right, 17 and 49 (P2) closer, 24 a duplicate either way, 1 (P2) worse; on the 9 songs it changes Songbird 121 and 149 and Too Sweet 120, whose whole chord D F♯ A C it reads as a half-note D C — so not for every page. A page signal to switch it on hasn't been found (texture, voices short of the bar: the romance's bars are full, just wrong).
