# Notely: a deliberately vulnerable demo schema

Notely is a **fictional** notes app. Its two migration files contain nine deliberate Row Level
Security mistakes so RLSpect Studio's static review has something real to find. It is not a
real project and has never been deployed. Do not copy these policies.

| Table | Mistake | Finding |
| --- | --- | --- |
| `invoices` | RLS never enabled | RLS-001, high |
| `notes` | Any signed-in user can update any note (`USING (true)`) | RLS-002, high |
| `notes` | Inserts accept any `owner_id` (`WITH CHECK (true)`) | RLS-003, high |
| `team_members` | Admin check reads `user_metadata`, which users can edit | RLS-004, high |
| `recent_notes` | View without `security_invoker` shows every note title | RLS-008, high |
| `feedback` | Anonymous inserts accept any row | RLS-003, medium |
| `audit_events` | RLS on with no policies | RLS-006, low |
| `notes` | Delete policy has no `TO` clause | RLS-007, low |
| `profiles` | Every profile readable without signing in | RLS-005, low |

The resulting report is [docs/sample-report/notely-client-report.html](../../docs/sample-report/notely-client-report.html).
In the app, use **Import migrations > Try a vulnerable sample** to load these files.

Regenerate the sample report after changing these files or the rules:

```bash
npm run report:sample
```

A unit test fails if the committed report no longer matches what the code produces.
