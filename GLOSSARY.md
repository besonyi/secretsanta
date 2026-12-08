# SantaCircle

A private Secret Santa for a group of friends: an organizer gathers people into a circle, and a draw secretly assigns each person someone to give a gift to.

## Language

**Circle**:
One Secret Santa game: its people, their exclusions, an optional gift budget and, once drawn, its assignments. It is either open or drawn.
_Avoid_: Group, event, game, room

**Open**:
The circle state before the draw, when invites, exclusions, the name and the gift budget can change.

**Drawn**:
The circle state after the draw. Everything is final except participants' wishlists.

**Gift budget**:
A circle's free-text guideline for how much a gift should cost (e.g. "≈ 300 MDL").
_Avoid_: Price limit, amount

**Organizer**:
The participant who created the circle and manages its invites, exclusions and draw. Every circle has exactly one.
_Avoid_: Admin, owner, host

**Participant**:
A person taking part in a circle as a giver and recipient, from the moment their invite is issued. A participant is either invited (invite not yet accepted) or joined. The organizer is always a joined participant. A joined participant cannot leave or be removed, but the organizer can reissue their place to another account.
_Avoid_: Member, player, user, guest

**Display name**:
The name a participant is shown by within one circle, chosen when joining and defaulting to their nickname.
_Avoid_: Nickname, alias

**Invite label**:
The organizer's private note identifying an invited participant (e.g. "Masha from work"), used until they join and give their own name.
_Avoid_: Placeholder name, nickname

**Wishlist**:
A participant's free-text description of what they would like to receive. Required when joining; editable afterwards, even once the circle is drawn.
_Avoid_: Wish, preferences, gift idea

**Invite**:
A personal link offering one invited participant's place in a circle. The first account to accept it claims that participant. Revoking a pending invite removes the invited participant; reissuing gives a joined participant's place to whichever account accepts the new invite.
_Avoid_: Invitation link, token, code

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
