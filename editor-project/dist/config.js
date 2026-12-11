/**
 * config.ts — Mọi hằng số cân bằng game tập trung ở đây.
 * ---------------------------------------------------------------------------
 * Muốn chỉnh tốc độ / máu / tầm chém thì sửa file này, không cần lục code.
 * Các script Editor (PlayerController, EnemyController, ...) cũng lấy giá trị
 * mặc định từ đây cho các trường @inspect của chúng.
 */
export const CONFIG = {
    // --- Người chơi ---
    PLAYER_SPEED: 5.5, // m/s
    JUMP_VELOCITY: 7.5,
    GRAVITY: 22, // m/s^2
    ATTACK_RANGE: 2.6, // m
    ATTACK_COOLDOWN: 0.45, // giây
    ATTACK_DAMAGE: 1,
    SLASH_DURATION: 0.35, // giây vòng chém hiện
    WALK_ANIM_SPEED: 11, // tốc độ vung tay/chân theo thời gian
    // --- Sân đấu ---
    ARENA_RADIUS: 26, // m — người chơi bị kẹp trong vòng này
    MAP_BOUNDS: 30, // m — server Go kẹp biên ±30 (xem ../galacean-pure-code/server-go)
    ENEMY_SPAWN_RADIUS: 12,
    ENEMY_SPAWN_MIN_R: 4,
    // --- Địch ---
    ENEMY_COUNT: 3,
    ENEMY_HP: 2,
    ENEMY_SPEED: 0.9, // m/s lang thang
    ENEMY_RESPAWN_DELAY: 3, // giây
    ENEMY_SCORE: 1,
    BOSS_HP: 4,
    BOSS_SCORE: 3,
    BOSS_BAR_HEIGHT: 1.3, // m — thanh HP cáo đặt ở 1,3 m (cáo cao 0,79 m)
    ENEMY_BAR_HEIGHT: 2.0, // m — thanh HP dummy đặt ở 2,0 m
    FOX_SCALE: 0.01, // Fox.glb viết theo đơn vị cm — scale 0.01 mới đúng cỡ thật
    // --- Camera ---
    CAMERA_FOV: 55,
    CAMERA_DISTANCE: 10, // m
    CAMERA_PITCH: 0.32, // radian nhìn xuống lúc đầu
    CAMERA_TARGET_HEIGHT: 1.7, // m — điểm camera nhìn vào (ngang ngực player)
    CAMERA_SMOOTH: 10, // hệ số lerp
    // --- Môi trường ---
    FOG_START: 30,
    FOG_END: 75,
    SHADOW_DISTANCE: 60,
    // --- Online (?ws=) ---
    MOVE_SEND_INTERVAL: 0.1, // giây — gửi vị trí tối đa 10 lần/giây
    WS_WATCHDOG_MS: 5000, // 5s chưa OPEN thì HUD chuyển Offline
    CHAT_SHOW_MS: 4000, // dòng chat hiện 4 giây
};
