# Rejecting, notifications, reports and the sidebar: design

Agreed on 1 January 2027.

## Why

Nobody is told anything until Gmail is set up, a failure can only be found by opening the proposal it happened on, and Koya cannot see how proposals or Claude spending add up. Four more pages do not fit in the top bar.

## What was asked for

- A page that reports and logs errors, and a better looking app.
- Notifications, Claude usage, and reports.
- The client can reject a proposal too.
- A sidebar for the new pages, with icons, that works on every screen size.
- The PDF attached to the client's email, and a button in it that can be clicked. Asked for while this was being built.

## Approaches

| Part | Chosen | Not chosen, and why |
|---|---|---|
| Rejecting | The same fields and steps as a change request, plus `client_rejected` | Its own status and steps: the same rules twice |
| Notifications | Worked out from the activity log and the problems, with one "seen until" time for each person | A table with a row for each person: a second record that can disagree with the log |
| Claude usage | The token counts in each answer, saved with the price at that time | Anthropic's billing API: needs an admin key for the whole organisation, and does not know who used it |
| Problems | The API saves each failure it already gives a reference | An outside error service: another account, and client details would leave Koya |
| PDF in the email | Locked with the password of the link | Open: whoever gets hold of the email could read it, which is what the password is there to stop |
| Sidebar | Fixed from 1280 px. Below that, a top bar with a menu that slides in | Icons only on tablets: a third layout to keep up, and icons without words are harder to read |

## Rules

**Rejecting.** A third choice on the client's page, with an optional reason. It counts as their one answer to that version. Koya can leave it, or revise it: then it goes round as after a change request, with Koya's approval, the same link and the same password.

**Notifications.** Nobody is told about what they did themselves.

| Who | What |
|---|---|
| Approvers and admins | A proposal waits for approval, for as long as it waits |
| The owner (the admins, when the owner has left) | Sent back, approved and sent, sending failed, and the client's answers |
| Admins | A new problem or a report from a colleague, until it is solved |

Opening the page marks all as read. It looks once a minute while the app is in view, and keeps 60 days.

**Problems.** Every failure on the server that is not the person's own mistake: what failed, where, who was there, which proposal, and the reference they saw. Never a password, a link's secret part or proposal text. Anyone on the team can add what they were doing to an error, or report something that gave no error. Admins mark problems as solved. Nothing is deleted. Gmail not being set up is not a problem, it is a setting. When the database is down, only the server log has it.

**Reports** are for admins. A proposal counts in the period in which Koya first approved it, because that is when the client could open it, also while email is on hold. It is shown by where it stands now, so the parts add up. Prices are free text, so no money is added up.

**Claude usage** is for admins: uses and estimated cost, by person and by kind of work, from the day this goes live.

**Email.** Every email goes out as text and as HTML with the link as a button, and the plain link under it. The client's email carries the PDF, locked with their password. Links from before there were passwords get an open one. The approver sees the name of the attachment before sending.

**Design.** The nine stage boxes become small buttons with a count, yellow when something waits for us. Filters sit behind one button. The save buttons of the call details stay in view. A failed delivery is explained first, in plain words, with what to do.

## Left out

Notifications on a phone or desktop, marking one notification as read, a chart over time, downloading reports, a budget for Claude.
