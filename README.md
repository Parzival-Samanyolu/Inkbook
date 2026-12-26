# Inkbook

**Turn your own PDF practice tests into a Bluebook-style exam**, with a timer, the Desmos graphing calculator and automatic scoring. For Mac and Windows.

**[Download the latest version](https://github.com/Parzival-Samanyolu/Inkbook/releases/latest)** · [Which file do I need?](#install)

Inkbook is an independent study tool. It is not made by or affiliated with College Board, and it does not include any College Board questions — you bring your own PDFs.

## Try it in two minutes

1. [Install Inkbook](#install) and open it.
2. Download the [sample practice test](samples/Sample-Practice-Test.pdf). It's a short PDF with original questions and an answer key.
3. Drag it onto the Inkbook window, check the setup screen and start the test.

After that, use any practice test PDF you have.

## What it does

- **Add a PDF and it sets the test up for you.** Inkbook reads the PDF's text and finds the question numbers, the A–D answer choices, grid-in questions, modules (numbering that restarts at 1), whether each module is Reading and Writing or Math, and an answer-key page if there is one. It handles one- and two-column layouts, questions that continue onto the next column or page, and College Board question-bank exports ("Question ID … / Correct Answer: …"). Scanned PDFs with no text fall back to one page = one question.
- **Check and fix** anything on the setup screen: section, time per module, question type, answers. The answer key is optional — add it from another PDF, paste it, or type it.
- **Bluebook-style test screen:** section/module title, Directions, countdown timer with Hide (shows again at 5 minutes), Mark for Review, answer eliminator (ABC), question navigator, Check Your Work page, 10-minute break between sections, Line Reader, Highlights & Notes in Reading and Writing, and the Desmos calculator in Math (docks on the left; drag it to float, Expand to widen).
- **Before every test** you choose options. Defaults match Bluebook. Extras that Bluebook doesn't have — untimed mode, pausing, instant right/wrong — are off unless you turn them on. You can also pick which modules to take.
- **Results:** score by section, every question with your answer, the correct answer, time spent, and a review of each question.
- Progress saves automatically; you can **Save and Exit** and **Resume** later.

## Install

Open the [latest release](https://github.com/Parzival-Samanyolu/Inkbook/releases/latest) and pick the file for your computer.

**Mac**
1. Download the `.dmg`: the one with `arm64` for Apple Silicon (M1/M2/M3/M4), the one without it for Intel Macs.
2. Open it and drag Inkbook into **Applications**. Keep it there — that's what lets it update itself.
3. The app isn't signed with an Apple developer certificate, so the first time **right-click Inkbook → Open → Open**. If macOS says the app "is damaged", run this once in Terminal: `xattr -cr /Applications/Inkbook.app`

**Windows**
1. Download `Inkbook-Setup-…-x64.exe` (or `-arm64.exe` for ARM PCs) and run it.
2. The installer isn't signed, so Windows may show "Windows protected your PC". Select **More info → Run anyway**.

**From source:** install Node.js 22, then run:

```bash
git clone https://github.com/Parzival-Samanyolu/Inkbook.git
cd Inkbook
npm install
npm start
```

## Updates

Inkbook checks for a new version when it starts and every few hours. When one is downloaded, a banner on the home screen offers **Restart and Update** — it never interrupts a test, and your tests and results are kept. You can also check in **Settings → Check for Updates**.

How new versions are made: every push to `main` runs the **Build apps** workflow, which builds the Mac and Windows apps and publishes them as a release numbered `v1.0.<run number>`. Pushes to other branches only build (download them from the workflow run page) and are not sent to installed apps.

- Windows updates download in the background and install on restart.
- On Mac the app isn't Apple-signed, so the standard updater can't be used; Inkbook downloads the new version itself and swaps it in on restart. This works when Inkbook is in the Applications folder.

## Desmos

The calculator is the real Desmos graphing calculator loaded from desmos.com, so it needs an internet connection. Inkbook uses Desmos' public demo key, which shows a small "Desmos Trial Key" note. To remove it, request your own key at https://www.desmos.com/my-api and paste it in **Settings**.

## Sample test

`samples/Sample-Practice-Test.pdf` is made by a script. To make it again, run `python3 tools/make_sample.py`.
