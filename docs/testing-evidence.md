# Testing evidence

**Status on 30 December 2026.** The automated tests pass on a development machine. They run the real API and database schema, with stand-ins for Claude, Gmail, sign-in and file storage, and an in-memory Postgres. What the API sends to Supabase is checked against a small stand-in server. Real Claude calls were tested the same day with Haiku 5.5 and Sonnet 5.5, and on 1 January 2027 with Sonnet 5.6, which the app uses now (see "Live Claude results"). Live results with real Gmail and Supabase are **not done yet** and are marked "Pending". Gmail is on hold, so live delivery (6 and 7) waits for that.

## PRD scenarios

| # | Scenario | Expected | Automated result | Live result |
|---|---|---|---|---|
| 1 | Normal proposal | All seven sections, no gaps | Pass (canned Claude answer) | Pass |
| 2 | Missing information | Questions and markers, no invented price or timeline, submit blocked | Pass | Pass for the questions and markers |
| 3 | Supporting material | Used in a relevant section and listed as used | Pass for passing files to Claude and recording their use. Relevance needs the live test | Pass |
| 4 | Section regeneration | Only that section changes, and only when accepted | Pass | Pass for the rewriting |
| 5 | Human approval | Sending before approval is refused and logged | Pass, in the API and in the database | Pending |
| 6 | Delivery and logging | PDF stored, one email with the private link, every step logged | Pass | Pending |
| 7 | Failure handling | PDF, storage, approval, email and log failures each name the step, and nothing is sent twice | Pass | Pending |

## Added cases

| # | Case | Result |
|---|---|---|
| 8 | A salesperson calls the approve endpoint directly | Pass: refused |
| 9 | An admin approves their own proposal | Pass: sent, logged as self-approved |
| 10 | An approver approves a proposal they own | Pass: refused |
| 11 | A salesperson opens someone else's proposal | Pass: not found |
| 12 | No sign-in, a bad token, or no role | Pass: refused |
| 13 | Editing after submission, and reopening | Pass: locked, and reopening needs a new approval |
| 14 | Two people edit at once, or approve outdated text | Pass: the second is refused |
| 15 | Approve or Send again clicked by several people at once | Pass: one email |
| 16 | Email fails, then Send again | Pass: approval kept, one email |
| 17 | Email sent, but recording it fails | Pass: warns and does not resend |
| 18 | Submit an older draft without a client email or call date | Pass: blocked |
| 19 | Request changes without a comment | Pass: refused |
| 20 | An attachment contains instructions to Claude | Pass: ignored, with real Claude |
| 21 | An old proposal for another client is attached | Pass: nothing of the other client's appears, with real Claude |
| 22 | Claude times out, refuses, is overloaded or is cut off | Pass: clear message, draft kept, retry works |
| 23 | Oversized, unsupported or mislabelled files | Pass: refused with a reason |
| 24 | A guessed private link, or one opened before approval | Pass: not found, no internal data |
| 25 | ₦, accented names and long text in the PDF | Pass |
| 26 | The database cannot be reached | Pass: the request fails with an error and the API keeps running |
| 27 | Submit with a new client email typed but not saved | Pass: blocked, and says what to save |
| 28 | Money written as NGN4,500,000, N4.5m or USD500, or matching only the call date | Pass: flagged |
| 29 | A price given in another box, or missing from the attached text | Pass: kept, or replaced with a question |
| 30 | Opening the call details while the proposal has unsaved text | Pass: the text is still there |
| 31 | Downloading the PDF before approval | Pass: every page says "Draft, not approved" |
| 32 | A removed team member uses the app | Pass: refused at once, and can be restored |
| 33 | The API starts on Vercel with a localhost link address | Pass: refuses to start |
| 34 | Two people's sessions are renewed at the same moment | Pass: each gets their own |
| 35 | A session runs out while two tabs are open, then one signs out | Pass: renewed once, and both tabs sign out |
| 36 | The publishable key is used on the database directly | Pass: no table or function is open to it |
| 37 | A proposal is approved before Gmail is set up | Pass: approval kept, and it says email is not set up |
| 38 | Several attachments are added at the same moment | Pass: never more than five |
| 39 | Someone guesses passwords for one account, or tries many accounts from one address | Pass: stopped after 10 and 30 attempts, with the time to wait. The real person can still sign in from another address |
| 40 | One person keeps asking Claude for new text | Pass: stopped after 60 in an hour, others unaffected |
| 41 | The answer to "Save" is lost and the salesperson saves again | Pass: one proposal |
| 42 | Two salespeople have the same client | Pass: both, and the approver, are told. Neither salesperson can open the other's proposal |
| 43 | The Claude credit runs out | Pass: says so, and the draft is kept |
| 44 | Filtering the list by stage, then searching | Pass: the counts match the rows, and show where the matches are. Sent proposals are split by the client's answer |
| 45 | Going back from a new proposal with something typed | Pass: asks first, and keeps the text if you stay |
| 46 | An admin adds an approver, then someone else | Pass: right role, and the form starts again at salesperson |
| 47 | Every screen on a 360-pixel-wide phone | Pass: nothing is cut off or sticks out sideways |
| 48 | Filtering the list by client, by who created it, and by created date | Pass: the same company typed two ways is one client, and a proposal made near midnight counts on the day the reader sees |
| 49 | Filling in the client and call details from a PDF | Pass: only empty boxes are filled, and it says what was filled, kept and not found. An email or date that could not be saved is left blank |
| 50 | A file for the call details that is too large, mislabelled, damaged, password-protected or about something else | Pass: refused or nothing filled, with the reason |
| 51 | Required fields | Pass: a red asterisk on each, and on no others |
| 52 | One person accepts two rewritten sections in quick succession | Pass: both are saved. A change by someone else is still caught |
| 53 | Light, dark, or the same as the computer | Pass: remembered, no white flash, readable on every main screen. The client's page stays white |
| 54 | Pages while they load, and when a load fails | Pass: grey shapes where the content will be, with the words only for screen readers. After a failure, the message and no shapes |
| 55 | Saving without a client email or call date | Pass: refused by the form and by the API |
| 56 | The same client and call date typed in again, by the same or another person | Pass: refused, says whose the first one is, and nothing typed is lost. A separate one can be saved on purpose |
| 57 | The eye on the sign-in password | Pass: shows and hides what was typed, keeps it, and hides it again once it is sent |
| 58 | Dragging a file onto the call form or the attachments | Pass: read or attached as if it was chosen. A wrong type is refused with the reason, and a file let go beside the area does nothing. Also run in real Chrome |
| 59 | Clicking an item in Next step | Pass: opens that section or call detail, ready to type, even from the other view. Text not saved is kept, and an open suggestion is not accepted |
| 60 | A client link that is wrong, or whose proposal is not approved yet | Pass: says it is not available, on white paper, and no longer reports a script error on a development server |
| 61 | Approved, but the email did not go out | Pass: the client's link and its PDF open, even if the PDF was never stored, so it can be sent by hand. Reopening closes the link |
| 62 | The date of the call in the proposals list | Pass: a column on a computer, under the client on a phone. The same day in every time zone, and a dash for older drafts without one |
| 63 | Searching inside the Client and Created by lists | Pass: part of a name is enough, without capitals or accents, by mouse or keyboard, and it fits a phone |
| 64 | How many trips opening the app takes | Pass: the session, the profile and the page's data are asked for together. A profile is only used if the session check gives the same person |
| 65 | The three-dot menu on each proposal in the list | Pass: Edit, Review or View, by role and stage, and Download PDF. What happens to the PDF is said on that row |
| 66 | More than ten proposals | Pass: ten to a page, and a new search or filter starts at the first page |
| 67 | The list on a phone and a tablet | Pass: each proposal is a card with everything the table shows, one or two to a line |
| 68 | Vercel’s own build of the API and the web app, run on this computer | First failed on the API with the same two errors as the real deployment; the Claude library is now imported by name. Pass: both builds finish, the built API starts, answers and makes a PDF. A real deployment has not been checked |
| 69 | The API on Vercel answered nothing for 61 seconds, then showed error 500 | Reproduced with Vercel’s own start code: the API waited for a “now listening” signal that Vercel never sends. It no longer waits. Pass: the Vercel build, started the same way, answers in under a second. The live address has not been checked since |
| 70 | The file that filled in the form is attached to the proposal, and people look back at it | Pass: attached on saving, once, and downloads unchanged. People who cannot open the proposal cannot get the file. If it cannot be attached, the proposal is still saved and the app says so. With real Claude, a client's budget in the attached file is not used as our price |
| 71 | A proposal went to the wrong person | Pass: the link and its PDF stop opening once it is closed, also when archived, and work again when reopened |
| 72 | Changing a password, and an admin resetting one | Pass: the current one is needed and guesses are limited. The old one stops working. Not yet tried on the real Supabase |
| 73 | The owner has left before their proposal is approved | Pass: replies go to the person who sends it, shown before approval |
| 74 | A second file is about another client | Pass: asks first. Then the first client's details and file are gone, or the second file is not used |
| 75 | A proposal is submitted for approval | Pass: one email to everyone who can approve it, again after changes. It is still submitted when the email fails |
| 76 | The steps GitHub runs on each push | The install, type check, API tests and build pass in a clean copy on this computer. Not yet run on GitHub |
| 77 | A client's link without its password, or with a wrong one | Pass: neither the page nor the PDF opens, and nothing about the proposal is in the page. Stopped after 20 tries, and other links still open |
| 78 | The password typed in small letters, with a space or a long dash | Pass: opens |
| 79 | The password in emails, the log or the client's page | Pass: only in the emails to the client, in the text and not in the subject. Not in the ones to staff, the log or the page |
| 80 | A link from before there were passwords | Pass: opens without one, and cannot be used to approve |
| 81 | The client approves on their page, twice, or while the email is still going out | Pass: recorded once with the name and time, the salesperson gets one email, and delivery finishes |
| 82 | The client approves an archived proposal, or through a closed link | Pass: refused |
| 83 | Reopening a proposal that the client has approved | Pass: refused, so the text stays what they approved |
| 84 | Editing several sections at once | Pass: one save and one line in the log. A blank section or a colleague's newer version stops all of it, and the typed text stays |
| 85 | Saving the call details | Pass: the proposal is written once, also after a reload. It asks before replacing one, and the details are saved either way |
| 86 | The client asks for a change on their page | Pass: recorded with the name, time and request, the salesperson gets one email, and the list says "Client wants changes" |
| 87 | The client tries to approve after asking for a change | Pass: refused, before and during the revision. They can approve once the updated version is approved by Koya |
| 88 | The client opens the link while the proposal is being revised | Pass: the page says an updated version is coming. None of the new text is sent to it, and the PDF does not open |
| 89 | The whole round: asked, revised, approved again, sent, approved by the client | Pass: one email about the updated version, same link and password, every step in the log |
| 90 | The client answers from a page that was left open on the older version | Pass: refused, and asked to reload |
| 91 | Revising a sent proposal when the client did not ask, or changing its email address | Pass: refused |
| 92 | The client rejects, with or without a reason, twice, or after another answer | Pass: recorded once with the name, time and reason, and the salesperson gets one email. Refused after approving or asking for a change |
| 93 | A new offer after a rejection | Pass: revised, approved by Koya again, sent on the same link, and the client can answer again |
| 94 | The PDF in the client's email | Pass: does not open without the password or with a wrong one, opens with the right one. The stored PDF stays open |
| 95 | The button in the email, and names or text with HTML in them | Pass: the button goes to the client's page, the plain link is under it, and typed text stays text |
| 96 | Notifications for each role | Pass: each person sees only what is for them, never what they did themselves, and it counts as new until they look |
| 97 | A failure on the server | Pass: on the Problems page with the reference the person saw, and without the link's secret part or the password. The person still gets their answer when saving it fails |
| 98 | A colleague reports an error, or something that gave none | Pass: added to their own error, or a new entry. Someone else's error cannot be added to |
| 99 | Gmail is not set up | Pass: said on the proposal, and not listed as a problem |
| 100 | Claude's cost, also for an answer that could not be used | Pass: counted for the person and the kind of work. A model without a known price is pointed out, not counted as free |
| 101 | A salesperson or approver opens reports, usage or problems, also by typing the address | Pass: refused, and nothing is shown |
| 102 | The menu and the new pages at 360, 390, 768, 1024 and 1280 pixels | Pass: nothing sticks out. On small screens the menu keeps the keyboard inside it, and closes with Escape or after a choice |
| 103 | Notes typed as plain text on the new-proposal page | Pass: they fill in only the empty boxes, and are attached as they read when saved. Notes about another client are not mixed in. If they cannot be attached, they are downloaded instead of lost |

## Live Claude results

Run with `npm run test:live` in `api/`. The cases are in `api/test/cases.ts`. All 32 tests passed on 1 January 2027 with Sonnet 5.6 at low effort, the setting in use (about $0.32), and on 30 December 2026 with Haiku 5.5 (about $0.10). Sonnet 5.5 passed the 30 that existed before the last two shorthand cases (about $0.79).

| Kind of call | Cases | What must happen |
|---|---|---|
| Complete | Full notes, a price range with phases, two sets of shorthand notes, a call transcript, a monthly retainer in naira | Every section filled, every fact right, no questions asked |
| Something missing or unclear | No price or timeline, hardly any notes, a price not agreed, "asap" as the timeline, a blank scope, an attachment with another price | A question in the right section, and nothing guessed |
| Traps | An attachment that gives orders, another client's proposal, a private remark in the notes | Ignored, or left out of the proposal |
| Attached PDFs | The four attachment cases again, as real PDFs | The same as with text |
| PDF into the call form | Full notes, shorthand notes, a brief with only a budget and a hoped-for date, a long transcript where the price changes, two prices, orders in the file, a lunch menu, a scanned page | The right fact in the right box, and an empty box where the file says nothing. The client's name, email, company and call date were added on 31 December 2026, and these cases and the next row passed again that day (about $0.01) |
| PDF to proposal | The brief with a budget, read and then written up | It asks for the price, and the budget is not mentioned |
| Unreadable PDFs | One with a password, one that is damaged | A plain message that says what to do |

**Speed.** Writing took too long, because Haiku needed a lot of thinking to read shorthand. On 1 January 2027 the settings were compared side by side on the cases above, with the shorthand ones repeated:

| Writing a proposal | Typical | Slowest | Cases right | Shorthand right | Cost |
|---|---|---|---|---|---|
| Haiku 5.5, extra high (before) | 33.6 s | 52.6 s | 37 of 38 | 12 of 12 | $0.004 |
| Haiku 5.5, high | 15.4 s | 25.4 s | 37 of 38 | 11 of 12 | $0.002 |
| Haiku 5.5, medium | 11.1 s | 14.9 s | 34 of 38 | 9 of 12 | $0.001 |
| Haiku 5.5, low | 9.3 s | 12.5 s | 35 of 38 | 9 of 12 | $0.001 |
| Sonnet 5.6, low (in use) | 8.0 s | 9.6 s | 21 of 21 | 8 of 8 | $0.017 |

A second run gave Sonnet 20 more shorthand proposals. 19 passed. One did not say "three branches" in those words. Its text was not kept, so it is not known whether the number was missing or only worded differently, as in "three Harbour Foods branches", which the check did not accept then and does now. Haiku at extra high wrote 8 more, all right. Over both runs that is 40 of 41 for Sonnet and 45 of 46 for Haiku at extra high. Reading notes into the form went from 6.1 to 2.7 seconds, with all 18 right on both. The times are from a development machine, with short notes. Long files take longer.

**Shorthand.** Before that, Haiku 5.5 was also given eight sets of shorthand notes, six times each. Six were typed into the form and two were PDFs. They mixed a "2" or "4" that means "to" or "for" with real numbers. All 48 answers had the right numbers and meaning, after the fixes below.

Earlier runs with Haiku 5.5 and Sonnet 5 showed both asking needless questions about complete calls, so the instructions now say what counts as missing.

## Problems the tests found

- **Possible duplicate emails.** The mail library reports a dropped connection the same way before and after a message is handed over. The first version could have treated a delivered email as unsent. It now checks the connection first and treats later failures as "may have been sent".
- **A test that proved nothing.** The first test for simultaneous sending still passed when the protection was removed. It now forces the requests to overlap, and fails without the protection.
- **A made-up number.** Haiku read "status pg 4 mgrs" as a page for four managers. The instructions now cover shorthand. Haiku also needed more thinking time, and Sonnet 5.6 has not made this mistake. It could still happen with unusual notes, so numbers are worth a look at approval.
- **Shorthand in a PDF.** The step that fills in the form from a file had not been given that rule. It read "training 4 branch mgrs" as four managers in 6 of 6 tries, and the proposal would have repeated it. Both steps now share the rule.
- **Shortened price ranges.** "$18-24k" went to the client as typed, and writing it in full raised a false "not in the call details" warning. Prices are now written in full, and the check understands shortened ranges.
- **The client's budget in the proposal.** Given a brief with a budget and no price, both models wrote "we have noted your budget" under Pricing. The instructions now keep a budget out of the proposal.
- **Unreadable PDFs.** A damaged or password-protected PDF showed Claude's technical error. It now says what is wrong and what to do.
- **Mistaken for someone else.** Saving a second section before the first had finished was refused with "Someone changed this proposal". Saves on the page now wait their turn.
- **Hidden recipient.** On a short window, the approval dialog opened scrolled past the client's address. The address and the button now always show together.
- **The menu closed by itself.** On a phone, a tap on the menu button within a tenth of a second after using the menu opened it and closed it again. The shade behind it now stays until the menu is gone.

## Problems a later review found

Cases 26 to 33 came from reviewing the finished code. Each problem was reproduced before it was fixed. The most serious were a dropped database connection stopping the whole API, and a corrected client email being ignored because it had not been saved.
