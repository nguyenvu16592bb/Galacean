#!/usr/bin/env python3
"""
build-map-model.py — Dựng model 3D procedural low-poly phố Ông Chủ Chợ Lớn
theo bố cục ảnh tham chiếu (dãy nhà mặt phố cartoon Sài Gòn), xuất GLB + FBX
nhẹ (<1MB/file). Không dùng asset/texture của ai: hình khối + màu phẳng,
gộp mesh theo vật liệu.

Quy ước: Y-up, mặt tiền nhà hướng +Z, gốc giữa dãy nhà, đơn vị mét.
Dãy nhà chính x -28..28, mặt tiền z=-3.35, vỉa hè z -3.35..3.7,
lòng đường z 4.05..10.7 (làn xe 5.6/8.8 khớp game).

Chạy: python3 tools/build-map-model.py
Ra:   assets/models/ong-chu-cho-lon-map.glb / .fbx
"""
import json, math, os, struct, zlib

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "assets", "models")

# ---------------- Vật liệu (màu sRGB 0..1, rough, metal) ----------------
MAT = {
    "sidewalk":   ((0.78, 0.79, 0.80), 0.95, 0.0),
    "tileline":   ((0.62, 0.63, 0.65), 0.95, 0.0),
    "curb":       ((0.70, 0.70, 0.70), 0.95, 0.0),
    "asphalt":    ((0.30, 0.31, 0.34), 0.98, 0.0),
    "lane":       ((0.92, 0.90, 0.82), 0.9, 0.0),
    "drain":      ((0.16, 0.17, 0.19), 0.8, 0.3),
    "brown":      ((0.62, 0.38, 0.22), 0.9, 0.0),
    "brown_dark": ((0.45, 0.27, 0.16), 0.9, 0.0),
    "brown_lite": ((0.76, 0.52, 0.32), 0.9, 0.0),
    "cream":      ((0.96, 0.92, 0.84), 0.92, 0.0),
    "white":      ((0.97, 0.97, 0.96), 0.85, 0.0),
    "grey_wall":  ((0.82, 0.83, 0.84), 0.92, 0.0),
    "brick":      ((0.72, 0.36, 0.24), 0.95, 0.0),
    "brick_dark": ((0.58, 0.28, 0.19), 0.95, 0.0),
    "roof_red":   ((0.72, 0.24, 0.16), 0.9, 0.0),
    "roof_dark":  ((0.20, 0.22, 0.27), 0.85, 0.0),
    "glass":      ((0.45, 0.68, 0.85), 0.25, 0.1),
    "glass_dark": ((0.22, 0.38, 0.52), 0.25, 0.1),
    "frame":      ((0.98, 0.96, 0.90), 0.8, 0.0),
    "wood":       ((0.52, 0.32, 0.18), 0.85, 0.0),
    "wood_lite":  ((0.78, 0.58, 0.36), 0.9, 0.0),
    "green_sign": ((0.10, 0.55, 0.32), 0.7, 0.0),
    "orange":     ((0.94, 0.48, 0.20), 0.85, 0.0),
    "awning_w":   ((0.97, 0.94, 0.88), 0.9, 0.0),
    "grass":      ((0.42, 0.75, 0.38), 0.95, 0.0),
    "leaf":       ((0.25, 0.65, 0.32), 0.95, 0.0),
    "leaf_lite":  ((0.42, 0.80, 0.40), 0.95, 0.0),
    "leaf_dark":  ((0.16, 0.50, 0.26), 0.95, 0.0),
    "trunk":      ((0.42, 0.30, 0.20), 0.95, 0.0),
    "stone":      ((0.85, 0.84, 0.80), 0.95, 0.0),
    "concrete":   ((0.72, 0.72, 0.70), 0.95, 0.0),
    "metal":      ((0.55, 0.58, 0.62), 0.45, 0.6),
    "metal_dark": ((0.28, 0.30, 0.34), 0.5, 0.6),
    "interior":   ((0.30, 0.26, 0.22), 0.95, 0.0),
    "red":        ((0.85, 0.25, 0.20), 0.8, 0.0),
    "yellow":     ((0.98, 0.78, 0.22), 0.8, 0.0),
    "pink":       ((0.95, 0.55, 0.70), 0.85, 0.0),
    "purple":     ((0.55, 0.42, 0.85), 0.85, 0.0),
    "teal":       ((0.15, 0.65, 0.68), 0.8, 0.0),
    "fruit_o":    ((0.98, 0.55, 0.15), 0.8, 0.0),
    "fruit_r":    ((0.88, 0.22, 0.22), 0.8, 0.0),
    "fruit_g":    ((0.55, 0.82, 0.30), 0.8, 0.0),
    "skyline":    ((0.72, 0.82, 0.93), 0.95, 0.0),
    "skyline2":   ((0.62, 0.76, 0.90), 0.95, 0.0),
    "skyline3":   ((0.78, 0.82, 0.88), 0.95, 0.0),
    "river":      ((0.35, 0.65, 0.90), 0.4, 0.0),
    "cloud":      ((0.99, 0.99, 1.00), 1.0, 0.0),
    "black":      ((0.12, 0.12, 0.14), 0.85, 0.0),
}

def srgb2lin(c):
    return tuple((v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4) for v in c)

# ---------------- Bộ dựng hình: verts/normals/tris theo vật liệu ----------------
class Builder:
    def __init__(self):
        self.m = {k: {"v": [], "n": [], "i": [], "map": {}} for k in MAT}

    def _vert(self, mat, p, n):
        d = self.m[mat]
        key = tuple(round(x, 4) for x in p + n)
        idx = d["map"].get(key)
        if idx is None:
            idx = len(d["v"])
            d["map"][key] = idx
            d["v"].append(p); d["n"].append(n)
        return idx

    def tri(self, mat, a, b, c):
        ux, uy, uz = b[0]-a[0], b[1]-a[1], b[2]-a[2]
        vx, vy, vz = c[0]-a[0], c[1]-a[1], c[2]-a[2]
        nx, ny, nz = uy*vz-uz*vy, uz*vx-ux*vz, ux*vy-uy*vx
        L = math.sqrt(nx*nx+ny*ny+nz*nz) or 1.0
        n = (nx/L, ny/L, nz/L)
        d = self.m[mat]
        d["i"] += [self._vert(mat, a, n), self._vert(mat, b, n), self._vert(mat, c, n)]

    def quad(self, mat, a, b, c, d_):
        self.tri(mat, a, b, c); self.tri(mat, a, c, d_)

    def tri_n(self, mat, a, b, c):
        d = self.m[mat]
        d["i"] += [self._vert(mat, a[0], a[1]), self._vert(mat, b[0], b[1]),
                   self._vert(mat, c[0], c[1])]

    def quad_n(self, mat, a, b, c, d_):
        self.tri_n(mat, a, b, c); self.tri_n(mat, a, c, d_)

    def box(self, mat, cx, cy, cz, w, h, d, rx=0.0, ry=0.0, rz=0.0):
        x0, x1, y0, y1, z0, z1 = -w/2, w/2, -h/2, h/2, -d/2, d/2
        corners = [(x0,y0,z0),(x1,y0,z0),(x1,y1,z0),(x0,y1,z0),
                   (x0,y0,z1),(x1,y0,z1),(x1,y1,z1),(x0,y1,z1)]
        faces = [(4,5,6,7),(1,0,3,2),(5,1,2,6),(0,4,7,3),(7,6,2,3),(0,1,5,4)]
        pts = [self._xf(p, cx, cy, cz, rx, ry, rz) for p in corners]
        for f in faces:
            self.quad(mat, pts[f[0]], pts[f[1]], pts[f[2]], pts[f[3]])

    def _xf(self, p, cx, cy, cz, rx, ry, rz):
        x, y, z = p
        if rz:
            a = math.radians(rz); x, y = x*math.cos(a)-y*math.sin(a), x*math.sin(a)+y*math.cos(a)
        if rx:
            a = math.radians(rx); y, z = y*math.cos(a)-z*math.sin(a), y*math.sin(a)+z*math.cos(a)
        if ry:
            a = math.radians(ry); x, z = x*math.cos(a)+z*math.sin(a), -x*math.sin(a)+z*math.cos(a)
        return (x+cx, y+cy, z+cz)

    def cyl(self, mat, cx, cy, cz, r1, r2, h, seg=10, rx=0.0, ry=0.0, rz=0.0, cap=True):
        top, bot = [], []
        for i in range(seg):
            a = 2*math.pi*i/seg
            n0 = self._xf((math.cos(a), 0, math.sin(a)), 0, 0, 0, rx, ry, rz)
            bot.append((self._xf((r1*math.cos(a), -h/2, r1*math.sin(a)), cx, cy, cz, rx, ry, rz), n0))
            top.append((self._xf((r2*math.cos(a),  h/2, r2*math.sin(a)), cx, cy, cz, rx, ry, rz), n0))
        for i in range(seg):
            j = (i+1) % seg
            self.quad_n(mat, bot[j], bot[i], top[i], top[j])  # winding hướng ra ngoài
        top = [t[0] for t in top]; bot = [b[0] for b in bot]
        if cap:
            ct = self._xf((0, h/2, 0), cx, cy, cz, rx, ry, rz)
            cb = self._xf((0, -h/2, 0), cx, cy, cz, rx, ry, rz)
            for i in range(seg):
                j = (i+1) % seg
                self.tri(mat, ct, top[i], top[j])
                self.tri(mat, cb, bot[j], bot[i])

    def sphere(self, mat, cx, cy, cz, r, sx=1.0, sy=1.0, sz=1.0, seg=10, rings=7):
        pts = []
        for ri in range(rings+1):
            phi = math.pi*ri/rings
            row = []
            for si in range(seg):
                th = 2*math.pi*si/seg
                px = cx + r*sx*math.sin(phi)*math.cos(th)
                py = cy + r*sy*math.cos(phi)
                pz = cz + r*sz*math.sin(phi)*math.sin(th)
                nx, ny, nz = (px-cx)/(sx*sx), (py-cy)/(sy*sy), (pz-cz)/(sz*sz)
                L = math.sqrt(nx*nx+ny*ny+nz*nz) or 1.0
                row.append(((px, py, pz), (nx/L, ny/L, nz/L)))
            pts.append(row)
        for ri in range(rings):
            for si in range(seg):
                j = (si+1) % seg
                if ri == 0:
                    self.tri_n(mat, pts[ri][si], pts[ri+1][j], pts[ri+1][si])
                elif ri == rings-1:
                    self.tri_n(mat, pts[ri][si], pts[ri][j], pts[ri+1][si])
                else:
                    self.quad_n(mat, pts[ri][si], pts[ri][j], pts[ri+1][j], pts[ri+1][si])

    def gable(self, mat, cx, cy, cz, w, h, d, ridge="x"):
        """Mái dốc 2 phía; cy = chân mái. ridge x: sống mái chạy theo x."""
        if ridge == "x":
            a=(cx-w/2,cy,cz-d/2); b=(cx+w/2,cy,cz-d/2); c=(cx+w/2,cy,cz+d/2); e=(cx-w/2,cy,cz+d/2)
            f=(cx-w/2,cy+h,cz); g=(cx+w/2,cy+h,cz)
            self.quad(mat, e, c, g, f)          # dốc trước (+Z)
            self.quad(mat, b, a, f, g)          # dốc sau
            self.tri(mat, a, e, f); self.tri(mat, c, b, g)
        else:
            a=(cx-w/2,cy,cz-d/2); b=(cx+w/2,cy,cz-d/2); c=(cx+w/2,cy,cz+d/2); e=(cx-w/2,cy,cz+d/2)
            f=(cx,cy+h,cz-d/2); g=(cx,cy+h,cz+d/2)
            self.quad(mat, b, c, g, f)
            self.quad(mat, e, a, f, g)
            self.tri(mat, a, b, f); self.tri(mat, c, e, g)

    def beam(self, mat, p1, p2, r=0.03, seg=6):
        """Thanh/dây nối 2 điểm (dây điện, cành cây, lan can)."""
        mx, my, mz = (p1[0]+p2[0])/2, (p1[1]+p2[1])/2, (p1[2]+p2[2])/2
        dx, dy, dz = p2[0]-p1[0], p2[1]-p1[1], p2[2]-p1[2]
        L = math.sqrt(dx*dx+dy*dy+dz*dz) or 0.001
        # trục Y của trụ -> hướng d: xoay Z rồi X xấp xỉ đủ cho dây mảnh
        rz = -math.degrees(math.atan2(dx, math.hypot(dy, dz) or 0.001)) if abs(dx) > 0.001 else 0
        rx = math.degrees(math.atan2(dz, dy)) if abs(dz) > 0.001 else 0
        if abs(dy) < 0.001 and abs(dz) > 0.001:
            rx = 90 if dz > 0 else -90
        self.cyl(mat, mx, my, mz, r, r, L, seg=seg, rx=rx, rz=rz, cap=False)

B = Builder()
box, cyl, sph = B.box, B.cyl, B.sphere

def window(x, y, z, w, h, glass="glass", frame="frame", mullion=True):
    box(frame, x, y, z, w+0.14, h+0.14, 0.10)
    box(glass, x, y, z+0.03, w, h, 0.10)
    if mullion:
        box(frame, x, y, z+0.07, 0.06, h, 0.05)
        box(frame, x, y, z+0.07, w, 0.06, 0.05)

def awning(x, y, z, w, c1, c2, stripes=8, depth=1.1):
    sw = w / stripes
    for i in range(stripes):
        box(c1 if i % 2 == 0 else c2, x - w/2 + sw*(i+0.5), y, z, sw+0.01, 0.07, depth, rx=24)

def tree(x, z, s=1.0, pot=False):
    if pot:
        cyl("brown_dark", x, 0.28*s, z, 0.42*s, 0.34*s, 0.56*s, seg=10)
    cyl("trunk", x, 1.0*s, z, 0.13*s, 0.09*s, 2.0*s, seg=8)
    B.beam("trunk", (x, 1.7*s, z), (x-0.7*s, 2.6*s, z+0.1), 0.06*s)
    B.beam("trunk", (x, 1.8*s, z), (x+0.75*s, 2.7*s, z-0.1), 0.06*s)
    sph("leaf", x, 3.15*s, z, 1.15*s, seg=12, rings=8)
    sph("leaf_lite", x-0.85*s, 2.65*s, z+0.25*s, 0.78*s, seg=10, rings=7)
    sph("leaf_dark", x+0.85*s, 2.75*s, z-0.2*s, 0.82*s, seg=10, rings=7)
    sph("leaf_lite", x+0.15*s, 3.85*s, z+0.1*s, 0.72*s, seg=10, rings=7)

def shrub(x, y, z, r=0.4, mat="leaf"):
    sph(mat, x, y, z, r, sy=0.75, seg=9, rings=6)

# ================= MẶT ĐẤT: vỉa hè / bó vỉa / lòng đường =================
box("sidewalk", 0, -0.09, 0.175, 64, 0.18, 7.05)            # z -3.35..3.7, mặt y=0
for gx in range(-32, 33, 2):                                 # mạch gạch dọc
    box("tileline", gx, 0.006, 0.175, 0.05, 0.012, 7.05)
for gz in (-1.6, 0.2, 2.0):                                  # mạch gạch ngang
    box("tileline", 0, 0.006, gz, 64, 0.012, 0.05)
box("curb", 0, 0.02, 3.875, 64, 0.32, 0.35)                  # bó vỉa z 3.7..4.05
box("asphalt", 0, -0.23, 7.375, 64, 0.18, 6.65)              # đường z 4.05..10.7 mặt y=-0.14
for gx in range(-30, 31, 4):                                 # vạch tim đường
    box("lane", gx, -0.132, 7.2, 1.9, 0.016, 0.18)
for dx in (-24, -8, 8, 24):                                  # nắp cống
    box("drain", dx, -0.128, 4.55, 1.1, 0.02, 0.55)
    for s in range(5):
        box("black", dx-0.4+s*0.2, -0.115, 4.55, 0.09, 0.012, 0.42)
box("sidewalk", 0, -0.09, 12.6, 64, 0.18, 3.8)               # vỉa hè bên kia
box("grass", 0, -0.06, -12.5, 64, 0.12, 9.0)                 # nền sau nhà
box("river", 0, 0.02, -19.5, 90, 0.08, 5.0)                  # sông xa
box("grass", 0, 0.0, -23.2, 90, 0.1, 2.6)                    # bờ xa

# ================= A. NHÀ NÂU 2 TẦNG (trái) x -28..-19.5 =================
box("brown", -23.75, 3.1, -5.7, 8.5, 6.2, 4.7)               # mặt tiền z=-3.35
box("brown_dark", -23.75, 6.35, -5.7, 8.9, 0.32, 5.1)        # mái bằng + gờ
box("brown_lite", -23.75, 3.35, -3.32, 8.5, 0.22, 0.12)      # gờ tầng
box("grey_wall", -26.6, 6.75, -6.4, 1.1, 0.55, 0.8)          # cục nóng điều hòa
cyl("metal_dark", -26.6, 6.75, -5.95, 0.24, 0.24, 0.1, seg=12, rx=90)
for wx in (-26.2, -23.75, -21.3):
    window(wx, 4.75, -3.33, 1.5, 1.7, glass="glass_dark", frame="brown_dark")
box("brown_lite", -23.75, 3.72, -2.95, 7.6, 0.16, 0.95)      # ban công
for i in range(13):                                          # lan can ban công
    box("brown_dark", -27.3+i*0.59, 4.15, -2.52, 0.07, 0.75, 0.07)
box("brown_dark", -23.75, 4.52, -2.52, 7.6, 0.09, 0.09)
for px in (-26.8, -20.7):                                    # chậu cây ban công
    cyl("cream", px, 3.95, -2.85, 0.2, 0.15, 0.3, seg=9)
    shrub(px, 4.3, -2.85, 0.3, "leaf_lite")
cyl("brown_dark", -23.75, 2.85, -3.28, 0.55, 0.55, 0.14, seg=18, rx=90)  # biển tròn
cyl("brown_lite", -23.75, 2.85, -3.22, 0.42, 0.42, 0.1, seg=18, rx=90)
awning(-23.75, 2.25, -2.85, 7.4, "brown_dark", "awning_w", stripes=10)
window(-26.4, 1.25, -3.33, 1.5, 1.9, glass="glass_dark", frame="brown_dark")
window(-21.1, 1.25, -3.33, 1.5, 1.9, glass="glass_dark", frame="brown_dark")
box("wood", -23.75, 1.1, -3.3, 1.3, 2.2, 0.14)               # cửa gỗ
box("stone", -23.75, 0.07, -3.0, 1.7, 0.14, 0.7)             # bậc thềm
# bảng A-frame vỉa hè
box("wood", -20.6, 0.45, -2.45, 0.62, 0.95, 0.06, rx=-14)
box("black", -20.6, 0.45, -2.38, 0.48, 0.75, 0.04, rx=-14)
box("wood", -20.6, 0.45, -2.62, 0.62, 0.95, 0.06, rx=14)
tree(-27.6, -2.35, 0.95, pot=True)                           # cây vỉa hè trái

# nhà đệm mép trái (kem, thấp) x -32..-28
box("cream", -30, 2.6, -5.7, 4.0, 5.2, 4.7)
box("grey_wall", -30, 5.32, -5.7, 4.3, 0.24, 5.0)
for wy in (1.6, 3.9):
    for wx in (-31, -29):
        window(wx, wy, -3.33, 1.1, 1.4)

# ================= B. SÂN VƯỜN x -19.5..-11 =================
box("grass", -15.25, 0.03, -6.2, 8.5, 0.1, 5.7)              # thảm cỏ
box("cream", -17.4, 0.55, -3.35, 4.2, 1.1, 0.25)             # tường rào trái
for i in range(9):                                           # song sắt rào
    box("metal_dark", -19.1+i*0.42, 0.62, -3.2, 0.06, 0.85, 0.06)
box("cream", -19.35, 0.7, -3.35, 0.35, 1.4, 0.4)             # trụ cổng
box("cream", -11.15, 0.7, -3.35, 0.35, 1.4, 0.4)
# cổng gỗ nâu 2 cánh (đóng)
for gx in (-13.05, -11.95):
    box("wood", gx, 0.75, -3.35, 1.05, 1.5, 0.12)
    for s in range(4):
        box("brown_dark", gx, 0.3+s*0.32, -3.27, 0.95, 0.07, 0.05)
box("metal_dark", -12.5, 1.58, -3.35, 2.4, 0.14, 0.3)        # thanh trên cổng
shrub(-17.4, 0.32, -2.95, 0.55, "leaf")                      # bụi cây trước rào
shrub(-15.9, 0.28, -2.95, 0.45, "leaf_lite")
tree(-16.6, -6.6, 1.35)                                      # cây lớn sân vườn
tree(-18.7, -5.2, 0.8)
for i in range(6):                                           # lối đá cong
    cyl("stone", -13.4+math.sin(i*0.9)*0.5, 0.1, -4.0-i*0.75, 0.34, 0.34, 0.09, seg=9)
for i, (fx, fz, fm) in enumerate([(-18.6,-4.3,"pink"),(-18.0,-4.8,"yellow"),(-14.6,-5.0,"red"),
                                   (-14.2,-4.4,"pink"),(-17.8,-7.6,"yellow"),(-13.8,-7.2,"purple")]):
    shrub(fx, 0.35, fz, 0.38, "leaf_dark")
    sph(fm, fx+0.15, 0.62, fz+0.1, 0.14, seg=8, rings=6)
    sph(fm, fx-0.18, 0.55, fz-0.08, 0.11, seg=8, rings=6)
box("leaf_dark", -15.25, 0.55, -8.85, 8.5, 1.1, 0.6)         # hàng rào cây sau vườn

# ================= C. NHÀ HIỆN ĐẠI TRẮNG 3 TẦNG x -11..-2.5 =================
box("concrete", -6.75, 0.04, -4.2, 8.5, 0.08, 1.7)           # sân trước lát đá
for i in range(4):
    box("stone", -6.75, 0.1, -3.75-i*0.42, 1.5, 0.07, 0.34)
box("cream", -9.6, 0.5, -3.35, 2.8, 1.0, 0.22)               # rào thấp 2 bên cổng mở
box("cream", -3.9, 0.5, -3.35, 2.8, 1.0, 0.22)
box("white", -6.75, 4.6, -6.9, 8.5, 9.2, 3.8)                # thân nhà mặt tiền z=-5.0
box("wood_lite", -4.1, 6.4, -4.96, 2.6, 5.6, 0.14)           # mảng ốp gỗ phải
box("grey_wall", -6.75, 9.35, -6.9, 8.9, 0.3, 4.2)           # mái
# khung pergola sân thượng
for px in (-10.6, -2.9):
    box("white", px, 10.15, -5.2, 0.28, 1.6, 0.28)
box("white", -6.75, 11.0, -5.2, 8.2, 0.3, 0.35)
box("white", -6.75, 11.0, -7.6, 8.2, 0.3, 0.35)
for i in range(6):
    box("white", -10.3+i*1.42, 11.02, -6.4, 0.22, 0.18, 2.7)
# dời cây sân thượng lên mái: vẽ thêm tán ở y cao (cây trên vẽ từ đất bị nhà che, tán lộ trên mái)
shrub(-5.2, 9.85, -5.6, 0.5, "leaf")
shrub(-4.2, 9.8, -5.6, 0.42, "leaf_lite")
# tầng 2 kính lớn + ban công
window(-8.3, 6.1, -4.98, 3.6, 2.3, glass="glass", frame="metal_dark")
window(-4.1, 6.6, -4.9, 1.5, 1.6, glass="glass_dark", frame="frame")
box("white", -8.3, 4.78, -4.55, 4.4, 0.16, 1.0)              # sàn ban công
for i in range(11):
    box("metal", -10.3+i*0.4, 5.25, -4.1, 0.05, 0.8, 0.05)
box("metal", -8.3, 5.66, -4.1, 4.4, 0.07, 0.07)
cyl("cream", -6.6, 5.05, -4.5, 0.2, 0.15, 0.35, seg=9)
shrub(-6.6, 5.45, -4.5, 0.34, "leaf_lite")
box("white", -4.1, 4.72, -4.8, 2.2, 0.35, 0.5)  # bồn cây ban công
shrub(-4.6, 5.05, -4.8, 0.42, "leaf")
shrub(-3.6, 5.05, -4.8, 0.38, "leaf_lite")
# tầng trệt: cửa gỗ đôi + kính + cây bonsai
box("wood", -7.3, 1.35, -4.97, 1.05, 2.7, 0.16)
box("wood", -6.2, 1.35, -4.97, 1.05, 2.7, 0.16)
cyl("metal", -6.85, 1.35, -4.85, 0.05, 0.05, 0.7, seg=8)
cyl("metal", -6.65, 1.35, -4.85, 0.05, 0.05, 0.7, seg=8)
window(-9.6, 1.5, -4.98, 1.7, 2.4, glass="glass", frame="metal_dark")
window(-3.9, 1.5, -4.9, 1.6, 2.2, glass="glass_dark", frame="frame")
box("red", -6.75, 0.13, -4.55, 1.9, 0.06, 0.7)               # thảm đỏ
for px in (-8.6, -4.9):
    cyl("cream", px, 0.3, -4.55, 0.26, 0.2, 0.6, seg=10)
    shrub(px, 0.85, -4.55, 0.4, "leaf")
# bonsai phải nhà
cyl("brown_dark", -3.3, 0.3, -4.3, 0.55, 0.45, 0.6, seg=10)
cyl("trunk", -3.3, 0.95, -4.3, 0.11, 0.07, 0.8, seg=8)
sph("leaf_dark", -3.3, 1.75, -4.3, 0.75, sy=0.62, seg=11, rings=7)
sph("leaf", -3.3, 2.35, -4.3, 0.55, sy=0.6, seg=10, rings=7)
sph("leaf_lite", -3.3, 2.85, -4.3, 0.38, sy=0.6, seg=9, rings=6)

# ================= D. GARA MÁI ĐEN x -2.5..6.5 =================
box("concrete", 2.0, 0.04, -4.3, 9.0, 0.08, 1.9)             # sân bê tông
box("white", 2.0, 2.1, -7.4, 9.0, 4.2, 4.4)                  # thân gara mặt tiền z=-5.2
box("interior", 1.2, 1.55, -5.18, 5.6, 3.1, 0.12)            # miệng gara tối
for i in range(4):                                           # cửa cuốn cuộn lên trên
    box("grey_wall", 1.2, 3.25+i*0.17, -5.14, 5.6, 0.14, 0.1)
box("wood_lite", -0.6, 0.55, -5.05, 1.5, 1.1, 0.5)           # thùng/kệ trong gara
box("wood", 2.6, 0.4, -5.05, 0.9, 0.8, 0.5)
box("red", 3.6, 0.75, -5.05, 0.45, 1.5, 0.4)                 # tủ đồ nghề
cyl("black", 0.6, 0.32, -4.95, 0.32, 0.32, 0.18, seg=12, rx=90)  # lốp xe
B.gable("roof_dark", 2.0, 4.2, -7.4, 9.7, 1.7, 5.2, ridge="x")
box("roof_dark", 2.0, 5.95, -7.4, 9.8, 0.16, 0.4)            # sống mái
cyl("cream", 2.0, 4.75, -5.05, 0.3, 0.3, 0.12, seg=14, rx=90)    # lỗ thông gió tròn
window(5.3, 2.2, -5.18, 1.2, 1.5)
# rào + cổng phụ mở
box("cream", -1.2, 0.55, -3.35, 2.6, 1.1, 0.25)
box("cream", 5.1, 0.55, -3.35, 2.8, 1.1, 0.25)
for i in range(6):
    box("metal_dark", 4.15+i*0.4, 0.62, -3.2, 0.06, 0.85, 0.06)
box("wood", 1.05, 0.7, -3.95, 1.7, 1.4, 0.1, ry=52)          # cánh cổng mở vào trong
for s in range(3):
    box("brown_dark", 1.05, 0.35+s*0.38, -3.95, 1.6, 0.07, 0.14, ry=52)
shrub(-2.1, 0.35, -2.95, 0.45, "leaf")
cyl("cream", 6.1, 0.25, -2.9, 0.24, 0.19, 0.5, seg=9)
shrub(6.1, 0.72, -2.9, 0.36, "leaf_lite")

# ================= CỘT ĐIỆN x=8.3 =================
cyl("concrete", 8.3, 3.9, -2.95, 0.16, 0.12, 7.8, seg=10)
box("metal_dark", 8.3, 7.35, -2.95, 1.7, 0.14, 0.14)         # xà ngang
box("metal_dark", 8.3, 6.75, -2.95, 1.3, 0.12, 0.12)
for ix in (7.65, 8.3, 8.95):
    cyl("teal", ix, 7.58, -2.95, 0.09, 0.07, 0.32, seg=8)    # sứ cách điện
cyl("metal", 8.75, 6.0, -2.95, 0.34, 0.34, 0.95, seg=12)     # biến áp
box("grey_wall", 8.3, 3.4, -2.72, 0.55, 0.8, 0.18)           # hộp điện
for wy, sag in ((7.55, 0.7), (7.15, 0.9), (6.8, 0.8)):       # dây điện võng 2 phía
    for (x0, x1) in ((-30, 8.3), (8.3, 30)):
        prev = None
        for i in range(9):
            t = i/8
            p = (x0+(x1-x0)*t, wy - sag*4*t*(1-t), -3.6 - 1.6*math.sin(math.pi*t))
            if prev: B.beam("black", prev, p, 0.022, seg=5)
            prev = p

# ================= E. TẠP HÓA MÁI NGÓI ĐỎ x 9.5..18.5 =================
box("cream", 14.0, 2.9, -5.85, 9.0, 5.8, 5.0)                # mặt tiền z=-3.35
B.gable("roof_red", 14.0, 5.8, -5.85, 9.8, 1.9, 5.9, ridge="x")
for i in range(13):                                          # gân ngói mặt dốc trước
    tx = 9.6 + i*0.73
    B.beam("brick_dark", (tx, 5.85, -2.95), (tx, 7.62, -5.8), 0.045, seg=5)
box("brick_dark", 14.0, 7.78, -5.85, 9.9, 0.18, 0.45)
for wx in (11.3, 14.0, 16.7):
    window(wx, 4.55, -3.33, 1.6, 1.5, frame="wood")
box("green_sign", 14.0, 3.15, -3.22, 8.2, 0.95, 0.22)        # biển xanh lá
box("awning_w", 14.0, 3.15, -3.09, 6.4, 0.3, 0.06)           # vệt chữ sáng trên biển
awning(14.0, 2.45, -2.8, 8.4, "orange", "awning_w", stripes=12, depth=1.25)
box("interior", 14.0, 1.15, -3.36, 7.6, 2.3, 0.12)           # mặt tiền mở
goods_mats = ["red", "yellow", "teal", "pink", "fruit_o", "purple", "fruit_g"]
for shelf_i, sy in enumerate((0.55, 1.15, 1.75)):            # kệ hàng màu
    box("wood_lite", 12.6, sy-0.28, -3.18, 4.6, 0.08, 0.35)
    for gi in range(9):
        box(goods_mats[(gi+shelf_i*3) % len(goods_mats)],
            10.65+gi*0.49, sy, -3.18, 0.36, 0.44, 0.3)
box("wood", 16.9, 1.05, -3.25, 1.7, 2.1, 0.14)               # cửa phụ
window(16.9, 1.5, -3.16, 1.1, 1.1, glass="glass_dark", frame="wood")
# thùng trái cây vỉa hè
for ci, (cx, fm) in enumerate([(14.6, "fruit_o"), (15.75, "fruit_r"), (16.9, "fruit_g"), (18.0, "fruit_o")]):
    box("wood_lite", cx, 0.24, -2.55, 0.95, 0.48, 0.8)
    for fi in range(5):
        sph(fm, cx-0.3+(fi % 3)*0.3, 0.58+(fi//3)*0.16, -2.55+((fi % 2)-0.5)*0.3, 0.16, seg=8, rings=6)
box("wood_lite", 15.2, 0.24, -1.65, 1.0, 0.48, 0.75)
sph("fruit_r", 15.0, 0.58, -1.65, 0.17, seg=8, rings=6)
sph("fruit_o", 15.45, 0.58, -1.6, 0.17, seg=8, rings=6)
for px in (10.3, 11.0):                                      # chậu cây trước tiệm
    cyl("cream", px, 0.24, -2.6, 0.24, 0.19, 0.48, seg=9)
    shrub(px, 0.7, -2.6, 0.36, "leaf")

# ================= F. NHÀ GẠCH ĐỎ 3 TẦNG x 18.5..28 =================
box("brick", 23.25, 4.8, -5.95, 9.5, 9.6, 5.2)               # mặt tiền z=-3.35
for fy in (3.2, 6.4):                                        # gờ phân tầng
    box("cream", 23.25, fy, -3.3, 9.6, 0.28, 0.18)
for i in range(19):                                          # mạch gạch ngang mờ
    box("brick_dark", 23.25, 0.35+i*0.5, -3.335, 9.5, 0.045, 0.03)
box("grey_wall", 23.25, 9.75, -5.95, 10.0, 0.32, 5.7)        # mái bằng + gờ
box("brick", 26.2, 10.45, -6.6, 2.2, 1.1, 2.0)               # khối tum mái
box("grey_wall", 26.2, 11.1, -6.6, 2.5, 0.22, 2.3)
for fy in (4.9, 8.0):
    for wx in (20.6, 23.25, 25.9):
        window(wx, fy, -3.33, 1.35, 1.75)
window(20.7, 1.45, -3.33, 2.0, 2.5, glass="glass", frame="frame", mullion=False)
window(25.9, 1.45, -3.33, 2.0, 2.5, glass="glass", frame="frame", mullion=False)
box("glass", 22.85, 1.3, -3.3, 0.85, 2.6, 0.14)              # cửa kính đôi
box("glass", 23.75, 1.3, -3.3, 0.85, 2.6, 0.14)
box("frame", 23.3, 1.3, -3.26, 0.1, 2.6, 0.1)
box("cream", 23.3, 2.85, -3.28, 2.4, 0.35, 0.2)              # mi cửa
box("stone", 23.3, 0.07, -3.0, 2.2, 0.14, 0.7)

# nhà đệm mép phải x 28..32
box("skyline3", 30, 3.4, -5.95, 4.0, 6.8, 5.2)
B.gable("roof_dark", 30, 6.8, -5.95, 4.5, 1.2, 5.8, ridge="x")
for wy in (1.8, 4.4):
    for wx in (29.1, 30.9):
        window(wx, wy, -3.33, 1.1, 1.5)

# ================= NỀN XA: skyline + UBND/nhà thờ + mây =================
sky = [(-38,13,5,"skyline2"),(-33,17,4,"skyline"),(-27,11,5,"skyline3"),(-21,15,4,"skyline"),
       (-15,10,5,"skyline2"),(-9,14,4,"skyline3"),(-3,11,5,"skyline"),(3,16,4,"skyline2"),
       (9,12,5,"skyline3"),(15,18,4,"skyline"),(21,12,5,"skyline2"),(27,15,4,"skyline"),
       (33,11,5,"skyline3"),(38,14,4,"skyline2")]
for sx, sh, sw, sm in sky:
    box(sm, sx, sh/2, -27, sw, sh, 4)
    for wy in range(2, int(sh)-1, 2):
        box("glass", sx, wy, -24.95, sw*0.55, 0.7, 0.1)
# tháp xoắn kiểu Bitexco (trái xa)
cyl("skyline2", -30.5, 9, -25, 1.7, 0.55, 18, seg=8)
box("skyline2", -30.5, 18.6, -25, 0.35, 1.6, 0.35)
# tháp chóp kiểu Landmark (phải xa)
cyl("skyline", 24.5, 10.5, -26, 1.5, 0.4, 21, seg=8)
box("skyline", 24.5, 21.8, -26, 0.22, 2.0, 0.22)
# tòa UBND/nhà thờ kem mái đỏ (trái)
box("cream", -24, 2.2, -21.5, 9, 4.4, 3.5)
B.gable("roof_red", -24, 4.4, -21.5, 9.6, 1.6, 4.1, ridge="x")
box("cream", -24, 6.4, -21.5, 1.6, 3.2, 1.6)
cyl("roof_red", -24, 8.7, -21.5, 1.05, 0.1, 1.6, seg=10)
for tx in (-27.8, -20.2):
    box("cream", tx, 3.1, -21.5, 1.5, 6.2, 1.5)
    cyl("roof_red", tx, 6.9, -21.5, 0.95, 0.08, 1.5, seg=10)
box("red", -24, 9.85, -21.5, 0.7, 0.4, 0.05)                 # cờ
for i in range(9):                                           # cây bờ sông
    tree(-34+i*8.5, -16.8, 0.85)
for cx, cy, cs in [(-26,16.5,1.6),(-8,18,2.0),(12,17,1.7),(29,18.5,1.5),(2,20,1.3)]:
    sph("cloud", cx, cy, -30, 1.5*cs, sx=1.9, sy=0.55, sz=0.7, seg=12, rings=7)
    sph("cloud", cx+1.6*cs, cy+0.35*cs, -30, 1.1*cs, sx=1.6, sy=0.55, sz=0.7, seg=11, rings=7)

# ================= XUẤT GLB =================
def stats():
    tris = sum(len(d["i"])//3 for d in B.m.values())
    verts = sum(len(d["v"]) for d in B.m.values())
    meshes = sum(1 for d in B.m.values() if d["i"])
    return tris, verts, meshes

def write_glb(path):
    bin_parts, views, accessors, meshes, materials, nodes = [], [], [], [], [], []
    offset = 0
    def add_view(data, target=None):
        nonlocal offset
        pad = (-len(data)) % 4
        views.append({"buffer": 0, "byteOffset": offset, "byteLength": len(data),
                      **({"target": target} if target else {})})
        bin_parts.append(data + b"\x00"*pad)
        offset += len(data) + pad
        return len(views)-1
    for name, d in B.m.items():
        if not d["i"]:
            continue
        pos = b"".join(struct.pack("<3f", *p) for p in d["v"])
        nor = b"".join(struct.pack("<3f", *n) for n in d["n"])
        idx = b"".join(struct.pack("<H", i) for i in d["i"])
        pv, nv, iv = add_view(pos, 34962), add_view(nor, 34962), add_view(idx, 34963)
        xs = [p[0] for p in d["v"]]; ys = [p[1] for p in d["v"]]; zs = [p[2] for p in d["v"]]
        accessors += [
            {"bufferView": pv, "componentType": 5126, "count": len(d["v"]), "type": "VEC3",
             "min": [min(xs), min(ys), min(zs)], "max": [max(xs), max(ys), max(zs)]},
            {"bufferView": nv, "componentType": 5126, "count": len(d["n"]), "type": "VEC3"},
            {"bufferView": iv, "componentType": 5123, "count": len(d["i"]), "type": "SCALAR"},
        ]
        col, rough, metal = MAT[name]
        lin = srgb2lin(col)
        materials.append({"name": name, "pbrMetallicRoughness": {
            "baseColorFactor": [lin[0], lin[1], lin[2], 1.0],
            "roughnessFactor": rough, "metallicFactor": metal}})
        meshes.append({"name": name, "primitives": [{
            "attributes": {"POSITION": len(accessors)-3, "NORMAL": len(accessors)-2},
            "indices": len(accessors)-1, "material": len(materials)-1, "mode": 4}]})
        nodes.append({"name": name, "mesh": len(meshes)-1})
    root = len(nodes)
    nodes.append({"name": "OngChuChoLonMap", "children": list(range(root))})
    gltf = {
        "asset": {"version": "2.0", "generator": "hang-rong build-map-model.py (procedural)"},
        "scene": 0, "scenes": [{"name": "OngChuChoLonMap", "nodes": [root]}],
        "nodes": nodes, "meshes": meshes, "materials": materials,
        "accessors": accessors, "bufferViews": views,
        "buffers": [{"byteLength": offset}],
    }
    js = json.dumps(gltf, separators=(",", ":")).encode()
    js += b" " * ((-len(js)) % 4)
    bin_data = b"".join(bin_parts)
    total = 12 + 8 + len(js) + 8 + len(bin_data)
    with open(path, "wb") as f:
        f.write(struct.pack("<III", 0x46546C67, 2, total))
        f.write(struct.pack("<II", len(js), 0x4E4F534A)); f.write(js)
        f.write(struct.pack("<II", len(bin_data), 0x004E4942)); f.write(bin_data)

# ================= XUẤT FBX 7400 binary =================
def _prop(code, val):
    if code == "I": return b"I" + struct.pack("<i", val)
    if code == "L": return b"L" + struct.pack("<q", val)
    if code == "D": return b"D" + struct.pack("<d", val)
    if code == "Y": return b"Y" + struct.pack("<h", val)
    if code == "C": return b"C" + struct.pack("<B", 1 if val else 0)
    if code == "S":
        b = val.encode() if isinstance(val, str) else val
        return b"S" + struct.pack("<I", len(b)) + b
    if code in ("d", "i", "f"):
        fmt = {"d": "d", "i": "i", "f": "f"}[code]
        raw = struct.pack("<%d%s" % (len(val), fmt), *val)
        comp = zlib.compress(raw, 9)
        return code.encode() + struct.pack("<III", len(val), 1, len(comp)) + comp
    raise ValueError(code)

class Node:
    def __init__(self, name, props=(), children=()):
        self.name, self.props, self.children = name, list(props), list(children)
    def encode(self, start):
        props = b"".join(_prop(c, v) for c, v in self.props)
        head_len = 13 + len(self.name)
        body = b""
        pos = start + head_len + len(props)
        for ch in self.children:
            enc = ch.encode(pos)
            body += enc; pos += len(enc)
        if self.children:
            body += b"\x00" * 13
        end = start + head_len + len(props) + len(body)
        return (struct.pack("<III", end, len(self.props), len(props))
                + bytes([len(self.name)]) + self.name.encode() + props + body)

def p70(name, typ, label, flags, vals):
    return Node("P", [("S", name), ("S", typ), ("S", label), ("S", flags)]
                + [("D", v) if isinstance(v, float) else ("I", v) for v in vals])

def write_fbx(path):
    names = [n for n, d in B.m.items() if d["i"]]
    objects, connections = [], []
    uid = 1000
    def next_id():
        nonlocal uid; uid += 1; return uid
    root_children = []
    for name in names:
        d = B.m[name]
        gid, mid, matid = next_id(), next_id(), next_id()
        verts = [c for p in d["v"] for c in p]
        nors = [c for n in d["n"] for c in n]
        poly = []
        for t in range(0, len(d["i"]), 3):
            a, b, c = d["i"][t:t+3]
            poly += [a, b, c ^ -1]
        objects.append(Node("Geometry", [("L", gid), ("S", name + "\x00\x01Geometry"), ("S", "Mesh")], [
            Node("Vertices", [("d", verts)]),
            Node("PolygonVertexIndex", [("i", poly)]),
            Node("GeometryVersion", [("I", 124)]),
            Node("LayerElementNormal", [("I", 0)], [
                Node("Version", [("I", 101)]),
                Node("Name", [("S", "")]),
                Node("MappingInformationType", [("S", "ByVertice")]),
                Node("ReferenceInformationType", [("S", "Direct")]),
                Node("Normals", [("d", nors)]),
            ]),
            Node("LayerElementMaterial", [("I", 0)], [
                Node("Version", [("I", 101)]),
                Node("Name", [("S", "")]),
                Node("MappingInformationType", [("S", "AllSame")]),
                Node("ReferenceInformationType", [("S", "IndexToDirect")]),
                Node("Materials", [("i", [0])]),
            ]),
            Node("Layer", [("I", 0)], [
                Node("Version", [("I", 100)]),
                Node("LayerElement", [], [Node("Type", [("S", "LayerElementNormal")]),
                                          Node("TypedIndex", [("I", 0)])]),
                Node("LayerElement", [], [Node("Type", [("S", "LayerElementMaterial")]),
                                          Node("TypedIndex", [("I", 0)])]),
            ]),
        ]))
        objects.append(Node("Model", [("L", mid), ("S", name + "\x00\x01Model"), ("S", "Mesh")], [
            Node("Version", [("I", 232)]),
            Node("Properties70", [], [
                p70("Lcl Translation", "Lcl Translation", "", "A", [0.0, 0.0, 0.0]),
                p70("Lcl Rotation", "Lcl Rotation", "", "A", [0.0, 0.0, 0.0]),
                p70("Lcl Scaling", "Lcl Scaling", "", "A", [1.0, 1.0, 1.0]),
                p70("Visibility", "Visibility", "", "A", [1.0]),
            ]),
            Node("Shading", [("C", True)]),
            Node("Culling", [("S", "CullingOff")]),
        ]))
        col, rough, metal = MAT[name]
        lin = srgb2lin(col)
        objects.append(Node("Material", [("L", matid), ("S", name + "\x00\x01Material"), ("S", "")], [
            Node("Version", [("I", 102)]),
            Node("ShadingModel", [("S", "phong")]),
            Node("MultiLayer", [("I", 0)]),
            Node("Properties70", [], [
                p70("DiffuseColor", "Color", "", "A", [lin[0], lin[1], lin[2]]),
                p70("DiffuseFactor", "Number", "", "A", [1.0]),
                p70("SpecularColor", "Color", "", "A", [0.2, 0.2, 0.2]),
                p70("ShininessExponent", "Number", "", "A", [(1.0 - rough) * 60.0]),
                p70("Opacity", "Number", "", "A", [1.0]),
            ]),
        ]))
        connections += [Node("C", [("S", "OO"), ("L", gid), ("L", mid)]),
                        Node("C", [("S", "OO"), ("L", matid), ("L", mid)]),
                        Node("C", [("S", "OO"), ("L", mid), ("L", 0)])]
    n = len(names)
    top = [
        Node("FBXHeaderExtension", [], [
            Node("FBXHeaderVersion", [("I", 1003)]),
            Node("FBXVersion", [("I", 7400)]),
            Node("Creator", [("S", "hang-rong build-map-model.py (procedural)")]),
        ]),
        Node("GlobalSettings", [], [
            Node("Version", [("I", 1000)]),
            Node("Properties70", [], [
                p70("UpAxis", "int", "Integer", "", [1]),
                p70("UpAxisSign", "int", "Integer", "", [1]),
                p70("FrontAxis", "int", "Integer", "", [2]),
                p70("FrontAxisSign", "int", "Integer", "", [1]),
                p70("CoordAxis", "int", "Integer", "", [0]),
                p70("CoordAxisSign", "int", "Integer", "", [1]),
                p70("UnitScaleFactor", "double", "Number", "", [100.0]),
                p70("OriginalUnitScaleFactor", "double", "Number", "", [100.0]),
            ]),
        ]),
        Node("Documents", [], [
            Node("Count", [("I", 1)]),
            Node("Document", [("L", 1), ("S", ""), ("S", "Scene")], [
                Node("Properties70", [], [
                ]),
                Node("RootNode", [("L", 0)]),
            ]),
        ]),
        Node("References", []),
        Node("Definitions", [], [
            Node("Version", [("I", 100)]),
            Node("Count", [("I", 3 * n + 1)]),
            Node("ObjectType", [("S", "GlobalSettings")], [Node("Count", [("I", 1)])]),
            Node("ObjectType", [("S", "Geometry")], [Node("Count", [("I", n)])]),
            Node("ObjectType", [("S", "Model")], [Node("Count", [("I", n)])]),
            Node("ObjectType", [("S", "Material")], [Node("Count", [("I", n)])]),
        ]),
        Node("Objects", [], objects),
        Node("Connections", [], connections),
    ]
    header = b"Kaydara FBX Binary  \x00\x1a\x00" + struct.pack("<I", 7400)
    body, pos = b"", len(header)
    for node in top:
        enc = node.encode(pos)
        body += enc; pos += len(enc)
    body += b"\x00" * 13
    footer_id = bytes([0xfa,0xbc,0xab,0x09,0xd0,0xc8,0xd4,0x66,0xb1,0x76,0xfb,0x83,0x1c,0xf7,0x26,0x7e])
    tail = footer_id
    pad = (-(len(header) + len(body) + len(tail))) % 16
    tail += b"\x00" * pad
    tail += struct.pack("<I", 7400) + b"\x00" * 120
    tail += bytes([0xf8,0x5a,0x8c,0x6a,0xde,0xf5,0xd9,0x7e,0xec,0xe9,0x0c,0xe3,0x75,0x8f,0x29,0x0b])
    with open(path, "wb") as f:
        f.write(header + body + tail)

if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    glb = os.path.join(OUT, "ong-chu-cho-lon-map.glb")
    fbx = os.path.join(OUT, "ong-chu-cho-lon-map.fbx")
    write_glb(glb); write_fbx(fbx)
    tris, verts, meshes = stats()
    print(f"triangles={tris} vertices={verts} meshes/materials={meshes}")
    print(f"GLB {os.path.getsize(glb)} bytes -> {glb}")
    print(f"FBX {os.path.getsize(fbx)} bytes -> {fbx}")
