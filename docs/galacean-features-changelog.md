# Galacean Engine — Toàn bộ tính năng theo Changelog

Nguồn: https://galacean.antgroup.com/engine/changelog/ và các trang con v1.6, v1.5, v1.4, v1.3, v1.2, v1.1, v0.5 — đọc ngày 2026-12-12.
Lưu ý: trang changelog công khai chỉ liệt kê tới v1.6 (25/09/2025). Không thấy trang chi tiết 1.6.14; số 1.6.14 chỉ có trong gói npm `@galacean/engine`.

## 1. Tổng quan

- Engine 3D/2D web của Ant Group, TypeScript, WebGL, giấy phép MIT.
- Chạy HTML5 trên trình duyệt + WeChat minigame; có Web Editor trên cloud, không có file cài .exe/.apk.
- Dùng code thuần: `npm install @galacean/engine`, `WebGLEngine.create({ canvas })`, `scene.createRootEntity`, `engine.run()`.
- Import model: .glb/.gltf, .fbx, .hdr, texture, material; loader có GLTF, HDR, KTX/KTX2, Scene, Prefab, Project, AnimationClip, Audio, Texture.
- Không có sẵn multiplayer/netcode/server — online phải tự code WebSocket (đã làm bản Go cho demo, xem thư mục galacean-pure-code/server-go).

## 2. Theo từng phiên bản changelog

### v1.6 — 25/09/2025 (mới nhất trên changelog)
- AI图生模型升级: 1 ảnh tạo model PBR có sẵn metalness + roughness, phân biệt kim loại/phi kim và độ nhám.
- Ambient Occlusion (AO) môi trường: tăng chiều sâu bóng ở khe hở/điểm tiếp xúc, nhiều mức chất lượng, chỉnh cường độ + bán kính.
- PBR nâng cấp: thống nhất metal workflow + specular workflow, trộn kim loại/phi kim linh hoạt; gộp BRDF + BTDF thành BSDF.
- Vật lý: thêm Sweep (quét hộp/cầu/capsule theo hướng — dự đoán di chuyển nhân vật, quét đường đạn) và Overlap (lấy mọi collider trong vùng — tính sát thương diện rộng, kiểm tra vùng).
- GUI nâng cấp: layout tự thích ứng theo kích thước container, Image component có custom material.
- Community Beta: đăng project lên cộng đồng Galacean để chia sẻ/học.
- Project Publish online: đăng project 3D lên internet, tự sinh link chia sẻ.
- Preview quét QR: quét mã QR xem project trên điện thoại.
- Tối ưu: thời gian biên dịch Shader giảm ~66%; color picker hỗ trợ dual color space; thêm scene loading progress callback.

### v1.5 — 29/05/2025
- AIGC图生模型 lần đầu ra mắt: 1 ảnh tạo 3D model, làm nhanh project/demo.
- WeChat minigame: hỗ trợ subpackage (chia main package + subpackage tải theo nhu cầu), chuyển sang Galacean build, thống nhất quy trình build các nền tảng minigame, sửa tương thích gói bên thứ ba.
- Render: thêm FXAA (khử răng cưa toàn ảnh, cả highlight shader và alphaCutoff, khác MSAA chỉ xử lý cạnh hình học); quản lý màu nâng cấp: sRGB texture phần cứng, mọi màu input tuyến tính, hỗ trợ chỉnh HDR color, linear transparent blending.
- Particle: thêm ForceOverLifetime (lực ngoài như trọng lực, gió) và Mesh Emitter (phát particle từ đỉnh mesh, gắn hiệu ứng với bề mặt model).
- Kéo-thả material trực tiếp lên entity trong scene để thay material nhanh.
- Project Collaboration: mời cộng tác qua email hoặc link chia sẻ.
- Khác: đa ngôn ngữ hoàn thiện Trung/Anh + thêm Nhật; hover chọn entity trong viewport; Project Settings ở trang danh sách project; Camera thêm `isAlphaOutputRequired` (canvas trong suốt, hòa với trình duyệt).

### v1.4 — 24/01/2025
- Xuất WeChat minigame: chọn WeChat trong export panel, tải project về, import vào WeChat DevTools để preview/debug.
- Preview mode nâng cấp lớn: chạy được script, tải nhanh hơn, thêm Observe Mode (xem tự do), mở preview trong cửa sổ mới, thấy thay đổi realtime.
- Đăng nhập: hỗ trợ đăng nhập WeChat và Alipay, tài khoản email cũ có thể bind 2 nền tảng này trong Account Settings.
- PBR nâng cấp: thêm Sheen (nhung/lụa), Transmission (xuyên sáng: giấy mỏng, nhựa, băng), Refraction (khúc xạ: thủy tinh, pha lê, kim cương, mặt nước), Thin Film Iridescence (màng mỏng cầu vồng); glTF plugin tương thích đầy đủ, import giữ nguyên hiệu ứng.
- Shader: UIScript cho phép material UI property thay đổi + callback tùy chỉnh, tạo custom Shader tự sinh kèm UIScript; MRT (multi render target, 1 drawcall ra nhiều texture, hỗ trợ GLSL100/300); log lỗi biên dịch ShaderLab chi tiết hơn; xem được code builtin Shader trong Assets; Project URL export hỗ trợ custom Shader.
- Post-processing: thêm Local Post-processing (hậu kỳ theo vùng không gian, nhiều component trộn theo trọng số/ưu tiên, camera di chuyển thì hiệu ứng chuyển mượt); mở post-processing pipeline để tự viết hiệu ứng (ví dụ filter phim đen trắng + hạt).
- Vật lý: collision callback lấy được contact point (vị trí + normal — làm nổ, tia lửa, vết đạn); thêm HingeJoint (cửa xoay, bánh xe), SpringJoint (lò xo, dây), FixedJoint (gắn 2 collider thành 1, ví dụ búa); mỗi collider chỉnh friction/elasticity riêng; Dynamic Collider bật/tắt gravity riêng; tự tính center of mass + moment of inertia khi 1 collider có nhiều shape.
- Animation State Machine: thêm HasExitTime (phải phát tới ExitTime + đủ điều kiện mới chuyển — dùng cho skill), Trigger parameter (tự reset false sau khi trigger — dùng cho attack/jump), FixedDuration (chọn thời gian chuyển cố định hay theo tỉ lệ clip).
- GUI: chỉnh GUI ở World Space và Screen Space, thêm Text, Image, Button, event bubbling trong UI, thêm RectTool.
- Spine: upload riêng Spine Atlas, load TextureAtlas để đổi skin cục bộ lúc chạy; PremultipliedAlpha; API `SpineResource.instantiate`; nhiều Skeleton dùng chung 1 Atlas; bỏ config `scale` (đổi scale Entity).
- Âm thanh mới: AudioAsset (upload MP3/WAV, xem trong Assets, preview phát) + AudioComponent (gắn vào Entity, chỉnh volume, mute, thời điểm phát).
- Thêm 13 template/case mới cho các tính năng trên.

### v1.3 — 06/08/2024
- Post-processing mới: Bloom + Tonemapping, Camera HDR mode (khuyên dùng kèm).
- ShaderLab refactor toàn bộ: kích thước gói giảm 70%, tốc độ biên dịch tăng ~300%, parser LALR thay LL, tương thích gần đầy đủ chuẩn GLSL.
- Material nâng cao tích hợp sẵn: Thin Film Iridescence, Skin, Eye, Hair (dùng cho digital human).
- Shadow: hỗ trợ đổ bóng cho vật AlphaCutoff và Transparent (bật ở scene settings).
- Prefab: template Entity tái dùng, kéo vào scene để instantiate, sửa Prefab thì mọi instance cập nhật theo.
- Animation State Machine: chỉnh + preview trực tiếp trong Editor; tính thời gian animation theo thời gian thật thay vì theo frame (kẹt frame vẫn đúng).
- Particle: tính bounding box + frustum culling cho particle, xem bounding box trong panel để tối ưu hiệu năng.
- Pipeline refactor: thống nhất render element, sửa lỗi thứ tự render của Spine/Lottie trong scene phức tạp; 20.000+ sprite xoay cùng màn hình: FPS 49 → 55 (+12,2%).
- Spine 4.2: physics tự động di chuyển xương (tóc, quần áo); Editor upload file .skel nhị phân (nhỏ, tải nhanh) và nhiều texture; preview + kéo-thả asset vào scene.
- XR workflow mới: thêm XR node vào project thường là thành XR project; cấu hình nhanh image tracking, anchor tracking, plane tracking.
- Editor UX: nút Play trên toolbar (phát particle/animation ngay trong Editor, không cần mở cửa sổ preview); xóa bằng phím tắt; camera sync (camera user tạo đồng bộ thuộc tính camera scene); tối ưu cảm giác điều khiển theo vị trí camera, animation focus feedback, Gizmo highlight nhạy hơn, outline cho vật 2D.
- Website redesign: giao diện + docs + API mới, docs hỗ trợ chỉnh code ví dụ realtime, thêm Playground online.

### v1.2 — 14/03/2024
- Editor redesign toàn bộ giao diện, giữ sidebar/node tree/assets; hỗ trợ phím + chuột kết hợp khi chọn màu/menu/chỉnh số; Editor public beta — không cần invite code.
- Code Editor mới: import được package bên thứ ba (gõ tên + chọn version), có code hint; simulator nổi để preview scene, có toolbar debug (mở thống kê scene, chỉnh script parameter).
- Template project đa dạng: 2D/3D tương tác, trưng bày model, animation, hiệu ứng — chọn 1 click là dùng được.
- ShaderLab trong Editor: viết Shader code, tạo custom Shader asset, gắn vào material; hỗ trợ multi-pass (mỗi pass chỉnh render state, uniform riêng); material có sẵn PBR, BlinnPhong, Unlit.
- Particle Renderer (GPU particle): xử lý hàng triệu particle/frame; module emission, color/size/rotation/texture-sheet animation theo lifetime; panel chỉnh random số/màu bằng kéo-thả, preview realtime.
- Scene baking: gom environment light + bake config vào Scene panel, mặc định auto-bake; chỉnh sky background/intensity là Editor tự bake offline.
- Shadow panel: cấu hình từng khoảng của cascaded shadow 2/4 cấp; thêm Shadow Fade ở Shadow Distance (bóng mờ dần thay vì biến mất đột ngột).
- PBR: thêm Anisotropy (cường độ, góc xoay, texture — mô phỏng đĩa CD, tóc).
- Camera: thêm Depth Texture (`camera_DepthTexture` — làm soft particle, mép nước) và Opaque Texture (`camera_OpaqueTexture` — làm méo không gian, khúc xạ nước, kính mờ); thêm custom view matrix (`viewMatrix`, `resetViewMatrix()`).
- Model: chỉnh sửa tăng dần (incremental edit) cho glTF/FBX đã upload — sửa thuộc tính Entity, thêm/bớt component, thêm/bớt Entity con (ví dụ gắn particle theo Entity chạy animation); Meshopt compression (nén mesh/animation ~50%); PrimitiveMesh asset (mesh cơ bản nhẹ, chỉnh tham số dễ).
- Loading: `AssetPromise` thêm `onTaskComplete`/`onTaskDetail` (tiến độ từng task/từng URL); `GLTFResource` thành template resource, dùng `instantiateSceneRoot()` để tạo Entity.
- Animation Editor: hỗ trợ animate mọi thuộc tính component/material, kết hợp incremental edit để thêm animation cho glTF/FBX; record mode tự thêm thuộc tính, xem animation data trong model, kiểm tra node/clip có khớp không.
- XR: thêm hệ thống XR, WebXR, AR/VR, anchor/plane/image tracking, collision, lấy trạng thái thiết bị (headset, controller); có XR template trong Editor, tạo template → build local → mở bằng điện thoại để preview XR.

### v1.1 — 23/09/2023
- Web Editor ra mắt cùng engine (trước đó chỉ có runtime code thuần).
- Scene: thêm Scene Asset (tạo/xóa/export scene asset, 1 project nhiều scene, nhiều scene dùng chung asset), multi-scene rendering (`SceneManager.addScene/removeScene`, `scenes` là render queue), physics theo từng scene (`scene.physics`).
- Môi trường: bake environment light theo scene; nguồn bake: Skybox, Atmospheric Scattering, Solid Color, HDR; chỉnh rotation, exposure, bake resolution.
- Texture: KTX2 GPU compression (glTF hỗ trợ KHR_texture_basisu, giảm VRAM, bật KTX2 khi build trong Editor); Dynamic Mode cho texture thay đổi liên tục (video — FPS tăng tới ~5 lần trên một số máy).
- Particle Renderer viết lại: nhiều tham số khởi tạo + lifecycle hơn, thân thiện với artist (lưu ý: lúc 1.1 Editor chưa hỗ trợ chỉnh particle, hẹn bản sau).
- ShaderLab ra đời: 1 file Shader chứa vertex + fragment, pipeline, render state; có VSCode plugin (syntax highlight + lint) đang làm.
- Editor: Panel Management (kéo-thả sắp xếp lại Hierarchy/Assets/Inspector); Script Parameter — dùng decorator để expose thuộc tính script ra Inspector (ví dụ `@inspectProperty('Number', {value, min, max, dragStep})`), không cần sửa code mà chỉnh được trong Editor/preview.
- Camera: Depth Texture (`camera_DepthTexture`).
- glTF: pipeline load viết lại thành parallel parsing (giảm thời gian tải); extension chuyển sang decorator `registerGLTFParse`.
- Animation: animation curve hỗ trợ kiểu reference (keyframe có thể là asset như sprite/material — làm frame animation).
- ModelMesh: thêm API low-level `setVertexElements`/`setVertexBufferBinding` để tạo mesh từ dữ liệu thô (nhanh, linh hoạt hơn).
- SkinnedMeshRenderer: mở thuộc tính `Bones` (tự chỉnh xương); sửa lỗi `rootBone` của glTF phải render 1 frame mới đúng.
- Khác: Assets panel kéo-thả hàng loạt; click icon trong viewport để chọn Entity, thêm khung chọn cho vật 2D; tạo tangent cho glTF mesh; bỏ Punctual Lights có sẵn trong glTF; Camera thêm builtin shader var `camera_Forward`, `camera_Up`; decorator `deepClone` hỗ trợ đệ quy; math lib thêm `Rand`; `GraphicsResource.isContentLost`; `ResourceManager.findResourcesByType`.

### v0.9 — 08/11/2022
- Milestone v0.9 chính thức (changelog chỉ ghi tiêu đề, không liệt kê chi tiết).

### v0.8 — 02/08/2022
- Thêm Engine Toolkit (bộ công cụ mang tính nghiệp vụ, dùng chung được) bên cạnh Engine.

### v0.7 — 29/04/2022
- Milestone v0.7 (changelog chỉ ghi tiêu đề, không liệt kê chi tiết).

### v0.6 — 19/11/2021
- Milestone v0.6 (changelog chỉ ghi tiêu đề, không liệt kê chi tiết).

### v0.5 — 03/09/2021
- Animation redesign: Animator component mới + BlendShape; chuyển animation không cần xương khớp khớp nghiêm ngặt; animation layering theo blend mode + weight, nhiều layer; Animation State Machine (quản lý state, tự thêm transition, lúc này chưa hỗ trợ chuyển theo điều kiện); cắt clip (clip slicing) để tái dùng; Animation Event chuyển sang dạng script-driven; hiệu năng animation tăng ~30% (test Mi 11 Pro, Chrome 92).
- Editor có Animator Editor: thêm transition/layering cho animation.
- BlendShape (MorphTarget): `ModelMesh` thêm BlendShape, parse BlendShape animation từ glTF, phát bằng `Animator.play()` như skinned animation — dùng cho biểu cảm mặt.
- PBR redesign: interface PBR gọn lại (bỏ các interface thừa như opacity map riêng); environment diffuse dùng Spherical Harmonics bậc 3 (9 hướng, 27 số RGB) thay cho cubemap, tiết kiệm 1 texture unit + hiệu quả tốt hơn.
- Scene background hỗ trợ texture mode (1 ảnh làm background).
- 2D: SpriteAtlas (giảm draw call, VRAM, request); Tool-Atlas để pack atlas local ra file .atlas, Editor tích hợp sẵn Atlas packing.
- Vật lý: trigger event chuyển sang script callback (`onTriggerEnter/Stay/Exit`); `PhysicsManager` mới, `raycast()` chuyển từ Scene sang PhysicsManager; chọn PhysX làm physics core tương lai, phát hành PhysX.js (EmScripten) riêng.
- Spine: đổi skin toàn bộ, đổi 1 attachment, mix skin (API `addSeparateSlot`, `hackSeparateSlotTexture` để tách slot và thay material).
- Lottie: refactor runtime, tích hợp với 2D (atlas, mask); tool `tool-atlas-lottie` chuyển Lottie JSON sang chuẩn Galacean atlas; Editor thêm Lottie asset/component, chuyển đổi qua cloud thay cho CLI.
- Khác: BlinnPhong material hỗ trợ vertex color; Color thêm method thường dùng; Editor: texture 1 click tạo Sprite + tự bind, tích hợp Atlas packing, thêm chức năng upgrade engine version cho project, restyle UI; test coverage 45% → 49%.

### v0.4 — 17/06/2021 (bản cũ nhất có trên trang changelog)
- glTF refactor toàn bộ: parser dạng Pipeline, hỗ trợ plugin qua decorator; plugin: KHR_draco_mesh_compression, KHR_lights_punctual, KHR_materials_pbrSpecularGlossiness, KHR_materials_unlit, KHR_materials_variants, KHR_mesh_quantization, KHR_texture_transform; có glTF Viewer kéo-thả để preview/debug.
- 2D: thêm SpriteMask (mask trong/ngoài cho sprite), Editor thêm SpriteMask + thuộc tính mask cho SpriteRenderer.
- Spine: thêm load 2 đường dẫn (json/bin và atlas khác tên được); sửa bug clone SpineAnimation làm xương/animation bị chia sẻ.
- Lottie: lần đầu hỗ trợ vẽ Sprite Elements trong node tree (dùng BufferMesh để batch, khác lottie-web dùng SVG/Canvas); mask/shape hẹn bản sau.
- Editor: thêm nút chuyển 2D Mode trong thanh điều hướng (chuyển nhanh 3D/2D khi sửa scene); thêm Scene Settings (chỉnh Background + Ambient Light trong Editor).
- Scene: background gom về thuộc tính Scene (SolidColor hoặc Sky, mở mesh/material của sky); ambient light gom về `scene.ambientLight` (diffuse SolidColor/Texture, specular texture), thay cho `EnvironmentMapLight` + `AmbientLight` rời rạc ở v0.3.
- Khác: WebGLRenderer mặc định bật stencil buffer; Matrix thêm lerp API; sửa nhiều bug (baseColor trong ShaderData, BlinnPhong nhiều đèn, point/spot light, raycast, FrameBuffer Picker, gizmo, chụp màn hình); node tree thêm menu chuột phải; test coverage 43% (v0.3) → 45%.

### v0.1 – v0.3 — KHÔNG có trang changelog riêng
- Trang changelog chính thức bắt đầu từ v0.4, không có mục v0.1, v0.2, v0.3.
- Nhưng v0.3 có thật trên GitHub (thời còn tên Oasis Engine): trong PR #246 thấy các tag v0.3.1, v0.3.2, v0.3.3, v0.3.4 (tháng 3-4/2021); trang v0.4 nhắc "từ 0.3 refactor 2D sprite" và "test coverage 0.3 là 43%".
- Không tìm thấy bản ghi v0.1 hay v0.2 trên trang changelog lẫn kết quả tìm kiếm GitHub — có thể các bản đó chỉ là tag nội bộ/alpha trước khi open-source, không có bài changelog công khai.

## 3. Tính năng tổng hợp theo nhóm (tích lũy tới v1.6)

### Engine / Runtime
- TypeScript, WebGL, MIT; chạy HTML5 + WeChat minigame.
- Entity/Scene/SceneManager, Script (onStart/onUpdate/onDestroy), Camera, Transform, Light, MeshRenderer.
- Multi-scene rendering; physics theo scene.
- ResourceManager: load GLTF/HDR/KTX2/Scene/Prefab/AnimationClip/Audio/Texture; progress callback từng task/URL.
- Script: import package bên thứ ba, importmap, npm; Script Parameter/@inspect ra Inspector.

### Editor (web, cloud, cần đăng nhập)
- Tạo project 3D/2D, template (Animation, VFX, 2D, 3D, XR, Digital Human), Community Beta, Publish online, mời cộng tác qua email/link.
- Layout: Hierarchy, Inspector, Assets, viewport, toolbar (Gizmo, Play, camera sync, RectTool), Panel Management kéo-thả.
- Scene Asset, Prefab, PrimitiveMesh, multi-scene.
- Preview: chạy script, Observe Mode, mở cửa sổ mới, quét QR xem trên điện thoại, thấy thay đổi realtime.
- Import: .hdr/.fbx/.glb, texture, material, audio, font, script; KTX2, Meshopt, incremental edit glTF/FBX.
- Code Editor: Monaco, kiểm lỗi TS, Ctrl+S lưu + preview ngay, simulator nổi, thống kê scene.
- ShaderLab: viết custom Shader, multi-pass, MRT, UIScript, xem builtin Shader, log lỗi chi tiết.

### Render / Material / Ánh sáng
- PBR: metal/specular workflow thống nhất, BSDF, Sheen, Transmission, Refraction, Thin Film Iridescence, Anisotropy, IBL (Spherical Harmonics + HDR bake, auto-bake), BlinnPhong, Unlit.
- AI图生模型: 1 ảnh → model PBR có metalness/roughness.
- Sky: Skybox, Atmospheric Scattering, Solid Color, HDR; Exposure, SunMode/Size, AtmosphereThickness, SkyTint, GroundTint.
- Shadow: cascaded 2/4 cấp, Shadow Fade, đổ bóng cho AlphaCutoff/Transparent, AO (nhiều mức, chỉnh cường độ/bán kính).
- Post-processing: Bloom, Tonemapping, HDR camera, FXAA, Local Post-processing (trộn theo vùng/trọng số), pipeline mở để tự viết hiệu ứng.
- Camera: Depth Texture, Opaque Texture, custom view matrix, alpha output (canvas trong suốt).
- Màu sắc: sRGB texture phần cứng, linear color space, HDR color, dual color space picker; Shader compile nhanh hơn ~66% (v1.6), gói ShaderLab nhỏ hơn 70% (v1.3).

### Animation
- Animator + BlendShape + AnimationClip + Animator Controller + State Machine (HasExitTime, Trigger, FixedDuration, layering, transition, clip slicing, animation event script-driven).
- Timeline/Animation Clip Editor: kéo keyframe, record mode tự thêm thuộc tính, animate mọi thuộc tính component/material, kiểm tra node/clip khớp.
- Retargeting; chuyển GLTF/FBX thành clip; phát bằng `animator.play()`.

### Vật lý
- Lite Physics (trong Editor, trường hợp đơn giản) + PhysX (trường hợp phức tạp, cần tải gói).
- Collider: Dynamic/Static, Character Controller; Joint: Fixed, Hinge, Spring, Spherical, Distance; trigger, raycast, contact point, Sweep, Overlap.
- Friction/elasticity riêng từng collider; Dynamic Collider bật/tắt gravity; tự tính center of mass + inertia.

### Particle / Hiệu ứng
- GPU Particle Renderer (hàng triệu particle/frame): emission, color/size/rotation/texture-sheet theo lifetime, ForceOverLifetime, Mesh Emitter, bounding box + frustum culling.
- Particle Editor trong Editor (từ v1.2 trở đi; v1.1 runtime có nhưng Editor chưa có).

### 2D / GUI / Spine / Lottie
- 2D: Sprite, SpriteAtlas, Atlas packing, 2D outline trong viewport.
- GUI: World Space + Screen Space, Text, Image, Button, event bubbling, layout tự thích ứng, Image custom material, RectTool.
- Spine: 4.2, physics xương tự động, .skel nhị phân, nhiều texture, đổi skin toàn bộ/1 phần/mix skin, PremultipliedAlpha, upload Atlas riêng, nhiều Skeleton chung 1 Atlas.
- Lottie: tích hợp Editor, chuyển JSON sang atlas, hỗ trợ mask/atlas.

### XR / Âm thanh
- XR: WebXR, AR/VR, anchor/plane/image tracking, collision, trạng thái headset/controller; XR template, preview bằng điện thoại.
- Audio: AudioAsset (MP3/WAV, preview), AudioComponent (volume, mute, thời điểm phát).

### Nền tảng / Xuất bản
- Xuất H5 (Publish → Download → `scene.json`, `src`, `index.html`, `main.js`, `package.json`, `project.json`, `tsconfig.json`, `vite.config.ts`; `npm i`, `npm run dev/build` → `dist`).
- Xuất WeChat minigame (cần AppId, subpackage, main package tối đa 4M, tổng tối đa 30M).
- Trang chính ghi thêm Javascript, React, Alipay mini-program — tài liệu xuất bản chỉ liệt kê H5 + WeChat, chưa xác minh Alipay.
- Không thấy mục xuất file `.galacean` riêng trong tài liệu xuất bản đã mở.
- Miễn phí dùng (trang chính ghi "免费使用"), engine MIT; giới hạn Beta Plan/dung lượng (Used Space) chưa xác minh vì chưa đăng nhập được.

### Những gì KHÔNG có trong changelog
- Không có multiplayer/netcode/lobby/server, không có database/accounts trong engine.
- Không có sẵn hệ thống quest/inventory/character controller hoàn chỉnh cho game MMORPG — phải tự code bằng Script + server riêng.
- Editor gần như chắc chắn desktop-only, không có bằng chứng dùng được 390px (đã kiểm 2026-12-12, không vào được vì bắt đăng nhập, mã email lỗi server 3 lần).
