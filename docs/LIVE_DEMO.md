# Live demo on GitHub Pages

The demo is the normal app built as static files and published by
`.github/workflows/pages.yml` to <https://sid-cloud-hash.github.io/rls-spect-studio/>. It is free
for public repositories, needs no server and no account other than GitHub, and holds only
fictional demo data. Visitors' imports stay in their own browser.

## One-time setup (about one minute, on the GitHub website)

1. Open the repository's **Settings** tab, then **Pages** in the left menu.
2. Under **Build and deployment**, set **Source** to **GitHub Actions**. There is nothing else to fill in.
3. Open the **Actions** tab, choose **Live demo (GitHub Pages)** on the left, then
   **Run workflow** > **Run workflow**. (After this, every merge into `main` republishes the demo.)
4. When the run shows a green tick (about two minutes), open
   <https://sid-cloud-hash.github.io/rls-spect-studio/>.
5. Optional: on the repository's main page, click the gear next to **About**, tick
   **Use your GitHub Pages website**, and save, so the link shows at the top of the repository.

If step 3's run fails at **Deploy to GitHub Pages**, step 2 was not saved: repeat it and re-run.

## How it works

- `RLSPECT_BASE=/<repo>/` makes Vite build asset URLs under the repository's sub-path, and
  `App.tsx` passes the same base to React Router.
- GitHub Pages has no rewrites for single-page apps, so the workflow copies `index.html` to
  `404.html`; deep links such as `/app/import` then load the app.
- The sample client report is copied to `/sample-report/notely-client-report.html` so it can be
  opened in a browser.
- The build keeps the Content-Security-Policy from `vite.config.ts`; the demo makes no
  external requests.
