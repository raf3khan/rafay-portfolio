# Turns the Lower Manhattan photo (Felipe Barradas, Unsplash) into hero/nyc-skyline.webp: sky removed,
# facades keep their light and window detail, river dimmed, widened to 2:1 for the hero.
# Needs: pip install numpy pillow scipy scikit-image. Run next to photo.png, then save nyc-density.png as webp (quality 90).

import numpy as np
from PIL import Image, ImageFilter
from skimage import color, filters, segmentation
im = Image.open('photo.png').convert('RGB'); W, H = im.size
a = np.asarray(im).astype(float) / 255
sm = np.asarray(im.filter(ImageFilter.GaussianBlur(1.5))).astype(float) / 255
lab = color.rgb2lab(sm)
grad = sum(filters.sobel(lab[..., k]) for k in range(3))
r, g, b = a[..., 0], a[..., 1], a[..., 2]
L = 0.2126 * r + 0.7152 * g + 0.0722 * b
yy, xx = np.mgrid[0:H, 0:W]
M = np.zeros((H, W), int)
# sky markers
M[:28, :] = 1
M[(xx < 300) & (yy < 520)] = 1
M[(xx > 850) & (yy > 60) & (yy < 215) & ~((xx > 770) & (xx < 830))] = 1
M[(xx > 300) & (xx < 720) & (yy < 380)] = 1
M[(xx > 1100) & (yy < 330)] = 1
for x0, y0, x1, y1 in [(338, 455, 425, 528), (430, 455, 528, 500), (662, 410, 724, 528), (893, 213, 1008, 282), (1012, 213, 1088, 244)]:
    M[y0:y1, x0:x1] = 1
# city markers
M[yy > 705] = 2                                   # water handled separately, but it is not sky
warm = (r > b + 0.04) & (yy > 380) & (xx > 300)
M[warm] = 2
for x0, y0, x1, y1 in [(758, 200, 822, 640), (1000, 262, 1086, 620), (538, 410, 578, 620), (605, 430, 650, 620), (862, 425, 890, 520), (1142, 360, 1173, 430), (895, 400, 935, 460), (730, 440, 745, 640), (800, 300, 845, 420), (440, 510, 515, 600)]:
    M[y0:y1, x0:x1] = 2
seg = segmentation.watershed(grad, M)
city = (seg == 2) & (yy <= 702)
water = yy > 702
# spire: thin, draw by hand from the photo (x ~787-791, y 40-180)
spire = (xx >= 786) & (xx <= 791) & (yy >= 40) & (yy < 180)
city |= spire
D = np.zeros((H, W))
# sky: almost empty, clouds give a faint texture like the reference background
skyL = filters.gaussian(L, 25)
cloud = np.clip((L - skyL) * 4 + (L - 0.6) * 0.6, 0, 1)
D[:] = 0.03 + 0.16 * cloud
# city: facade brightness drives density, with local detail for windows
Lc = L.copy(); det = L - filters.gaussian(L, 3)
cd = np.clip((Lc - 0.12) / 0.75, 0, 1) * 0.7 + 0.22 + det * 1.6
D[city] = np.clip(cd[city], 0.2, 1)
far = (xx < 300) & (yy > 640) & (yy <= 702)        # the low far shore on the left: a faint line, not a wall
D[far] = 0.06 + 0.2 * np.clip((L[far] - 0.3) / 0.5, 0, 1)
D[spire] = 0.95
# water: dim, with the wave highlights
wd = np.clip((L - 0.2) / 0.5, 0, 1)
D[water] = 0.05 + 0.3 * wd[water]
Image.fromarray((np.clip(D, 0, 1) * 255).astype(np.uint8)).save('density-photo.png')
Image.fromarray((city * 255).astype(np.uint8)).save('mask.png')
# widen to 2:1 so the hero can cover without cropping the spire: extend sky and water to the left
OW = 2 * H; out = np.zeros((H, OW)); off = OW - W
out[:, off:] = D
left = D[:, :off][:, ::-1] if off <= W else None
src = D[:, :300]
for x in range(off):
    sx = (off - 1 - x) % 300                     # mirror tile the photo's empty left edge (sky, far shore, water)
    out[:, x] = src[:, sx]
Image.fromarray((np.clip(out, 0, 1) * 255).astype(np.uint8)).save('nyc-density.png')
print(off, city.mean())
