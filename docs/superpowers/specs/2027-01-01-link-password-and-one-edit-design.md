# Password and approval on the client's link, one edit, and writing on save

Status: approved by Koya on 1 January 2027

## Why

- Anyone who gets hold of a client's link can read the proposal and its prices. It should also need a password.
- Changing several sections means opening, editing and saving each one. It should be one edit and one save.
- A client who is happy with a proposal has no way to say so in the app.
- After saving the call details, a person still has to press "Write the proposal". Saving should be enough.

## Decided by Koya

- The password covers the client's page and the PDF.
- Staff see the password in the app and send it to the client separately. The email with the link never contains it.
- Links already sent keep working without a password.
- The client can approve the proposal on their page, after entering the password.
- One Edit opens all seven sections, with one Save. Rewriting one section with Claude stays.
- Saving the call details makes Claude write the proposal. If one is already written, the app asks first.

## What people will see

**The client**

```
  Your proposal from Koya Talent
  Enter the password we sent you separately.
  Password [              ]   ( Open the proposal )
```

The right password shows the proposal on the same page, with a button to download the PDF. Reloading asks for the password again. A wrong password says so and shows nothing about the proposal, not even the client's name.

Under the proposal, when it can be approved:

```
  Happy with this proposal?
  Your name [              ]   ( Approve this proposal )

  after:  Approved by Amara Obi on 4 January 2027
```

**Staff, in the "Next step" panel, from submitting onwards**

```
  Password for the client's link:  K7MP-4RWX   ( Copy )
  Send it by phone or WhatsApp, not by email.
```

**Editing**

```
  Lumen Health   [Draft]      ( Call details ) ( Download PDF ) ( Edit ) ( Write it again )

  Introduction   [ text box ]
  Project scope  [ text box ]
  ... all seven, each with its open questions beside it ...
  ------------------------------------------------------------
  ( Save proposal ) ( Cancel )            <- stays in view while scrolling
```

**Call details**

- New proposal: "Save and write the proposal" saves, attaches the files, opens the proposal and starts writing. "Save without writing" is there for someone who wants to attach more material first.
- Already written: after "Save details" the app asks "Write the proposal again with these details? This replaces every section, including your edits." Cancel keeps the text, and the details are saved either way.

## Approaches

**Checking the password**

| Option | Trade-off |
|---|---|
| **The client's browser sends the password to the API each time (chosen)** | Least code and nothing stored on the client's device. Reloading asks again. |
| Remember the client with a cookie | No second prompt, but the web app and API are on different addresses, so the web app would have to pass on every request and PDF. |
| Password protection from the hosting provider | No code, but one password for the whole site, which would lock staff out too. |

**Saving the edit**

| Option | Trade-off |
|---|---|
| **One request that saves any number of sections (chosen)** | All saved or none. Accepting a rewritten section uses it too, so the old request for a single section goes away. |
| Send the seven existing requests one after another | No API change, but a failure halfway leaves half the edit saved, with up to seven log lines. |

## How it works

**Password**
- New column `proposals.share_password`, empty for existing proposals. It is set on submitting, if there is none yet, so the approver sees the exact email. Reopening and submitting again keeps the same password, because the client may already have it.
- Eight random characters without look-alikes (no 0/O or 1/I/L). Capitals, spaces and the dash do not matter when typing it.
- Stored as readable text, because staff must be able to read it out. Only the API can read that table, and the proposal itself is in the same row.
- The API refuses the page and the PDF without the right password. At most 20 tries per link and address, and 100 per link, in 15 minutes.
- The email gains one line, only when there is a password: "It opens with a password, which {salesperson} will send you separately."

**The client's approval**
- The client types their name and presses the button once. They cannot undo it. To ask for changes they reply to the email, as now. It is a record, not a legal signature.
- New columns `accepted_at` and `accepted_by`. The word "accepted" keeps it apart from Koya's own approval, which still comes first. It is not a new status.
- Only for links with a password, and not while the proposal is archived. Pressing twice records it once.
- The list and the proposal show "Approved by client". The activity log gets a line with the name.
- The owner gets an email. If the owner has left, the admins do. If that email fails, the approval still counts and the failure is logged.
- A proposal the client has approved cannot be reopened for editing, because the text would no longer be what they approved.

**One edit**
- `PUT /proposals/:id/sections` takes the version and the sections that changed. It replaces `PUT /proposals/:id/sections/:section`.
- The version check stays: if a colleague saved first, the save is refused and the typed text stays on screen. A blank section is refused.
- One log line names the sections that changed. Saving without a change saves nothing.
- Cancel asks first if something was typed. Edit is off while a rewrite is open.
- "Before this can go for approval" links open the edit at the right section.

**Writing on save**
- Uses the existing `generate` request, so its checks, hourly limit and log stay the same.
- With no needs, scope or attachment there is nothing to write from: the details are saved and the page says what is missing.
- If writing fails, the details are kept and "Write the proposal" is there to try again.
- Reloading the page does not start writing a second time.
- It does not start while there are unsaved changes in the proposal text.
- Nothing is sent: submitting and approval work as before.

## Going live

Run `supabase/schema.sql` in Supabase **before** deploying. Until then, submitting a proposal fails. Proposals that are already approved, sent or waiting for approval at that moment have no password.

## Checks

- API tests: the client's approval (recorded once, needs the password, refused on old and archived links, blocks reopening); page and PDF refused without or with a wrong password, opened with the right one; the limit; old links still open; the password is in no email or public answer; several sections saved together or not at all; a stale save refused.
- Browser test: the full path from a saved form to the client opening the proposal with the password, one edit of several sections, and the question before rewriting.
- Update `docs/guide.md`, `docs/documentation.md`, `docs/design.md` and `docs/testing-evidence.md`. `docs/documentation.pdf` has to be exported again.

## Left out

- Choosing or changing a password by hand, and adding one to a link that was already sent. Closing the link still works for those.
- Telling the salesperson by email that a proposal was approved. The app does not do that today, so the password is shown from submitting onwards and can be sent early.
