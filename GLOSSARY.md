# SantaCircle

A private Secret Santa for a group of friends: an organizer gathers people into a circle, and a draw secretly assigns each person someone to give a gift to.

## Language

**Circle**:
One Secret Santa game: its people, their exclusions, an optional gift budget and, once drawn, its assignments. It is either open or drawn.
_Avoid_: Group, event, game, room

**Open**:
The circle state before the draw, when people can join and be removed, and exclusions, the name and the gift budget can change.

**Drawn**:
The circle state after the draw. Everything is final except participants' wishlists.

**Gift budget**:
A circle's free-text guideline for how much a gift should cost (e.g. "≈ 300 MDL").
_Avoid_: Price limit, amount

**Organizer**:
The participant who created the circle and manages its join link, participants, exclusions and draw. Every circle has exactly one.
_Avoid_: Admin, owner, host

**Participant**:
A person taking part in a circle as a giver and recipient, from the moment they join through the join link. The organizer is always one. Before the draw the organizer can remove any other participant; after it, nobody leaves, but the organizer can restore a participant's place to another account.
_Avoid_: Member, player, user, guest

**Display name**:
The name a participant is shown by within one circle, chosen when joining and defaulting to their nickname.
_Avoid_: Nickname, alias

**Wishlist**:
A participant's free-text description of what they would like to receive. Required when joining; editable afterwards, even once the circle is drawn.
_Avoid_: Wish, preferences, gift idea

**Join link**:
The one link a circle shares with everyone it wants to invite. Any account that opens it may join while the circle is open and the link is active. The organizer can pause it or replace it, which stops the old link working.
_Avoid_: Invite, invitation, code, personal link

**Restore link**:
A personal, single-use link that moves one participant's place, with its wishlist and assignment, to whichever account accepts it. The organizer makes one when a participant has lost access to their account.
_Avoid_: Reissue, recovery link, password reset

**Account**:
A person's identity across all circles, signed into with a nickname and password. Each joined participant belongs to exactly one account, and an account holds at most one participant per circle.
_Avoid_: User, profile, login

**Nickname**:
The unique name an account signs in with.
_Avoid_: Username, login, handle

**Exclusion**:
A one-way rule that one participant must not give to another.
_Avoid_: Restriction, ban, rule, constraint

**Assignment**:
One giver → recipient pair in a drawn circle.
_Avoid_: Match, pair, draw result

**Draw**:
The act of producing all of a circle's assignments at once, and the resulting set of assignments.
_Avoid_: Shuffle, raffle, lottery
