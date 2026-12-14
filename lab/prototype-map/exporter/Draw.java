import java.awt.image.BufferedImage;
import java.nio.file.*;
import java.util.*;
import javax.imageio.ImageIO;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.world.level.block.state.BlockState;

class Draw {
    static final String[] WANT = {
        "chest[facing=north,type=single", "chest[facing=north,type=left", "ender_chest[facing=north", "copper_chest[facing=north,type=single",
        "red_shulker_box[facing=up", "white_banner[rotation=8", "blue_wall_banner[facing=north", "skeleton_skull[", "creeper_head[", "dragon_head[",
        "decorated_pot[", "conduit", "copper_golem_statue[", "oak_sign[rotation=8", "red_bed[facing=north,occupied=false,part=head", "bell[", "enchanting_table", "oak_stairs[facing=north", "lectern[", "end_portal"};

    static final Set<BufferedImage> ANIMATED = Collections.newSetFromMap(new IdentityHashMap<>());
    static BufferedImage texture(Path root, String t) throws Exception {
        String n = t.replaceAll("@.*", "").replace("minecraft:", "");
        String folder = t.contains("@") ? t.replaceAll(".*@", "").replaceAll(".*/atlas/(.*)\\.png", "entity/$1/") : "";
        for (String p : List.of(n, n + ".png", "textures/" + n + ".png", "textures/entity/" + n + ".png", "textures/" + folder + n + ".png")) {
            Path f = root.resolve("assets/minecraft/" + p);
            if (Files.isRegularFile(f)) { var im = ImageIO.read(f.toFile()); if (Files.exists(Path.of(f + ".mcmeta")) && im.getHeight() % im.getWidth() == 0) ANIMATED.add(im); return im; }
        }
        return null;
    }

    static void sheet(Map<BlockState, List<Export.Quad>> pack, Path root, Path out) throws Exception {
        int cell = 170, cols = 5, rows = (WANT.length + cols - 1) / cols;
        var img = new BufferedImage(cell * cols, (cell + 16) * rows, BufferedImage.TYPE_INT_RGB);
        var g = img.createGraphics(); g.setColor(new java.awt.Color(0x8FA8C0)); g.fillRect(0, 0, img.getWidth(), img.getHeight());
        double[][] depth = new double[img.getHeight()][img.getWidth()];
        for (double[] d : depth) Arrays.fill(d, 1e9);
        Set<String> noTex = new TreeSet<>();
        for (int i = 0; i < WANT.length; i++) {
            String want = WANT[i]; int ox = (i % cols) * cell, oy = (i / cols) * (cell + 16);
            g.setColor(java.awt.Color.BLACK); g.drawString(want.length() > 26 ? want.substring(0, 26) : want, ox + 4, oy + cell + 12);
            var st = pack.keySet().stream().filter(s -> {
                String n = BuiltInRegistries.BLOCK.getKey(s.getBlock()).getPath();
                String props = s.toString().replaceAll("^[^\\]]*\\}", "");
                return (n + props).startsWith(want) && (want.contains("[") || n.equals(want));
            }).findFirst().orElse(null);
            if (st == null) { System.out.println("no state for " + want); continue; }
            for (var q : pack.get(st)) {
                var tex = texture(root, q.texture());
                if (tex == null) noTex.add(q.texture());
                double[][] s = new double[4][];
                for (int v = 0; v < 4; v++) {
                    // Turned 30 degrees past the north face, and tilted down 30 degrees
                    double x = q.pos()[v*3] - .5, y = q.pos()[v*3+1] - .5, z = q.pos()[v*3+2] - .5, a = Math.toRadians(180 + 35), t = Math.toRadians(30);
                    double rx = x*Math.cos(a) + z*Math.sin(a), rz = -x*Math.sin(a) + z*Math.cos(a);
                    double ry = y*Math.cos(t) - rz*Math.sin(t), d = -(y*Math.sin(t) + rz*Math.cos(t));
                    s[v] = new double[] {ox + cell/2.0 + rx*85, oy + cell/2.0 - ry*85, d, q.uv()[v*2], q.uv()[v*2+1]};
                }
                float[] p = q.pos();
                double nx = (p[4]-p[1])*(p[8]-p[2]) - (p[5]-p[2])*(p[7]-p[1]), ny = (p[5]-p[2])*(p[6]-p[0]) - (p[3]-p[0])*(p[8]-p[2]), nz = (p[3]-p[0])*(p[7]-p[1]) - (p[4]-p[1])*(p[6]-p[0]);
                double len = Math.sqrt(nx*nx+ny*ny+nz*nz) + 1e-9, shade = .55 + .45*Math.abs(ny/len) + .2*Math.abs(nz/len);
                tri(img, depth, s[0], s[1], s[2], tex, Math.min(1, shade), q.texture().endsWith("@block") ? -1 : q.tint()); tri(img, depth, s[0], s[2], s[3], tex, Math.min(1, shade), q.texture().endsWith("@block") ? -1 : q.tint());
            }
        }
        System.out.println("drawn without a texture: " + noTex);
        ImageIO.write(img, "png", out.toFile());
    }

    static void tri(BufferedImage img, double[][] depth, double[] a, double[] b, double[] c, BufferedImage tex, double shade, int tint) {
        double area = (b[0]-a[0])*(c[1]-a[1]) - (b[1]-a[1])*(c[0]-a[0]); if (Math.abs(area) < 1e-6) return;
        for (int y = (int) Math.max(0, Math.min(a[1], Math.min(b[1], c[1]))); y <= Math.min(img.getHeight()-1, Math.max(a[1], Math.max(b[1], c[1]))); y++)
            for (int x = (int) Math.max(0, Math.min(a[0], Math.min(b[0], c[0]))); x <= Math.min(img.getWidth()-1, Math.max(a[0], Math.max(b[0], c[0]))); x++) {
                double w1 = ((x+.5-a[0])*(c[1]-a[1]) - (y+.5-a[1])*(c[0]-a[0]))/area, w2 = ((b[0]-a[0])*(y+.5-a[1]) - (b[1]-a[1])*(x+.5-a[0]))/area, w0 = 1-w1-w2;
                if (w0 < 0 || w1 < 0 || w2 < 0) continue;
                double d = w0*a[2]+w1*b[2]+w2*c[2]; if (d > depth[y][x] + 1e-6) continue;
                int rgb = 0xFFFF00FF;
                if (tex != null) {
                    double u = w0*a[3]+w1*b[3]+w2*c[3], v = w0*a[4]+w1*b[4]+w2*c[4];
                    int th = ANIMATED.contains(tex) ? tex.getWidth() : tex.getHeight();
                    rgb = tex.getRGB(Math.clamp((int) (u*tex.getWidth()), 0, tex.getWidth()-1), Math.clamp((int) (v*th), 0, th-1));
                }
                if ((rgb >>> 24) < 100) continue;
                rgb = ((rgb>>16&255)*(tint>>16&255)/255 << 16) | ((rgb>>8&255)*(tint>>8&255)/255 << 8) | (rgb&255)*(tint&255)/255;
                depth[y][x] = d;
                img.setRGB(x, y, ((int) ((rgb>>16&255)*shade) << 16) | ((int) ((rgb>>8&255)*shade) << 8) | (int) ((rgb&255)*shade));
            }
    }
}
