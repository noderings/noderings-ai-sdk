# Security policy

## Reporting a vulnerability

Please do not open a public issue for security problems. Report them privately, either:

- on GitHub: **Security → Report a vulnerability** in
  [noderings/noderings-ai-sdk](https://github.com/noderings/noderings-ai-sdk/security/advisories/new), or
- by email to **partners@noderings.com**,

with a description, steps to reproduce and the package version.

What happens next:

1. We acknowledge your report within **3 working days**.
2. We confirm the problem and tell you our assessment and planned fix within **10 working days**.
3. We fix it and release a new version, normally within **90 days** of your report, sooner for
   serious issues. We keep you updated along the way.
4. We publish a GitHub security advisory with the release and credit you, unless you ask us not
   to. Please keep the details private until then (coordinated disclosure).

## Supported versions

Security fixes are made for the latest minor release.

## Handling credentials

The tools run on your server. The token is read from `NODERINGS_TOKEN` (or passed in) and sent
only to the NodeRings API base URL, in the `Authorization` header. Tool results and error
messages never contain the token, request headers or request bodies, and tools never accept
passwords or private keys. Never expose the token to the browser, and give the service account
only the permissions your agent needs.

Safety features such as read-only mode, `confirm`, `confirmHostname`, `vmTagScope` and tool
approval reduce the harm a misbehaving model can do, but they are not a substitute for a
least-privilege token. A way to make a tool change something without passing these checks is a
security issue; please report it as above.
