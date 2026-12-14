import java.awt.image.BufferedImage; import java.io.*; import java.nio.*; import java.nio.file.*; import java.util.*; import javax.imageio.ImageIO;
class Images {
    static final Map<String, int[]> CACHE = new HashMap<>();
    static int[] tex(String t) throws Exception { var c = CACHE.get(t); if (c != null) return c;
        var im = Draw.texture(Export.root, t); int[] out = new int[256]; if (im == null) Arrays.fill(out, 0xFFFF00FF); else { int w = im.getWidth(), h = Draw.ANIMATED.contains(im) ? w : im.getHeight();
            for (int y = 0; y < 16; y++) for (int x = 0; x < 16; x++) out[y * 16 + x] = im.getRGB(x * w / 16, y * h / 16); } CACHE.put(t, out); return out; }
    // Draws an 8x8 chunk corner of the region as 512px PNG tiles, as image-based maps do
    static void measure(ByteBuffer faces, int nf, List<Export.Quad> quads, List<Integer> tints, Path out) throws Exception {
        for (String view : List.of("top", "iso")) for (int scale : new int[] {16, 4}) {
            long t0 = System.nanoTime(), bytes = 0; int N = 128; for (int part = 0; part < 16; part++) { int sx = part % 4 * 128, sz = part / 4 * 128; int W = view.equals("top") ? N * scale : (int) (N * 1.415 * scale) + 2, Hh = view.equals("top") ? N * scale : (int) (N * 1.415 * scale * .5 + 384 * scale * .867) + 2;
            int[] px = new int[W * Hh]; float[] dep = new float[W * Hh]; Arrays.fill(dep, 1e9f);
            for (int f = 0; f < nf; f++) { int p = faces.getInt(f * 8), d = faces.getInt(f * 8 + 4), x = (p & 511) - sx, z = (p >> 9 & 511) - sz, y = p >>> 18; if (x < 0 || z < 0 || x >= N || z >= N) continue;
                var q = quads.get(d & 0xFFFFF); int[] t = tex(q.texture()); int tint = tints.get(d & 0xFFFFF); float l = (d >>> 20) / 15f; float[][] s = new float[4][];
                for (int v = 0; v < 4; v++) { float bx = x + q.pos()[v*3], by = y + q.pos()[v*3+1], bz = z + q.pos()[v*3+2];
                    s[v] = view.equals("top") ? new float[] {bx * scale, bz * scale, -by, q.uv()[v*2], q.uv()[v*2+1]}
                        : new float[] {(bx - bz + N) * .7071f * scale, ((bx + bz) * .7071f * .5f + (384 - by) * .866f) * scale, -(by * .5f + (bx + bz) * .7071f * .866f), q.uv()[v*2], q.uv()[v*2+1]}; }
                float shade = (q.cull() == 1 || q.cull() == 6 ? 1 : q.cull() == 0 ? .5f : q.cull() < 4 ? .8f : .6f) * (.2f + .8f * l);
                tri(px, dep, W, Hh, s[0], s[1], s[2], t, tint, shade); tri(px, dep, W, Hh, s[0], s[2], s[3], t, tint, shade); }
            long used = 0; for (int ty = 0; ty < Hh; ty += 512) for (int tx = 0; tx < W; tx += 512) { int tw = Math.min(512, W - tx), th = Math.min(512, Hh - ty); var im = new BufferedImage(tw, th, BufferedImage.TYPE_INT_ARGB); boolean any = false;
                for (int y = 0; y < th; y++) for (int x = 0; x < tw; x++) { int c = px[(ty + y) * W + tx + x]; im.setRGB(x, y, c); any |= c != 0; } if (!any) continue; used++; var o = new ByteArrayOutputStream(); ImageIO.write(im, "png", o); bytes += o.size(); }
                if (scale == 4) { var im = new BufferedImage(W, Hh, BufferedImage.TYPE_INT_ARGB); im.setRGB(0, 0, W, Hh, px, 0, W); ImageIO.write(im, "png", out.resolve(view + part + ".png").toFile()); } }
            System.out.printf("images, %s at %d px a block: %.1f MB for the region, %.1fs to draw%n", view, scale, bytes / 1e6, (System.nanoTime() - t0) / 1e9);
        }
    }
    static void tri(int[] px, float[] dep, int W, int H, float[] a, float[] b, float[] c, int[] tex, int tint, float shade) {
        float area = (b[0]-a[0])*(c[1]-a[1]) - (b[1]-a[1])*(c[0]-a[0]); if (Math.abs(area) < 1e-5) return;
        int x0 = (int) Math.max(0, Math.min(a[0], Math.min(b[0], c[0]))), x1 = (int) Math.min(W - 1, Math.max(a[0], Math.max(b[0], c[0]))), y0 = (int) Math.max(0, Math.min(a[1], Math.min(b[1], c[1]))), y1 = (int) Math.min(H - 1, Math.max(a[1], Math.max(b[1], c[1])));
        for (int y = y0; y <= y1; y++) for (int x = x0; x <= x1; x++) { float px0 = x + .5f - a[0], py0 = y + .5f - a[1], w1 = (px0*(c[1]-a[1]) - py0*(c[0]-a[0]))/area, w2 = ((b[0]-a[0])*py0 - (b[1]-a[1])*px0)/area, w0 = 1-w1-w2; if (w0 < 0 || w1 < 0 || w2 < 0) continue;
            float d = w0*a[2]+w1*b[2]+w2*c[2]; int i = y * W + x; if (d >= dep[i]) continue; int u = Math.clamp((int) ((w0*a[3]+w1*b[3]+w2*c[3])*16), 0, 15), v = Math.clamp((int) ((w0*a[4]+w1*b[4]+w2*c[4])*16), 0, 15), k = tex[v*16+u]; if ((k >>> 24) < 100) continue; dep[i] = d;
            px[i] = 0xFF000000 | (int) ((k>>16&255)*(tint>>16&255)/255*shade) << 16 | (int) ((k>>8&255)*(tint>>8&255)/255*shade) << 8 | (int) ((k&255)*(tint&255)/255*shade); } }
}
