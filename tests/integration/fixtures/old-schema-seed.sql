-- Synthetic data in the pre-0003 schema (personal invites, INVITED participants), used to check
-- that the shared_join_link migration applies to a populated database.
INSERT INTO "Account" ("id", "nickname", "nicknameKey", "passwordHash") VALUES
  ('acc_org', 'Org', 'org', 'x'),
  ('acc_ann', 'Ann', 'ann', 'x'),
  ('acc_bob', 'Bob', 'bob', 'x'),
  ('acc_cat', 'Cat', 'cat', 'x'),
  ('acc_dan', 'Dan', 'dan', 'x');

INSERT INTO "Circle" ("id", "name", "giftBudget", "state", "drawnAt") VALUES
  ('c_open', 'Open circle', '300 MDL', 'OPEN', NULL),
  ('c_drawn', 'Drawn circle', NULL, 'DRAWN', '2026-12-01 10:00:00'),
  ('c_solo', 'Solo circle', NULL, 'OPEN', NULL);

INSERT INTO "Participant" ("id", "circleId", "status", "accountId", "displayName", "wishlist", "inviteLabel", "isOrganizer", "createdAt", "joinedAt") VALUES
  ('p_open_org', 'c_open', 'JOINED', 'acc_org', 'Organizer', 'org wish', NULL, true, '2026-11-01 09:00:00', '2026-11-01 09:00:00'),
  ('p_open_ann', 'c_open', 'JOINED', 'acc_ann', 'Ann', 'ann wish', 'Ann from work', false, '2026-11-02 09:00:00', '2026-11-03 12:00:00'),
  ('p_open_inv', 'c_open', 'INVITED', NULL, NULL, NULL, 'Pending friend', false, '2026-11-04 09:00:00', NULL),
  ('p_open_inv2', 'c_open', 'INVITED', NULL, NULL, NULL, 'Another pending', false, '2026-11-04 10:00:00', NULL),
  ('p_drawn_org', 'c_drawn', 'JOINED', 'acc_org', 'Organizer', 'org wish 2', NULL, true, '2026-11-01 09:00:00', '2026-11-01 09:00:00'),
  ('p_drawn_bob', 'c_drawn', 'JOINED', 'acc_bob', 'Bob', 'bob wish', 'Bob', false, '2026-11-02 09:00:00', '2026-11-02 10:00:00'),
  ('p_drawn_cat', 'c_drawn', 'JOINED', 'acc_dan', 'Cat (restored)', 'cat wish', 'Cat', false, '2026-11-02 09:00:00', '2026-11-02 11:00:00'),
  ('p_solo_org', 'c_solo', 'JOINED', 'acc_cat', 'Solo', 'solo wish', NULL, true, '2026-11-05 09:00:00', '2026-11-05 09:00:00');

INSERT INTO "Invite" ("id", "participantId", "kind", "tokenHash", "expiresAt", "usedAt", "revokedAt") VALUES
  ('i_ann_join', 'p_open_ann', 'JOIN', 'hash_ann_join', '2026-11-16 09:00:00', '2026-11-03 12:00:00', NULL),
  ('i_inv_old', 'p_open_inv', 'JOIN', 'hash_inv_old', '2026-11-18 09:00:00', NULL, '2026-11-05 09:00:00'),
  ('i_inv_join', 'p_open_inv', 'JOIN', 'hash_inv_join', '2026-11-19 09:00:00', NULL, NULL),
  ('i_inv2_join', 'p_open_inv2', 'JOIN', 'hash_inv2_join', '2026-11-19 10:00:00', NULL, NULL),
  ('i_ann_reissue', 'p_open_ann', 'REISSUE', 'hash_ann_reissue', '2026-12-20 09:00:00', NULL, NULL),
  ('i_bob_join', 'p_drawn_bob', 'JOIN', 'hash_bob_join', '2026-11-16 09:00:00', '2026-11-02 10:00:00', NULL),
  ('i_cat_join', 'p_drawn_cat', 'JOIN', 'hash_cat_join', '2026-11-16 09:00:00', '2026-11-02 11:00:00', NULL),
  ('i_cat_reissue', 'p_drawn_cat', 'REISSUE', 'hash_cat_reissue', '2026-12-16 09:00:00', '2026-12-02 09:00:00', NULL);

INSERT INTO "Exclusion" ("id", "circleId", "giverId", "recipientId") VALUES
  ('e1', 'c_open', 'p_open_ann', 'p_open_inv'),
  ('e2', 'c_open', 'p_open_inv', 'p_open_ann'),
  ('e3', 'c_open', 'p_open_org', 'p_open_ann'),
  ('e4', 'c_drawn', 'p_drawn_cat', 'p_drawn_bob');

INSERT INTO "Assignment" ("id", "circleId", "giverId", "recipientId") VALUES
  ('a1', 'c_drawn', 'p_drawn_org', 'p_drawn_bob'),
  ('a2', 'c_drawn', 'p_drawn_bob', 'p_drawn_cat'),
  ('a3', 'c_drawn', 'p_drawn_cat', 'p_drawn_org');
