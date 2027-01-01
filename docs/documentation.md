# Koya proposals: system documentation

Sales proposals took too long to write, and their quality depended on who wrote them. This app uses Claude to turn discovery-call notes into a draft proposal, and nothing is sent to a client until a person approves it.

## From call to client

1. **Call details.** A salesperson types them in, or gives Claude plain-text notes or a PDF, TXT or MD file and checks what it fills in. Supporting files can be attached.
2. **Draft.** When the details are saved, Claude writes seven sections: introduction, project scope, recommended approach, deliverables, timeline, pricing and next steps.
3. **Revise.** The salesperson edits the whole proposal at once, or asks Claude to rewrite one section. A rewrite is saved only if they accept it, and the other sections stay as they are.
4. **Approve.** An approver approves the proposal or sends it back with a comment. The text is locked during review.
5. **Deliver.** Approval creates and stores a PDF, then emails it to the client with a button to their private page and the password for both. On the page the client can approve the proposal, ask for a change or reject it.
6. **Change.** If the client asks for a change, or Koya makes a new offer after a rejection, the salesperson revises the proposal and an approver approves it again. The client cannot approve until that updated version is out, on the same link.

## Safeguards

- **Missing information.** Claude is told to ask, not guess. A gap shows as *[To be confirmed]* with a question, and the proposal cannot be submitted until it is filled.
- **Approval.** The API sends nothing without a saved approval, and the database refuses to mark a proposal sent without one.
- **The client's copy.** The page and PDF need a password, sent in the same email. Repeated guesses on the page are stopped.
- **Failures.** The page names the step that failed and why. The approval is kept, and *Send again* repeats only the delivery. If the email may already have gone out, the app asks someone to check Gmail first. Admins see everything that went wrong on a *Problems* page, and anyone on the team can report something there.
- **Duplicates.** A second proposal for the same client and call date is stopped, unless the salesperson saves it separately.
- **Records.** The list shows which clients have approved, want changes, said no or have not answered, and *Notifications* tells staff when they are needed. Every proposal has a log of who did what and when. Proposals are archived, never deleted.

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
| Writing | Claude Sonnet 5.6 | Reads uploaded files, writes drafts and rewrites sections |
| Email | Gmail | Sends the client the link and PDF, and tells staff when a proposal waits or a client answers |

## Why Claude Sonnet 5.6

The app uses Claude Sonnet 5.6 at low effort, so it thinks only briefly before writing. The alternative was Claude Haiku 5.5, which was used first. Both were compared on the project's own test cases, with real Claude calls.

**Quality** came first, because a wrong number could reach a client. Sonnet got 40 of 41 test proposals right. Haiku did as well, with 45 of 46, but only at extra-high effort. With less thinking it sometimes read "status pg 4 mgrs", a page *for* managers, as *four* managers. **Latency** decided it, because a salesperson waits for the draft: about 8 seconds with Sonnet, against 34 with Haiku at that effort. **Cost** came last. Sonnet costs about four times as much, but that is $1.70 per 100 proposals instead of $0.40. **Task complexity** is moderate. Claude turns supplied facts into seven fixed sections and a person approves them, so the larger Opus 5.6 was not tested. It must still read shorthand and notice what is missing, which is where Haiku needed more time.

## Known limits

- Until Gmail is set up, approved proposals stop at the email step. The client's link already works, so it can be sent by hand.
- Figures inside attached PDFs cannot be checked automatically, so check the price and timeline before approving.
- Each proposal can have five attachments of up to 4 MB each. Word files and client signatures are not supported: a client's approval is a record of their name and the time.
