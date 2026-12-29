# PR Welcome Checker

English | [简体中文](README.md)

Enter a GitHub repository to inspect external contributors' merge rates, closure rates and review-cycle trends. The app is dependency-free and performs all analysis in your browser.

## Getting started

No install or build step is required. Open `index.html` in a modern browser or deploy the directory to any static web server.

## Features

- Accepts `owner/repo` or a complete GitHub repository URL.
- Filters results from the last 3 months, 1 year, 3 years or all history.
- Reports merged, closed and currently open PRs from external contributors.
- Shows merge rate, average review time, median review time, trends and period details.
- Lists the slowest merged external PRs.
- Offers smart, head-repository and author-association methods for identifying external contributors.
- Optionally includes bot accounts.
- Supports light/dark themes, custom accent colors and mobile layouts.
- Supports a custom GitHub Personal Access Token for a higher API quota.

## Definitions

Smart classification combines PR head-repository evidence, GitHub author identity and repository ownership. Once an author matches an internal-member rule, all of their PRs are treated as internal.

- Review time is the time from PR creation to merge.
- Merge rate includes only finished PRs from external contributors.
- Some projects merge code through bots, manual cherry-picks or other workflows and close the PR afterward. A closed-not-merged PR is not necessarily a rejection.
- Former members, changed permissions and unpublicized organization membership may not be identifiable.
- Historical merge rates do not guarantee that a future PR will be accepted.

Trend analysis is not shown when fewer than 10 merged PRs are available.

## API and privacy

The app reads `/repos/{owner}/{repo}/pulls` through the GitHub REST API.

Anonymous requests are normally limited to 60 requests per hour. A GitHub Token usually raises the limit to 5,000 requests per hour. Narrow the time range for large repositories.

A custom Token is stored only in your browser's `localStorage` and sent only to `api.github.com`. Public repositories require no Token permissions.

Repository and PR data are processed in the browser. No data is uploaded to another server.

## Development

The project has no dependencies. Edit `index.html` directly; no build is required.

> [!tip]
> Start a local static server:
>
> ```sh
> python3 -m http.server 8080
> ```
>
> Open `http://localhost:8080/`.

## License

[AGPL-3.0](LICENSE)
