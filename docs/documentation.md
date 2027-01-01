# Koya proposals: system documentation

Sales proposals took too long to write, and their quality depended on who wrote them. This app uses Claude to turn discovery-call notes into a draft proposal, and nothing is sent to a client until a person approves it.

## From call to client

1. **Call details.** A salesperson types them in, or gives Claude plain-text notes or a PDF, TXT or MD file and checks what it fills in. Supporting files can be attached.
2. **Draft.** When the details are saved, Claude writes seven sections: introduction, project scope, recommended approach, deliverables, timeline, pricing and next steps.
3. **Revise.** The salesperson edits the whole proposal at once, or asks Claude to rewrite one section. A rewrite is saved only if they accept it, and the other sections stay as they are.
4. **Approve.** An approver approves the proposal or sends it back with a comment. The text is locked during review.
5. **Deliver.** Approval creates and stores a PDF, then emails it to the client with a button to their private page. The salesperson gives them the password for both separately. On the page the client can approve the proposal, ask for a change or reject it.
6. **Change.** If the client asks for a change, or Koya makes a new offer after a rejection, the salesperson revises the proposal and an approver approves it again. The client cannot approve until that updated version is out, on the same link.

## Safeguards

- **Missing information.** Claude is told to ask, not guess. A gap shows as *[To be confirmed]* with a question, and the proposal cannot be submitted until it is filled.
- **Approval.** The API sends nothing without a saved approval, and the database refuses to mark a proposal as sent without an approver.
- **The client's copy.** The page and the attached PDF open only with the password, which is never in the email. Repeated guesses on the page are stopped.
- **Failures.** The page names the step that failed and why. The approval is kept, and *Send again* repeats only the delivery. If the email may already have gone out, the app asks someone to check Gmail first. Admins see everything that went wrong on a *Problems* page, and anyone on the team can report something there.
- **Duplicates.** A second proposal for the same client and call date is stopped, unless the salesperson chooses to save it separately.
- **Records.** The list shows which clients have approved, want changes, said no or have not answered, and *Notifications* tells staff when something needs them. Every proposal has a log of who did what and when. Proposals are archived, never deleted.

## Who can do what

| | Salesperson | Approver | Admin |
|---|---|---|---|
| Write and submit | Their own | No | All |
| See | Their own | All submitted | All |
| Approve | No | Yes, except their own | Yes, including their own |
| Team, reports, Claude usage, problems | No | No | Yes |

## How it is built

| Part | Built with | What it does |
|---|---|---|
| Web app | Next.js | Staff screens and the client's proposal page |
| API | NestJS | Permissions, approval rules, PDFs and every call to the services below |
| Data | Supabase | Database, sign-in and private file storage |
| Writing | Claude Haiku 5.5 | Reads uploaded files, writes drafts and rewrites sections |
| Email | Gmail | Sends the client the link and the PDF, and tells staff when a proposal is waiting or the client has answered |

## Known limits

- Until Gmail is set up, approved proposals stop at the email step. The client's link already works, so it can be sent by hand.
- Figures inside attached PDFs cannot be checked automatically, so check the price and timeline before approving.
- Each proposal can have five attachments of up to 4 MB each. Word files and client signatures are not supported: a client's approval is a record of their name and the time.
