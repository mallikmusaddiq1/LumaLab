#include <stdint.h>

#ifdef __wasm__
#define WASM_EXPORT __attribute__((visibility("default")))
#else
#define WASM_EXPORT
#endif

static inline int clamp_int(int v, int lo, int hi) {
    return v < lo ? lo : (v > hi ? hi : v);
}

static inline float min_f(float a, float b) {
    return a < b ? a : b;
}

static inline float max_f(float a, float b) {
    return a > b ? a : b;
}

static inline float clamp_f(float v, float lo, float hi) {
    return max_f(lo, min_f(hi, v));
}

WASM_EXPORT void rgba_to_gray(const uint8_t* src, uint8_t* dst, int count) {
    for (int i = 0; i < count; i++) {
        int idx = i << 2;
        int g = (77 * src[idx] + 150 * src[idx + 1] + 29 * src[idx + 2] + 128) >> 8;
        dst[i] = (uint8_t)g;
    }
}

WASM_EXPORT void box_blur_h(const uint8_t* src, uint8_t* dst, int w, int h, int r) {
    if (r <= 0) {
        int n = w * h;
        for (int i = 0; i < n; i++) dst[i] = src[i];
        return;
    }
    int diam = (r << 1) + 1;
    int maxX = w - 1;
    for (int y = 0; y < h; y++) {
        int row = y * w;
        int sum = 0;
        for (int x = -r; x <= r; x++) {
            sum += src[row + clamp_int(x, 0, maxX)];
        }
        for (int x = 0; x < w; x++) {
            dst[row + x] = (uint8_t)(sum / diam);
            int addX = clamp_int(x + r + 1, 0, maxX);
            int subX = clamp_int(x - r, 0, maxX);
            sum += src[row + addX] - src[row + subX];
        }
    }
}

WASM_EXPORT void box_blur_v(const uint8_t* src, uint8_t* dst, int w, int h, int r) {
    if (r <= 0) {
        int n = w * h;
        for (int i = 0; i < n; i++) dst[i] = src[i];
        return;
    }
    int diam = (r << 1) + 1;
    int maxY = h - 1;
    for (int x = 0; x < w; x++) {
        int sum = 0;
        for (int y = -r; y <= r; y++) {
            sum += src[clamp_int(y, 0, maxY) * w + x];
        }
        for (int y = 0; y < h; y++) {
            dst[y * w + x] = (uint8_t)(sum / diam);
            int addY = clamp_int(y + r + 1, 0, maxY);
            int subY = clamp_int(y - r, 0, maxY);
            sum += src[addY * w + x] - src[subY * w + x];
        }
    }
}

WASM_EXPORT void sobel_edges(const uint8_t* g, uint8_t* e, int w, int h) {
    int n = w * h;
    for (int i = 0; i < n; i++) e[i] = 0;
    for (int y = 1; y < h - 1; y++) {
        int r0 = (y - 1) * w;
        int r1 = y * w;
        int r2 = (y + 1) * w;
        for (int x = 1; x < w - 1; x++) {
            int tl = g[r0 + x - 1], tc = g[r0 + x], tr = g[r0 + x + 1];
            int ml = g[r1 + x - 1],                 mr = g[r1 + x + 1];
            int bl = g[r2 + x - 1], bc = g[r2 + x], br = g[r2 + x + 1];
            int px = -tl + tr - (ml << 1) + (mr << 1) - bl + br;
            int py = -tl - (tc << 1) - tr + bl + (bc << 1) + br;
            float mg = __builtin_sqrtf((float)(px * px + py * py));
            e[r1 + x] = mg > 255.0f ? 255 : (uint8_t)mg;
        }
    }
}

WASM_EXPORT void compose_art(
    int mode,
    const uint8_t* gray,
    const uint8_t* bl,
    const uint8_t* ed,
    uint8_t* outRgba,
    int count,
    float le,
    float lc,
    float lbr
) {
    float lcSafe = clamp_f(lc, -250.0f, 250.0f);
    float cF = (259.0f * (lcSafe + 255.0f)) / (255.0f * (259.0f - lcSafe));
    float ep = le / 50.0f;
    for (int j = 0; j < count; j++) {
        float fp = 255.0f;
        float gV = (float)gray[j];
        float blV = (float)bl[j];
        if (mode == 3) {
            fp = blV > 0.001f ? min_f(255.0f, (gV * 256.0f) / blV) : 255.0f;
        } else if (mode == 2) {
            fp = clamp_f(255.0f - ((float)ed[j] * ep), 0.0f, 255.0f);
        } else if (mode == 1) {
            float dg = blV > 0.001f ? min_f(255.0f, (gV * 256.0f) / blV) : 255.0f;
            fp = (dg * (255.0f - ((float)ed[j] * ep))) / 255.0f;
        } else if (mode == 4) {
            float df = blV - (float)ed[j];
            fp = df > 0.0f ? 255.0f : max_f(0.0f, 255.0f + df * (ep * 10.0f));
        } else if (mode == 5) {
            float ofs = (ep * 30.0f) - 15.0f;
            fp = gV < (blV - ofs) ? 0.0f : 255.0f;
        }
        if (mode != 5 || lbr != 0.0f || lcSafe != 0.0f) {
            fp = cF * ((fp + lbr) - 128.0f) + 128.0f;
        }
        uint8_t v = (uint8_t)clamp_f(fp, 0.0f, 255.0f);
        int idx = j << 2;
        outRgba[idx] = v;
        outRgba[idx + 1] = v;
        outRgba[idx + 2] = v;
        outRgba[idx + 3] = 255;
    }
}

WASM_EXPORT void apply_adjustments(
    uint8_t* rgba,
    int w,
    int h,
    int yOffset,
    float brExp,
    float ct,
    float sat,
    float vib,
    float gry,
    float inv,
    float op,
    float grn
) {
    for (int y = 0; y < h; y++) {
        uint32_t gy = (uint32_t)(y + yOffset);
        for (int x = 0; x < w; x++) {
            int idx = (y * w + x) << 2;
            float r = (float)rgba[idx] * (1.0f / 255.0f);
            float g = (float)rgba[idx + 1] * (1.0f / 255.0f);
            float b = (float)rgba[idx + 2] * (1.0f / 255.0f);
            float a = (float)rgba[idx + 3] * (1.0f / 255.0f);

            r = clamp_f(r * brExp, 0.0f, 1.0f);
            g = clamp_f(g * brExp, 0.0f, 1.0f);
            b = clamp_f(b * brExp, 0.0f, 1.0f);

            r = clamp_f((r - 0.5f) * ct + 0.5f, 0.0f, 1.0f);
            g = clamp_f((g - 0.5f) * ct + 0.5f, 0.0f, 1.0f);
            b = clamp_f((b - 0.5f) * ct + 0.5f, 0.0f, 1.0f);

            float lum = 0.2126f * r + 0.7152f * g + 0.0722f * b;
            r = clamp_f(lum + (r - lum) * sat, 0.0f, 1.0f);
            g = clamp_f(lum + (g - lum) * sat, 0.0f, 1.0f);
            b = clamp_f(lum + (b - lum) * sat, 0.0f, 1.0f);

            if (vib != 0.0f) {
                float mx = max_f(r, max_f(g, b));
                float mn = min_f(r, min_f(g, b));
                float sPx = mx > 0.001f ? (mx - mn) / mx : 0.0f;
                float lv = 0.2126f * r + 0.7152f * g + 0.0722f * b;
                float am = vib >= 0.0f ? (1.0f + vib * (1.0f - sPx)) : max_f(0.0f, 1.0f + vib * (0.5f + 0.5f * sPx));
                r = clamp_f(lv + (r - lv) * am, 0.0f, 1.0f);
                g = clamp_f(lv + (g - lv) * am, 0.0f, 1.0f);
                b = clamp_f(lv + (b - lv) * am, 0.0f, 1.0f);
            }

            if (gry > 0.0f) {
                float gl = 0.2126f * r + 0.7152f * g + 0.0722f * b;
                r = r + (gl - r) * gry;
                g = g + (gl - g) * gry;
                b = b + (gl - b) * gry;
            }

            if (inv > 0.0f) {
                r = r + ((1.0f - r) - r) * inv;
                g = g + ((1.0f - g) - g) * inv;
                b = b + ((1.0f - b) - b) * inv;
            }

            if (grn > 0.0f) {
                uint32_t hval = (uint32_t)x * 747796405u + gy * 2891336453u + 277803737u;
                hval = ((hval >> ((hval >> 28u) + 4u)) ^ hval) * 277803737u;
                hval = (hval >> 22u) ^ hval;
                float n = (float)(hval & 255u) * (1.0f / 255.0f);
                float or_ = r < 0.5f ? (2.0f * r * n) : (1.0f - 2.0f * (1.0f - r) * (1.0f - n));
                float og_ = g < 0.5f ? (2.0f * g * n) : (1.0f - 2.0f * (1.0f - g) * (1.0f - n));
                float ob_ = b < 0.5f ? (2.0f * b * n) : (1.0f - 2.0f * (1.0f - b) * (1.0f - n));
                r = r + (or_ - r) * grn;
                g = g + (og_ - g) * grn;
                b = b + (ob_ - b) * grn;
            }

            a = clamp_f(a * op, 0.0f, 1.0f);

            rgba[idx] = (uint8_t)clamp_f(r * 255.0f + 0.5f, 0.0f, 255.0f);
            rgba[idx + 1] = (uint8_t)clamp_f(g * 255.0f + 0.5f, 0.0f, 255.0f);
            rgba[idx + 2] = (uint8_t)clamp_f(b * 255.0f + 0.5f, 0.0f, 255.0f);
            rgba[idx + 3] = (uint8_t)clamp_f(a * 255.0f + 0.5f, 0.0f, 255.0f);
        }
    }
}