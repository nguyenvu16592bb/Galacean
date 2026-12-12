# Xem thử nhân vật — Ông Chủ Chợ Lớn

Trang preview Galacean (nút chuyển clip, kéo xoay camera). Mở qua host game:
- Nhân vật chính nam: `assets/models/preview-nhan-vat/`
- Nhân vật lái xe: `assets/models/preview-nhan-vat/?model=../nhanvatlaixemay_anim.glb&clips=Ride,RideIdle`

## hangrongnhanvatchinhnam_anim.glb
- Gốc 9.635.768 B → **831.508 B** (texture 2048→1024 JPEG; mesh giữ nguyên 4.658 tam giác, 51 xương Mixamo, cao 1,90 m).
- Clip 30 fps, mocap CMU thật (mocap.cs.cmu.edu): Idle 3,03 s (113_21), Walk 1,70 s (02_01), Run 1,13 s (09_01), Dead 2,87 s (90_16 fall on face), AttackCombo 3,83 s ghép 144_13 + 143_23 (đấm) + 74_03 (đá) + 02_05 (strike), cắt đoạn đứng chờ, blend nối đòn, ngón tay nắm đấm.
- Khronos Validator 0 lỗi (2 warning tangent/skinned-mesh-non-root có từ file gốc), Blender import lại đủ 5 action, Galacean preview 0 lỗi console.
- FBX kèm: hangrongnhanvatchinhnam_anim.fbx (6,3 MB, texture PNG nhúng nên nặng; GLB là bản chính đã giảm).

## nhanvatlaixemay_anim.glb
- Gốc 13.870.608 B (nhân vật + xe phân khối lớn, 87 xương Bone_###, 15.504 tam giác) → **1.308.668 B** (texture 1024 JPEG, decimate còn 9.882 tam giác).
- Bánh trước/sau tách thành node riêng quay đúng trục; Ride 2,00 s loop (bánh 8 vòng/2 s ≈ 30 km/h, nhún + nghiêng cua nhẹ, tóc bay, tay giữ ghi đông theo tư thế gốc), RideIdle 2,00 s nổ máy rung nhẹ. Animation procedural theo tư thế ngồi gốc, không phải mocap.
- Khronos Validator 0 lỗi, Blender import lại đủ, Galacean preview 0 lỗi console.
