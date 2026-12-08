# The organizer is always a participant, with one access

AGENTS.md treats the organizer as a separate role who joins the draw only through a separate participant access. We decided instead that creating a circle always makes the creator a participant, and that they hold a single access covering both roles. A friends' Secret Santa almost always includes the person who set it up, and two links and two logins for one person is a needless way to lose access.

## Consequences

- The organizer screen and all organizer APIs must still never return assignments. The organizer sees their own recipient only on their participant screen, exactly as everyone else does.
- A circle needs only one more person to reach the two-participant minimum.
- An organizer cannot run a circle they don't take part in.
