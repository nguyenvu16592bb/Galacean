# Social Pro API (chung server Go, port 8084)

## WebSocket (type="social", action tiền tố soc)
socProfile, socProfileSet (bio/presence/privacy/visitPerm/showCash),
socPresence, socFriends, socFriendMeta, socNotifyList, socNotifyRead,
socChatSend/List/Recall/Read (11 kênh: world/area/guild/party/group/dm/
trade/help/event/system/couple; sticker, reply, @mention, tìm kiếm q),
socGroupCreate/List/Join/Leave, socGift (cash/item, txId idempotency),
socVisitRequest/Respond, socEmote (20), socEmoteDuo/Respond,
socPartyCreate/Invite/Join/Leave, socGuildPro/Role/Warehouse/QuestClaim,
socEventCreate/List/Join, socFeedPost/List/Like/Comment, socReputation,
socReport, socRelation.
Push events: SOCIAL_CHAT, SOCIAL_GIFT, SOCIAL_EMOTE.
Rate limit chat 10 tin/10s; mute bởi admin; chặn (block) áp cho DM/quà.

## REST (cần nối mux)
GET /social/presence · GET /social/profile?name= · GET /social/feed ·
GET /social/events · GET /social/admin/overview (X-Social-Admin) ·
POST /social/admin/moderate {reportId, action: warn|mute60|dismiss}
