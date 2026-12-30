# Testing evidence

**Status on 30 December 2026.** The automated tests pass on a development machine. They run the real API and database schema, with stand-ins for Claude, Gmail, sign-in and file storage, and an in-memory Postgres. What the API sends to Supabase is checked against a small stand-in server. Live results with real Claude, Gmail and Supabase are **not done yet** and are marked "Pending". Gmail is on hold, so live delivery (6 and 7) waits for that.

## PRD scenarios

| # | Scenario | Expected | Automated result | Live result |
|---|---|---|---|---|
| 1 | Normal proposal | All seven sections, no gaps | Pass (canned Claude answer) | Pending |
| 2 | Missing information | Questions and markers, no invented price or timeline, submit blocked | Pass | Pending |
| 3 | Supporting material | Used in a relevant section and listed as used | Pass for passing files to Claude and recording their use. Relevance needs the live test | Pending |
| 4 | Section regeneration | Only that section changes, and only when accepted | Pass | Pending |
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
| 18 | Submit without a client email | Pass: blocked |
| 19 | Request changes without a comment | Pass: refused |
| 20 | An attachment contains instructions to Claude | Pending: needs the live test |
| 21 | An old proposal for another client is attached | Pending: needs the live test |
| 22 | Claude times out, refuses, is overloaded or is cut off | Pass: clear message, draft kept, retry works |
| 23 | Oversized, unsupported or mislabelled files | Pass: refused with a reason |
| 24 | A guessed private link, or one opened before sending | Pass: not found, no internal data |
| 25 | ₦, accented names and long text in the PDF | Pass |
| 26 | The database cannot be reached | Pass: the request fails with an error and the API keeps running |
| 27 | Submit with a new client email typed but not saved | Pass: blocked, and says what to save |
| 28 | Money written as NGN4,500,000, N4.5m or USD500, or matching only the call date | Pass: flagged |
| 29 | A price given in another box, or missing from the attached text | Pass: kept, or replaced with a question |
| 30 | Opening the call details while a section has unsaved text | Pass: the text is still there |
| 31 | Downloading the PDF before approval | Pass: every page says "Draft, not approved" |
| 32 | A removed team member uses the app | Pass: refused at once, and can be restored |
| 33 | The API starts on Vercel with a localhost link address | Pass: refuses to start |
| 34 | Two people's sessions are renewed at the same moment | Pass: each gets their own |
| 35 | A session runs out while two tabs are open, then one signs out | Pass: renewed once, and both tabs sign out |
| 36 | The publishable key is used on the database directly | Pass: no table or function is open to it |
| 37 | A proposal is approved before Gmail is set up | Pass: approval kept, and it says email is not set up |
| 38 | Several attachments are added at the same moment | Pass: never more than five |
| 39 | Someone guesses passwords for one account, or tries many accounts from one address | Pass: stopped after 10 and 30 attempts, with the time to wait |
| 40 | One person keeps asking Claude for new text | Pass: stopped after 60 in an hour, others unaffected |
| 41 | The answer to "Save" is lost and the salesperson saves again | Pass: one proposal |
| 42 | Two salespeople have the same client | Pass: both, and the approver, are told. Neither salesperson can open the other's proposal |
| 43 | The Claude credit runs out | Pass: says so, and the draft is kept |

## Problems the tests found

- **Possible duplicate emails.** The mail library reports a dropped connection the same way before and after a message is handed over. The first version could have treated a delivered email as unsent. It now checks the connection first and treats later failures as "may have been sent".
- **A test that proved nothing.** The first test for simultaneous sending still passed when the protection was removed. It now forces the requests to overlap, and fails without the protection.
- **Hidden recipient.** On a short window, the approval dialog opened scrolled past the client's address. The address and the button now always show together.

## Problems a later review found

Cases 26 to 33 came from reviewing the finished code. Each problem was reproduced before it was fixed. The most serious were a dropped database connection stopping the whole API, and a corrected client email being ignored because it had not been saved.
