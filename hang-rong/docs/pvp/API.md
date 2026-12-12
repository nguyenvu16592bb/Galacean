# PvP Pro — API / Event contracts

## WebSocket (type="social", cùng kết nối game chính)
| Action | Payload | Reply |
|---|---|---|
| `pvpSkills` | — | skills[24], maps[8], modes |
| `pvpProfile` / `pvpHistory` / `pvpRankings` | — | profile+rank+mùa / history / rankings |
| `pvpList` | — | phòng công khai |
| `pvpCreate` | mode, room=mapId, private, password, team, stats | room code + state |
| `pvpJoin` | room=code, password, team, accept=spectator, stats | state |
| `pvpQuick` | mode, room=mapId, stats | phòng đông nhất cùng mode hoặc phòng mới |
| `pvpQueue` | stats | queued/position hoặc room khi ghép được (MMR gần nhất) |
| `pvpReady` | — | state (đủ người + sẵn sàng → countdown 3s) |
| `pvpInput` | move=skillId, t=seq | result{hits,miss,blockedByObstacle,comboStep} + state |
| `pvpGuard` | move=guard\|parry\|dodge, t=seq | result + state |
| `pvpChat` | text | feed trận (rate limit chat chung) |
| `pvpChallenge` | target=name, mode | id; push `pvpChallenge` cho đối thủ |
| `pvpChallengeRespond` | id, accept | accepted + room + state |
| `pvpBlock` / `pvpToggle` / `pvpReport` | target / accept=enabled / target+reason | ok |
| `pvpLeave` | — | rời phòng (giữa trận = thua, ranked −15 MMR) |

Push events: `pvpState` (snapshot trận), `pvpChallenge`,
`pvpChallengeAccepted`, `pvpChallengeDeclined`.

`pvpState`: room, mode, map, phase(waiting/countdown/fighting/finished),
players[{id,name,x,z,yaw,hp,maxHp,energy,stamina,team,ready,spectator,
state,combo,comboStep,ko,deaths,assists,score,dead,shield,level,titleId,
mmr,rank,host}], feed, winnerId, winnerTeam, zoneR, matchId, countdownMs,
replay (log diễn biến).

## REST (cùng host:port)
- `GET /pvp/skills`, `GET /pvp/rooms`, `GET /pvp/rankings`,
  `GET /pvp/profile?name=`
- `GET /pvp/admin/overview`, `POST /pvp/admin/season|config|penalty`
  — header `X-PvP-Admin` khớp env `PVP_ADMIN_TOKEN`, ghi audit log.

## Lỗi thường gặp
`unknown_action` (server chưa nối module), `room_not_found`,
`wrong_password`, `room_full`, `team_full`, `already_in_room`,
`duplicate_seq`, `cooldown`, `no_energy`, `no_stamina`, `stunned`,
`blocked_by_target`, `target_pvp_disabled`, `challenge_expired`.
