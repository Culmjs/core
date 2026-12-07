# Security

## Supported versions

Culm is a beta. Only the newest release gets fixes.

## Reporting a vulnerability

Report it privately on GitHub: on the repository's **Security** tab, choose **Report a vulnerability**. Do not open a public issue.

Include the Culm version, what an attacker can do, and the smallest site or document that shows it. You will get a reply within seven days.

## What Culm does and does not protect

The limits are documented, and a report is most useful when it shows a guarantee in these pages failing:

- [The site policy](docs/app/policy.md): what a page may load and send, and where that policy is only a `<meta>` tag.
- [Packages](docs/app/packages.md): approval, fingerprints, framed islands and their limits.
- [Islands](docs/app/islands.md): an in-page island is trusted code with the page's rights.

Schema validation and package approval are not complete isolation. A package you mark `trusted` can run in the page as your own code does.
