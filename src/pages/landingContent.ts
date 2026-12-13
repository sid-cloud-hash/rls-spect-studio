/** Copy and links for the landing page, kept apart from its layout in Landing.tsx. */

export const navLinks = [
  { href: '#workflow', label: 'Workflow' },
  { href: '#demo', label: 'Interactive demo' },
  { href: '#features', label: 'Product' },
  { href: '#trust', label: 'Principles' },
  { href: '#pricing', label: 'Pricing' },
];

/** The committed sample report, published next to the app on the live demo. */
export const SAMPLE_REPORT_HREF = `${import.meta.env.BASE_URL}sample-report/notely-client-report.html`;

/** Public GitHub issue form for reviewed checks; keeps the maintainer's email off the page. */
const REVIEW_REQUEST_HREF =
  'https://github.com/sid-cloud-hash/rls-spect-studio/issues/new?template=review_request.yml';

export const plans = [
  {
    name: 'Self-serve',
    price: 'Free',
    cadence: 'open source, runs in your browser',
    description: 'Everything you need to review the RLS in your own Supabase migrations.',
    features: [
      'Import migration files; nothing is uploaded',
      'Static RLS checks with plain-English fixes',
      'Client report you can download as HTML',
      'pgTAP test pack for a local Supabase stack',
    ],
    cta: 'Check your migrations',
    to: '/app/import',
  },
  {
    name: 'Reviewed for you',
    price: 'Per project',
    cadence: 'quoted after a first look',
    description:
      'For teams who want a person to read their policies, confirm each finding and hand over the fixes.',
    features: [
      'Every finding checked by hand',
      'Fix SQL written against your schema',
      'pgTAP pack run on a disposable local stack',
      'The client report, ready for your stakeholders',
    ],
    cta: 'Request a review',
    href: REVIEW_REQUEST_HREF,
    extra: { label: 'See a sample report', href: SAMPLE_REPORT_HREF },
  },
];

export const features = [
  {
    index: '01',
    title: 'A matrix worth reading',
    description:
      'Tables and operations become the rows. Real identities become the columns. Expected access and simulated observation sit on one calm surface.',
    tag: 'Access matrix',
  },
  {
    index: '02',
    title: 'Evidence with a grain',
    description:
      'Every check records how strong its trace is. A partial trace cannot masquerade as a confident verdict, and an absent trace cannot pass.',
    tag: 'Evidence',
  },
  {
    index: '03',
    title: 'Unknown stays unknown',
    description:
      'If the workbench has no observation, the cell remains not tested or in review. There is no automatic “safe” state to hide behind.',
    tag: 'Honest states',
  },
  {
    index: '04',
    title: 'Service role, held apart',
    description:
      'Privileged access bypasses RLS. It is shown for context, marked privileged, and excluded from every user-facing agreement count.',
    tag: 'RLS correctness',
  },
  {
    index: '05',
    title: 'Runtime without risk',
    description:
      'Everything runs in this browser. Demo runs use fictional fixtures; imported migration files and test output are parsed locally as text. No credentials, no network scan, no upload and no database query.',
    tag: 'Local by design',
  },
  {
    index: '06',
    title: 'Reports that travel',
    description:
      'Turn a run into an editorial evidence sheet you can print, save as PDF or share with the reviewer who was not in the room.',
    tag: 'Review handoff',
  },
];
