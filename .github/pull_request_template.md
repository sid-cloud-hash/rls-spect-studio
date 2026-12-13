## Summary

<!-- What changed and why. Link the related issue. -->

## Checklist

- [ ] `npm run lint`
- [ ] `npm run typecheck`
- [ ] `npm test`
- [ ] `npm run build`
- [ ] `npm run test:e2e` (if UI or routes changed)
- [ ] `npm run test:e2e:generate` run and regenerated pack committed (if `pgtap.ts` or `e2e/harness.ts` changed)
- [ ] Tests added for parser, engine or generator changes, with the exact SQL / TAP input
- [ ] Matching contract doc in `docs/` updated if behavior changed
- [ ] No secrets, real project data or "secure" / "certified" wording added
- [ ] `CHANGELOG.md` updated for user-visible changes
