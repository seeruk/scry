import java.awt.image.BufferedImage; import java.io.*; import java.nio.ByteBuffer; import java.util.*; import javax.imageio.ImageIO;
// The zoomed-out images: a colour and a height for each block, then halved for each level
class Far { static void measure(ByteBuffer f, int nf, List<Export.Quad> quads, List<Integer> tints) throws Exception {
    int[] h = new int[512 * 512], c = new int[512 * 512];
    for (int i = 0; i < nf; i++) { int p = f.getInt(i * 8), d = f.getInt(i * 8 + 4) & 0xFFFFF; var q = quads.get(d); if (q.cull() != 1 && q.cull() != 6) continue; int k = (p >> 9 & 511) * 512 + (p & 511), y = (p >>> 18) + 1; if (y < h[k]) continue; h[k] = y;
        long r = 0, g = 0, b = 0, n = 0; int t = tints.get(d); for (int x : Images.tex(q.texture())) if ((x >>> 24) > 100) { r += (x >> 16 & 255) * (t >> 16 & 255) / 255; g += (x >> 8 & 255) * (t >> 8 & 255) / 255; b += (x & 255) * (t & 255) / 255; n++; } if (n > 0) c[k] = 0xFF000000 | (int) (r / n) << 16 | (int) (g / n) << 8 | (int) (b / n); }
    long total = 0; int got = 0; for (int x : h) if (x > 0) got++;
    for (int size = 512, s = 1; size >= 64; size /= 2, s *= 2) { var im = new BufferedImage(size, size, 2); var hb = new ByteArrayOutputStream(); int last = 0; for (int z = 0; z < size; z++) for (int x = 0; x < size; x++) { im.setRGB(x, z, c[z * s * 512 + x * s]); int v = h[z * s * 512 + x * s], dl = v - last; last = v; hb.write(dl); hb.write(dl >> 8); }
        var o = new ByteArrayOutputStream(); ImageIO.write(im, "png", o); int hs = Measure.deflate(hb.toByteArray()).length; total += (o.size() + hs) / (s == 1 ? 1 : s * s / (s * s)); System.out.printf("images, zoomed out 1/%d: colour %.3f MB, height %.3f MB%n", s, o.size() / 1e6, hs / 1e6); }
    System.out.printf("images, zoomed out, all levels: %.2f MB a full region%n", total / 1e6 * 262144 / got); } }
