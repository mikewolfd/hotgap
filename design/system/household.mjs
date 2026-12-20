// Turns the model's own output for one family into the amounts the mock reads, at every pay. Every amount is yearly.

/** One yearly pay, in the words the mock uses. Every amount is yearly. */
function household({
  earnings,
  netIncome,
  medicalOOP,
  childcareBill = 0,
  programs: priced,
  childPrograms = {},
  stateCredits = 0,
  otherBenefits = 0,
}) {
  // A family with no child care to pay for has no figure for it, not a zero.
  const programs = { childcare: 0, ...priced };
  const credits = programs.eitc + programs.ctc + stateCredits;
  const help = programs.snap + programs.wic + programs.tanf + programs.schoolmeals + programs.childcare + otherBenefits;
  return {
    net: netIncome,
    taxes: earnings + credits + help - medicalOOP - childcareBill - netIncome, // the model gives the total, not the taxes
    credits,
    snap: programs.snap,
    wic: programs.wic,
    cash: programs.tanf,
    meals: programs.schoolmeals,
    other: otherBenefits,
    childcareHelp: programs.childcare,
    premium: medicalOOP,
    childcareBill,
    premiumHelp: programs.aca,
    ownCoverage: programs.medicaid - (childPrograms.medicaid ?? 0),
    kidsCoverage: (childPrograms.medicaid ?? 0) + (childPrograms.chip ?? 0),
  };
}

/** The family at every pay. Stops at once on a figure that isn't a number, because a blank reads as "no change" everywhere after this. */
export function pointsOf(priced) {
  const points = priced.map(household);
  // Money that comes at no pay at all, such as Alaska’s dividend, is not a tax below zero.
  const paidAnyway = Math.max(0, -points[0].taxes);
  return points.map((point, i) => {
    const ready = { ...point, other: point.other + paidAnyway, taxes: point.taxes + paidAnyway };
    for (const [what, amount] of Object.entries(ready))
      if (!Number.isFinite(amount)) throw new Error(`${what} at ${priced[i].earnings} is ${amount}`);
    return ready;
  });
}
