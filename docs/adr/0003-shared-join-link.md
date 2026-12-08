# One shared join link per circle instead of personal invites

Personal invites (one link per invited person, with a private label) meant the organizer had to create and send a link for every friend. We replaced them with a single join link per circle, posted once in the group chat. Anyone with an account who opens it can join while the circle is open and the link is active. Personal links remain only as restore links, for a participant who has lost access to their account.

## Consequences

- A participant exists only once they have joined: there are no invited-but-not-joined places, no invite labels, and nothing pending blocks the draw.
- The link can reach a stranger, so the organizer can remove any other participant before the draw, and can pause or replace the link. This reverses the earlier rule that a joined participant can't be removed.
- The organizer must be able to copy or share the link again at any time, so its token is stored as is, not hashed. Restore-link tokens are still stored only as hashes.
