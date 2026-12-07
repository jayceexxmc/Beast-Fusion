export function stipendClaimPresentation(ready: boolean, busy: boolean, claimRecorded: boolean) {
  return {
    readyStyle: ready && !claimRecorded,
    disabled: !ready || busy || claimRecorded,
    buttonLabel: busy ? 'Claiming…' : claimRecorded ? 'Claimed' : 'Claim',
    status: busy
      ? 'Claiming your stipend…'
      : claimRecorded
        ? 'Claim recorded · updating cooldown'
        : ready
          ? 'Ready to collect'
          : null,
  };
}
