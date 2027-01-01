# The client asks for a change, and Koya tracks the answers

Status: approved by Koya on 1 January 2027. Builds on `2027-01-01-link-password-and-one-edit-design.md`.

## Why

A client could only approve a proposal. They should also be able to ask for a change, and the team should see at a glance who approved, who wants a change and who has not answered.

## Decided by Koya

- On their page the client approves the proposal or asks for a change.
- After asking for a change, the client **cannot approve until the changed version has been sent to them**.
- The team can revise and send again a proposal that was already sent. An approver has to approve it again first.

## How it works

- **Asking.** Name and what should change, once for each version. The salesperson gets it by email and under "Next step" (the admins do, if the salesperson has left).
- **Revising.** "Revise the proposal" clears Koya's approval and opens the text for editing. A sent proposal that the client did not ask to change still cannot be reopened.
- **Meanwhile** the client's page shows their request and says that an updated version is coming. Once revising has started it no longer shows the old text or PDF. Unapproved text never reaches the page: the database leaves it out.
- **Sending again.** Koya's approval opens the page with the new text, clears the request and sends an email that says it is an updated version. Same link, same password. The client can answer again.
- **An answer belongs to one version.** The page sends back which version it shows. If a newer one was approved since, the answer is refused and the client is asked to reload.
- **Approved is final** on the page, as before.
- **Same address only.** A proposal that was sent keeps its client email, because whoever got the first version still has the link and the password. For another address, save a separate proposal. This rule existed already, and revising must not open a way around it.
- **Closed link.** Open it again before revising, or the client would get an email with a link that does not work.
- **The list** has the stages "Sent, no answer yet", "Client wants changes" and "Approved by the client" in place of "Sent". While a proposal is being revised it is a draft again, with "Client wants changes" under it.
- **The record.** Each request and approval is a line in the activity log with the name, so earlier rounds stay visible.

## Approaches

| Option | Trade-off |
|---|---|
| **Three columns for the open request, next to the client's approval (chosen)** | Delivery, approval and archiving keep working on the same statuses. The stage in the list is worked out from them. |
| New statuses in the database | One field to look at, but an answer can arrive while the email is still going out, and a status can only say one of the two. |
| A table of answers | Full history in one place, but the activity log already has it. |

## Left out

Comments on single sections, a side-by-side view of two versions, adding to a request after sending it (the client replies to the email), and files from the client.
