# Publishing a release

Releases are made on the GitHub website. `.github/workflows/release.yml` then builds the app,
runs lint, typecheck and tests, and attaches two files to the release: the static build as a zip
and the sample client report.

1. Make sure the version and date in `CHANGELOG.md` and `package.json` match the release
   (for example `1.1.0`).
2. On the repository page, open **Releases** (right side) > **Draft a new release**.
3. **Choose a tag**: type `v1.1.0` and pick **Create new tag: v1.1.0 on publish**. Target: `main`.
4. **Release title**: `v1.1.0`. Click **Generate release notes**, and paste the matching section
   of `CHANGELOG.md` above them if you like.
5. Click **Publish release**.
6. Open the **Actions** tab: the **Release** run attaches `rls-spect-studio-v1.1.0.zip` and
   `rlspect-sample-client-report-v1.1.0.html` within a few minutes.

Pushing a `v*` tag from a terminal also works; the workflow then creates the release itself.
