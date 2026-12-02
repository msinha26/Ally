# CI

The pipeline lives in [`ci.yml.disabled`](ci.yml.disabled), **not** in
`.github/workflows/`, and so it does not run.

## Why

Pushing a file into `.github/workflows/` needs an OAuth token carrying the
`workflow` scope. The token used to create this repository did not have it, and
GitHub rejects the whole push rather than the single file:

```
refusing to allow an OAuth App to create or update workflow
`.github/workflows/ci.yml` without `workflow` scope
```

The content is unchanged — 221 lines, exactly as written. Only its path differs.

## Turning it on

```bash
gh auth refresh -h github.com -s workflow
git mv .github/ci.yml.disabled .github/workflows/ci.yml
git commit -m "ci: enable the pipeline"
git push
```

Or create `.github/workflows/ci.yml` through the GitHub web UI and paste the
contents in — the web UI is not subject to the OAuth scope restriction.
