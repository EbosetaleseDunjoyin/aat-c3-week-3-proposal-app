# Koya proposals: how it works

**Purpose.** Sales proposals took too long to write, and their quality depended on who wrote them. This app drafts them from call notes and keeps a person in control before anything reaches a client.

**The path of a proposal**

1. A **salesperson** enters the call details and attaches notes, a brief or an earlier proposal (PDF, TXT, MD or pasted text).
2. **Claude Sonnet 5** writes seven sections: introduction, project scope, recommended approach, deliverables, timeline, pricing and next steps.
3. The salesperson edits any section, or asks for a new version of one. A new version is only saved if they accept it.
4. An **approver** approves it or sends it back with a comment. The text is locked while they review it.
5. Approval creates the PDF, stores it, and emails the client a private link. The client can read the proposal there and open it as a PDF.

**When information is missing.** Claude is told to ask and never guess. A gap appears as a highlighted *[To be confirmed]* with a question beside it, and the proposal cannot be submitted until it is filled. The app removes a price that is in neither the call details nor the attached text. It removes a timeline when none was entered and nothing was attached. Other money figures it cannot find, and a timeline that may come from an attachment, are flagged for checking. Figures inside attached PDFs cannot be checked automatically.

**Roles**

| | Salesperson | Approver | Admin |
|---|---|---|---|
| Write and submit | their own | no | all |
| See | their own | all submitted | all |
| Approve | no | yes, except their own | yes, including their own |
| Manage the team | no | no | yes |

**When someone leaves.** An admin sets their role to *removed* on the Team page. They lose access at once, and their proposals and log entries stay. Replies to their proposals still go to their own email address.

**Why nothing goes out unapproved.** The API saves the approval before it starts sending. The database also refuses to mark a proposal as sending or sent unless it has an approver. A PDF downloaded before approval says *Draft, not approved* on every page.

**When something fails.** The proposal page names the step that failed (PDF, storage, email, log or record) and the reason. The approval is kept, and *Send again* repeats only the delivery. If the email may already have gone out, the app does not retry. It asks someone to check the Gmail Sent folder first. Server logs carry the same reference number that the user sees.

**The record.** Every proposal is in the register, with a log of who did what and when. Log entries cannot be edited or deleted through the app. If the log cannot be written, the change it describes is not saved either.

**Built with.** Next.js (web), NestJS (API), Supabase (database, sign-in, file storage), the Claude API, and Gmail for email.

**Limits.** Five attachments per proposal, 4 MB each. No Word files, client signatures or alerts to approvers, who find waiting proposals in the register. The register shows the 200 most recent proposals.
