# Turns the SpaceX launch photo into the two hero images:
#   hero/launch-density.webp  brightness map: the sky becomes a faint field, the trail a dense band
#   hero/launch-color.webp    a small colour copy, so each glyph keeps the photo's own colour
# Both are widened to 2:1 by extending the plain sky on the left. Needs: pip install numpy pillow scipy. Run next to launch.png.
import numpy as np
from PIL import Image
from scipy import ndimage as nd

rgb = np.asarray(Image.open('launch.png').convert('RGB')).astype(float)
a = rgb / 255
L = 0.2126 * a[..., 0] + 0.7152 * a[..., 1] + 0.0722 * a[..., 2]
lo, hi = np.percentile(L, 3), np.percentile(L, 99.7)
n = np.clip((L - lo) / (hi - lo), 0, 1)
core = np.clip((n - 0.75) / 0.25, 0, 1)                    # the trail itself
glow = np.clip(nd.gaussian_filter(core, 6) * 3.2, 0, 1)     # widened so it reads as a band of glyphs
D = 0.05 + 0.95 * n ** 2.2                                  # steep curve: the sky stays quiet
D = np.maximum(D, 0.25 + 0.75 * glow * np.clip(nd.gaussian_filter(core, 2) * 4, 0.55, 1))
D = np.clip(D + 0.5 * (L - nd.gaussian_filter(L, 2)), 0, 1)

H, W = D.shape; OW = 2 * H; pad = OW - W

def widen(img, shape):
    out = np.zeros(shape); out[:, pad:] = img
    col = img[:, :300].mean(1)
    out[:, :pad] = col[:, None] if img.ndim == 2 else col[:, None, :]
    for i in range(60):                                     # feather the seam
        t = i / 60; out[:, pad + i] = img[:, i] * t + col * (1 - t)
    return out

d = widen(D, (H, OW))
d[:, :pad] = np.clip(d[:, :pad] + np.random.default_rng(3).normal(0, 0.015, (H, pad)), 0, 1)
Image.fromarray((d * 255).astype(np.uint8), 'L').save('launch-density.webp', quality=90)
c = widen(rgb, (H, OW, 3))
Image.fromarray(np.clip(c, 0, 255).astype(np.uint8)).resize((960, 480), Image.LANCZOS).save('launch-color.webp', quality=80)
