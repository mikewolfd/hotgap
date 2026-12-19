const PROGRAM_INFO = {
  snap: { label: "SNAP (Food help)", short: "SNAP", rule: "130%-200% FPL (BBCE)" },
  wic: { label: "WIC (Infant/child food)", short: "WIC", rule: "185% FPL" },
  tanf: { label: "TANF (Cash assistance)", short: "TANF", rule: "State earned-income disregard" },
  schoolmeals: { label: "School Meals", short: "School meals", rule: "130% / 185% FPL" },
  childcare: { label: "Childcare Subsidy (CCDF)", short: "Childcare subsidy", rule: "State SMI exit threshold" },
  eitc: { label: "Earned Income Tax Credit", short: "EITC", rule: "Federal EITC phase-out" },
  ctc: { label: "Child Tax Credit", short: "CTC", rule: "Refundable CTC limit" },
  medicaid: { label: "Medicaid", short: "Medicaid", rule: "MAGI 138% FPL adult limit" },
  chip: { label: "CHIP (Kids health)", short: "CHIP", rule: "12-mo continuous eligibility", deferred: true },
  aca: { label: "ACA Premium Tax Credit", short: "Health premiums", rule: "Marketplace premium step" },
};
