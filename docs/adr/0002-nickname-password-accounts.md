# Nickname + password accounts instead of per-circle link access

AGENTS.md has no accounts: every person gets one-time links that are exchanged for a circle-scoped cookie. We decided that everyone (organizer included) has an account with a nickname and password, and that accepting an invite links an invited participant to the accepting account. Link-only access leaves a person locked out the moment they switch device or clear their browser, which is exactly when they want to look up their recipient. Nickname + password needs no outside email or OAuth provider.

## Considered options

- Email magic links: no passwords, but needs an email provider and its keys.
- Telegram or Google sign-in: needs a bot or OAuth app and a domain.
- Reusable organizer link: dropped; the organizer recovers by signing in.

## Consequences

- There is no email, so a forgotten password cannot be reset by the usual route.
- Invite tokens are still random, hashed and single-use, but they are spent by an account claiming a participant, not exchanged for a circle cookie.
- Sign-in needs its own protection: password hashing and limits on failed attempts.
