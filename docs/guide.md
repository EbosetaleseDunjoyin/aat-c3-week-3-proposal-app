# Koya proposals: how it works

**Purpose.** Sales proposals took too long to write, and their quality depended on who wrote them. This app drafts them from call notes and keeps a person in control before anything reaches a client.

**The path of a proposal**

1. A **salesperson** types or pastes their notes as plain text, or uploads one PDF, TXT or MD file from the call, and Claude fills in the client and call details it finds. Anything missing stays blank for them to type, and they check the rest, above all the client's email, because the proposal is sent there. They can also type it all in. The notes and the file are attached to the proposal when they save. To attach more before Claude writes, they choose *Save without writing*: notes, a brief or an earlier proposal (PDF, TXT, MD or pasted text). Anyone who can open the proposal can download its attachments. If the notes or a second file are about another client, the app asks before it uses them, and then replaces everything in the form, so two clients are never mixed.
2. *Save and write the proposal* has **Claude Sonnet 5.6** write seven sections, usually in about 10 seconds: introduction, project scope, recommended approach, deliverables, timeline, pricing and next steps. When the call details are changed later, the app asks before it writes the proposal again, because that replaces every section.
3. *Edit* opens all seven sections at once, and one save keeps them all. The salesperson can also ask Claude for a new version of one section. A new version is only saved if they accept it.
4. Everyone who can approve it gets an email with a link to it. An **approver** approves it or sends it back with a comment. The text is locked while they review it.
5. Approval creates the PDF, stores it, and emails it to the client with a button to their private page. The client can read the proposal there, download it as a PDF, and approve it, ask for a change or reject it. If the email cannot go out, the link already works and can be sent by hand. Reopening a proposal the client has not answered closes it. After sending, the owner or an admin can close the link, for example when it went to the wrong person, and open it again.

**The password on the client's link.** A proposal gets a password when it is first submitted, and keeps it. Everyone who can open the proposal sees it under *Next step*, with a *Copy* button. The client's email includes it, under the link. That is easy for the client, but it also means that anyone who gets that email, or has it forwarded, can open the proposal and answer for the client. The password still stops someone who has only the link or only the PDF. On the page, capitals, spaces and the dash do not matter. The PDF in the email is locked with the same password, so a copy that is passed on without the email does not open. A PDF reader is strict, so there the password has to be typed exactly. The PDF that the client downloads from the page, and the one that staff download, are not locked. Without it, the page and the PDF show nothing about the proposal. Links that were approved or waiting for approval before passwords were added open without one.

**When the client approves.** Under the proposal, the client types their name and presses *Approve this proposal*. They can do that once and cannot undo it. The list and the proposal then say *Approved by the client*, the log keeps the name and the time, and the owner gets an email (the admins, if the owner has left). It is a record, not a legal signature. After that the proposal cannot be reopened for editing. Archived proposals and links without a password cannot be answered on the page, so those clients reply to the email.

**When the client wants a change.** They press *Ask for a change* instead and write what should be different. The proposal then says *Client wants changes*, the owner gets the request by email, and it shows under *Next step*. From that moment the client cannot approve that version.

1. The owner or an admin presses *Revise the proposal*, which opens it for editing. The client's page now only says that an updated version is on its way.
2. It is submitted and approved inside Koya again, like the first time.
3. The client gets an email about the updated version, with the same link and the same password, and can approve it or ask for another change.

A client can ask once for each version, and replies to the email to add something. A proposal that was sent can only be revised when the client asks for a change or rejects it on their page, and it keeps the client's email address. If a client asks by phone, tell them to use the page.

**When the client rejects.** They press *Reject*, can say why, and confirm. That is their one answer to that version. The proposal then says *Rejected by the client*, the owner gets an email with the reason, and it shows under *Next step*. You can leave it there. Or press *Revise the proposal* to make a new offer, which goes the same way as after a change request: approved by Koya again, same link, same password.

**Following the client's answers.** The list counts *Sent, no answer yet*, *Client wants changes*, *Approved by the client* and *Rejected by the client* separately, and each count shows only those proposals. While a proposal is being revised, it is counted as a draft or as waiting for approval. The log keeps every answer, with the name and the time.

**The menu.** It is on the left on a laptop, and behind the button at the top left on anything smaller. The yellow number next to *Notifications* counts what is new.

**Notifications.** Approvers and admins see what waits for their approval. Owners see when their proposal was sent back, sent or could not be sent, and what the client answered. Admins also see new problems and reports from colleagues. Opening the page marks everything as read. The app looks for news once a minute while it is open, and keeps 60 days. It does not send anything to a phone or computer when the app is closed.

**When information is missing.** Claude is told to ask and never guess. A gap appears as a highlighted *[To be confirmed]* with a question beside it, and the proposal cannot be submitted until it is filled. The app removes a price that is in neither the call details nor the attached text. It removes a timeline when none was entered and nothing was attached. Other money figures it cannot find, and a timeline that may come from an attachment, are flagged for checking. Figures inside attached PDFs cannot be checked automatically.

**Roles**

| | Salesperson | Approver | Admin |
|---|---|---|---|
| Write and submit | their own | no | all |
| See | their own | all submitted | all |
| Approve | no | yes, except their own | yes, including their own |
| Team, reports, Claude usage, problems | no | no | yes |

**When someone leaves.** An admin sets their role to *removed* on the Team page. They lose access at once, and their proposals and log entries stay. Replies to proposals that were already sent still go to their own email address. For one sent after they left, replies go to the person who sends it. The approver sees that address before approving.

**Passwords.** An admin picks someone's first password. Everyone can change their own under their name in the menu, and an admin can reset one that was forgotten. Either way the old password stops working and the person is signed out everywhere else.

**Archiving.** The owner or an admin can archive a proposal from the menu on its row. It leaves the list and is shown only under *Archived*. It cannot be edited, approved or sent until it is restored, and then it is back at the stage it was in. Nothing is deleted, and a client who already has the link can still open it, unless it was closed. A proposal cannot be archived while its email is going out.

**Why nothing goes out unapproved.** The API saves the approval before it starts sending. The database also refuses to mark a proposal as sending or sent unless it has an approver. A PDF downloaded before approval says *Draft, not approved* on every page.

**When something fails.** The proposal page names the step that failed (PDF, storage, email, log or record) and the reason. The approval is kept, and *Send again* repeats only the delivery. If the email may already have gone out, the app does not retry. It asks someone to check the Gmail Sent folder first. Server logs carry the same reference number that the user sees.

**Problems.** Every failure on the server is saved for admins on the *Problems* page: what failed, when, for whom, on which proposal, and the reference the person saw. Search for the reference to find it. An error with a reference has a *Report this* link, and *Report a problem* in the menu works for anything else. Admins mark a problem as solved when nobody has to look at it any more. It never holds a password, the secret part of a client's link or proposal text. Mistakes a person can put right themselves are not listed, and neither is Gmail not being set up. If the database itself is down, only the server log has the error.

**Reports.** For admins: how many proposals are new, how many became ready for the client, what clients said, how long they took, the same for each person, and the reasons for rejecting. A proposal counts in the period in which Koya first approved it, as it stands today. Prices are free text, so no money is added up.

**Claude usage.** For admins: how often Claude was used and what that cost, for each person and each kind of work. It is an estimate from the length of each answer and the prices of December 2026 (`api/src/ai/price.ts`), and it starts on the day this version goes live. The real bill is on Claude's own billing page.

**When someone adds the same proposal twice.** The client's email and the call date are required, and together they identify a proposal. If the same client (email or company name) already has a proposal from that call, the form stops, says whose it is and its status, and keeps what was typed. The salesperson can open the first one if their role allows, or choose *Save it as a separate proposal* when a second one is right.

**When two people have the same client.** A client is identified by their email address or company name. If another proposal exists for that client, the salesperson and the approver see whose it is and its status before anything is sent. They can open it only if their role allows. It is a warning, not a block, because a second proposal can be right.

**Limits against misuse.** In 15 minutes: 10 sign-in attempts per account from one internet address, 30 per address in total, and 100 per account from everywhere. So a stranger with a few wrong guesses does not lock someone out. A client's link takes 20 tries from one address and 100 from everywhere, also in 15 minutes. In an hour: 60 requests to Claude per person. After that the app says how long to wait.

**Claude credit.** Admins have a link on the *Claude usage* page to the Claude billing page, which shows what is left. Anthropic does not let an app read the balance. If the credit runs out, writing stops with a message that says so, and drafts are kept.

**The record.** Every proposal is in the register, with a log of who did what and when. Log entries cannot be edited or deleted through the app. If the log cannot be written, the change it describes is not saved either.

**Email is on hold.** Until Gmail is set up, approving a proposal saves the approval and the PDF, then stops at the email step and says so. *Send again* delivers it later. Submitting and the client's answers work too, but nobody gets an email about them, and the activity log says so. *Notifications* does show them. Tell the client yourself when a proposal or an updated version is approved.

**Built with.** Next.js with shadcn/ui (web), NestJS (API), Supabase (database, sign-in, file storage), the Claude API, and Gmail for email.

**Limits.** Five attachments per proposal, 4 MB each. No Word files or client signatures. Proposals are archived, never deleted. A sent proposal cannot be sent again to another address: close its link and save a separate proposal. The register shows the 1,000 most recent proposals.
