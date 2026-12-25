// The notice that a member's profile waits for approval, sent to the administration by
// onUserApprovalPending. A profile sent back for revision returns to the queue, and its
// second notice reads like a duplicate of the first unless it says why it was sent. Pure, so
// it is testable without Firestore.

type Data = Record<string, unknown> | undefined;

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

/**
 * The opening lines when the profile had been submitted before; none the first time. `before`
 * is the profile as it was until this submission. The note is quoted only after a revision
 * request, which is what it was written for: in any other case it is an old one.
 */
function resubmissionLines(before: Data): string[] {
  if (before?.approvalStatus === 'needs-info') {
    const note = text(before.adminNote);
    return ['Submitted again after a revision request.', ...(note ? [`Note from the administration: ${note}`] : []), ''];
  }
  if (before?.approvalStatus === 'approved') return ['Submitted again after an earlier approval.', ''];
  return before?.approvalSubmittedAt ? ['Submitted again.', ''] : [];
}

export function buildUserApprovalEmailBody(args: { uid: string; before: Data; after: Data; reviewUrl: string }): string {
  const data = args.after ?? {};
  const name = text(data.fullName) || text(data.displayName) || `${text(data.firstName)} ${text(data.surname)}`.trim();

  return [
    ...resubmissionLines(args.before),
    `A user profile is ready for administrative approval.`,
    ``,
    `Name: ${name || '—'}`,
    `Email: ${text(data.email) || '—'}`,
    `UID: ${args.uid}`,
    `Identity document: ${text(data.identityDocumentPrimaryName) || 'uploaded'}`,
    ``,
    `Review this registration here:`,
    args.reviewUrl,
  ].join('\n');
}
